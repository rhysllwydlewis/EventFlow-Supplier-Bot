import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const previousAttempts = vi.hoisted(() => ({ value: 0 }));
const save = vi.hoisted(() => vi.fn());

// A missing profile is the shortest real path into markIneligible.
vi.mock('../src/repositories/shadow-profile.repository.js', () => ({
  getShadowProfile: async () => null,
}));
vi.mock('../src/repositories/candidate.repository.js', () => ({
  getCandidate: async () => null,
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
  await processEventFlowPublication('c1');
  return (Date.parse(save.mock.calls[0][0].nextRetryAt) - NOW.getTime()) / 1000;
}

describe('EventFlow ineligible retry backoff', () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW }));
  afterEach(() => vi.useRealTimers());

  it('doubles from 30 seconds', async () => {
    expect(await delaySecondsAfter(0)).toBe(30);
    expect(await delaySecondsAfter(1)).toBe(60);
    expect(await delaySecondsAfter(8)).toBe(7_680);
  });

  it('keeps growing until it reaches the six hour ceiling, then stays there', async () => {
    expect(await delaySecondsAfter(9)).toBe(15_360);
    expect(await delaySecondsAfter(10)).toBe(21_600);
    expect(await delaySecondsAfter(500)).toBe(21_600);
  });
});
