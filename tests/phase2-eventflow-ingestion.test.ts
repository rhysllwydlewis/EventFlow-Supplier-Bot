import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { eventFlowIngestionResponseSchema } from '../src/services/eventflow-ingestion.service.js';

const envSource = readFileSync('src/config/env.ts', 'utf8');
const ingestionSource = readFileSync('src/services/eventflow-ingestion.service.ts', 'utf8');
const ingestionRepositorySource = readFileSync(
  'src/repositories/eventflow-ingestion.repository.ts',
  'utf8',
);
const publicationSource = readFileSync('src/services/eventflow-publication.service.ts', 'utf8');
const queueSource = readFileSync('src/services/eventflow-publication-queue.service.ts', 'utf8');
const pipelineSource = readFileSync('src/services/shadow-pipeline.service.ts', 'utf8');
const workerSource = readFileSync('src/worker/index.ts', 'utf8');
const runtimeControlSource = readFileSync('src/services/runtime-control.service.ts', 'utf8');

describe('Phase 2 Event-Flow.co.uk ingestion contract', () => {
  it('keeps Event-Flow.co.uk integration optional and strongly secret-backed', () => {
    expect(envSource).toContain('EVENTFLOW_INTERNAL_BASE_URL');
    expect(envSource).toContain('EVENTFLOW_BOT_HMAC_SECRET: z.string().min(32).optional()');
    expect(ingestionSource).toContain("createHmac('sha256'");
    expect(ingestionSource).toContain('x-eventflow-bot-timestamp');
    expect(ingestionSource).toContain('x-eventflow-bot-signature');
  });

  it('targets only the internal versioned ingestion endpoint', () => {
    expect(ingestionSource).toContain('/api/v1/internal/supplier-bot/suppliers');
  });

  it('keeps direct ingestion gated by publishing and compliance', () => {
    expect(ingestionSource).toContain("status: 'disabled'");
    expect(ingestionSource).toContain('publishing_disabled');
    expect(ingestionSource).toContain('compliance.publicationEligible');
    expect(ingestionSource).toContain('compliance_not_publication_eligible');
  });

  it('queues Event-Flow.co.uk publication only after dedup and compliance complete', () => {
    const bodyStart = pipelineSource.indexOf('async function completeShadowProfile');
    const bodyEnd = pipelineSource.indexOf('export async function runShadowPipeline', bodyStart);
    const completeShadowProfile = pipelineSource.slice(bodyStart, bodyEnd);
    const dedupIndex = completeShadowProfile.indexOf('await assessAndPersistSupplierDuplicate');
    const complianceIndex = completeShadowProfile.indexOf(
      'await saveComplianceAssessment(assessShadowProfileCompliance',
    );
    const enqueueIndex = completeShadowProfile.indexOf(
      'await enqueueEventFlowPublication(candidate.id',
    );
    expect(bodyStart).toBeGreaterThan(-1);
    expect(bodyEnd).toBeGreaterThan(bodyStart);
    expect(dedupIndex).toBeGreaterThan(-1);
    expect(complianceIndex).toBeGreaterThan(dedupIndex);
    expect(enqueueIndex).toBeGreaterThan(complianceIndex);
  });

  it('publishes repeatable worker profiles as public unclaimed only in live mode', () => {
    expect(ingestionSource).toContain("PUBLIC_UNCLAIMED_SCOPE = 'public_unclaimed'");
    expect(publicationSource).toContain('publicationScope: PUBLIC_UNCLAIMED_SCOPE');
    expect(publicationSource).toContain("settings.mode !== 'live'");
    expect(publicationSource).toContain('mode_not_live');
    expect(publicationSource).toContain('eventflow_public_profile_path_missing');
    expect(ingestionRepositorySource).toContain('publicProfilePath?: string | null');
    expect(publicationSource).toContain('publicProfilePath: result.publicProfilePath');
  });

  it('re-reads live controls, suppression and compliance before the network write', () => {
    expect(publicationSource).toContain('publicationControlBlockReason(settings)');
    expect(publicationSource).toContain('!settings.publishingEnabled');
    expect(publicationSource).toContain('withCompliancePolicyLock');
    expect(publicationSource).toContain('const liveSettings = await getSettings()');
    expect(publicationSource).toContain('publishing_revoked_before_send');
    expect(publicationSource).toContain('assessShadowProfileCompliance');
    expect(publicationSource).toContain("isSuppressed(candidate.canonicalDomain, 'do_not_list')");
    expect(publicationSource.match(/do_not_list_suppression/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('refuses to publish a known directory/editorial/government/UGC domain regardless of how it entered the pipeline', () => {
    // Discovery filters these domains out at the front door
    // (discovery-result-quality.service.ts), but a candidate can also
    // predate that filter or slip past a future gap in it -- publication
    // must independently refuse to ever list one of these as if it were
    // the supplier itself, checked both on first attempt and again
    // immediately before the network write (matching the do_not_list
    // suppression recheck already in place for the same race).
    expect(publicationSource).toContain(
      "import { isKnownNonSupplierDomain } from './discovery-result-quality.service.js';",
    );
    expect(publicationSource.match(/isKnownNonSupplierDomain\(candidate\.canonicalDomain\)/g)?.length).toBe(2);
    expect(publicationSource.match(/known_non_supplier_domain/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('fails safe in Control when an operator leaves live mode', () => {
    expect(runtimeControlSource).toContain("patch.mode !== 'live'");
    expect(runtimeControlSource).toContain('publishingEnabled: false');
    expect(runtimeControlSource).toContain('effectivePatch');
  });

  it('records every successful publish as a durable, reset-proof published supplier', () => {
    // Both the generic campaign pipeline and the one-profile pilot call
    // this shared function to actually publish, so recording here (rather
    // than in each caller separately) guarantees future discovery cycles
    // can recognise any already-published domain regardless of which path
    // published it -- and, critically, that record must survive a Hard
    // Reset (published-supplier.repository.ts is explicitly excluded from
    // hard-reset.service.ts's RESET_COLLECTIONS) or the whole point is lost.
    expect(ingestionSource).toContain(
      "import { recordPublishedSupplier } from '../repositories/published-supplier.repository.js';",
    );
    const recordIndex = ingestionSource.indexOf('await recordPublishedSupplier(');
    const succeededIndex = ingestionSource.indexOf("'eventflow.ingestion_succeeded'");
    expect(recordIndex).toBeGreaterThan(-1);
    expect(recordIndex).toBeGreaterThan(succeededIndex);
    // Best-effort: recording this must never fail the publish itself, which
    // has already succeeded by the time this runs.
    const recordBlockEnd = ingestionSource.indexOf('return {', recordIndex);
    const recordBlock = ingestionSource.slice(recordIndex, recordBlockEnd);
    expect(recordBlock).toContain('catch (error)');
  });

  it('has a durable publication worker and reconciliation path', () => {
    expect(queueSource).toContain("getQueue('publication').add");
    expect(queueSource).toContain('listRetryableEventFlowCandidateIds');
    expect(workerSource).toContain('handlePublicationJob');
    expect(workerSource).toContain('reconcileEventFlowPublicationQueue');
    expect(workerSource).toContain('QUEUE_NAMES.publication');
  });

  it('retries an "ineligible" candidate too, since compliance reassessment can flip it back to eligible without ever touching eventflow_ingestions', () => {
    // A candidate marked 'ineligible' (compliance/dedup/suppression refused
    // it at the time) is not necessarily blocked forever: lowering
    // minimumPublicationQuality wipes and re-scores every compliance
    // assessment (invalidateAllComplianceAssessments, triggered from
    // runtime-control.service.ts's updateRuntimeSettings), which can make a
    // previously-ineligible candidate compliant again -- but that
    // reassessment path never writes to eventflow_ingestions. Excluding
    // 'ineligible' from the retry query left such a candidate showing
    // "Ready" in Shadow review permanently, with nothing ever re-queuing it
    // for actual publication.
    const matchStart = ingestionRepositorySource.indexOf('listRetryableEventFlowCandidateIds');
    const matchEnd = ingestionRepositorySource.indexOf('$sort: { generatedAt: 1 }', matchStart);
    const matchBlock = ingestionRepositorySource.slice(matchStart, matchEnd);
    // Must sit alongside the other retryable statuses inside the same $or,
    // not merely appear somewhere else in the file.
    expect(matchBlock).toContain("{ ingestion: null }");
    expect(matchBlock).toContain("{ 'ingestion.status': 'pending' }");
    expect(matchBlock).toContain("{ 'ingestion.status': { $in: ['failed', 'ineligible'] } }");
  });

  it('backs off a retried "ineligible" candidate on the same exponential schedule as "failed", instead of retrying it every 5-minute reconcile cycle forever', () => {
    // A *structurally* ineligible candidate (a known non-supplier domain, an
    // active do-not-list suppression) will never stop being ineligible --
    // without a backoff it would re-qualify for retry on every single
    // system-reconcile run (every 5 minutes, worker/index.ts), forever,
    // crowding listRetryableEventFlowCandidateIds's limited window with
    // candidates that will never actually change.
    expect(publicationSource).toContain('async function markIneligible(candidateId: string, reason: string)');
    const markIneligibleStart = publicationSource.indexOf('async function markIneligible');
    const markIneligibleEnd = publicationSource.indexOf('\n}', markIneligibleStart);
    const markIneligibleFn = publicationSource.slice(markIneligibleStart, markIneligibleEnd);
    expect(markIneligibleFn).toContain('incrementAttempts: true');
    expect(markIneligibleFn).toContain('nextRetryAt: retryAt(nextAttempt, INELIGIBLE_MAX_DOUBLINGS)');
    // Every ineligible-marking call site outside the helper itself must go
    // through it, not saveEventFlowIngestionState directly (which would
    // silently drop back to being retried on every cycle).
    const outsideHelper = publicationSource.slice(markIneligibleEnd);
    expect(outsideHelper).not.toMatch(/status:\s*'ineligible'/);
    expect(publicationSource.match(/await markIneligible\(/g)?.length).toBeGreaterThanOrEqual(7);
    const matchBlock = ingestionRepositorySource.slice(
      ingestionRepositorySource.indexOf('listRetryableEventFlowCandidateIds'),
      ingestionRepositorySource.indexOf('$sort: { generatedAt: 1 }'),
    );
    expect(matchBlock).toContain("{ 'ingestion.nextRetryAt': null }");
    expect(matchBlock).toContain("{ 'ingestion.nextRetryAt': { $lte: now } }");
  });

  it('accepts both statuses Event-Flow.co.uk actually returns for a bot-sourced supplier', () => {
    // Production regression: EventFlow's ingestion route creates the supplier
    // as 'draft', then promotes it to 'active' in the same request via
    // ensurePublishedUnclaimedMarketplaceState() whenever a bot
    // publicationScope is present -- which every bot payload carries. A
    // schema that only accepted literal 'draft' therefore rejected every
    // real successful publish (150 failed / 0 published in production)
    // while looking correct against a hand-built 'draft' test fixture.
    const base = {
      supplierId: 'supplier_1',
      slug: 'llechwen-hall',
      ownershipStatus: 'unclaimed' as const,
      created: true,
      idempotent: false,
    };
    expect(eventFlowIngestionResponseSchema.safeParse({ ...base, status: 'active' }).success).toBe(true);
    expect(eventFlowIngestionResponseSchema.safeParse({ ...base, status: 'draft' }).success).toBe(true);
    expect(eventFlowIngestionResponseSchema.safeParse({ ...base, status: 'published' }).success).toBe(false);
  });
});
