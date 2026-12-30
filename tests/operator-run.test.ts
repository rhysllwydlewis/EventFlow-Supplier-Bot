import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentActionRecord, AgentLogEntry } from '../src/domain/agent-log.js';
import { southWalesVenuePilot, type Campaign } from '../src/domain/campaign.js';
import { defaultSettings, type BotSettings } from '../src/domain/settings.js';
import { assess, redactLogLine, type AssessInput } from '../src/operator/assess.js';
import { ControlApiError, type ControlClient, type StatusSnapshot } from '../src/operator/client.js';
import { MAX_APPROVALS_PER_RUN, loadPreviousRun, renderMarkdown, runOperator, writeRunLog } from '../src/operator/run.js';

const NOW = Date.parse('2026-10-10T12:00:00Z');
const campaign: Campaign = { ...southWalesVenuePilot(), status: 'running' };

function status(settings: Partial<BotSettings> = {}, overrides: Partial<StatusSnapshot> = {}): StatusSnapshot {
  return {
    version: '0.8.0',
    settings: { ...defaultSettings(), runState: 'running', ...settings },
    workers: [{ processType: 'worker', status: 'ready', fresh: true }],
    workerHealthy: true,
    operatorIdle: { idle: false, alert: false, cause: null, blockedReason: null },
    queues: { publication: { waiting: 0, active: 0, delayed: 0, completed: 10, failed: 1 } },
    metrics: { aiEstimatedCostGbpToday: 0.1 },
    safetyCeilings: {},
    ...overrides,
  };
}

function pending(id: string, action: AgentActionRecord['action'], hoursAgo = 1): AgentActionRecord {
  return { id, logEntryId: 'log', createdAt: new Date(NOW - hoursAgo * 3_600_000).toISOString(), action, tier: 'guarded', status: 'pending_approval' };
}

const goodLog: AgentLogEntry = {
  id: 'l1',
  createdAt: new Date(NOW - 3_600_000).toISOString(),
  trigger: 'scheduler',
  kind: 'ai_cycle',
  selfHealNotes: [],
  findings: [],
  diary: 'ok',
  model: 'm',
  actionIds: [],
};

const complianceOk = { totalProfiles: 10, assessed: 10, pending: 0, publicationEligible: 5, review: 1, blocked: 4, seoReady: 3 };

class FakeClient {
  approved: string[] = [];
  dismissed: string[] = [];
  loggedOut = false;
  constructor(
    private readonly opts: {
      status?: StatusSnapshot;
      items?: AgentActionRecord[];
      loginError?: ControlApiError;
      healthy?: boolean;
      noCompliance?: boolean;
    } = {},
  ) {}
  probe = vi.fn(async () => ({ ok: this.opts.healthy ?? true, httpStatus: this.opts.healthy === false ? 503 : 200, body: {} }));
  login = vi.fn(async () => {
    if (this.opts.loginError) throw this.opts.loginError;
  });
  logout = vi.fn(async () => {
    this.loggedOut = true;
  });
  status = vi.fn(async () => this.opts.status ?? status());
  compliance = vi.fn(async () => (this.opts.noCompliance ? null : complianceOk));
  campaigns = vi.fn(async () => [campaign]);
  agentLog = vi.fn(async () => [goodLog]);
  pendingRecommendations = vi.fn(async () => this.opts.items ?? []);
  approve = vi.fn(async (id: string) => {
    this.approved.push(id);
    return { ok: true, httpStatus: 200, detail: 'applied' };
  });
  dismiss = vi.fn(async (id: string) => {
    this.dismissed.push(id);
    return { ok: true, httpStatus: 204, detail: '' };
  });
}

const asClient = (fake: FakeClient): ControlClient => fake as unknown as ControlClient;

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'operator-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const opts = (apply: boolean, extra: object = {}) => ({ apply, logDir: dir, railway: null, now: () => NOW, ...extra });
const scope = (id: string, cats: string[], hoursAgo: number) =>
  pending(id, { kind: 'adjust_campaign_scope', campaignId: campaign.id, categories: cats, locations: ['South Wales'], reason: 'r' }, hoursAgo);

