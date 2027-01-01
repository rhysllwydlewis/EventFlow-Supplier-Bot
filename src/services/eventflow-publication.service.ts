import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { getCandidate } from '../repositories/candidate.repository.js';
import { getCampaign } from '../repositories/campaign.repository.js';
import {
  saveComplianceAssessment,
  withCompliancePolicyLock,
} from '../repositories/compliance-assessment.repository.js';
import { listCandidateEvidence } from '../repositories/evidence.repository.js';
import {
  getEventFlowIngestion,
  saveEventFlowIngestionState,
} from '../repositories/eventflow-ingestion.repository.js';
import { getSettings } from '../repositories/settings.repository.js';
import { getShadowProfile } from '../repositories/shadow-profile.repository.js';
import { isSuppressed } from '../repositories/suppression.repository.js';
import {
  assessShadowProfileCompliance,
  effectiveMinimumPublicationQuality,
} from './compliance.service.js';
import { isKnownNonSupplierDomain } from './discovery-result-quality.service.js';
import {
  ingestShadowProfileToEventFlow,
  PUBLIC_UNCLAIMED_SCOPE,
} from './eventflow-ingestion.service.js';

function integrationConfigured(): boolean {
  return Boolean(env.EVENTFLOW_INTERNAL_BASE_URL && env.EVENTFLOW_BOT_HMAC_SECRET);
}

// Doublings of the 30s base delay. Failed sends stop at 8 (about 2h) so that
// publication resumes reasonably soon after an EventFlow outage. Ineligible
// candidates need 10 to reach the 6h ceiling.
const FAILED_MAX_DOUBLINGS = 8;
const INELIGIBLE_MAX_DOUBLINGS = 10;

function retryAt(attempt: number, maxDoublings = FAILED_MAX_DOUBLINGS): string {
  const doublings = Math.min(Math.max(attempt - 1, 0), maxDoublings);
  const delayMs = Math.min(6 * 60 * 60_000, 30_000 * (2 ** doublings));
  return new Date(Date.now() + delayMs).toISOString();
}

// 'ineligible' is retried (listRetryableEventFlowCandidateIds) because the
// block can lift -- a compliance reassessment, a lifted do-not-list
// suppression, a resolved dedup decision. But the system-reconcile job runs
// every 5 minutes forever, and a *structurally* ineligible candidate (a
// known non-supplier domain, an active suppression) will keep re-qualifying
// for retry indefinitely otherwise, crowding the retry query's limited
// window with candidates that will never actually change. Back it off
// exponentially, up to 6h, instead of hammering it every single cycle.
async function markIneligible(candidateId: string, reason: string): Promise<void> {
  const previous = await getEventFlowIngestion(candidateId);
  const nextAttempt = (previous?.attempts ?? 0) + 1;
  await saveEventFlowIngestionState({
    candidateId,
    status: 'ineligible',
    reason,
    incrementAttempts: true,
    nextRetryAt: retryAt(nextAttempt, INELIGIBLE_MAX_DOUBLINGS),
  });
  // Diagnosing why a specific candidate never made it to EventFlow otherwise
  // requires an authenticated session to /api/publication-diagnostics --
  // unavailable to, for example, a one-off deploy-time migration with no
  // interactive login of its own. This is visible in plain deploy logs.
  logger.warn({ candidateId, reason }, 'Event-Flow.co.uk publication: candidate marked ineligible');
}

function publicationControlBlockReason(settings: {
  mode: string;
  runState: string;
  publishingEnabled: boolean;
}): string | null {
  if (settings.runState !== 'running') {
    return settings.runState === 'emergency_stopped'
      ? 'emergency_stopped'
      : `run_state_${settings.runState}`;
  }
  if (settings.mode !== 'live') return 'mode_not_live';
  if (!settings.publishingEnabled) return 'publishing_disabled';
  return null;
}

