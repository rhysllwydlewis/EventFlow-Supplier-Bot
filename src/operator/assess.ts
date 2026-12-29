import { z } from 'zod';
import type { AgentLogEntry } from '../domain/agent-log.js';
import type { BotSettings } from '../domain/settings.js';
import type { ComplianceOverview, StatusSnapshot } from './client.js';

export type FindingSeverity = 'alert' | 'warn' | 'info';

export interface Finding {
  severity: FindingSeverity;
  code: string;
  message: string;
}

// What the routine's Railway pass (an outside-in check the bot cannot do on
// itself) hands to the script. The script owns validation and alerting so the
// rules live in code and in the log, not in a prompt.
export const railwayObservationSchema = z.object({
  checkedAt: z.string(),
  services: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        status: z.string().min(1).max(40),
        commit: z.string().max(80).optional(),
        deployedAt: z.string().max(40).optional(),
      }),
    )
    .max(20),
  recentErrors: z
    .object({
      count: z.number().int().min(0),
      windowHours: z.number().min(0),
      samples: z.array(z.string().max(300)).max(5),
    })
    .optional(),
  notes: z.array(z.string().max(300)).max(10).optional(),
});
export type RailwayObservation = z.infer<typeof railwayObservationSchema>;

// Railway log lines are written to a committed run log, so scrub anything that
// looks like a credential before it is stored. Defence in depth: the routine is
// also told to redact.
const SECRET_PATTERNS: RegExp[] = [
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/gi, // scheme://user:pass@
  /\b(bearer|basic)\s+[a-z0-9._~+/=-]{8,}/gi,
  /\b(authorization|cookie|set-cookie|x-csrf-token|api[_-]?key|secret|token|password|passwd|pwd|key)\b\s*[:=]\s*\S+/gi,
  /\b(sk|pk|rk|ghp|gho|xox[abp])[-_][a-z0-9_-]{16,}/gi,
  /\b[a-f0-9]{40,}\b/gi,
  /\b[A-Za-z0-9_-]{32,}\b/g,
];

export function redactLogLine(line: string, max = 250): string {
  let out = line.replace(/[\r\n\t]+/g, ' ');
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, '[redacted]');
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

export function sanitiseRailway(observation: RailwayObservation): RailwayObservation {
  return {
    ...observation,
    ...(observation.recentErrors
      ? { recentErrors: { ...observation.recentErrors, samples: observation.recentErrors.samples.map(line => redactLogLine(line)) } }
      : {}),
    ...(observation.notes ? { notes: observation.notes.map(line => redactLogLine(line, 300)) } : {}),
  };
}

const EXPECTED_RAILWAY_SERVICES = ['supplier-bot-control', 'supplier-bot-worker'];

// The supervisor runs every 6h (src/worker/index.ts SUPERVISOR_CYCLE_INTERVAL_MS).
const SUPERVISOR_EXPECTED_EVERY_HOURS = 6;
const SUPERVISOR_MAX_SILENCE_HOURS = SUPERVISOR_EXPECTED_EVERY_HOURS * 2 + 1;
// Four 6-hourly cycles is about a day, long enough to ride out a provider blip.
// Must stay well within the number of log entries run.ts fetches.
const SUPERVISOR_FAILING_STREAK = 4;
export const SUPERVISOR_FAILING_CODE = 'supervisor_failing';
export const DISCOVERY_FAILING_CODE = 'discovery_failing';
// No Brave key, or Brave refusing the key or the account (401/402/403): only the
// owner can fix these. Timeouts, 429s and 5xx pass on their own.
const SEARCH_REFUSED_PATTERN = /Brave Search failed with HTTP 40[123]\b|Brave Search is not configured|BRAVE_API_KEY is not configured/;
const QUEUE_BACKLOG_WARN = 100;
const SPEND_WARN_FRACTION = 0.8;
const BAD_DEPLOY_STATES = new Set(['FAILED', 'CRASHED']);

export interface AssessInput {
  now: number;
  status: StatusSnapshot;
  compliance: ComplianceOverview | null;
  agentLog: AgentLogEntry[];
  health: { ok: boolean; httpStatus: number };
  ready: { ok: boolean; httpStatus: number };
  railway: RailwayObservation | null;
  previousSettings: BotSettings | null;
}

const WATCHED_SETTINGS: Array<keyof BotSettings> = [
  'mode',
  'runState',
  'discoveryEnabled',
  'publishingEnabled',
  'refreshEnabled',
  'claimNoticesEnabled',
  'marketingEnabled',
  'seoIndexingEnabled',
  'dailyTarget',
  'dailyHardLimit',
  'maxCrawlsPerDay',
  'minimumPublicationQuality',
  'softAiSpendGbpPerDay',
  'hardAiSpendGbpPerDay',
  'activeCampaignId',
];

export function settingsChanges(previous: BotSettings, current: BotSettings): string[] {
  return WATCHED_SETTINGS.filter(key => previous[key] !== current[key]).map(
    key => `${key}: ${String(previous[key])} -> ${String(current[key])}`,
  );
}

// Skips meaning the AI could not be used. `circuit_open` only follows failed calls.
const SUPERVISOR_FAILURE_REASONS = new Set(['call_failed', 'circuit_open', 'openai_not_configured']);