describe('runOperator', () => {
  it('a dry run decides but changes nothing', async () => {
    const fake = new FakeClient({ items: [scope('a', ['Venues', 'Florists'], 30), scope('b', ['Venues', 'Catering'], 2)] });
    const log = await runOperator(asClient(fake), 'https://bot.example', opts(false));
    expect(fake.approve).not.toHaveBeenCalled();
    expect(fake.dismiss).not.toHaveBeenCalled();
    expect(log.recommendations.map(item => [item.id, item.decision])).toEqual([['a', 'dismiss'], ['b', 'escalate']]);
    expect(log.counts).toMatchObject({ pending: 2, approved: 0, dismissed: 0, escalated: 1 });
    expect(fake.loggedOut).toBe(true);
  });

  it('apply dismisses superseded items and leaves the owner decision pending', async () => {
    const fake = new FakeClient({ items: [scope('a', ['Venues', 'Florists'], 30), scope('b', ['Venues', 'Catering'], 2)] });
    const log = await runOperator(asClient(fake), 'https://bot.example', opts(true));
    expect(fake.dismissed).toEqual(['a']);
    expect(fake.approved).toEqual([]);
    expect(log.counts).toMatchObject({ dismissed: 1, approved: 0, escalated: 1 });
    expect(log.notifyOwner.needed).toBe(true);
  });

  it('approves allowlisted items (shadow, outward controls off) and applies them', async () => {
    const shadow = status({ mode: 'shadow', discoveryEnabled: false, refreshEnabled: false });
    const items = [
      pending('d1', { kind: 'set_discovery_enabled', value: true, reason: 'r' }),
      pending('r1', { kind: 'set_refresh_enabled', value: true, reason: 'r' }),
    ];
    const fake = new FakeClient({ status: shadow, items });
    const log = await runOperator(asClient(fake), 'https://bot.example', opts(true));
    expect(fake.approved.sort()).toEqual(['d1', 'r1']);
    expect(log.counts).toMatchObject({ approved: 2, escalated: 0 });
    expect(MAX_APPROVALS_PER_RUN).toBeGreaterThanOrEqual(2);
  });

  it('a failed approval (server says no longer valid) is escalated, not silently lost', async () => {
    const shadow = status({ mode: 'shadow', discoveryEnabled: false });
    const fake = new FakeClient({ status: shadow, items: [pending('d1', { kind: 'set_discovery_enabled', value: true, reason: 'r' })] });
    fake.approve.mockResolvedValueOnce({ ok: false, httpStatus: 409, detail: 'No longer valid' });
    const log = await runOperator(asClient(fake), 'https://bot.example', opts(true));
    expect(log.counts.approved).toBe(0);
    expect(log.ownerQueue).toHaveLength(1);
  });

  it('does not re-notify for an owner decision already reported, but reminds after a week', async () => {
    const items = [scope('b', ['Venues', 'Catering'], 2)];
    const first = await runOperator(asClient(new FakeClient({ items })), 'https://bot.example', opts(true));
    await writeRunLog(first, null, dir);
    expect(first.notifyOwner.needed).toBe(true);

    const nextDay = await runOperator(asClient(new FakeClient({ items })), 'https://bot.example', opts(true, { now: () => NOW + 86_400_000 }));
    expect(nextDay.notifyOwner.needed).toBe(false);
    expect(nextDay.ownerQueue[0]?.firstSeenAt).toBe(first.startedAt);

    await writeRunLog(nextDay, first, dir);
    const nextWeek = await runOperator(asClient(new FakeClient({ items })), 'https://bot.example', opts(true, { now: () => NOW + 8 * 86_400_000, staleAfterHours: 24 * 30 }));
    expect(nextWeek.notifyOwner.reasons[0]).toMatch(/REMINDER/);
  });

  it('turns an unhealthy bot into an alert that notifies the owner', async () => {
    const fake = new FakeClient({ status: status({}, { workerHealthy: false }) });
    const log = await runOperator(asClient(fake), 'https://bot.example', opts(true));
    expect(log.findings).toContainEqual(expect.objectContaining({ severity: 'alert', code: 'worker_unhealthy' }));
    expect(log.notifyOwner.needed).toBe(true);
  });

  it('still produces a log and an alert when login is rejected', async () => {
    const fake = new FakeClient({ loginError: new ControlApiError('login rejected', 401) });
    const log = await runOperator(asClient(fake), 'https://bot.example', opts(true));
    expect(fake.status).not.toHaveBeenCalled();
    expect(log.findings[0]).toMatchObject({ severity: 'alert', code: 'operator_cannot_login' });
    expect(log.notifyOwner.needed).toBe(true);
  });

  it('a run that could not read the bot shows no settings and is not used as the next baseline', async () => {
    const good = await runOperator(asClient(new FakeClient({ status: status({ publishingEnabled: false }) })), 'https://bot.example', opts(true));
    await writeRunLog(good, null, dir);
    const failed = await runOperator(asClient(new FakeClient({ loginError: new ControlApiError('login rejected', 401) })), 'https://bot.example', opts(true, { now: () => NOW + 3_600_000 }));
    expect(failed.settings).toBeNull();
    expect(renderMarkdown(failed, good)).toContain('could not be read');
    expect(renderMarkdown(failed, good)).not.toContain('Supervisor:');
    await writeRunLog(failed, good, dir);
    expect((await loadPreviousRun(dir))?.runId).toBe(good.runId);
  });

  it('warns when the pending list may have been truncated', async () => {
    const items = Array.from({ length: 200 }, (_, i) => pending(`s${i}`, { kind: 'adjust_daily_hard_limit', value: 100 + i, reason: 'r' }, i + 1));
    const log = await runOperator(asClient(new FakeClient({ items })), 'https://bot.example', opts(false));
    expect(log.findings.map(item => item.code)).toContain('recommendations_truncated');
  });

  it('records a Railway deployment failure as an alert', async () => {
    const railway = { checkedAt: new Date(NOW).toISOString(), services: [{ name: 'supplier-bot-worker', status: 'CRASHED' }] };
    const log = await runOperator(asClient(new FakeClient()), 'https://bot.example', opts(false, { railway }));
    expect(log.findings).toContainEqual(expect.objectContaining({ code: 'deploy_bad', severity: 'alert' }));
  });

  it('alerts when the control or worker deployment was removed, even if the bot cannot be read', async () => {
    const railway = {
      checkedAt: new Date(NOW).toISOString(),
      services: [
        { name: 'supplier-bot-control', status: 'REMOVED' },
        { name: 'supplier-bot-worker', status: 'REMOVED' },
      ],
    };
    const client = new FakeClient({ loginError: new ControlApiError('login failed with HTTP 404', 404), healthy: false });
    const log = await runOperator(asClient(client), 'https://bot.example', opts(true, { railway }));
    expect(log.notifyOwner.reasons).toEqual(
      expect.arrayContaining([
        'ALERT deploy_bad: Railway supplier-bot-control latest deployment is REMOVED',
        'ALERT deploy_bad: Railway supplier-bot-worker latest deployment is REMOVED',
      ]),
    );
  });

  it('still logs and alerts when the control host cannot be reached at all', async () => {
    const client = new FakeClient({ healthy: false });
    client.login = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const railway = { checkedAt: new Date(NOW).toISOString(), services: [{ name: 'supplier-bot-control', status: 'REMOVED' }] };
    const log = await runOperator(asClient(client), 'https://bot.example', opts(true, { railway }));
    expect(log.findings.map(finding => finding.code)).toEqual(expect.arrayContaining(['operator_cannot_login', 'deploy_bad']));
  });

  it('names the network error code, and keeps parse error text out of the log', async () => {
    const down = new FakeClient();
    down.login = vi.fn(async () => {
      throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
    });
    const unreachable = await runOperator(asClient(down), 'https://bot.example', opts(false));
    expect(unreachable.findings).toContainEqual(expect.objectContaining({ message: 'control request failed (TypeError ENOTFOUND)' }));

    const garbled = new FakeClient();
    garbled.status = vi.fn(async () => {
      throw new SyntaxError('Unexpected token in "private-body"');
    });
    const log = await runOperator(asClient(garbled), 'https://bot.example', opts(false));
    expect(log.findings.map(finding => finding.code)).toContain('operator_api_error');
    expect(JSON.stringify(log)).not.toContain('private-body');
  });

  it('does not alert on a removed deployment of a service that need not stay up', async () => {
    const railway = { checkedAt: new Date(NOW).toISOString(), services: [{ name: 'supplier-bot-quality-audit', status: 'REMOVED' }] };
    const log = await runOperator(asClient(new FakeClient()), 'https://bot.example', opts(false, { railway }));
    expect(log.findings.map(finding => finding.code)).not.toContain('deploy_bad');
  });

  it('reports a settings change since the previous run', async () => {
    const first = await runOperator(asClient(new FakeClient({ status: status({ publishingEnabled: false }) })), 'https://bot.example', opts(true));
    await writeRunLog(first, null, dir);
    const second = await runOperator(asClient(new FakeClient({ status: status({ publishingEnabled: true, updatedBy: 'control-admin' }) })), 'https://bot.example', opts(false, { now: () => NOW + 3_600_000 }));
    const change = second.findings.find(item => item.code === 'settings_changed');
    expect(change?.message).toContain('publishingEnabled: false -> true');
    expect(change?.message).toContain('control-admin');
  });
});

