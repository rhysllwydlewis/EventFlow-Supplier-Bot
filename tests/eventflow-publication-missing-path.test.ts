import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const previousAttempts = vi.hoisted(() => ({ value: 0 }));
const save = vi.hoisted(() => vi.fn());

vi.mock('../src/lib/logger.js', () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../src/config/env.js', () => ({
  env: { EVENTFLOW_INTERNAL_BASE_URL: 'https://eventflow.invalid', EVENTFLOW_BOT_HMAC_SECRET: 'test' },
}));
vi.mock('../src/repositories/shadow-profile.repository.js', () => ({
  getShadowProfile: async () => ({ candidateId: 'c1' }),
}));
vi.mock('../src/repositories/candidate.repository.js', () => ({
  getCandidate: async () => ({ canonicalDomain: 'supplier.example', dedupDecision: 'distinct', campaignId: 'k1' }),
}));
vi.mock('../src/repositories/campaign.repository.js', () => ({ getCampaign: async () => null }));
vi.mock('../src/repositories/evidence.repository.js', () => ({ listCandidateEvidence: async () => [] }));
vi.mock('../src/repositories/suppression.repository.js', () => ({ isSuppressed: async () => false }));
vi.mock('../src/repositories/settings.repository.js', () => ({
  getSettings: async () => ({ mode: 'live', runState: 'running', publishingEnabled: true }),
}));
vi.mock('../src/repositories/compliance-assessment.repository.js', () => ({
  saveComplianceAssessment: async (assessment: unknown) => assessment,
  withCompliancePolicyLock: async (_key: string, run: () => unknown) => run(),
}));
vi.mock('../src/services/compliance.service.js', () => ({
  assessShadowProfileCompliance: () => ({ publicationEligible: true }),
  effectiveMinimumPublicationQuality: () => 0,
}));
vi.mock('../src/services/eventflow-ingestion.service.js', () => ({
  PUBLIC_UNCLAIMED_SCOPE: 'public_unclaimed',
  ingestShadowProfileToEventFlow: async () => ({
    status: 'existing', supplierId: 's1', slug: 'slug', publicProfilePath: null,
  }),
}));
vi.mock('../src/repositories/eventflow-ingestion.repository.js', () => ({
  getEventFlowIngestion: async () => ({ attempts: previousAttempts.value }),
  saveEventFlowIngestionState: save,
}));

const { processEventFlowPublication } = await import('../src/services/eventflow-publication.service.js');

const NOW = new Date('2026-01-01T00:00:00.000Z');

async function delaySecondsAfter(attempts: number): Promise<number> {
  previousAttempts.value = attempts;
  save.mockClear();
  await expect(processEventFlowPublication('c1')).rejects.toThrow('without a public profile path');
  return (Date.parse(save.mock.calls[0][0].nextRetryAt) - NOW.getTime()) / 1000;
}

describe('EventFlow missing public profile path', () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW }));
  afterEach(() => vi.useRealTimers());

  it('backs off like any other failed send', async () => {
    expect(await delaySecondsAfter(0)).toBe(30);
    expect(await delaySecondsAfter(3)).toBe(240);
    expect(await delaySecondsAfter(500)).toBe(7_680);
  });
});
