# EventFlow-Supplier-Bot Dev-Ops Assistant — handoff

Running handoff file for the automated dev-ops routine on this repo: mandate,
merge policy, backlog, a "discovered along the way" list, and a dated session
log. Trust this file over your own assumptions — correct any entry you find
wrong rather than leaving it for a cold session to chase it.

## Important: this repo is not idle — you are not alone here

Unlike the other repos this owner automates, **this one has active manual
Claude Code sessions working on it too** (a different account, used for
hands-on work). 62 PRs have merged here, the most recent the day this routine
was set up. This is a live, actively-developed system, not an abandoned one
you're filling a gap in.

Before picking any work:
- Check `git log --oneline -20` and open PRs for activity in roughly the last
  24 hours. If an area looks like it's mid-iteration (recent commits, an open
  PR touching it, a very fresh branch), leave it alone this cycle — don't
  duplicate or collide with live manual work.
- Check for any other `claude/*` or working branches beyond your own and
  treat them the same way: read, don't touch, unless clearly stale/abandoned.
- When genuinely unsure whether something is active, prefer a different,
  clearly-idle area over guessing.

## Mandate

Also unlike the other repos, **treat the top-level `docs/` planning files
(`NEXT_SLICE.md`, `IMPLEMENTATION_PROGRESS.md`) as possibly stale** — they
read like early Phase 0/1 status, but `docs/PHASE3_*.md` files exist and
recent PR history (crawl remediation, compliance scoring, media audits) shows
real Phase 3 work already happened. Ground what "current state" actually
means in `git log`, open/closed PRs, and the actual code — not in a planning
doc that may not have been updated.

Within that, general dev-ops scope: bugs, broken flows, missing tests, poor
error handling, code quality — the same kind of sweep as this owner's other
repos. Respect the project's existing safety posture: it operates in Shadow
mode with hard daily caps and explicit `docs/AUTONOMY.md` / `docs/SHADOW_MODE.md`
/ `docs/CRAWLER_POLICY.md` constraints — read these before touching discovery,
crawling, extraction, or publication code, and never loosen a safety/compliance
check to make something pass.

## Merge policy — read this every run

Full autonomous merge authority, same discipline as this owner's other repos:

1. Implement the change.
2. Run the test suite. If red, diagnose and fix the real cause, repeat until
   green.
3. Once green, stop and independently re-review the whole diff as if it were
   a stranger's PR handed to you cold — bugs, edge cases, security issues,
   anything the implementation pass would be biased to miss.
4. Fix everything that review turns up and push the update.
5. Re-run tests — green again after the review fixes, not just after step 2.
6. Merge the pull request yourself.

Leave a PR open instead of merging only when: tests cannot honestly be made
green after real effort; the work needs something you cannot do yourself
(money, credentials, external legal sign-off); or the change touches
discovery/crawling/publication safety limits (daily caps, Shadow-mode gates,
compliance/quality thresholds) — those get a human's eyes first given the
whole point of Shadow-first design is caution before real supplier contact.

## Backlog

- [x] General sweep: verify actual current phase/state against real code and
      recent PRs (not the possibly-stale planning docs), then find genuine
      bugs, gaps, or quality issues — verify each is real before fixing.
      Done 2026-09-17: fixed the dead provider_usage ledger (PR #70, see
      session log). Re-open this as a recurring item each cycle nothing
      more specific is pending — there's always another sweep to do.
- [x] Port the `ai-budget.test.ts` fake-Mongo test pattern to the other five
      safety-ceiling/usage services (see "Discovered along the way" below).
      Done 2026-09-18: PR #73, see session log. Held for human review (it
      touched safety-ceiling code); **merged by a human 2026-10-05**.

## Discovered along the way

- `src/extraction/image-extractor.ts:133` — `if (!same && input.kind !== 'open_graph') return null;`
  rejects every image candidate not on the same eTLD+1 as the crawled page
  unless it came from an `og:image`/`twitter:image` meta tag. A supplier
  serving real photos from a separate CDN host (Wix/Squarespace media
  domain, Cloudinary, a WP CDN subdomain) would have every `<img>`/
  background-image candidate silently dropped, leaving only whatever a
  single OG tag provides — could feed the already-tracked `missing_media`
  compliance failures. Medium-low confidence: could be deliberate
  conservatism (avoid mis-attributing a third-party image) rather than a
  bug, and there's no confirmed production incident behind it the way the
  `dummy.png`/gallery fixes nearby have. Flagging for a maintainer's
  judgment call, not fixed this cycle.
- Minor, not worth its own PR: `src/crawler/safe-fetch.ts` around line
  145-147 derives `contentType` via `.split(';')[0]`, so it can never
  contain a `;` — the subsequent
  `contentType.startsWith(\`${type};\`)` branch is therefore dead code
  (unreachable). Not an active bug (the equality check on the same line
  already covers every case it was presumably meant to catch), just a
  correctness smell worth folding into whatever PR next legitimately
  touches that function. Still present as of 2026-09-23.
- ~~`src/services/package-photo-matcher.ts`'s `matchPackagePhotos` never
  checked that the target package's `image` was null before overwriting
  it~~ — **Fixed 2026-09-28, PR #79** (merged), see session log. The
  underlying id-threading gap (matching is still by title only,
  `PackagePhotoMatchTarget.id` is still unused) is NOT fixed — this was a
  narrow guard, not the fuller fix. Left as a residual, lower-priority
  item: a future gap type that legitimately wants to *replace* an existing
  package photo would be silently blocked by this guard too. Not urgent —
  `packagesMissingPhotos` today only ever means "no photo at all".