describe('runOperator: notification state', () => {
  it('does not tell the owner again when the supervisor re-proposes a different payload for the same topic', async () => {
    const day1 = await runOperator(asClient(new FakeClient({ items: [scope('b', ['Venues', 'Catering'], 2)] })), 'https://bot.example', opts(true));
    await writeRunLog(day1, null, dir);
    expect(day1.notifyOwner.needed).toBe(true);

    const variant = scope('c', ['Venues', 'Florists', 'Hire'], 1);
    const day2 = await runOperator(asClient(new FakeClient({ items: [variant] })), 'https://bot.example', opts(true, { now: () => NOW + 86_400_000 }));
    expect(day2.ownerQueue[0]?.fingerprint).not.toBe(day1.ownerQueue[0]?.fingerprint);
    expect(day2.notifyOwner.needed).toBe(false);
    expect(day2.ownerQueue[0]?.firstSeenAt).toBe(day1.startedAt);
  });

  it('a dry run is never used as the baseline, so the next real run still notifies', async () => {
    const items = [scope('b', ['Venues', 'Catering'], 2)];
    const dry = await runOperator(asClient(new FakeClient({ items })), 'https://bot.example', opts(false));
    await writeRunLog(dry, null, dir);
    expect(await loadPreviousRun(dir)).toBeNull();
    const real = await runOperator(asClient(new FakeClient({ items })), 'https://bot.example', opts(true, { now: () => NOW + 3_600_000 }));
    expect(real.notifyOwner.needed).toBe(true);
    expect(real.notifyOwner.reasons[0]).toMatch(/NEW decision/);
  });
});

