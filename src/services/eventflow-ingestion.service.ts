import { createHmac } from 'node:crypto';
import { z } from 'zod';
import type { ComplianceAssessment } from '../domain/compliance-assessment.js';
import type { ShadowProfile } from '../domain/shadow-profile.js';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { recordAuditEvent } from '../repositories/audit.repository.js';
import { recordPublishedSupplier } from '../repositories/published-supplier.repository.js';
import { canonicalDomain } from '../utils/url.js';

export const PUBLIC_UNCLAIMED_SCOPE = 'public_unclaimed' as const;
export const PILOT_UNCLAIMED_SCOPE = 'pilot_unclaimed' as const;
const publicationScopeSchema = z.enum([PILOT_UNCLAIMED_SCOPE, PUBLIC_UNCLAIMED_SCOPE]);
export type EventFlowPublicationScope = z.infer<typeof publicationScopeSchema>;

// EventFlow's ingestion route (routes/supplier-profile-safe.js) creates the
// supplier as 'draft' and then, in the same request, promotes it straight to
// 'active' via ensurePublishedUnclaimedMarketplaceState() whenever it carries
// a bot publicationScope (pilot_unclaimed/public_unclaimed) -- which every
// bot-sent payload does. So the response this endpoint actually returns for
// every successful publish is 'active', never 'draft': the literal('draft')
// this used to be rejected 100% of real publishes (150 failed, 0 published
// in production) while a manual EventFlow API test would have looked fine
// with a hand-built 'draft' fixture. Neither value drives any behavior here
// (see below -- parsed.status is never read after this parse), so accepting
// both is exactly what this check should have allowed from the start.
export const eventFlowIngestionResponseSchema = z.object({
  supplierId: z.string().min(1),
  slug: z.string().min(1),
  publicProfilePath: z.string().regex(/^\/supplier\/[a-z0-9-]+--[a-f0-9]{16}$/).nullable().optional(),
  status: z.enum(['draft', 'active']),
  ownershipStatus: z.literal('unclaimed'),
  publicationScope: publicationScopeSchema.nullable().optional(),
  created: z.boolean(),
  idempotent: z.boolean(),
  refreshed: z.boolean().optional(),
});

export type EventFlowIngestionResult =
  | { status: 'disabled' | 'not_configured' | 'ineligible'; reason: string }
  | {
      status: 'created' | 'existing';
      supplierId: string;
      slug: string;
      publicProfilePath: string | null;
    }
  | { status: 'conflict' | 'failed'; reason: string };

function integrationConfigured(): boolean {
  return Boolean(env.EVENTFLOW_INTERNAL_BASE_URL && env.EVENTFLOW_BOT_HMAC_SECRET);
}

function endpointUrl(): string {
  const base = new URL(env.EVENTFLOW_INTERNAL_BASE_URL!);
  return new URL('/api/v1/internal/supplier-bot/suppliers', base).href;
}