// Newest-first run of failed AI cycles. Self-heal-only and budget-exhausted
// entries never reach the provider, so they neither extend nor end the streak.
function supervisorFailureStreak(agentLog: AgentLogEntry[]): number {
  let streak = 0;
  for (const entry of agentLog) {
    if (entry.kind === 'self_heal_only' || entry.skippedReason === 'budget_exhausted') continue;
    if (entry.kind !== 'ai_skipped' || !SUPERVISOR_FAILURE_REASONS.has(entry.skippedReason ?? '')) break;
    streak += 1;
  }
  return streak;
}

export function discoveryFindings(railway: RailwayObservation | null): Finding[] {
  const refusal = railway?.recentErrors?.samples.map(line => SEARCH_REFUSED_PATTERN.exec(line)?.[0]).find(Boolean);
  if (!refusal) return [];
  return [{ severity: 'alert', code: DISCOVERY_FAILING_CODE, message: `supplier discovery is failing (${refusal}); check the Brave account and BRAVE_API_KEY` }];
}

// REMOVED counts only for the always-on services: it means nothing is running.
export function deploymentFindings(railway: RailwayObservation | null): Finding[] {
  return (railway?.services ?? [])
    .filter(service => {
      const state = service.status.toUpperCase();
      return BAD_DEPLOY_STATES.has(state) || (state === 'REMOVED' && EXPECTED_RAILWAY_SERVICES.includes(service.name));
    })
    .map(service => ({ severity: 'alert', code: 'deploy_bad', message: `Railway ${service.name} latest deployment is ${service.status}` }));
}

export function assess(input: AssessInput): Finding[] {
  const { status, compliance, agentLog, health, ready, railway, previousSettings, now } = input;
  const findings: Finding[] = [];
  const add = (severity: FindingSeverity, code: string, message: string): void => {
    findings.push({ severity, code, message });
  };

  if (!health.ok) add('alert', 'control_unhealthy', `control /health returned HTTP ${health.httpStatus}`);
  if (!ready.ok) add('alert', 'control_not_ready', `control /ready returned HTTP ${ready.httpStatus} (Mongo or Redis unreachable)`);

  if (!status.workerHealthy) add('alert', 'worker_unhealthy', 'no fresh, ready worker heartbeat');
  if (status.operatorIdle.alert) {
    add('alert', 'bot_idle', `bot idle alert (cause: ${status.operatorIdle.cause ?? 'unknown'}, blocked: ${status.operatorIdle.blockedReason ?? 'none'})`);
  }
  const { runState } = status.settings;
  if (runState === 'emergency_stopped') add('alert', 'emergency_stopped', 'bot is emergency-stopped');
  else if (runState === 'paused' || runState === 'stopped') add('warn', 'not_running', `bot runState is ${runState}`);

  for (const [name, counts] of Object.entries(status.queues)) {
    if (counts.waiting > QUEUE_BACKLOG_WARN) add('warn', 'queue_backlog', `${name} queue has ${counts.waiting} waiting`);
  }

  const latest = agentLog[0];
  if (!latest) {
    add('warn', 'supervisor_no_log', 'the in-app supervisor has no log entries (disabled or never ran)');
  } else {
    const ageHours = (now - Date.parse(latest.createdAt)) / 3_600_000;
    if (ageHours > SUPERVISOR_MAX_SILENCE_HOURS) {
      add('warn', 'supervisor_silent', `last supervisor cycle was ${ageHours.toFixed(1)}h ago (expected every ${SUPERVISOR_EXPECTED_EVERY_HOURS}h)`);
    }
    if (latest.kind === 'ai_skipped') {
      add('warn', 'supervisor_skipped', `last supervisor cycle was skipped: ${latest.skippedReason ?? 'unknown'}`);
    }
  }

  const failures = supervisorFailureStreak(agentLog);
  if (failures >= SUPERVISOR_FAILING_STREAK) {
    add('alert', SUPERVISOR_FAILING_CODE, `the AI supervisor has failed its last ${failures} or more cycles; check the worker logs and OPENAI_API_KEY`);
  }

  const spend = status.metrics.aiEstimatedCostGbpToday ?? 0;
  if (status.settings.softAiSpendGbpPerDay > 0 && spend >= status.settings.softAiSpendGbpPerDay * SPEND_WARN_FRACTION) {
    add('warn', 'ai_spend_high', `AI spend today £${spend.toFixed(2)} is over ${SPEND_WARN_FRACTION * 100}% of the £${status.settings.softAiSpendGbpPerDay} soft cap`);
  }

  if (!compliance) add('warn', 'compliance_unavailable', 'could not read /api/compliance-overview');
  if (compliance && compliance.totalProfiles > compliance.assessed) {
    add('warn', 'compliance_backlog', `${compliance.totalProfiles - compliance.assessed} profiles not yet compliance-assessed`);
  }

  if (previousSettings) {
    const changes = settingsChanges(previousSettings, status.settings);
    if (changes.length) {
      add('info', 'settings_changed', `settings changed since the last run (by ${status.settings.updatedBy}): ${changes.join('; ')}`);
    }
  }

  if (railway) {
    findings.push(...deploymentFindings(railway));
    for (const expected of EXPECTED_RAILWAY_SERVICES) {
      if (!railway.services.some(service => service.name === expected)) {
        add('warn', 'railway_incomplete', `Railway observation has no entry for ${expected}`);
      }
    }
    if (railway.recentErrors && railway.recentErrors.count > 0) {
      add('warn', 'railway_errors', `${railway.recentErrors.count} error log lines in the last ${railway.recentErrors.windowHours}h`);
    }
    findings.push(...discoveryFindings(railway));
  } else {
    add('info', 'railway_not_checked', 'no Railway observation supplied for this run');
  }

  return findings;
}