describe('runOperator: standing supervisor failure', () => {
  const failing = Array.from({ length: 4 }, (): AgentLogEntry => ({ ...goodLog, kind: 'ai_skipped', skippedReason: 'call_failed' }));

  it('keeps the weekly clock across a run that could not read the bot', async () => {
    const run = async (fake: FakeClient, day: number) => {
      const log = await runOperator(asClient(fake), 'https://bot.example', opts(true, { now: () => NOW + day * 86_400_000 }));
      await writeRunLog(log, null, dir);
      return log;
    };
    const broken = () => {
      const fake = new FakeClient();
      fake.agentLog.mockResolvedValue(failing);
      return fake;
    };

    const first = await run(broken(), 0);
    await run(new FakeClient({ loginError: new ControlApiError('login rejected', 401) }), 1);
    const after = await run(broken(), 2);

    expect(after.notifyOwner.needed).toBe(false);
    expect(after.supervisorFailureNotifiedAt).toBe(first.startedAt);
  });

  async function days(count: number, make: (day: number) => FakeClient): Promise<string[][]> {
    const reasons: string[][] = [];
    let previous: Awaited<ReturnType<typeof runOperator>> | null = null;
    for (let day = 0; day < count; day += 1) {
      const options = opts(true, { now: () => NOW + day * 86_400_000, staleAfterHours: 24 * 60 });
      const log = await runOperator(asClient(make(day)), 'https://bot.example', options);
      await writeRunLog(log, previous, dir);
      previous = log;
      reasons.push(log.notifyOwner.reasons.map(reason => reason.split(':')[0] ?? ''));
    }
    return reasons;
  }

  const client = (config: ConstructorParameters<typeof FakeClient>[0] = {}, agentLog = failing): FakeClient => {
    const fake = new FakeClient(config);
    fake.agentLog.mockResolvedValue(agentLog);
    return fake;
  };

  it('tells the owner when first seen, then only weekly', async () => {
    const reasons = await days(9, () => client());
    expect(reasons.map(item => item.length)).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 1]);
  });

  it('does not silence the reminder for waiting decisions', async () => {
    const items = [scope('b', ['Venues', 'Catering'], 2)];
    const reasons = await days(9, () => client({ items }));
    expect(reasons[8]).toEqual(['REMINDER', 'ALERT supervisor_failing']);
  });

  it('does not push back a decision reminder when it starts part-way through the week', async () => {
    const items = [scope('b', ['Venues', 'Catering'], 2)];
    const reasons = await days(9, day => client({ items }, day >= 6 ? failing : [goodLog]));
    expect(reasons[6]).toEqual(['ALERT supervisor_failing']);
    expect(reasons[8]).toEqual(['REMINDER', 'ALERT supervisor_failing']);
  });

  it('is included alongside another alert', async () => {
    const reasons = await days(2, () => client({ status: status({}, { workerHealthy: false }) }));
    expect(reasons[1]).toEqual(['ALERT worker_unhealthy', 'ALERT supervisor_failing']);
  });

  it('tells the owner again at once if it recovers and then fails again', async () => {
    const reasons = await days(3, day => client({}, day === 1 ? [goodLog] : failing));
    expect(reasons.map(item => item.length)).toEqual([1, 0, 1]);
  });
});