function signature(secret: string, timestamp: string, body: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

export async function ingestShadowProfileToEventFlow(input: {
  profile: ShadowProfile;
  compliance: ComplianceAssessment;
  publishingEnabled: boolean;
  publicationScope?: EventFlowPublicationScope;
}): Promise<EventFlowIngestionResult> {
  if (!input.publishingEnabled) {
    return { status: 'disabled', reason: 'publishing_disabled' };
  }
  if (!input.compliance.publicationEligible) {
    return { status: 'ineligible', reason: 'compliance_not_publication_eligible' };
  }
  if (!integrationConfigured()) {
    return { status: 'not_configured', reason: 'eventflow_integration_not_configured' };
  }
  if (input.profile.businessName.length > 100) {
    return { status: 'ineligible', reason: 'business_name_exceeds_eventflow_limit' };
  }

  const payload = {
    candidateId: input.profile.candidateId,
    businessName: input.profile.businessName,
    category: input.profile.category,
    location: input.profile.location,
    website: input.profile.website,
    description: input.profile.description,
    publicEmail: input.profile.publicEmail,
    publicPhone: input.profile.publicPhone && input.profile.publicPhone.length <= 20
      ? input.profile.publicPhone
      : null,
    services: input.profile.services,
    packages: input.profile.packages,
    advertisedPrices: input.profile.advertisedPrices,
    // Media remains provenance-controlled acquisition data on EventFlow. The
    // receiver exposes it only through the explicit published-unclaimed scope
    // while ownership remains unclaimed; it is never copied into owner media.
    coverImage: input.profile.coverImage,
    images: input.profile.images,
    mediaEvidence: input.profile.mediaEvidence,
    publicationQuality: input.profile.publicationQuality,
    dataConfidence: input.profile.dataConfidence,
    complianceStatus: input.compliance.status,
    compliancePolicyVersion: input.compliance.policyVersion,
    generatedAt: input.profile.generatedAt,
    generatorVersion: input.profile.generatorVersion,
    ...(input.publicationScope ? { publicationScope: input.publicationScope } : {}),
  };
  const body = JSON.stringify(payload);
  const timestamp = String(Date.now());
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(endpointUrl(), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-eventflow-bot-timestamp': timestamp,
        'x-eventflow-bot-signature': `sha256=${signature(env.EVENTFLOW_BOT_HMAC_SECRET!, timestamp, body)}`,
      },
      body,
      signal: controller.signal,
    });
    // Every branch below (success, 409 conflict, and any other non-2xx)
    // reads responseBody.error or parses it as the success schema, so the
    // body is always needed regardless of status -- this used to be a
    // ternary on response.ok/409 whose two branches had become identical.
    const responseBody = await response.json().catch(() => ({})) as Record<string, unknown>;

    if (response.status === 409) {
      const reason = typeof responseBody.error === 'string' ? responseBody.error : 'supplier_conflict';
      await recordAuditEvent('eventflow-ingestion', 'eventflow.ingestion_conflict', {
        candidateId: input.profile.candidateId,
        reason,
      });
      return { status: 'conflict', reason };
    }
    if (!response.ok) {
      const reason = typeof responseBody.error === 'string'
        ? responseBody.error
        : `eventflow_http_${response.status}`;
      throw new Error(reason);
    }

    const parsed = eventFlowIngestionResponseSchema.parse(responseBody);
    if (input.publicationScope && parsed.publicationScope !== input.publicationScope) {
      throw new Error(
        `eventflow_publication_scope_mismatch:${parsed.publicationScope ?? 'missing'}`,
      );
    }
    await recordAuditEvent('eventflow-ingestion', 'eventflow.ingestion_succeeded', {
      candidateId: input.profile.candidateId,
      supplierId: parsed.supplierId,
      created: parsed.created,
      refreshed: parsed.refreshed ?? false,
      publicationScope: parsed.publicationScope ?? null,
      publicProfilePath: parsed.publicProfilePath ?? null,
    });
    // Durable, reset-proof record that this domain is now a live EventFlow
    // supplier -- checked at discovery time (discovery.service.ts) so a
    // future Hard Reset (or any other candidate-history loss) can never
    // cause the bot to rediscover, recrawl and re-extract a supplier it has
    // already published. Best-effort: a failure here must never fail the
    // publish itself, which has already succeeded by this point.
    try {
      await recordPublishedSupplier({
        canonicalDomain: canonicalDomain(input.profile.website),
        supplierId: parsed.supplierId,
        slug: parsed.slug,
        publicProfilePath: parsed.publicProfilePath ?? null,
        source: input.publicationScope === PILOT_UNCLAIMED_SCOPE ? 'pilot' : 'campaign',
        businessName: input.profile.businessName,
      });
    } catch (error) {
      logger.error(
        { err: error, candidateId: input.profile.candidateId },
        'Failed to record published supplier for future duplicate-discovery prevention',
      );
    }
    return {
      status: parsed.created ? 'created' : 'existing',
      supplierId: parsed.supplierId,
      slug: parsed.slug,
      publicProfilePath: parsed.publicProfilePath ?? null,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'eventflow_ingestion_failed';
    logger.error({ err: error, candidateId: input.profile.candidateId }, 'Event-Flow.co.uk ingestion failed');
    await recordAuditEvent('eventflow-ingestion', 'eventflow.ingestion_failed', {
      candidateId: input.profile.candidateId,
      reason,
    }).catch(() => undefined);
    return { status: 'failed', reason };
  } finally {
    clearTimeout(timeout);
  }
}