- `discovery-campaign` jobs that hit HTTP 402 are retried 3 times and only show
  as job failures in worker logs (seen 2026-12-22). A clear operator-facing
  "search quota exhausted" signal would have surfaced this sooner; check what
  the Control Centre already shows before building anything.
  **Operator alert added 2026-12-25 (PR #186).** The Control Centre classifies
  `brave_http_402`, but its public progress file hides it while Phase 3 is
  `not_started`, so the operator reads the Railway error samples instead.

- ~~`eventflow_public_profile_path_missing` was always rescheduled 30s out~~
  **Fixed 2026-12-27, PR #190** (merged).

- 2026-12-27: the 08:08 operator run recorded `recentErrors.count: 0`, but the
  worker logged `Brave Search failed with HTTP 402` at 02:40-02:43 and
  08:40-08:43 the same day. Likely the Operator routine filtered on Railway's
  `level` instead of `@level` (not confirmed; `docs/OPERATOR.md` warns about
  this). The empty result also cleared `discoveryFailureNotifiedAt`, which reads
  as a recovery. A code guard (e.g. do not treat zero errors with zero Brave
  results as recovery) is a candidate for a day the operator area is idle.
  **Guard added 2026-12-29, PR #196** (merged). Results earlier in the same UTC
  day still count, so it does not cover every wrong-filter case.

- 2027-01-01: under shuffled test order on `b2d98040`, `eventflow-quality-audit`
  "reports failed and logs on a network error" failed 2 of 25 runs in one batch
  (seen by the PR #205 reviewer). Not seen after the vitest 4 upgrade; cause not
  found. Normal ordered runs pass.

- 2027-01-02: `src/utils/url.ts` `canonicalDomain` keeps a trailing dot, so
  `example.com.` would likely miss a suppression stored for `example.com` (read
  from the code, not reproduced). Crawl-suppression behaviour, so hold any change
  for human review.

## Session log

### 2026-12-10 — quiet cycle

No code work. Used the pre-provisioned clone; develop branch is
`claude/confident-ritchie-1swbaa` (session-mandated), already level with
`origin/main` (ecaea3d1). No open PRs; main's only changes since 2026-12-04 are
the other routine's `docs/unclaimed-quality-progress.md` log merges, so no live
manual work to collide with. Other `claude/*` branches left alone.

- `npm audit`: 6 vulns (1 low, 1 moderate, 4 critical), up from 4 on
  2026-12-03; `npm audit --omit=dev` still reports no prod vulns. Fix still
  needs the vitest major bump (`--force`), deliberately not taken.
- `npm outdated`: 17 packages behind (16 on 2026-12-03); none bumped.
- `npm run check` (after `npm ci`): Test Files 67 passed (67), Tests 574 passed
  (574), `tsc` build clean.
- Probe: `verify` check-run on main ecaea3d1: completed / success.
- Newly examined: audit drift 4 -> 6 and outdated 16 -> 17 since last entry.

### 2026-12-03 — quiet cycle

No code work. Used the pre-provisioned clone; restarted the branch from
`origin/main` (9bffbbc4). No open PRs; main's only commits since the last entry
are the other routine's docs-only unclaimed-quality handoffs (#146-#148), so no
live manual work to collide with. Other `claude/*` branches left alone.

- `npm audit`: 4 vulns (1 moderate, 3 critical), all dev-only
  (`npm audit --omit=dev`: 0). Up from 3 on 2026-11-30 (one new critical);
  fixable only via the vitest major bump, still deliberately not taken.
- `npm outdated`: 16 packages behind (majors as on 2026-11-30); none bumped.
- `npm run check`: Test Files 67 passed (67), Tests 574 passed (574), `tsc`
  build clean.
- Probe: latest `verify` check-run on main 9bffbbc4: completed / success.
- Newly examined: audit count drift (3 -> 4) and the full branch list
  (30+ stale `claude/*` branches, none touched).

### 2026-11-30

Cycle with one small change. Used the pre-provisioned clone; restarted the
branch from `origin/main` (d59692f4; #139 had merged). No open PRs; the only
recent commits on main are the other routine's unclaimed-quality handoff merges
(#142-#144), so no live manual work to collide with. Left every other branch
alone. Latest `verify` check-run on main: success.

- `npm audit`: 11 vulns (8 moderate, 1 high, 2 critical), all dev-only
  (`npm audit --omit=dev`: 0). `npm audit fix --package-lock-only` (lockfile
  only, no package.json change) cut it to 3 (1 moderate, 2 critical): the
  remaining critical pair is `tinypool` via `vitest`, fixable only by a
  vitest 3 -> 5 major bump (`--force`), deliberately not taken.
- `npm outdated`: 16 packages behind, mostly majors (eslint 10, typescript 7,
  vitest 5, mongodb 7, ioredis 6, pino 10); minors available for bullmq,
  express 5.3.0, mongodb 6.22, tsx, typescript-eslint. Not bumped.
- `npm run check` before and after the lockfile change: Test Files 67 passed,
  Tests 574 passed, `tsc` build clean.
- Independent review: lockfile diff re-read cold; only registry.npmjs.org
  resolved URLs, one new transitive package (`@isaacs/nonrecursive-glob-match`),
  version bumps of vite/typescript-eslint/minimatch only. No code touched.

### 2026-11-21

Quiet cycle. Used the pre-provisioned clone; restarted the branch from
`origin/main` (#132 had merged). No open PRs; the only recent commits on main
are the other routine's unclaimed-quality handoff merges (#131, #133), so no
live manual work to collide with. `npm ci` + `npm run check` green (570 tests,
build ok). No code changes; "Discovered along the way" items still deliberately
untouched (`safe-fetch.ts` dead branch sits in crawler code).

### 2026-11-19

Quiet cycle. Used the pre-provisioned clone; restarted the branch from
`origin/main` (#128 had merged). No open PRs; the only commits on main in the
last 24h are the other routine's unclaimed-quality handoff merges (#129), so no
live manual work to collide with. `npm ci` + `npm run check` green (570 tests,
build ok). No code changes; "Discovered along the way" items still deliberately
untouched (the `safe-fetch.ts` dead branch sits in crawler code).

### 2026-11-11

Quiet cycle. Used the pre-provisioned clone; restarted the branch from
`origin/main` (#121 had merged). No open PRs; no code commits on main besides
this routine's handoff merges. Branches `claude/supplier-bot-operator` and
`claude/supplier-bot-unclaimed-quality` had pushes today - left alone. `npm ci`
+ `npm run check` green (570 tests, build ok). No code changes; "Discovered
along the way" items still deliberately untouched.

### 2026-11-10

Quiet cycle. Used the pre-provisioned clone; restarted the branch from
`origin/main` (#120 had merged). No open PRs; no code commits on main in the
last 48h. Other branches (`claude/supplier-bot-operator`,
`claude/supplier-bot-unclaimed-quality`) had pushes today - left alone. `npm ci`
+ `npm run check` green (570 tests, build ok). No code changes; "Discovered
along the way" items still deliberately untouched.

### 2026-11-09

Quiet cycle. Used the pre-provisioned clone; restarted the branch from
`origin/main` (#119 had merged). No open PRs; only this routine's own handoff
merges on main recently, so no live manual work to collide with. `npm ci` +
`npm run check` green (570 tests, build ok). No code changes; "Discovered along
the way" items still deliberately untouched.

### 2026-11-08

Quiet cycle. Used the pre-provisioned clone; restarted the branch from
`origin/main` (#118 had merged). No open PRs; the only commits on main in the
last 3 days are this routine's own handoff merges, so no live manual work to
collide with. `npm ci` + `npm run check` green (570 tests, build ok). No code
changes; "Discovered along the way" items still deliberately untouched.

### 2026-11-05

Quiet cycle. Used the pre-provisioned clone; restarted the branch from
`origin/main` (#117 had merged). No open PRs; the only commits on main in the
last 24h are this routine's own handoff merges, so no live manual work to
collide with. `npm ci` + `npm run check` green (570 tests, build ok). No code
changes; "Discovered along the way" items still deliberately untouched.

### 2026-11-04

Quiet cycle. Used the pre-provisioned clone; restarted the branch from
`origin/main` (#116 had merged). No open PRs; the only commits on main in the
last 24h are this routine's own handoff merges, so no live manual work to
collide with. `npm ci` + `npm run check` green (570 tests, build ok). No code
changes; "Discovered along the way" items still deliberately untouched.

### 2026-11-03

Quiet cycle. Used the pre-provisioned clone; restarted the branch from
`origin/main` (#114 had merged). Only open PR is #115 (another routine's
unclaimed-quality handoff, docs-only) - left alone. No code commits on main in
the last 24h. `npm ci` + `npm run check` green (570 tests, build ok). No code
changes; "Discovered along the way" items still deliberately untouched.

### 2026-11-02

Quiet cycle. Used the pre-provisioned clone; restarted the branch from
`origin/main` (#113 had merged). No open PRs; no commits on main since the
2026-10-30 handoff merge, so no live manual work to collide with. `npm ci` +
`npm run check` green (570 tests, build ok). No code changes; backlog empty and
"Discovered along the way" items still deliberately untouched.

### 2026-10-30

Quiet cycle. Used the pre-provisioned clone; restarted the branch from
`origin/main` (#112 had merged). No open PRs; the only recent commits on main
are this routine's own handoff merges, so no live manual work to collide with.
`npm ci` + `npm run check` green (570 tests, build ok). No code changes: the
only candidate is still the dead `startsWith` branch in
`src/crawler/safe-fetch.ts`. Nothing merged apart from this note.

### 2026-10-21

Quiet cycle. Used the pre-provisioned clone; restarted the branch from
`origin/main` (#101 had merged). No open PRs; the only commits on main in the
last 2 days are this routine's own handoff merges, so no live manual work to
collide with. `npm ci` + `npm run check` green (569 tests). No code changes:
the only candidate is still the dead `startsWith` branch in
`src/crawler/safe-fetch.ts`. Nothing merged apart from this note.

### 2026-10-07

Quiet cycle. Used the pre-provisioned clone; PR #85 (previous branch PR) had
merged, so restarted the branch from `origin/main`. No open PRs, no commits on
main since 2026-10-06, so no live manual work to collide with. Clean `npm ci`
then `npm run check` (lint/typecheck/467 tests/build) green; `npm audit
--omit=dev` reports 0 vulnerabilities. No code changes: the only candidate is
still the dead `startsWith(`${type};`)` branch in `src/crawler/safe-fetch.ts`
(crawler code, behavior-identical, not worth a PR alone). Nothing merged apart
from this handoff note.

### 2026-10-01

Quiet cycle. `add_repo` still doesn't exist; used the pre-provisioned clone.
PR #73 still the only open PR (green, zero human reviews, still correctly
human-gated for the acquisition-slot safety-ceiling fix). `main` has had no
commits since PR #79's merge on 2026-09-28, and no other open PRs/branches
showed live manual activity. No code changes made: the only candidate was the
dead `startsWith(`${type};`)` branch in `src/crawler/safe-fetch.ts` (behavior-
identical cleanup in crawler code, judged not worth a PR on its own; left in
"Discovered along the way"). Nothing merged.

### 2026-09-28

`add_repo`/`register_repo_root` still don't exist in this environment; both
repos were already checked out locally (`/home/user/EventFlow-Supplier-Bot`),
git access worked fine via the proxy, same as every prior session.

Branch's last PR (#73) still open, so did NOT restart `claude/supplier-bot-devops`
from main.

Checked PR #73 first, as every prior entry has asked: still zero human
reviews, only the same non-actionable bot comments, `mergeable_state`
clean. Its `verify` check had been red since 2026-09-24 with the
2-3-second instant-fail signature previously diagnosed as an account-wide
GitHub Actions outage (see the 2026-09-24 entry below). Re-ran it
(`run 35981681843`, this commit's only untried attempt) to check whether
4 days had let the outage clear — it came back green in a normal ~40s.
Ran `npm run check` locally on this branch's head to independently
confirm: 455 tests, lint/typecheck/build all green, matching CI. **PR #73
is now fully green but still correctly left open** — it touches
safety-ceiling logic (acquisition-slot release), which this routine's
merge policy routes to human review regardless of CI status. No new
action needed here beyond confirming this.

While re-checking #73, found that PR #78 (parked since 2026-09-24 for the
same Actions-outage reason) had, in the same few minutes, already been
independently re-checked and merged by another running session — its own
handoff entry is the "Update, 2026-09-28" paragraph appended to the
2026-09-24 section below (`Claude-Session` there is the same session that
originally opened #78, apparently woken by a queued PR webhook once CI
went green). No conflict: that session touched only #78/the handoff doc,
nothing this session was also working on. Re-fetching the branch after
that session's push (`135f3f6`) picked up its commit cleanly (fast-
forward, no conflicts) before this session added its own commit here.

Checked for collisions beyond that: no other open PRs, and `git log`
across every branch showed nothing newer than PR #76's 2026-09-23 merge
aside from the two sessions' own activity above — no manual-session
activity in the last 24h. Field was otherwise clear, so went to the
general sweep (recurring backlog item), picking up the "Discovered along
the way" `package-photo-matcher.ts` item flagged 2026-09-23/24 as
"deserves its own dedicated pass".

**Verified and fixed the flagged bug**: `matchPackagePhotos` matched
EventFlow's `packagesMissingPhotos` gap entries against this profile's
local `packages` purely by title, with no check that a matched package's
`image` was already null. Since two packages can legitimately share a
name, a package that already had a correct photo could be silently
overwritten just because a same-named sibling was the one EventFlow
actually flagged as missing one. Added a guard skipping any package whose
`image` is already set, before any matching logic runs — read
`audit-unclaimed-quality.ts`'s call site first to confirm nothing else in
that path writes `image`, and confirmed `packagesMissingPhotos` gap
entries only ever mean "no photo at all" today (not "refresh this one"),
so the guard doesn't block any real intended use.

Added a regression test with a candidate photo that would have matched
the already-imaged package too (not just an absent-candidate case),
confirmed it fails against the pre-fix source (temporarily removed the
guard, watched it fail exactly as predicted, restored it) and passes with
the fix. `npm run check` on `main`: 444 tests (up from 443), lint/
typecheck/build all green.

Per merge policy step 3, sent the diff to a subagent for an independent
adversarial re-review before opening a PR: it independently confirmed the
guard is the first statement in the loop body ahead of every other check,
confirmed no other write path could reach a guarded package's `image`,
and reproduced the fail-then-pass sequence itself rather than trusting
this entry. Came back **PASS**, with two informational-only notes (the
id-threading gap is still there — see "Discovered along the way" above —
and a pre-existing, unrelated dangling doc reference in this file's own
comments to a `docs/unclaimed-quality-progress.md` that doesn't exist on
`main`). Neither blocked merging.

**Opened PR #79** on a fresh branch (`claude/supplier-bot-devops-photo-
overwrite-guard`) cut from `main`, same convention as #76/#78 — this
branch already has #73 parked for human review, and this fix is
unrelated and cleanly mergeable on its own. CI (`verify` + GitGuardian)
came back green in ~30s (Actions outage confirmed fully cleared). No
review comments beyond the standard non-actionable Railway bot note.
**Merged PR #79 myself.**

Nothing else was pending after this one item, so the cycle ends here
today.

### 2026-09-24

Branch's last PR (#73) still open, so did NOT restart `claude/supplier-bot-devops`
from main (it's now one commit behind main — missing PR #76's dedup-status
fix — because #76 was deliberately opened from a separate branch cut from
main rather than stacked here; this is expected per the 2026-09-23 entry's
own note, not a bug to fix. `claude/supplier-bot-devops` itself gets no new
commits while #73 is parked, same as last cycle).

Checked PR #73 first: still exactly as described in every prior entry —
CI green (`verify` + GitGuardian both success on head `887cf76`),
`mergeable_state` clean, zero human reviews, only the same two
non-actionable bot comments. Genuinely waiting on a human. Left it alone.

Checked for collisions: only one open PR repo-wide (#73, this routine's
own). `git log`/branch-tip timestamps showed nothing newer than
2026-09-23's PR #76 merge to `main` on any branch — no manual-session
activity in the last 24h. Field was clear, so went to the general sweep
(recurring backlog item).

Delegated a read-only bug-hunt to a subagent across crawler/extraction/
evidence/providers/queues/repositories/services/worker/control/domain,
excluding PR #73's five budget/circuit files and `dedup-compliance.service.ts`
(already fixed via #76), with AUTONOMY.md/SHADOW_MODE.md/CRAWLER_POLICY.md
read first. It also (correctly) flagged that `claude/supplier-bot-devops`'s
checked-out HEAD still has the pre-#76 `dedup-compliance.service.ts` — a
false alarm against its own briefing, not a new bug: that fix lives on
`main`/#76, deliberately not on this parked branch. Noted here in case a
future session's sweep agent flags the same non-issue again.

It came back with two real candidates (both verified myself against call
sites before acting): the `image-extractor.ts` OG-only cross-origin image
gap (medium-low confidence, added to "Discovered along the way" above,
not fixed this cycle), and a **real, confirmed bug**: `extractBasicFacts`
in `src/extraction/basic-extractor.ts` matched phones and prices against
`stripTags()`'d page text (script/style content removed) but matched
emails against raw, unstripped `page.html` — so an email literal sitting
inside a `<script>` block (analytics config, chat-widget fallback inbox)
could leak into the extracted `emails` list and become
`ShadowProfile.publicEmail` via `shadow-profile-composer.service.ts`'s
`structured.email || input.extraction.emails[0]` fallback, on a page with
no real contact email. Confirmed `structured.email` independently parses
JSON-LD email fields (`structured-data.ts`), so nothing legitimate is lost
by scoping the fallback regex to stripped text like phones/prices already
are.

Fixed with a one-line change (`page.html.match` → `text.match`), added a
regression test proving it (a page with only a script-embedded email, no
visible-text email); confirmed it fails against the pre-fix source and
passes with the fix. `npm run check`: 456 tests (up from 455), lint/
typecheck/build all green.

Per merge policy step 3, sent the diff to a subagent for an independent
adversarial re-review: confirmed non-vacuous (reverted the fix, watched the
new test fail, restored it), confirmed the two existing email tests are
unaffected (their expected emails are in plain visible text, never
script/style), and confirmed the `structured.email` claim by reading
`structured-data.ts` directly rather than trusting it. Came back **PASS**.

**Opened PR #78** on a fresh branch (`claude/supplier-bot-devops-email-script-leak`)
cut from `main`, same convention as #76 — this branch already has #73
parked, and this fix is unrelated and otherwise cleanly mergeable, so
bundling it here would only delay it for no reason.

**Could not merge #78**: its `verify` CI check failed twice (initial run
plus the one re-run this routine's policy allows) in ~2-3 seconds each
time with an empty output and an empty downloaded log archive — the
signature of the job never actually starting (runner/quota issue on the
GitHub Actions side), not a real lint/typecheck/test/build failure. For
comparison, every successful `verify` run on this repo takes 27-40s
(matching real `npm run check` work). `GitGuardian Security Checks` (a
separate, non-Actions check) passed cleanly both times, consistent with
this being specific to the `CI` Actions workflow rather than a broader
webhook/network issue. Posted one comment on #78 laying this out and left
it open rather than merging — this needs a human to check the account's
GitHub Actions runner health/usage quota, which isn't visible or fixable
from inside a PR. **If a future session picks this up: check whether #78's
`verify` check is passing yet before assuming it still needs the same
investigation — it may just need re-running once Actions capacity is back.**

Confirmed the same Actions issue is account/repo-wide, not specific to
#78: pushed this handoff-doc update to `claude/supplier-bot-devops` (this
branch, PR #73) as a doc-only commit, and its `verify` check failed
identically (~3s, no logs) despite no code changing and the branch having
been green before. Commented on #73 explaining the redness isn't a real
regression, for the same reason as #78.

**Update, same session**: an automated Codex review posted on #78 while
this was in flight, correctly finding 5 real regressions the fix above
introduced — full tag-stripping (`stripTags`) is far more aggressive than
just excluding `<script>`/`<style>`, so it also dropped: emails beyond the
page-text's 100k-char truncation cap, emails published only via HTML
microdata (`<meta itemprop="email" content="...">`), emails on accepted
`text/plain` crawl responses (stripTags's tag-removal regex misparses a
plain-text `<user@domain>` mailbox notation as an HTML tag), unquoted
`mailto:` hrefs, and JSON-LD `contactPoint.email` (nested under a
ContactPoint rather than top-level `email`).

Fixed properly rather than reverting: added `stripScriptAndStyle` (removes
only `<script>`/`<style>` *content*, keeps every other tag/attribute and
the full untruncated body) and used that for the email scan instead of the
fully-stripped, truncated `text` — fixes the first four. Extended
`structured-data.ts`'s `extractStructuredBusinessFacts` with a
`contactPointEmail` fallback (handles object or array `contactPoint`,
top-level `email` still wins) to recover the fifth through the structured
path instead of the free-text scan. Added regression tests for all 5;
confirmed each fails against the prior (too-broad) fix and passes with
this one. `npm run check`: 443 tests (up from 436 on this branch's `main`
base — it doesn't carry #73's 5 budget-service test files), lint/
typecheck/build all green. Replied to Codex's 5 comments on #78
summarizing the fix. Sent the revised diff to a second independent
adversarial review (fresh subagent, no memory of the first) — it traced
each of the 5 fixes by hand, re-confirmed non-vacuousness via its own
stash/revert, flagged one pre-existing (not new) ambiguity
(`contactPointEmail` takes the first ContactPoint with an email, no
department/contactType filtering — same indiscriminateness the old
raw-HTML scan already had) as worth noting but not blocking, and came back
**PASS**.

Pushed the revised commit (`2817af9`) to #78. Its `verify` check failed
again, same instant/no-logs signature — consistent with the still-ongoing
Actions infra issue, not a new problem; no second comment needed (already
covered by the existing one). **#78 is now fully validated (local checks
green, two independent adversarial reviews passed, all Codex findings
fixed) and ready to merge the moment `verify` can actually run** — a
future session (or this one, if Actions recovers before the session ends)
should just re-check its CI status and merge if green, not redo the
investigation.

**Update, 2026-09-28 (same watched session, ~4 days later via a queued PR
webhook)**: re-ran #78's `verify` once more after seeing PR #73's `verify`
finally go green on an unrelated doc-only push (36s real run, not the
2-3s instant-fail) — confirmed the account-wide Actions issue had
cleared. #78's re-run also came back green (29s, real). Resolved the 5
now-outdated Codex threads (code had since changed) and **merged #78**
(`f7af96d`) — pure extraction-quality fix, no safety-ceiling/compliance
code touched, tests green, two adversarial reviews passed, no open
threads left. PR #73 is unaffected by this (still its own separate
branch/PR, still waiting on a human for the safety-ceiling change) but
worth noting for a future session: whatever caused the multi-hour Actions
outage on 2026-09-24 appears to have resolved on its own by 2026-09-28 --
no further action needed there unless it recurs.

Nothing else was pending after this one item, so the cycle ends here today.

### 2026-09-23

Branch's last PR (#73) is still open (not merged, not stale — see below),
so did NOT restart the branch from main. `add_repo`/`register_repo_root`
still don't exist in this environment; repo was already checked out, git
access worked fine via the proxy as in every prior session.

Checked PR #73 first, as the previous entry asked: CI still green
(`verify` + GitGuardian both success on head `bad0dfe`), `mergeable_state`
clean, zero human reviews submitted (only two bot comments: a Codex
quota-exceeded notice and a Railway preview-env no-op, neither actionable).
Still exactly as described in the 2026-09-18 entry — genuinely waiting on
a human, not something this routine can push further on. Left it alone.

Checked for collisions: `git log --oneline` across every branch showed
**nothing newer than 2026-09-18** (this branch's own last commit) — no
manual-session activity in the last ~5 days on any branch. Field was
completely clear.

No red CI, no unresolved review comments, and both backlog items are
already checked off (recurring general-sweep item is always "reopened" by
design), so went to the general sweep. Delegated a read-only bug-hunt
across crawler/extraction/evidence/providers/queues/repositories/services/
worker/control/domain to a subagent, with AUTONOMY.md/SHADOW_MODE.md/
CRAWLER_POLICY.md read first, and excluding every file PR #73 already
touches. It came back with 2 candidates; verified the top one myself
against real call sites before acting (the second is the package-photo-
matcher item added to "Discovered along the way" above, not fixed this
cycle — medium confidence, deserves its own dedicated pass).

**Fixed the verified bug**: `applyIdentityDedupGate` in
`src/services/dedup-compliance.service.ts` unconditionally defaulted
`status` to `'review'` unless the dedup decision was `strong_duplicate` —
so a candidate already `'block'`ed by the underlying content-compliance
assessment (missing media, wrong category, etc.) would get silently
*downgraded* to `'review'` the moment a `probable_duplicate` or still-
pending dedup check ran on it, hiding the real, more severe block reason
from both real consumers: the Control UI's `/api/shadow-profiles-pending`
and `eventflow-one-profile-pilot.service.ts`'s failure `reason` string.
Verified both call sites (transitively via
`getComplianceAssessmentsForCandidates`). Not a safety-gate weakening:
`publicationEligible`/`seoIndexEligible` still always end up `false` for
every non-`distinct` decision, and `strong_duplicate` still always forces
`'block'` — this only stops an already-`'block'` status being overwritten
with something less severe. Added 3 tests pinning down the previously-
untested "already blocked" path; confirmed they fail against the pre-fix
logic and pass with it restored. `npm run check`: 458 tests, lint/
typecheck/build all green.

Per merge policy step 3, sent the diff to a subagent for an independent
adversarial re-review — it worked through all 12 (decision × base-status)
combinations, confirmed the new tests aren't vacuous (temporarily reverted
the fix, watched exactly the 2 new downgrade tests fail, restored it), and
re-verified both call sites. Came back clean (PASS), only minor,
non-blocking notes on test naming/redundancy.

**Opened this as its own PR (#76) on a fresh branch
(`claude/supplier-bot-devops-dedup-status`) cut from `main`, deliberately
NOT stacked on `claude/supplier-bot-devops`.** Reasoning: this branch
already has PR #73 open and explicitly parked for human review (it touches
safety-ceiling logic); pushing more commits here would have folded this
unrelated, otherwise-cleanly-mergeable fix into that same review unit and
delayed it for no reason. `dedup-compliance.service.ts` and its test file
were byte-identical between `main` and this branch's PR #73 head, so the
fix applied cleanly from either base. **Merged PR #76 myself** (green CI,
clean merge state, no safety-ceiling code touched, adversarial review
passed) — see PR for final CI confirmation if picking this up mid-flight.

This handoff-doc update itself is being pushed to `claude/supplier-bot-
devops` per the routine's branch instructions, so it will ride along as an
extra doc-only commit on PR #73 — expected, not a mistake, if a reviewer
notices it there.

If a future session picks this up: check PR #73's state first (same as
every prior entry has said), and note `claude/supplier-bot-devops-dedup-
status` was a one-off branch for a single self-contained fix, not a
new standing convention — go back to restarting `claude/supplier-bot-devops`
itself once PR #73 finally resolves.

Nothing else was pending after this one item, so the cycle ends here today.

### 2026-09-18

Branch's last PR (#70) had merged, so restarted `claude/supplier-bot-devops`
from latest `main` per the routine's own instructions. `add_repo`/
`register_repo_root` still don't exist in this environment; repo was
already checked out (same as 2026-09-17), git access worked fine.

Checked for collisions: no open PRs on the repo at all. Checked every
`claude/*` and other working branch's last-commit timestamp —
`claude/supplier-bot-unclaimed-quality`'s last commit was ~27h old (its
PR #68 already merged on 2026-09-17), everything else was older still.
Nothing looked mid-iteration, field was clear.

No open PRs, no unresolved review comments, so went to the backlog's next
item: last cycle's "Discovered along the way" note recommended a session
pick up, as its whole cycle, porting `tests/ai-budget.test.ts`'s
fake-Mongo-collection pattern to the five other daily safety-ceiling/usage
services that had zero direct behavioral tests (`acquisition-budget`,
`crawl-budget`, `browser-crawl-budget`, `ai-circuit`, `ai-usage`). Did
that: added `tests/{acquisition-budget,crawl-budget,browser-crawl-budget,
ai-circuit,ai-usage}.test.ts`.

Per merge policy step 3, sent the diff to a subagent for an independent
adversarial re-review before considering it done — instructed to actually
mutate each service's core guarantee and confirm the corresponding test
catches it (not just read the diff), then revert. It came back clean on
four of the five, but found a **real bug**: `acquisition-budget.service.ts`'s
`releaseDailyAcquisitionSlot` did a bare unclamped `$inc: -1`, so a double
release (retried call, or any caller bug) pushes a counter negative and
bypasses the acquisition daily cap — verified live (claim 1/1,
double-release, 2 more claims then succeed instead of 1). Also flagged
`acquisition-budget.test.ts` was missing the cross-day release test
`ai-budget.test.ts` has for the identical risk.

Fixed the release path (floor each counter at zero via the same
`findOneAndUpdate`-gated pattern the claim side uses, decremented
independently per counter) and added both missing tests, confirming the
new double-release test actually fails against the pre-fix source before
restoring the fix. `npm run check`: 455 tests (up from 453), lint/
typecheck/build all green throughout.

**Opened PR #73, left it open rather than merging.** The four pure-test
files would ordinarily be auto-mergeable (no production logic touched),
but they're bundled with the acquisition-budget release fix, which *does*
touch safety-ceiling enforcement logic (the acquisition cap) — per this
routine's own merge policy, that category gets a human's eyes first. If a
future session picks this up, check PR #73's state before doing anything
else with `acquisition-budget.service.ts` or its tests.

Nothing else was pending after this one item, so the cycle ends here today.

### 2026-09-17

Repo already checked out locally; no `add_repo`/`register_repo_root` tools
exist in this environment (not a failure — git access here is
proxy-configured instead, confirmed the checkout and remote worked fine).

Checked for collisions first: `claude/supplier-bot-unclaimed-quality` (a
different automated routine — "Unclaimed Profile Quality Assistant") had
commits as recent as ~1 hour before this run, and PR #68 touching
`src/scripts/audit-unclaimed-quality.ts`, `src/services/package-photo-matcher.ts`,
`src/domain/shadow-profile.ts` (packages/image field) and the photo-matching
parts of `src/services/ai-enrichment.service.ts` had merged to main only
~2 hours before this run started. Stayed away from all of it and from
`docs/unclaimed-quality-progress.md`'s whole scope this cycle — clearly
live, not mine to touch.

No open PRs and no unresolved review comments on this branch to work
first. Backlog only had the generic "general sweep" item, so did that:
delegated a broad bug-hunt across crawler/extraction/evidence/providers/
queues/repositories/services/worker/control/config/domain (excluding the
areas above) to a subagent, with AUTONOMY.md/SHADOW_MODE.md/
CRAWLER_POLICY.md read first and instructed to flag rather than fix
anything touching safety ceilings. It came back with 3 candidates; verified
the top one myself against the actual call sites before acting (the other
two are in "Discovered along the way" above, not fixed this cycle).

**Fixed and opened PR #70**: `recordProviderUsage`/`getTodayProviderUsage`
in `src/services/provider-usage.service.ts` were fully implemented but
never called from anywhere — `resultsSeen` was computed every discovery
cycle but only ever lived in-memory on that cycle's audit event, no running
daily total anywhere. Wired `recordProviderUsage` into `runDiscoveryCycle`
after each `provider.search()`, surfaced the daily totals plus the
previously-unsurfaced `providerSearchesPerDay` safety-ceiling value on
`/api/status`. Deliberately left `estimatedCostGbp` at its zero default —
no provider adapter here has a configured per-search price, and I'm not
inventing one. Added real behavioral test coverage (fake-Mongo pattern,
not just source-string assertions) plus a wiring test. `npm run check`
green locally (369 tests, was 365). This is read-only instrumentation, does
not touch any safety-limit enforcement logic itself, so didn't route it to
human review.

PR #70 pushed and opened; CI was still pending as of this entry (see PR for
current status). Per this routine's merge policy, will merge myself once
CI confirms green and no new review feedback needs addressing — if a
future session picks this up instead, check PR #70's state first.

Nothing else was pending after this one item, so the cycle ends here today.

## 2026-10-02 — quiet cycle

No new commits on main since 2026-09-28 (PR #79 merge). Only open PR is
#73 (this branch), CI green on current head (verify + GitGuardian), no new
review comments; still human-gated because it touches the acquisition
daily-cap release logic. No unchecked backlog items. Did not start a
general sweep this cycle — nothing changed on main to re-sweep against and
the open PR already carries the pending work. Stayed away from nothing
specific (no active manual branches found touching new areas).

## 2026-10-03 — quiet cycle

Main still at 4f22952 (2026-09-28); no new commits or branches of interest.
Only open PR is #73 (this branch), no review threads, still human-gated
(acquisition daily-cap release fix). No unchecked backlog items; no sweep
started — nothing changed to re-sweep against. Stayed away from nothing.

## 2026-10-04 — quiet cycle

Main still at 4f22952 (2026-09-28); no new commits or branches of interest.
Only open PR is #73 (this branch), no review threads, still human-gated
(acquisition daily-cap release fix). No unchecked backlog items; no sweep
started — nothing changed to re-sweep against. Stayed away from nothing.

## 2026-10-05 — quiet cycle

Main still at 4f22952 (2026-09-28); no new commits. Only open PR is #73
(this branch), no review threads, still human-gated (acquisition daily-cap
release fix) — has now waited ~17 days for a human look. No unchecked backlog
items; no sweep started. Stayed away from nothing.

## 2026-10-06

PR #73 was merged on 2026-10-05 (human merge of the acquisition-slot
release fix), so this branch was restarted from main (0421d08). No other
open PRs or active branches. Sweep done: lint, typecheck, build and the full
suite (63 files, 467 tests) are clean; `npm audit --omit=dev` reported 3
real prod-dependency advisories (compression high, proxy-addr critical, qs
moderate), all fixed by a lockfile-only `npm audit fix` (PR #85). Remaining
`npm audit` findings (2 critical, 1 moderate) are dev-only and need
`--force` (breaking) upgrades — not touched. The `safe-fetch.ts`
dead-branch smell and the `image-extractor.ts` cross-host question in
"Discovered" remain open and were left alone (crawler safety code; wants a
human call). Stayed away from nothing.

## 2026-10-08 — quiet cycle

Main at a97ef13 (PR #86, 2026-10-07); no open PRs, no new commits since.
Lint, typecheck and full suite (63 files, 467 tests) clean. No unchecked
backlog items; no new sweep target found. Still-open smells in "Discovered"
(`safe-fetch.ts`, `image-extractor.ts` cross-host) left alone — crawler
safety code wanting a human call. Stayed away from nothing.

## 2026-10-09 — quiet cycle

Main still at a97ef13 (PR #86, 2026-10-07); no open PRs, no new commits or
branches since. No unchecked backlog items; no sweep started — nothing
changed to re-sweep against. "Discovered" smells (`safe-fetch.ts`,
`image-extractor.ts` cross-host) still left alone for a human call. Stayed
away from nothing.

## 2026-10-10 — quiet cycle

Main still at a97ef13 (PR #86, 2026-10-07); no open PRs, no new commits or
branches since. No unchecked backlog items; no sweep started — nothing
changed to re-sweep against. "Discovered" smells (`safe-fetch.ts`,
`image-extractor.ts` cross-host) still left alone for a human call. Stayed
away from nothing.

## 2026-10-12 — quiet cycle (main is live again)

Branch's last PR (#86) had merged; this branch carried only handoff-note
commits, so I merged `origin/main` into it (no force-push). Main moved a lot on
2026-10-10 (#87–#92: audit run-summary, directory-domain discovery changes,
single-business source resolver, clear-non-UK gate, operator + approval-queue
policy) — fresh manual work in discovery/compliance/operator, so I stayed out
of all of it. No open PRs.

Findings: `npm run check` is green on main (lint/typecheck/565 tests/build,
`npm audit --omit=dev` = 0 vulns) **only when `CONTROL_SESSION_SECRET`,
`CONTROL_ADMIN_KEY`, `EVENTFLOW_INTERNAL_BASE_URL`, `EVENTFLOW_BOT_HMAC_SECRET`
and `EVENTFLOW_OPS_BOT_HMAC_SECRET` are unset**. This routine's sandbox has
them set, which makes `tests/auth.test.ts` (5 tests) and
`tests/eventflow-supplier-lookup-unconfigured.test.ts` (1 test) fail — an
environment leak, not a code bug. Candidate hardening for a future cycle: have
those tests delete/stub the env vars themselves so they're hermetic. Not done
now (small, but the operator/lookup area was just touched by manual work).
Nothing merged apart from this note.

## 2026-10-13 — hermetic test env

Main moved again this morning (#93, audit queue rotation — manual work; stayed
out of the audit area). No open PRs. Did the hardening noted on 2026-10-12:
`tests/setup-env.ts` now forces `CONTROL_ADMIN_KEY`/`CONTROL_SESSION_SECRET`
to test values and deletes the three `EVENTFLOW_*` integration vars, so
`npm run check` is green (568 tests) even when the host env has them set.
Test-only change; no safety/compliance code touched.

## 2026-10-14 — quiet cycle

Branch restarted from `origin/main` (PR #94 merged). No open PRs, no new manual
activity in the last 24h. `npm run check` green. Backlog empty. Deliberately did
not touch the two "Discovered along the way" items (image-extractor same-eTLD+1
filter; dead `startsWith` branch in `safe-fetch.ts`) — crawl/extraction code that
wants a maintainer's call, neither an active bug. (This note was never merged
to main; restored here.)

## 2026-10-15 — quiet cycle

Branch restarted from `origin/main`. Manual PR #95 (audit: park refreshed and
Brave-not-configured suppliers for 3 days) merged 07:23 today, so the audit
script area (`src/scripts/audit-unclaimed-quality.ts`) is live manual work —
stayed away. No open PRs. Fresh `npm ci` + `npm run check` green (lint,
typecheck, 569 tests, build). Backlog empty; "Discovered along the way" items
unchanged and still deliberately untouched. No code changes.

## 2026-10-16 — quiet cycle

Branch restarted from `origin/main` (PR #96 merged). No new commits on main since
#95 (2026-10-15 07:23), no open PRs. Fresh `npm ci` + `npm run check` green (569
tests). Backlog empty; "Discovered along the way" items unchanged and still
deliberately untouched. No code changes.

## 2026-10-17 — quiet cycle

Branch restarted from `origin/main` (PR #97 merged). No new commits on main since
the 2026-10-16 handoff, no open PRs. Fresh `npm ci` + `npm run check` green (569
tests). Backlog empty; "Discovered along the way" items unchanged and still
deliberately untouched. No code changes.

## 2026-10-18 — quiet cycle

Branch restarted from `origin/main` (PR #98 merged). No new commits on main since
the 2026-10-17 handoff, no open PRs. Fresh `npm ci` + `npm run check` green (569
tests). Backlog empty; "Discovered along the way" items unchanged and still
deliberately untouched. No code changes.

## 2026-10-19 — quiet cycle

Branch restarted from `origin/main` (PR #99 merged). No new commits on main since
the 2026-10-18 handoff, no open PRs, no other fresh branches of note. Fresh
`npm ci` + `npm run check` green (569 tests). Backlog empty; "Discovered along
the way" items unchanged and still deliberately untouched. No code changes.

## 2026-10-20 — quiet cycle

Branch restarted from `origin/main` (PR #100 merged). No new commits on main since
the 2026-10-19 handoff, no open PRs. Fresh `npm ci` + `npm run check` green (569
tests). Backlog empty; "Discovered along the way" items unchanged and still
deliberately untouched. No code changes.

## 2026-10-22 — quiet cycle

Branch restarted from `origin/main` (PR #103 merged). No new commits on main since
the 2026-10-21 handoff, no open PRs. Fresh `npm ci` + `npm run check` green (569
tests). Backlog empty; "Discovered along the way" items unchanged and still
deliberately untouched. No code changes.

## 2026-10-23 — quiet cycle

Branch restarted from `origin/main` (PR #104 merged). One manual-session commit
landed since the last handoff (PR #105, audit phone-format guard) — left alone, it
is live audit work. No open PRs. Fresh `npm ci` + `npm run check` green (570
tests). Backlog empty; "Discovered along the way" items unchanged and still
deliberately untouched. No code changes.

## 2026-10-24 — quiet cycle

Branch restarted from `origin/main` (PR #107 merged). No new commits on main since
the 2026-10-23 handoff, no open PRs. Fresh `npm ci` + `npm run check` green (570
tests). Backlog empty; "Discovered along the way" items unchanged and still
deliberately untouched. No code changes.

## 2026-10-26 — quiet cycle

Branch restarted from `origin/main` (PR #108 merged). No new commits on main since
the 2026-10-24 handoff, no open PRs. Fresh `npm ci` + `npm run check` green (570
tests). Backlog empty; "Discovered along the way" items unchanged and still
deliberately untouched. No code changes.

## 2026-10-27 — quiet cycle

Branch restarted from `origin/main` (PR #109 merged). No new commits on main since
the 2026-10-26 handoff, no open PRs. Fresh `npm ci` + `npm run check` green (570
tests). Backlog empty; "Discovered along the way" items unchanged and still
deliberately untouched. No code changes.

## 2026-10-28 — quiet cycle

Branch restarted from `origin/main` (PR #110 merged). No new commits on main since
the 2026-10-27 handoff, no open PRs. Fresh `npm ci` + `npm run check` green (570
tests). Backlog empty; "Discovered along the way" items unchanged and still
deliberately untouched. No code changes.

## 2026-10-29 — quiet cycle

Branch restarted from `origin/main` (PR #111 merged). No new commits on main since
the 2026-10-28 handoff, no open PRs. Fresh `npm ci` + `npm run check` green (570
tests). Backlog empty; "Discovered along the way" items unchanged and still
deliberately untouched. No code changes.

## 2026-11-12 — quiet cycle

Branch restarted from `origin/main` (PR #122 merged). No open PRs; main's only
recent commits are prior quiet-cycle handoffs. Fresh `npm ci` + `npm run check`
green (570 tests). Backlog empty; "Discovered along the way" items unchanged and
still deliberately untouched. No code changes.

## 2026-11-13 — quiet cycle

Branch restarted from `origin/main` (PR #123 merged). No open PRs; main's only
recent commits are prior quiet-cycle handoffs, so no manual-work areas to avoid.
Fresh `npm ci` + `npm run check` green. Backlog empty; "Discovered along the way"
items unchanged and still deliberately untouched. No code changes.

## 2026-11-14 — quiet cycle

Branch restarted from `origin/main` (PR #124 merged). No open PRs; main's only
recent commits are prior quiet-cycle handoffs. Branches
`claude/supplier-bot-operator` and `claude/supplier-bot-unclaimed-quality` have
fresh commits today (other routines) — left untouched. Fresh `npm ci` +
`npm run check` green (570 tests). Backlog empty; "Discovered along the way"
items unchanged and still deliberately untouched. No code changes.

## 2026-11-15 — quiet cycle

Branch restarted from `origin/main` (PR #125 merged). No open PRs; main's only
recent commits are prior quiet-cycle handoffs. Branches
`claude/supplier-bot-operator` and `claude/supplier-bot-unclaimed-quality` have
fresh commits today (other routines) — left untouched. Fresh `npm ci` +
`npm run check` green (570 tests). Backlog empty; "Discovered along the way"
items unchanged and still deliberately untouched. No code changes.

## 2026-11-17 — quiet cycle

Branch restarted from `origin/main` (PR #126 merged). No open PRs; main's only
recent commits are prior quiet-cycle handoffs. Branches
`claude/supplier-bot-operator` and `claude/supplier-bot-unclaimed-quality` have
fresh commits today (other routines) — left untouched. Fresh `npm ci` +
`npm run check` green (570 tests, build ok). Backlog empty; "Discovered along
the way" items unchanged and still deliberately untouched. No code changes.

## 2026-11-18 — quiet cycle

Branch restarted from `origin/main` (PR #127 merged). No open PRs; main's only
recent commits are prior quiet-cycle handoffs. Branches
`claude/supplier-bot-operator` and `claude/supplier-bot-unclaimed-quality` have
fresh commits today (other routines) — left untouched. Fresh `npm ci` +
`npm run check` green (570 tests, build ok). Backlog empty; "Discovered along
the way" items unchanged and still deliberately untouched. No code changes.

## 2026-11-20 — quiet cycle

Branch restarted from `origin/main` (PR #130 merged). No open PRs; main's only
recent commits are prior quiet-cycle/handoff commits. Branches
`claude/supplier-bot-operator`, `claude/confident-ritchie-351oum` and
`claude/gracious-lamport-hclc1j` have fresh commits today — left untouched.
Fresh `npm ci` + `npm run check` green (570 tests, build ok). Backlog empty;
"Discovered along the way" items unchanged and still deliberately untouched.
No code changes.

## 2026-11-23 — quiet cycle

Branch restarted from `origin/main` (PR #134 merged). No open PRs; main's only
recent commits are prior quiet-cycle/handoff commits. Other routines' branches
(`claude/supplier-bot-operator`, `claude/gracious-lamport-aqhyyf`,
`claude/confident-ritchie-36g9n0`) last touched 2026-11-21 — left untouched.
Fresh `npm ci` + `npm run check` green (570 tests, build ok). Backlog empty;
"Discovered along the way" items unchanged and still deliberately untouched.
No code changes.

## 2026-11-24 — runtime dependency audit fix

Branch restarted from `origin/main` (e4ce2d44, PR #138 merged). No open PRs;
other `claude/*` branches (audit-*, gracious-lamport-*, intelligent-davinci-*,
etc.) belong to other routines/manual sessions — left untouched.
`npm audit --omit=dev` had 3 findings (body-parser 2.3.0, qs 6.16.0, zod 4.4.3);
fixed lockfile-only via `npm audit fix --omit=dev --package-lock-only`
(body-parser 2.4.0, qs 6.17.1, zod 4.6.7) — no package.json change. After
`npm ci`: `npm audit --omit=dev` = 0 vulnerabilities; `npm run check` green
(67 files, 574 tests, build ok). Remaining full `npm audit`: 14 (2 critical
tinypool via vitest, dev-only; fix needs a breaking vitest major) — unchanged
policy, left alone. `npm outdated`: 17 packages, mostly majors (eslint 10,
vitest 5, typescript 7, mongodb 7, pino 10, ioredis 6); not pursued.
Independent review: DEGRADED (Codex review still "running" with no result when
CI went green; self-review only: lockfile diff read cold — 3 version bumps, no
new packages or resolved-URL changes).

### 2026-12-12 — mongodb driver 6 -> 7 (prod audit critical)

Restarted branch from `origin/main` (55452153). No open PRs; main's only recent
commits are the other routine's `docs/unclaimed-quality-progress.md` logs, so no
manual work to collide with.

- `npm audit --omit=dev` was **no longer 0**: 1 critical, `mongodb` <=7.9.0
  (GHSA-qmhq-mh7j-xr7c SRV redirect, GHSA-77w5-j825-v4qm timeout reply leak,
  GHSA-c5cf-gf4q-92vj OIDC). Fixed by bumping `mongodb` `^6.19.0` -> `^7.10.0`
  (lockfile: bson 7, mongodb-connection-string-url 7, whatwg-url 15 and
  friends; all registry.npmjs.org). After: `npm audit --omit=dev` = "found 0
  vulnerabilities". Node 22 satisfies mongodb 7's `>=20.19` engine (Dockerfile
  and CI both node 22). `src/lib/mongo.ts` MongoClient options are all still
  valid in v7; tsc build clean.
- Full `npm audit`: still dev-only vitest/tinypool criticals (needs vitest major).
- `npm outdated`: 17 behind (16 after this bump expected); none else bumped.
- `npm run check`: Test Files 67 passed (67), Tests 574 passed (574), build ok.
  Caveat: tests use a fake Mongo; no real-database smoke test was possible here,
  so watch the first Railway deploy for connection errors.
- Probe: `verify` check-run on main 55452153 completed / success.
- Not safety-limit code (no caps/gates/compliance thresholds touched).

### 2026-12-13 — quiet cycle (mongodb 7 deploy confirmed)

No code work. Restarted branch from `origin/main` (4e98fcc6; #159 had merged).
No open PRs; main's only commits since the last entry are the other routine's
docs-only unclaimed-quality handoff (#160), so no live manual work to collide
with. Other `claude/*` branches left alone.

- `npm audit`: 5 vulns (1 low, 1 moderate, 3 critical), down from 6 on
  2026-12-10; `npm audit --omit=dev`: "found 0 vulnerabilities". Remainder is
  dev-only (vitest/tinypool), fix still needs the vitest major bump, not taken.
- `npm outdated`: 17 packages behind (table lines incl. header); none bumped.
- `npm run check` (after `npm ci`): Test Files 67 passed, Tests 574 passed
  (574), `tsc` build clean.
- Probe: `verify` check-run on main 4e98fcc6 completed / success. GitHub
  deployments: the production deployment for fda4d48c (the mongodb 6 -> 7 bump,
  2026-12-12 09:08Z) reached `success` at 09:09:30Z and the next deployment
  (4e98fcc6) reached `success` too, so the 2026-12-12 "watch the first Railway
  deploy" caveat is cleared at the deploy-status level (runtime Mongo
  connectivity logs not inspected).
- Newly examined: deployment statuses for the mongodb 7 commit; audit drift 6 -> 5.

### 2026-12-16 — prod audit: semver ReDoS (lockfile-only)

Restarted branch from `origin/main` (44578a27). Open PR #164 (rebrand to
Event-Flow.co.uk, branch `rebrand/event-flow-co-uk`, updated 2026-12-15) is live
manual work — left untouched, no overlap (lockfile only).

- `npm audit --omit=dev` had regressed from 0 to 2 moderate (semver 7.0.0-7.8.5
  ReDoS GHSA-rfgr-cjwv-66j6, via bullmq). Fixed with
  `npm audit fix --omit=dev --package-lock-only`: semver 7.8.6 plus transitive
  patch bumps (cron-parser 5.10.7, msgpackr 2.1.4, msgpackr-extract 3.0.7,
  others); no package.json change; all resolved URLs registry.npmjs.org.
  After `npm ci`: `npm audit --omit=dev` = "found 0 vulnerabilities".
- Full `npm audit`: 7 vulns (1 low, 3 moderate, 3 critical) — dev-only remainder
  (vitest/tinypool), needs vitest major; not taken.
- `npm outdated`: 17 lines (incl. header); none bumped.
- `npm run check`: Test Files 67 passed (67), Tests 574 passed (574), tsc build clean.
- Probe: `verify` check-run on main 44578a27 completed / success.
- Not safety-limit code.

### 2026-12-19 — quiet cycle

No code work. Used the pre-provisioned clone; restarted branch from
`origin/main` (2825cd6e). Only open PR is #164 (rebrand, draft, updated
2026-12-15) — live manual work, left untouched. main's only commits since the
last entry are the other routine's docs-only unclaimed-quality logs (#167-#169).

- `npm audit`: 5 vulns (1 low, 1 moderate, 3 critical), down from 7 on
  2026-12-16; `npm audit --omit=dev`: found 0 vulnerabilities. Remainder is
  dev-only (vitest), needs the major bump; not taken.
- `npm outdated`: 17 packages behind (header excluded); none bumped.
- `npm run check` (after `npm ci`): Test Files 67 passed (67), Tests 574 passed
  (574), tsc build clean.
- Probe: `verify` check-run on main 2825cd6e: completed / success.
- Newly examined: PR #164 head/draft state; dev-audit drift 7 -> 5.

### 2026-12-22 — dev-only audit patches; production deploys stalled

Restarted branch from `origin/main` (0168e439). Only open PR is #164 (rebrand,
draft, updated 2026-12-15) — manual work, left untouched; no overlap. main's
only commits since the last entry are docs-only logs from this and the
unclaimed-quality routine.

- **Production is behind main (issue #174, confirmed still true).** Newest
  Railway and GitHub deployment is 44578a27 (#165, 2026-12-15 18:03Z), so the
  2026-12-16 `semver` fix (#166) is not live. Cause not established; needs the
  owner in the Railway dashboard. Nothing on Railway was changed.
- Lockfile-only: `minimatch` 11.0.9 -> 11.0.11 and `cross-spawn` 7.0.6 -> 7.1.2
  (both dev-only), via `npm audit fix --package-lock-only --before=2026-12-08`.
  `--before` avoids a minimatch release published the previous day. Integrity
  hashes match the registry.
- `npm audit`: 5 (1 low, 1 moderate, 3 critical) before, 3 (1 moderate,
  2 critical) after — the rest is vitest/tinypool and needs the vitest major;
  not taken. `npm audit --omit=dev`: found 0 vulnerabilities.
- `npm outdated`: 17 packages behind; none bumped.
- `npm run check` (after `npm ci`): Test Files 67 passed (67), Tests 574 passed
  (574), exit 0.
- Probes: `verify` check-run on main 0168e439 success. Quality-audit cron ran
  2026-12-21 14:00Z (207 published, 0 needing work, 1 parked, 30 missing
  phone).
- **Discovery is failing: `Brave Search failed with HTTP 402`.** Worker logs for
  2026-11-23 to 2026-12-22 show 12 such errors a day (4 runs x 3 attempts) on
  23-30 November and again from 8 December to today. Completed discovery jobs
  (4 a day) appear only on 1-7 December. That pattern suggests a monthly Brave
  credit running out (inference, account not checked). Needs the owner: top up
  or raise the Brave plan. No code change. Other worker jobs still complete.
- Correction: an earlier draft of this entry (merged in #175) said there were no
  warn/error log lines. The query filtered on Railway's `level`, which does not
  reflect pino's numeric level. Filter on `@level>=40` / `@level>=50` instead.
- Newly examined: Railway deployment list, cron and worker logs.
- Independent review: Codex code review completed on 9f3bf929 (PR #175) with no
  findings, plus a cold self-review of the lockfile diff and a registry
  integrity/dependency comparison.

### 2026-12-23 — operator now reports a failing AI supervisor (PR #180)

Restarted the branch from `origin/main` (75dab2b8). Only other open PR is #164
(rebrand, draft, head 39bc0f47, unchanged since 2026-12-15) — manual work, left
untouched. The other routines' docs and `claude/supplier-bot-operator` were read
only.

- **PR #180** (second half of #179): four failed AI cycles in a row are now an
  alert in the daily operator run, sent when first seen, then weekly and
  alongside other notifications. `docs/OPERATOR.md` now says to filter Railway
  logs on `@level>=40` / `>=50`: `level=error` returned 0 for 2026-12-22 09:00
  to 2026-12-23 09:06 UTC although jobs were failing, and today's operator run
  reported 0 errors. The fix takes effect from `main`; no Railway deploy needed.
- **Still broken, owner only** (read-only check this run): deploys stalled, all
  three bot services last deployed 44578a27 on 2026-12-15 (#174); Brave Search
  HTTP 402 on the latest run, 2026-12-23 08:43 UTC (#177); OpenAI HTTP 401 at
  2026-12-23 05:23 UTC (#179).
- `npm audit`: 3 (1 moderate, 2 critical), vitest/tinypool only, needs the major
  bump; `npm audit --omit=dev`: found 0 vulnerabilities. `npm outdated`: 17
  packages behind; none bumped.
- `npm run check`: Test Files 67 passed (67), Tests 584 passed (584), build ok.
- Review: two independent subagent reviews plus Codex on the first commit; their
  findings on reminder timing and budget skips are fixed. The last small fix
  (reminder clock, fetch depth 40) had a self-review only.
- Newly examined: operator code and run report, Railway error logs.


### 2026-12-24 — issue #181 checked: not a bug; regression test added

Inspected `origin/main` e65cd9c9 (merged into this branch). Only other open PR is #164 (rebrand,
last updated 2026-12-15) — manual work, left untouched.
`claude/supplier-bot-operator` (committed today) was read only.

- **#181 does not happen.** It assumed a failed operator run's log becomes the
  next run's `previous`, losing the weekly supervisor reminder clock.
  `loadPreviousRun` skips logs with `settings: null`, which every `failureLog()`
  has. Added a test for failing supervisor, failed run, failing supervisor; it
  passes on current code and fails if that `settings` guard is removed.
- **Still broken, owner only** (checked this run): newest Supplier-Bot
  deployments are still 44578a27 from 2026-12-15 (#174); Brave Search HTTP 402 on
  every attempt through 2026-12-24 08:43 UTC (#177); operator report
  2026-12-24 08:08 shows the supervisor `call_failed` for 40+ cycles (#179).
  #183 (two wrong profiles still published) is left to the owner: the unpublish
  was denied to another routine, so this one did not attempt it.
- That operator report lists both services as `SUCCESS` although they run
  9-day-old code: a deploy status check does not show a stalled deploy.
- `npm audit`: 3 (1 moderate, 2 critical), vitest/tinypool only, needs the major
  bump; `npm audit --omit=dev`: found 0 vulnerabilities. `npm outdated`: 17
  packages behind; none bumped.
- `npm run check`: Test Files 67 passed (67), Tests 585 passed (585), build ok.
- Probes: `verify` check-run on main e65cd9c9 success. Quality-audit cron
  2026-12-23 14:01Z: 207 published, 0 needing work, 1 parked, 30 missing phone.
- Review: self-review only (test and docs, no source change).

### 2026-12-25 — operator now alerts on refused discovery (PR #186)

Inspected `origin/main` 6e39f017. Only other open PR is #164 (rebrand, head
unchanged in scope since 2026-12-15) — manual work, left untouched. The other
routines' branches were read only.

- **PR #186**: the operator raises `discovery_failing` when Railway error samples
  show no Brave key or Brave HTTP 401/402/403; first sight, then weekly. Today's
  08:08 operator report showed this only as "12 error log lines", "Notify owner:
  No". It depends on the Operator routine putting `err.message` in
  `recentErrors.samples` (`docs/OPERATOR.md`); today's real run log matches.
- Independent review: a cold subagent review found five problems (partial sample
  read as recovery, long or message-only samples, alert lost when the control API
  is unreadable, missing key); all addressed.
- **Still broken, owner only** (checked this run): newest Supplier-Bot bot
  deployments are still 44578a27 from 2026-12-15 (#174); Brave 402 on the latest
  run, 2026-12-25 08:43 UTC (#177); OpenAI 401 at 05:23 UTC (#179). #183 (two
  wrong profiles) left to the owner. Railway also shows an environment patch
  staged since 2026-11-07; not examined or applied.
- `npm audit`: 3 (1 moderate, 2 critical), vitest/tinypool only, needs the major
  bump. `npm outdated`: 17 packages behind; none bumped.
- `npm run check`: Test Files 67 passed (67), Tests 597 passed (597), build ok.
- Probes: `verify` check-run on main 6e39f017 success. Quality-audit cron
  2026-12-24 14:04Z: 207 published, 0 needing work, 1 parked, 30 missing phone.

### 2026-12-26 — ineligible candidates now back off to 6h

Inspected `origin/main` ac17f738. Only other open PR is #164 (rebrand), left
alone. #187 (other routine, merged 2026-12-25 18:11) not touched; other branches
not modified.

- `retryAt` bounded its exponent at 8, so the documented 6h cap was really
  2h8m. Production logs showed about 537 "marked ineligible" lines in 130
  minutes (507 `compliance_block`). Only `ineligible` now reaches 6h; `failed`
  stays at about 2h so an EventFlow outage does not delay publishing further.
  Side effect: a candidate unblocked without a recrawl (e.g. a lowered quality
  floor) can now wait up to 6h to be sent. No caps, gates or thresholds changed.
- Independent review: a cold subagent review passed the first version (6h for
  both paths) and flagged the outage delay; the change was narrowed to
  `ineligible`; Codex then reviewed that final diff (aa38808) with no findings.
- `npm audit`: 3 (1 moderate, 2 critical); `--omit=dev`: 0. `npm outdated`: 17
  packages behind; none bumped.
- `npm run check`: Test Files 69 passed (69), Tests 605 passed (605), build ok.
- **Still broken, owner only** (checked this run): newest deployments are still
  2026-12-15 (#174), so this fix is not live; Brave 402 on the latest run,
  2026-12-26 08:43 UTC (#177); OpenAI 401 at 05:23 UTC (#179). A staged Railway
  environment patch from 2026-11-07 is still pending; not examined. #183 left to
  the owner.
- Probe: quality-audit cron 2026-12-25 14:02Z: 207 published, 0 needing work,
  1 parked, 30 missing phone.

### 2026-12-27 — missing profile path now backs off (PR #190, merged)

Inspected `origin/main` 4e0e6d22 before the change; 7277a6ac after merge. Only
other open PR is #164 (rebrand), left alone. `claude/supplier-bot-operator` (ran
today) was read only; its code and alert were not changed.

- **PR #190**: a send answered without a public profile path now backs off like
  other failed sends (30s doubling to about 2h). No such error appears in worker
  logs since 2026-12-20, so this is preventive.
- `npm run check`: Test Files 70 passed (70), Tests 606 passed (606).
- Review: cold subagent review and Codex on fcc3e9d4, no findings; `verify` and
  GitGuardian passed on that head, `verify` passed on main after merge.
- `npm audit`: 3 (1 moderate, 2 critical), dev-only (`--omit=dev`: 0).
  `npm outdated`: 17 packages behind; none bumped.
- Probe: quality-audit cron 2026-12-26 14:03Z: 207 published, 0 needing work,
  1 parked (needing work), 30 missing phone.
- **Still broken, owner only** (checked this run): newest control and worker
  deployments are still 44578a27 from 2026-12-15 (#174), so nothing merged since
  is live; Brave 402 at 08:43 UTC today (#177); the supervisor is still
  `call_failed` (#179).


### 2026-12-28 — production offline; operator now alerts on removed deployments (PR #193, merged)

Inspected `origin/main` f444139e before the change, 0c166142 after merge. Only
other open PR is #164 (rebrand, draft) — manual work, left untouched.
`claude/supplier-bot-operator` (ran today) was read only.

- **Production is offline** since about 2026-12-27 19:30 UTC: the site and
  Supplier-Bot control returned 404 `Application not found` between 09:05 and 09:20 UTC today.
  Tracked in rhysllwydlewis/EventFlow#1980; the owner was sent a notification.
  Owner only: check Railway notices and billing, redeploy databases first, then
  apps from current `main`, then check the data. Nothing on Railway was changed.
- **PR #193**: the operator now alerts on a `REMOVED` control or worker
  deployment, and writes a log and alert when the control host cannot be reached
  (it used to exit with neither). Reporting only.
- `npm run check`: Test Files 70 passed (70), Tests 610 passed (610).
- Review: Codex on d583b875, no findings; cold subagent reviews of d583b875 and
  4e0bdb77, findings fixed; the last small fix (3d2a9d5a) had self-review only.
  `verify` and GitGuardian passed on that head; `verify` passed on main.
- `npm audit`: 3 (1 moderate, 2 critical), vitest/tinypool only, needs the major
  bump; `npm audit --omit=dev`: 0. `npm outdated`: 17 packages behind; none bumped.
- Probe: newest GitHub deployment is still 44578a27 (2026-12-15, #174). #177 and
  #179 (Brave 402, OpenAI 401) cannot be rechecked while the bot is offline.
- Left alone: a staged Railway environment patch from 2026-11-07; #183.

### 2026-12-29 — operator recovery check tightened (PR #196, merged); production still offline

Inspected `origin/main` e79edde7 before the change, b2624ed1 after merge. Only
other open PR is #164 (rebrand) — manual work, left untouched.
`claude/supplier-bot-operator` (ran today) was read only.

- **PR #196**: an empty Railway error window only counts as discovery recovery
  when Brave has also returned results in the current UTC day. Reporting only.
- `npm run check`: Test Files 70 passed (70), Tests 611 passed (611), build ok.
  The new test fails without the fix.
- Review: Codex on 7a0472c8 (no findings) and a cold subagent review (two
  low-severity limits, recorded in the PR and `docs/OPERATOR.md`); the final
  one-line docs edit was self-reviewed. `verify` and GitGuardian passed on head
  cfcf886e; `verify` passed on main.
- **Still broken, owner only**: every production service in the Railway EventFlow
  project is offline, databases included (checked about 09:06 UTC);
  `event-flow.co.uk` returns 404 `Application not found`
  (rhysllwydlewis/EventFlow#1980). The staged patch from 2026-11-07 is still
  there; Railway reports no changes in it. Nothing on Railway was changed.
- `npm audit`: 3 (1 moderate, 2 critical), vitest/tinypool, needs the major bump.
  `npm outdated`: 17 packages behind; none bumped.
- Probe: the Railway environment status above; operator run 2026-12-29 08:08 UTC
  also reports control and worker `REMOVED`.

### 2026-12-30 — dev-only minimatch patch (PR #200); production still offline

Inspected `origin/main` 64eda13b. Only other open PR is #164 (rebrand, draft) —
manual work, left untouched. The other routine's image-extraction change (#198,
2026-12-29) was not touched.

- **PR #200**: lockfile-only `npm audit fix` for a new dev-only `minimatch`
  advisory. Resolved with `--before=2026-12-27`, because the newest fixed
  release was under a day old.
- `npm run check`: Test Files 71 passed (71), Tests 629 passed (629), build ok.
- Review: cold subagent review of 19763238, no findings.
- `npm audit`: 4 before the patch, 3 after (1 moderate, 2 critical,
  vitest/tinypool, needs the major bump); `--omit=dev`: 0. `npm outdated`: 17
  packages behind; none bumped.
- Probe: all 8 services in the Railway EventFlow production environment report
  `offline` (about 09:10 UTC) and `event-flow.co.uk` returns 404. All four
  volumes are still listed. rhysllwydlewis/EventFlow#1980 is still open with no
  comments. Nothing on Railway was changed.
- Newly examined: the Railway volume list; control auth, the Mongo lease and the
  hard-reset collection list (no defects found).

### 2026-12-31 — dev-only js-yaml patch; production still offline

Inspected `origin/main` f69c0133. Only other open PR is #164 (rebrand) —
manual work, left untouched. The other routines' changes (#202 merged
2026-12-30, the 2026-12-31 operator run) were read only.

- Lockfile-only `npm audit fix`: `js-yaml` 4.3.2 to 4.3.3 (GHSA-2xrw-5p2q-h55j,
  high, dev-only via eslint; 4.3.3 was published 2026-12-06).
- `npm run check`: Test Files 72 passed (72), Tests 631 passed (631), build ok.
- Review: cold subagent review of 388287c7, no findings.
- `npm audit`: 4 before the patch, 3 after (1 moderate, 2 critical, vitest
  toolchain); `--omit=dev`: 0. `npm outdated`: 17 packages behind; none bumped.
- Possible next item (from the reviewer, not verified): the vitest advisories may
  be fixed in 4.1.x, so vitest 5 may not be needed. Either way it is a major bump
  from `^3.2.0`.
- **Still broken, owner only**: all 8 services in Railway EventFlow production
  report `offline` (about 09:05 UTC) and `event-flow.co.uk` returns 404
  (rhysllwydlewis/EventFlow#1980, open). The 2026-11-07 staged patch is still
  there with no changes listed. Nothing on Railway was changed.
- Probe: the Railway status above; operator run 2026-12-31 08:08 UTC also reports
  control and worker `REMOVED` and login HTTP 404.
- Newly examined: the `js-yaml` advisory and that operator run report.

### 2027-01-01 — vitest 4.1.12 (PR #205); production still offline

Inspected `origin/main` b2d98040. Only other open PR is #164 (rebrand) — manual
work, left untouched.

- **PR #205**: vitest 3.2.7 to 4.1.12, clearing the last 3 dev-only advisories
  (2 critical `tinypool`, 1 moderate `@vitest/mocker`). Vite stays 7.3.8; no
  production package changes.
- npm 10.9.9 crashes resolving this upgrade (`reading 'edgesOut'`), so the
  lockfile was written with `npx npm@11`; `npm ci` on npm 10 installs it cleanly.
- `npm run check`: Test Files 72 passed (72), Tests 631 passed (631), build ok.
- Review: cold subagent review and Codex on d5fb3ea, no findings.
- `npm audit`: 3 before, 0 after. `npm outdated` (before): 17 packages behind;
  only vitest bumped.
- **Still broken, owner only**: all 8 services in Railway EventFlow production
  report `offline` (about 09:05 UTC) and `event-flow.co.uk` returns 404
  (rhysllwydlewis/EventFlow#1980, open). `supplier-bot-mongo` carries 1 warning
  (not examined). The 2026-11-07 staged patch is still there with no changes
  listed. Nothing on Railway was changed.
- Probe: the Railway status above; newest GitHub deployment is still 44578a27
  (2026-12-15); `verify` on b2d98040 success.
- Newly examined: vitest 4 behaviour against the existing tests; the 2026-12-30
  comment on EventFlow#1980.

### 2027-01-02 — robots.txt matching fixed (PR #207, merged); production still offline

Inspected `origin/main` 8fbf980a. Only other open PR was #164 (rebrand) — manual
work, left untouched. The other routine's areas (image and viewer-page media,
quality audit) were not changed.

- **PR #207**: robots.txt rules now match across percent-encodings (before,
  `Disallow: /café` did not block the crawled URL), and `*` wildcards no longer
  use a backtracking regex that a hostile file could use to stall the worker.
  The new encoding pass can only block more. An `Allow` written in another
  encoding still does not override a `Disallow`.
- `npm run check`: Test Files 72 passed (72), Tests 634 passed (634), build ok.
- Review: cold subagent review of 6d443de (findings fixed in 09aada9), Codex on
  09aada9 with no findings; `verify` and GitGuardian passed on that head.
- `npm audit`: 0 (`--omit=dev`: 0). `npm outdated`: 17 packages behind; none
  bumped.
- The 2027-01-01 flaky test note: the unpublish and quality-audit test files
  passed 60 of 60 shuffled runs on 8fbf980a; cause still not found.
- **Still broken, owner only**: all 8 services in Railway EventFlow production
  report `offline` (about 09:08 UTC) and `event-flow.co.uk` returns 404
  (rhysllwydlewis/EventFlow#1980, open). The 2026-11-07 staged patch is still
  there with no changes listed. Nothing on Railway was changed.
- Probe: the Railway status above; newest GitHub deployment is still 44578a27
  (2026-12-15).
- Newly examined: `src/crawler/robots.ts`, `safe-fetch.ts`, the manual seed
  service and `utils/url.ts`.