describe('runOperator: refused discovery', () => {
  const refused = (status = 402) => `2026-10-10T08:43:05Z supplier-bot-worker Supplier Bot job failed (queue discovery): Brave Search failed with HTTP ${status}`;
  const observation = (samples?: string[]) => ({
    checkedAt: new Date(NOW).toISOString(),
    services: [{ name: 'supplier-bot-control', status: 'SUCCESS' }, { name: 'supplier-bot-worker', status: 'SUCCESS' }],
    ...(samples ? { recentErrors: { count: samples.length, windowHours: 24, samples } } : {}),
  });

  const withResults = (braveResultsSeenToday: number) => () =>
    new FakeClient({ status: status({}, { metrics: { braveSearchesToday: 4, braveResultsSeenToday } }) });

  // One applied run per day; `undefined` is a run with no error lines supplied.
  async function days(samples: Array<string[] | undefined>, fake = withResults(40)): Promise<string[][]> {
    const reasons: string[][] = [];
    for (const [day, lines] of samples.entries()) {
      const options = opts(true, { railway: observation(lines), now: () => NOW + day * 86_400_000 });
      const log = await runOperator(asClient(fake()), 'https://bot.example', options);
      await writeRunLog(log, null, dir);
      reasons.push(log.notifyOwner.reasons.map(reason => reason.split(':')[0] ?? ''));
    }
    return reasons;
  }

  it.each([401, 402, 403])('alerts on HTTP %i', async status => {
    expect(await days([[refused(status)]])).toEqual([['ALERT discovery_failing']]);
  });

  it.each([429, 500])('only warns on a passing HTTP %i', async status => {
    expect(await days([[refused(status)]])).toEqual([[]]);
  });

  it('tells the owner when first seen, then only weekly', async () => {
    const reasons = await days(Array.from({ length: 9 }, () => [refused()]));
    expect(reasons.map(item => item.length)).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 1]);
  });

  it('keeps the clock when a run has no error lines, and restarts it after recovery', async () => {
    const reasons = await days([[refused()], undefined, [refused()], [], [refused()]]);
    expect(reasons.map(item => item.length)).toEqual([1, 0, 0, 0, 1]);
  });

  it('alerts on a missing key', async () => {
    expect(await days([['discovery: BRAVE_API_KEY is not configured']])).toEqual([['ALERT discovery_failing']]);
  });

  it('does not treat a sample without the Brave line as recovery', async () => {
    const reasons = await days([[refused()], ['crawl: page timed out'], [refused()]]);
    expect(reasons.map(item => item.length)).toEqual([1, 0, 0]);
  });

  it('keeps the clock through an empty window when Brave has returned nothing today', async () => {
    const reasons = await days([[refused()], [], [refused()]], withResults(0));
    expect(reasons.map(item => item.length)).toEqual([1, 0, 0]);
  });

  it('still alerts when the control API cannot be read', async () => {
    const reasons = await days([[refused()]], () => new FakeClient({ loginError: new ControlApiError('login rejected', 401) }));
    expect(reasons).toEqual([['ALERT operator_cannot_login', 'ALERT discovery_failing']]);
  });

  it('does not push back a decision reminder when it starts part-way through the week', async () => {
    const items = [scope('b', ['Venues', 'Catering'], 2)];
    const reasons: string[][] = [];
    let previous: Awaited<ReturnType<typeof runOperator>> | null = null;
    for (let day = 0; day < 9; day += 1) {
      const options = opts(true, { railway: observation(day >= 6 ? [refused()] : []), now: () => NOW + day * 86_400_000, staleAfterHours: 24 * 60 });
      const log = await runOperator(asClient(new FakeClient({ items })), 'https://bot.example', options);
      await writeRunLog(log, previous, dir);
      previous = log;
      reasons.push(log.notifyOwner.reasons.map(reason => reason.split(':')[0] ?? ''));
    }
    expect(reasons[6]).toEqual(['ALERT discovery_failing']);
    expect(reasons[8]).toEqual(['REMINDER', 'ALERT discovery_failing']);
  });

  it('shares a notification with the failing supervisor without resetting either weekly', async () => {
    const broken = () => {
      const fake = new FakeClient();
      fake.agentLog.mockResolvedValue(Array.from({ length: 4 }, (): AgentLogEntry => ({ ...goodLog, kind: 'ai_skipped', skippedReason: 'call_failed' })));
      return fake;
    };
    const reasons = await days(Array.from({ length: 9 }, () => [refused()]), broken);
    expect(reasons[0]).toEqual(['ALERT supervisor_failing', 'ALERT discovery_failing']);
    expect(reasons.map(item => item.length)).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 2]);
  });
});