export async function processEventFlowPublication(candidateId: string): Promise<Record<string, unknown>> {
  const [profile, candidate] = await Promise.all([
    getShadowProfile(candidateId),
    getCandidate(candidateId),
  ]);

  if (!profile || !candidate) {
    await markIneligible(candidateId, 'missing_shadow_profile_or_candidate');
    return { skipped: true, reason: 'missing_shadow_profile_or_candidate' };
  }

  if (await isSuppressed(candidate.canonicalDomain, 'do_not_list')) {
    await markIneligible(candidateId, 'do_not_list_suppression');
    return { skipped: true, reason: 'do_not_list_suppression' };
  }

  // Independent of whether the discovery-time filter ever saw this candidate
  // (it may predate the filter, or a future gap in it) -- a directory,
  // editorial, government or UGC domain must never be published as if it
  // were the supplier itself.
  if (isKnownNonSupplierDomain(candidate.canonicalDomain)) {
    await markIneligible(candidateId, 'known_non_supplier_domain');
    return { skipped: true, reason: 'known_non_supplier_domain' };
  }

  if (candidate.dedupDecision !== 'distinct') {
    const reason = candidate.dedupDecision
      ? `identity_${candidate.dedupDecision}`
      : 'identity_dedup_not_ready';
    if (candidate.dedupDecision) {
      await markIneligible(candidateId, reason);
    } else {
      // Dedup hasn't reached a decision yet at all -- not a refusal, just
      // not ready, so it keeps the tight untimed 'pending' retry cadence
      // rather than the ineligible backoff.
      await saveEventFlowIngestionState({ candidateId, status: 'pending', reason });
    }
    return { skipped: true, reason };
  }

  return withCompliancePolicyLock(`eventflow-publication:${candidateId}`, async () => {
    const settings = await getSettings();
    const controlBlockReason = publicationControlBlockReason(settings);
    if (controlBlockReason) {
      await saveEventFlowIngestionState({
        candidateId,
        status: 'pending',
        reason: controlBlockReason,
      });
      return { skipped: true, reason: 'publishing_not_authorized' };
    }
    if (!integrationConfigured()) {
      await saveEventFlowIngestionState({
        candidateId,
        status: 'pending',
        reason: 'eventflow_integration_not_configured',
      });
      return { skipped: true, reason: 'eventflow_integration_not_configured' };
    }

    const [campaign, evidence] = await Promise.all([
      getCampaign(candidate.campaignId),
      listCandidateEvidence(candidateId),
    ]);
    const minimumPublicationQuality = effectiveMinimumPublicationQuality(
      settings.minimumPublicationQuality,
      campaign?.minimumPublicationQuality,
    );
    const compliance = await saveComplianceAssessment(assessShadowProfileCompliance({
      profile,
      evidence,
      minimumPublicationQuality,
      campaignLocations: campaign?.locations,
    }));

    if (!compliance.publicationEligible) {
      // The generic `compliance_${status}` reason markIneligible logs is not
      // enough on its own to diagnose which specific compliance rule is
      // blocking a given candidate (missing_media, pricing_format_invalid,
      // category_mismatch_with_content, location_outside_target_region, ...)
      // -- that detail lives only in compliance.reasons, otherwise visible
      // solely via an authenticated /api/compliance-assessments session.
      logger.warn({ candidateId, reasons: compliance.reasons }, 'Event-Flow.co.uk publication: compliance reasons for ineligible candidate');
      await markIneligible(candidateId, `compliance_${compliance.status}`);
      return { skipped: true, reason: 'compliance_not_publication_eligible' };
    }

    const liveSettings = await getSettings();
    const liveControlBlockReason = publicationControlBlockReason(liveSettings);
    if (liveControlBlockReason) {
      await saveEventFlowIngestionState({
        candidateId,
        status: 'pending',
        reason: liveControlBlockReason,
      });
      return { skipped: true, reason: 'publishing_revoked_before_send' };
    }

    // Suppression is rechecked immediately before the external write so a
    // do-not-list decision made while compliance was being assessed wins the race.
    if (await isSuppressed(candidate.canonicalDomain, 'do_not_list')) {
      await markIneligible(candidateId, 'do_not_list_suppression');
      return { skipped: true, reason: 'do_not_list_suppression' };
    }

    if (isKnownNonSupplierDomain(candidate.canonicalDomain)) {
      await markIneligible(candidateId, 'known_non_supplier_domain');
      return { skipped: true, reason: 'known_non_supplier_domain' };
    }

    const result = await ingestShadowProfileToEventFlow({
      profile,
      compliance,
      // liveControlBlockReason above already proved liveSettings.publishingEnabled
      // is true; passed through explicitly (not hardcoded) so this path can never
      // drift from the real Control setting the way a literal `true` could --
      // matching eventflow-one-profile-pilot.service.ts's same pattern.
      publishingEnabled: liveSettings.publishingEnabled,
      publicationScope: PUBLIC_UNCLAIMED_SCOPE,
    });

    if (result.status === 'created' || result.status === 'existing') {
      if (!result.publicProfilePath) {
        const previous = await getEventFlowIngestion(candidateId);
        await saveEventFlowIngestionState({
          candidateId,
          status: 'failed',
          supplierId: result.supplierId,
          slug: result.slug,
          reason: 'eventflow_public_profile_path_missing',
          incrementAttempts: true,
          nextRetryAt: retryAt((previous?.attempts ?? 0) + 1),
        });
        throw new Error('Event-Flow.co.uk publication succeeded without a public profile path');
      }
      await saveEventFlowIngestionState({
        candidateId,
        status: result.status,
        supplierId: result.supplierId,
        slug: result.slug,
        publicProfilePath: result.publicProfilePath,
      });
      return result;
    }
    if (result.status === 'conflict') {
      // Terminal, not backed off -- listRetryableEventFlowCandidateIds
      // deliberately never retries 'conflict' at all (see its own comment).
      await saveEventFlowIngestionState({ candidateId, status: 'conflict', reason: result.reason });
      return result;
    }
    if (result.status === 'ineligible') {
      await markIneligible(candidateId, result.reason);
      return result;
    }
    if (result.status === 'disabled' || result.status === 'not_configured') {
      await saveEventFlowIngestionState({
        candidateId,
        status: 'pending',
        reason: result.reason,
      });
      return result;
    }
    if (result.status !== 'failed') {
      throw new Error(`Unexpected Event-Flow.co.uk ingestion result: ${result.status}`);
    }

    const previous = await getEventFlowIngestion(candidateId);
    const nextAttempt = (previous?.attempts ?? 0) + 1;
    await saveEventFlowIngestionState({
      candidateId,
      status: 'failed',
      reason: result.reason,
      incrementAttempts: true,
      nextRetryAt: retryAt(nextAttempt),
    });
    throw new Error(`Event-Flow.co.uk publication failed: ${result.reason}`);
  });
}