describe('runOperator: failures', () => {
  it('an API error after login produces an alert log and still logs out', async () => {
    const fake = new FakeClient();
    fake.status.mockRejectedValueOnce(new ControlApiError('GET /api/status failed with HTTP 500', 500));
    const log = await runOperator(asClient(fake), 'https://bot.example', opts(true));
    expect(log.findings[0]).toMatchObject({ severity: 'alert', code: 'operator_api_error' });
    expect(log.notifyOwner.needed).toBe(true);
    expect(fake.dismiss).not.toHaveBeenCalled();
    expect(fake.loggedOut).toBe(true);
  });

  it('one request failing mid-run does not lose the others or the log', async () => {
    const items = [scope('a', ['Venues', 'Florists'], 30), scope('z', ['Venues', 'Hire'], 20), scope('b', ['Venues', 'Catering'], 2)];
    const fake = new FakeClient({ items });
    fake.dismiss.mockRejectedValueOnce(new Error('socket hang up'));
    const log = await runOperator(asClient(fake), 'https://bot.example', opts(true));
    expect(fake.dismiss).toHaveBeenCalledTimes(2);
    expect(log.recommendations.find(item => item.id === 'a')?.outcome).toMatchObject({ applied: false });
    expect(log.recommendations.find(item => item.id === 'a')?.outcome.detail).toContain('socket hang up');
    expect(log.recommendations.find(item => item.id === 'z')?.outcome.applied).toBe(true);
    expect(log.counts.dismissed).toBe(1);
  });

  it('warns when compliance is unreadable, and when Railway data is incomplete', async () => {
    const railway = { checkedAt: new Date(NOW).toISOString(), services: [{ name: 'supplier-bot-control', status: 'SUCCESS' }] };
    const log = await runOperator(asClient(new FakeClient({ noCompliance: true })), 'https://bot.example', opts(false, { railway }));
    const codes = log.findings.map(item => item.code);
    expect(codes).toEqual(expect.arrayContaining(['compliance_unavailable', 'railway_incomplete']));
  });

  it('scrubs credentials from Railway log samples before they reach the stored log', async () => {
    const railway = {
      checkedAt: new Date(NOW).toISOString(),
      services: [{ name: 'supplier-bot-control', status: 'SUCCESS' }, { name: 'supplier-bot-worker', status: 'SUCCESS' }],
      recentErrors: { count: 1, windowHours: 24, samples: ['connect failed mongodb://admin:hunter2@db.internal:27017/x token=abc123secret'] },
    };
    const log = await runOperator(asClient(new FakeClient()), 'https://bot.example', opts(false, { railway }));
    const stored = JSON.stringify(log);
    expect(stored).not.toContain('hunter2');
    expect(stored).not.toContain('abc123secret');
  });
});

describe('redactLogLine', () => {
  it.each([
    ['postgres://user:pa55@host/db', 'pa55'],
    ['Authorization: Bearer abcdef0123456789', 'abcdef0123456789'],
    ['x-csrf-token: Zm9vYmFyYmF6cXV4', 'Zm9vYmFyYmF6cXV4'],
    ['key sk-abcdefghijklmnopqrstuvwxyz012345', 'sk-abcdefghijklmnopqrstuvwxyz012345'],
    ['sid 0123456789abcdef0123456789abcdef01234567', '0123456789abcdef0123456789abcdef01234567'],
  ])('removes the secret from %s', (line, secret) => {
    const out = redactLogLine(line);
    expect(out).not.toContain(secret);
    expect(out).toContain('[redacted]');
  });

  it('keeps ordinary lines readable and caps length', () => {
    expect(redactLogLine('queue crawl stalled for job 42')).toBe('queue crawl stalled for job 42');
    expect(redactLogLine('x '.repeat(400)).length).toBeLessThanOrEqual(250);
  });
});

describe('run log files', () => {
  it('writes a JSON and a Markdown file per run and reloads the newest as previous', async () => {
    const log = await runOperator(asClient(new FakeClient({ items: [scope('b', ['Venues', 'Catering'], 2)] })), 'https://bot.example', opts(true));
    const { jsonPath, mdPath } = await writeRunLog(log, null, dir);
    expect((await readdir(dir)).sort()).toEqual([`${log.runId}.json`, `${log.runId}.md`]);
    expect(await readFile(mdPath, 'utf8')).toContain('Waiting on the owner');
    expect(JSON.parse(await readFile(jsonPath, 'utf8')).schemaVersion).toBe(1);
    expect((await loadPreviousRun(dir))?.runId).toBe(log.runId);
    expect(renderMarkdown({ ...log, applied: false }, null)).toContain('dry run');
  });

  it('never contains the admin key or session material', async () => {
    const log = await runOperator(asClient(new FakeClient()), 'https://bot.example', opts(false));
    const text = JSON.stringify(log);
    expect(text).not.toMatch(/csrf|cookie|CONTROL_ADMIN_KEY/i);
  });

  it('returns null when there is no previous run', async () => {
    expect(await loadPreviousRun(join(dir, 'missing'))).toBeNull();
  });
});

describe('assess', () => {
  const base = (): AssessInput => ({
    now: NOW,
    status: status(),
    compliance: complianceOk,
    agentLog: [goodLog],
    health: { ok: true, httpStatus: 200 },
    ready: { ok: true, httpStatus: 200 },
    railway: {
      checkedAt: 'x',
      services: [
        { name: 'supplier-bot-control', status: 'SUCCESS' },
        { name: 'supplier-bot-worker', status: 'SUCCESS' },
      ],
    },
    previousSettings: null,
  });

  it('is quiet when everything is healthy', () => {
    expect(assess(base())).toEqual([]);
  });

  it('flags a silent or skipping supervisor, high spend and queue backlog', () => {
    const input = base();
    input.agentLog = [{ ...goodLog, createdAt: new Date(NOW - 20 * 3_600_000).toISOString(), kind: 'ai_skipped', skippedReason: 'circuit_open' }];
    input.status = status({}, { metrics: { aiEstimatedCostGbpToday: 4.5 }, queues: { crawl: { waiting: 500, active: 0, delayed: 0, completed: 0, failed: 0 } } });
    const codes = assess(input).map(item => item.code);
    expect(codes).toEqual(expect.arrayContaining(['supervisor_silent', 'supervisor_skipped', 'ai_spend_high', 'queue_backlog']));
  });

  const skipped = (skippedReason: string): AgentLogEntry => ({ ...goodLog, kind: 'ai_skipped', skippedReason });

  it('raises an alert once four AI cycles in a row have failed, ignoring self-heal entries', () => {
    const input = base();
    const selfHeal: AgentLogEntry = { ...goodLog, kind: 'self_heal_only' };
    input.agentLog = [skipped('call_failed'), selfHeal, skipped('circuit_open'), skipped('call_failed'), skipped('call_failed')];
    expect(assess(input)).toContainEqual(expect.objectContaining({ code: 'supervisor_failing', severity: 'alert' }));
  });

  it.each([
    ['only three failures', [skipped('call_failed'), skipped('call_failed'), skipped('call_failed'), goodLog, skipped('call_failed')]],
    ['a success is newest', [goodLog, ...Array.from({ length: 4 }, () => skipped('call_failed'))]],
    ['the budget is merely used up', Array.from({ length: 6 }, () => skipped('budget_exhausted'))],
  ])('does not call the supervisor failing when %s', (_name, agentLog) => {
    const input = base();
    input.agentLog = agentLog;
    expect(assess(input).map(item => item.code)).not.toContain('supervisor_failing');
  });

  it('keeps counting failures across a budget skip, and counts a missing key', () => {
    const input = base();
    input.agentLog = [skipped('call_failed'), skipped('budget_exhausted'), ...Array.from({ length: 3 }, () => skipped('openai_not_configured'))];
    expect(assess(input).map(item => item.code)).toContain('supervisor_failing');
  });

  it('flags control being down and emergency stop as alerts', () => {
    const input = base();
    input.health = { ok: false, httpStatus: 502 };
    input.status = status({ runState: 'emergency_stopped' });
    const alerts = assess(input).filter(item => item.severity === 'alert').map(item => item.code);
    expect(alerts).toEqual(expect.arrayContaining(['control_unhealthy', 'emergency_stopped']));
  });
});
