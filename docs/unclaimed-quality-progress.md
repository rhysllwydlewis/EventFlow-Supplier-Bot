# Unclaimed Profile Quality Assistant — handoff

Running handoff file for the automated unclaimed-profile quality routine:
mandate, merge/write policy, backlog, a "discovered along the way" list, and
a dated session log. Trust this file over your own assumptions — correct
any entry you find wrong rather than leaving it for a cold session to chase
it.

## Important: this repo is not idle — you are not alone here

Same warning as `docs/devops-assistant-progress.md`: active manual Claude
Code sessions (a different account) also work on this repo. Before touching
anything, check `git log --oneline -20` and open PRs for activity in the
last ~24 hours; leave an area alone this cycle if it looks mid-iteration.

## Mandate

The daily discovery/crawl/publish pipeline creates good candidates overall,
but some published unclaimed profiles are genuinely incomplete: missing
cover or gallery photos, packages with no photo, or thin description/
contact/tag data. This routine's job is to find and fix those — on both
newly-published and long-published profiles — using only real data found on
the supplier's own site. Never invent, guess, or stock-photo a fix; if
nothing real is found for a gap, leave it and log it.

This is a distinct job from `docs/devops-assistant-progress.md`'s general
bug-hunt sweep: that routine finds and fixes problems in this repo's code.
This routine finds and fixes problems in already-published supplier *data*,
using this repo's existing crawl/extraction code as a tool, not something to
change unless a real bug in it is the reason a gap can't be closed.

**First run: build the capability, don't hand-run it from chat.** There is
no re-enrichment workflow yet. Build it properly, the same way
`eventflow-ingestion.service.ts` wraps the create/refresh endpoint:

1. A new `eventflow-quality-audit.service.ts` (or similar) that calls the
   new EventFlow endpoint `POST /api/v1/internal/supplier-bot/suppliers/audit-queue`
   (HMAC-signed exactly like the existing ingestion/lookup/unpublish calls,
   same `EVENTFLOW_BOT_HMAC_SECRET`). It returns a worst-first, capped batch
   of published unclaimed profiles with real gaps already computed
   (missing cover/gallery images, packages with a placeholder photo, thin
   description, missing phone/email/tags) — don't re-derive completeness
   rules client-side, the endpoint's `gaps` object is the source of truth.
2. A script (`src/scripts/audit-unclaimed-quality.ts`, matching the existing
   `phase3-validation-report.ts` convention) that: pulls the queue, re-crawls
   each flagged supplier's own website with the existing crawler/extraction
   pipeline (respecting `docs/CRAWLER_POLICY.md` in full — same timeouts,
   same page caps, same public-network-only rules, same robots.txt
   compliance), and for any gap where real, better data is actually found,
   calls the existing `POST /api/v1/internal/supplier-bot/suppliers` refresh path
   (same `candidateId`, so it's the same idempotent update-in-place the
   ingestion pipeline already relies on) with only the improved fields.
3. Per-run cap: at most **10 suppliers** re-crawled and refreshed per run,
   regardless of how many the queue reports — this is on top of, not
   instead of, whatever daily crawl/cost ceilings `docs/AUTONOMY.md` and the
   existing circuit breakers already enforce for discovery. If those
   ceilings are already tight for the day, this routine's re-crawls count
   against them like any other crawl activity — check remaining budget
   before spending it here, and skip the cycle (log why) rather than push
   through a ceiling.
4. Every attempted fix — successful or not — gets one line in this file's
   session log: supplier id/website, which gaps were targeted, what was
   found (or "nothing real found, skipped"), and what was actually written
   back.

Once that capability exists, later runs just use it: pull the queue, work
the cap, log the results. Only touch the audit/fix code itself again if a
real defect in it is blocking real fixes.

## Write policy — read this every run

Two different kinds of change happen here, with different rules:

**Code changes to this repo** (the audit service/script above, or fixing a
real bug found while building or running it): full autonomous merge
authority, same discipline as `docs/devops-assistant-progress.md`:

1. Implement the change.
2. Run the test suite. If red, diagnose and fix the real cause, repeat
   until green.
3. Once green, stop and independently re-review the whole diff as if it
   were a stranger's PR handed to you cold — bugs, edge cases, security
   issues (this code holds and uses `EVENTFLOW_BOT_HMAC_SECRET` — never log
   it, never widen what it's sent to), anything the implementation pass
   would be biased to miss.
4. Fix everything that review turns up, push, re-run tests to green again.
5. Merge the pull request yourself.

**Live supplier-data writes** (the actual re-crawl-and-refresh fixes): not a
PR — these go straight to production data via the existing HMAC-signed
refresh endpoint, the same way the normal publish pipeline already writes
this data. That means the per-run cap above and the "only real data, never
invented" rule are the entire safety net for this path — there is no
review-before-merge step for an individual fix the way there is for code.
Treat picking what counts as "real, better data" conservatively: prefer
skipping a gap over writing something you're not confident is accurate and
current on the supplier's own site right now.

Leave a PR open instead of merging code, or skip a supplier instead of
writing a fix, only when: tests cannot honestly be made green after real
effort; the work needs something this routine cannot do itself (money,
credentials, real external legal sign-off); or a re-crawl finds the
supplier's site has materially changed in a way that suggests the whole
profile (not just a missing photo) may now be wrong — flag that in the
backlog for a human rather than guessing.

## Owner clarifications (2026-10-10) — these override earlier assumptions

- **Unclaimed profiles are the point.** Having many unclaimed, reasonably complete profiles is the intended function (a head start for suppliers who later claim them, and more content for the site). Never unpublish or alter a profile merely because it is unclaimed or incomplete — improve it.
- **Job = raise quality of low-quality unclaimed profiles:** fill missing cover/gallery/profile photos, missing info, and (new scope) packages that can be created from real information on the supplier's own website, always within EventFlow's existing structure and the never-invent rule.
- **Second job = fine line of defence.** EventFlow is a UK site. A profile that is clearly wrong — not in the UK, not a real supplier, or otherwise should not exist — may be removed (unpublish via the signed `/suppliers/<id>/unpublish` endpoint) without asking. Verify on the supplier's own site first and put the evidence in the unpublish reason and the session log. When it is merely incomplete, fix it; when unsure whether it is wrong, leave it and log it.
- **Directory sites are allowed as data sources** (owner, 2026-10-10): not every supplier has its own site; profiles on PopTop, DesignMyNight etc. may be used — any means within `docs/CRAWLER_POLICY.md` (public pages, robots.txt honoured) — provided *you judge the information correct, current, relevant and good enough*; otherwise skip and log. The data must be about that one supplier: a listing/roundup page ("best venues in Cardiff", `/near-me/…`) describes many businesses and must never be mined for one supplier's phone/photos. Find the supplier's own single-business profile page instead. Do not unpublish directory-sourced profiles; fix them.
- Discovery change: #88 blocked 13 directory domains; reverted by #89 (listing *paths* stay rejected, domains do not).

## Backlog

- [x] First run: build the audit-queue service + `audit-unclaimed-quality.ts`
      script per the Mandate above, with real tests (mocked HTTP for the
      EventFlow endpoint calls, same pattern as the existing ingestion
      service's tests). Merged in
      [#64](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/64).
      **Not yet run against the live queue** — see 2026-09-16's session log
      entry for why, and pick this up first next session.
- [x] `missingTags`/`missingDescription`-adjacent: give the crawler/extraction
      pipeline a real, deterministic way to extract a services/tags list.
      Done via JSON-LD `serviceType`/`makesOffer` only (a page's `<meta
      name="keywords">` was tried and deliberately dropped again — see
      "Discovered along the way" below) in
      [#65](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/65).
      `audit-unclaimed-quality.ts` no longer unconditionally skips
      `missingTags`. **Not yet exercised against the live queue** — same
      credentials gap as the rest of this routine, see today's session log.
- [x] `packagesMissingPhotos`: gave it a real, conservative deterministic
      matcher (`src/services/package-photo-matcher.ts`,
      `matchPackagePhotos`) instead of the unconditional skip — a recrawled
      photo is only ever attached to a named package when it was found on
      that exact package's own `sourceUrl` AND its alt text names every
      significant word of the package's title. Also added the `image`
      field `ShadowProfile.packages` never had. Merged in
      [#68](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/68).
      **Not yet exercised against the live queue** — same credentials gap
      as the rest of this routine, see today's session log.
- [ ] New scope: build packages from real info on a supplier's own site where a profile has none/too few (needs design: extraction + EventFlow package schema; never invent prices).
- [ ] New scope: for profiles whose recorded website is a directory *listing* page (28-queue examples: designmynight best-private-hire-venues-cardiff, poptop catering category, wedding-caterers.co.uk/near-me/cardiff, hirespace Cardiff-Venue-Hire, ukweddingservices wedding-caterers/cardiff, encoremusicians hire/entertainers/swansea, ewegottalove venues-in-wales, hafodfarm supplier-directory), resolve the business's real single-profile page (search by name+town, e.g. Brave) and judge it before using it; mind image copyright/hotlinking.
- [x] (done 2026-10-10 via Railway cron service) Run `npm run audit:unclaimed-quality` for real once the deployed
      environment's credentials are available in whatever session picks this
      up, and log the actual results here.

- [ ] Detect dead photo URLs (non-200 or non-image) on published unclaimed
      profiles, in EventFlow's audit queue or in the audit script, so they queue
      as missing cover/gallery. Needs design: robots.txt, budget, and the audit
      script only replaces a field EventFlow reports as a gap.

## Discovered along the way

- **The audit counts a photo URL as a photo without checking that it loads** (found
  2026-12-27). Hensol Castle's cover and gallery URLs return 404, yet the queue
  reports no cover or gallery gap. Backlog item below.

- EventFlow's `POST /api/v1/internal/supplier-bot/suppliers/audit-queue` endpoint
  (`routes/supplier-profile-safe.js` in the EventFlow repo) already existed
  before this session started work — merged there as PR #1672, ahead of this
  repo's own client/script. Worth checking the EventFlow-repo-side handoff
  doc (if one exists there) for whether that was itself built by an earlier,
  cold run of a similarly-named routine, since this file's own backlog still
  read "First run: build..." for both halves.
- **Endpoint paths need the `/api` prefix.** EventFlow mounts these routes under
  `/api` and `/api/v1` (the bot's own client calls `/api/v1/internal/supplier-bot/...`).
  The bare `/internal/supplier-bot/...` path returns 404 on production, while the
  prefixed path answers 401 unsigned and 200 when signed (checked 2026-11-23, with
  this environment's `EVENTFLOW_BOT_HMAC_SECRET` against `audit-queue`). Earlier
  versions of this file and of the routine prompt omitted the prefix.
- **"Needing work" excludes parked suppliers.** The audit script passes the
  suppliers it parked (cooldown after a no-fix attempt) as `excludeSupplierIds`,
  and EventFlow's `totalPublished` / `totalNeedingWork` cover only the rest. On
  2026-11-23 the cron logged 179 published / 2 needing work while the unfiltered
  figure was 208 / 31 (the 29 parked profiles, nearly all missing only a phone).
  The script now also reports `parked`, `totalPublishedIncludingParked`,
  `totalNeedingWorkIncludingParked` and `totalMissingPhone` when EventFlow sends
  them; read those, not the headline pair, to judge the real backlog. EventFlow
  also no longer scores a missing phone as a gap, so phone-only profiles leave the
  queue (the phone is still reported in `gaps.missingPhone`).
- This dev/build session's container only had `MONGODB_URI` and an
  `EVENTFLOW_OPS_BOT_HMAC_SECRET` (a differently-named credential, almost
  certainly for a separate ops/devops integration, not this bot's own
  `EVENTFLOW_BOT_HMAC_SECRET`) available in its environment — no
  `EVENTFLOW_INTERNAL_BASE_URL` and no `EVENTFLOW_BOT_HMAC_SECRET`. That
  meant a live run genuinely could not happen this session (see Mandate:
  "the work needs something this routine cannot do itself... credentials"
  is an explicit, listed reason to skip). Whatever session next has real
  access to the deployed environment's secrets should run the script for the
  actual first time and replace this note with a real result.
- A page's `<meta name="keywords">` looked like a reasonable second
  deterministic source for `missingTags` (the Backlog entry named it as an
  option) but was cut after an independent adversarial review of the first
  draft: unlike JSON-LD's `serviceType`/`makesOffer` (read from the one
  business object `extractStructuredBusinessFacts` already matches by
  `@type`/`name`), meta keywords are free text pooled from *every* crawled
  page with no tie to the actual business entity — a real vector for stale
  or SEO-stuffed terms that aren't necessarily what the business currently
  offers, on a write path with no human review before it reaches a live
  listing. If a future session wants to bring it back, it needs a real way
  to vet the terms (e.g. cross-referencing against the page's own visible
  text) rather than trusting the tag wholesale.
- `audit-unclaimed-quality.ts`'s run gate deliberately mirrors
  `eventflow-publication.service.ts`'s `publicationControlBlockReason`
  exactly (`runState === 'running'` and `mode === 'live'`, not just "not
  emergency_stopped") rather than the looser check this PR's first draft
  used — an adversarial re-review caught that the looser gate would have let
  a paused bot, or one still in shadow mode, still push real writes to
  production EventFlow. Keep this in mind if a future change to this
  script's gating is proposed: match the *strictest* existing live-write
  gate in this codebase, not just "not explicitly stopped".

- **hensolcastle's `missingTags` cannot be closed by the current audit, shadow
  profile or not** (checked 2026-12-26). Neither its home page nor `/weddings/`
  (2026-12-24) carries JSON-LD `serviceType` or `makesOffer`, the only tag
  sources the audit reads. Earlier log entries list a "hensolcastle shadow
  profile" as an owner action; do not ask for it on account of this gap.
  `/events/` could not be read, so re-check only if the site changes.

## Session log

**2026-09-16** — First run of this routine (scheduled, unattended).

- Read this file, checked `git log`/open PRs on both this repo and
  EventFlow for the last ~24h of manual activity (none touching this area)
  before starting.
- Found EventFlow's `audit-queue` endpoint already live on EventFlow `main`
  (PR #1672) — this repo's own client/script did not exist yet, so this was
  genuinely the "first run: build the capability" case the Mandate
  describes.
- Built `src/services/eventflow-quality-audit.service.ts`
  (`fetchAuditQueue`/`refreshEventFlowSupplierData`) and
  `src/scripts/audit-unclaimed-quality.ts`, with full test coverage,
  following the Write policy: implemented, tests green (406/406, 41 new),
  independently re-reviewed the whole diff adversarially via a separate
  agent pass, fixed everything that review found (the run-gate looseness,
  stale media-evidence provenance when patching an image field, a missing
  phone-length guard already applied on the same field elsewhere), tests
  green again, merged myself:
  [#64](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/64).
- The script deliberately skips `missingTags` and `packagesMissingPhotos`
  unconditionally this iteration — no reliable deterministic extraction
  path exists for either yet (see Backlog/"Discovered along the way"). It
  handles `missingCoverImage`, `missingGalleryImages`, `missingDescription`
  and `missingPhone` for real, only writing back when the recrawl finds
  something genuinely better than what's already there.
- **Could not run it against the live queue this session**: this
  container's environment has no `EVENTFLOW_INTERNAL_BASE_URL` or
  `EVENTFLOW_BOT_HMAC_SECRET` configured (see "Discovered along the way"),
  so there was no way to reach the real EventFlow instance or safely
  confirm which database `MONGODB_URI` here actually points to before
  writing bot-settings/crawl-budget counters to it. Per the Mandate's own
  listed exception ("the work needs something this routine cannot do
  itself... credentials"), stood down on the live-run portion rather than
  guess. Nothing was re-crawled, nothing was written to any supplier
  record, real or otherwise.
- **Still open for next time**: run `npm run audit:unclaimed-quality` for
  real in an environment with the actual production credentials, and log
  what the queue showed / what got fixed vs skipped and why. The two
  extraction-capability gaps above (tags/services, package-photo matching)
  are also still open and not this session's to solve speculatively.

**2026-09-16 (later run, scheduled, unattended)** — Picked up the
`missingTags` backlog item; live queue still blocked on credentials.

- Read this file, checked `git log`/open PRs on both this repo and
  EventFlow for the last ~24h of manual activity (none touching this area,
  and no open PRs on either repo) before starting.
- Re-checked this environment's credentials in case anything had changed
  since the last entry above: still `MONGODB_URI` and
  `EVENTFLOW_OPS_BOT_HMAC_SECRET` only, no `EVENTFLOW_INTERNAL_BASE_URL`
  wired to the right secret and no `EVENTFLOW_BOT_HMAC_SECRET` — confirmed
  by reading both this repo's `src/config/env.ts` (expects
  `EVENTFLOW_BOT_HMAC_SECRET`) and EventFlow's
  `middleware/supplierBotHmac.js` (reads that same name; `opsBotHmac.js` is
  the separate ops-assistant credential this environment actually has).
  Live re-crawl-and-refresh still cannot happen this session for the same
  reason as before — stood down on that portion again rather than guess.
- Rather than end the run with nothing done over a blocker already known
  and unchanged, picked up the next Backlog item that doesn't need live
  credentials: gave `missingTags` a real, deterministic fix path instead of
  its unconditional skip, per the open Backlog entry.
- Added `extractServiceTagsFromJsonLd` (`src/extraction/structured-data.ts`)
  and a `serviceTags` field on `BasicExtraction`
  (`src/extraction/basic-extractor.ts`), wired into
  `audit-unclaimed-quality.ts`'s `missingTags` handling. Followed the Write
  policy: implemented, tests green (417/417, 11 new/changed), independently
  re-reviewed the whole diff adversarially via a separate agent pass, which
  found two real risks in the first draft (mid-word truncation of an
  overlong JSON-LD value being written to a live listing; `<meta
  name="keywords">` as an unvetted, entity-unattributed fallback source —
  see "Discovered along the way"). Fixed both (drop overlong candidates
  instead of truncating; dropped meta-keywords as a source entirely), added
  more edge-case coverage (`makesOffer` as a single object, `@graph`-wrapped
  JSON-LD), tests green again, merged myself:
  [#65](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/65).
- `packagesMissingPhotos` is untouched — still needs real design, not a
  guess, per the Backlog.
- **Still open for next time**: same live-run credentials gap as every
  prior entry — needs `EVENTFLOW_BOT_HMAC_SECRET` (not
  `EVENTFLOW_OPS_BOT_HMAC_SECRET`) in whatever environment picks this up
  next. `packagesMissingPhotos` still needs real design work.

**2026-09-17** — Picked up the `packagesMissingPhotos` backlog item; live
queue still blocked on credentials.

- Read this file, checked `git log`/open PRs on both this repo and
  EventFlow for the last ~24h of manual activity before starting. Found one
  open PR on EventFlow (#1678, "Fix duplicate page-init scripts causing
  double contact-form submission", from the separate dev-ops routine,
  untouched by this change) and none on this repo — nothing mid-iteration
  in this routine's own area.
- Re-checked this environment's credentials: this session actually has
  `EVENTFLOW_INTERNAL_BASE_URL` now (new since the last two entries), but
  still only `EVENTFLOW_OPS_BOT_HMAC_SECRET`, not `EVENTFLOW_BOT_HMAC_SECRET`
  — confirmed against `src/config/env.ts`'s schema. Live re-crawl-and-refresh
  still cannot happen this session for the same reason as every prior entry
  — stood down on that portion again rather than guess against the wrong
  credential.
- Rather than end the run with nothing done over a blocker already known
  and unchanged, picked up the last open extraction-capability gap:
  `packagesMissingPhotos`. Traced how a package photo actually reaches a
  live EventFlow listing (`services/supplierBotMarketplaceParity.service.js`
  in the EventFlow repo) and found the real root cause this gap was never
  fixable before: `ShadowProfile.packages` had no `image` field at all, so
  every package this bot ever sent had `item.image` undefined, and EventFlow
  always fell back to round-robining a package's photo across the
  supplier's generic images rather than a photo of that specific package.
- Added the `image` field to the packages schema, and
  `src/services/package-photo-matcher.ts` (`matchPackagePhotos`): a
  recrawled photo is only attached to a named package when it was found on
  that exact package's own `sourceUrl` AND its alt text names every
  significant word of the package's title — both signals required, per the
  design questions this Backlog entry originally posed. Wired into
  `audit-unclaimed-quality.ts`'s `packagesMissingPhotos` handling.
- Followed the Write policy: implemented, tests green (428/428, 11
  new/changed), typecheck and lint clean, independently re-reviewed the
  whole diff adversarially via a separate agent pass. That review found one
  real bug: the first draft keyed matched photos by package *name* and
  applied them back by name too, so two packages sharing a name (e.g. two
  different "Silver Package" offerings on different pages) would have had
  their photos swapped or collapsed onto a single winner. Fixed by keying
  matches on each package's array position instead, added a regression test
  covering the same-name/different-page case directly, tests green again
  (428/428), merged myself:
  [#68](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/68).
- The review's other note (single-significant-word titles like "Silver
  Package"/"Gold Package" are the norm for this domain, not the edge case,
  so page-locality is doing most of the real work once title tokens reduce
  to one word) is a design limitation, not a bug — accepted as a
  documented residual risk in the matcher's own comments, consistent with
  how single-signal alternatives were already rejected elsewhere in this
  file. A future session could strengthen it further (e.g. requiring
  candidate-photo uniqueness on the page, or a higher score floor) if it
  turns out to matter once this runs against real data.
- **Still open for next time**: same live-run credentials gap as every
  prior entry — needs `EVENTFLOW_BOT_HMAC_SECRET` specifically (not
  `EVENTFLOW_OPS_BOT_HMAC_SECRET`, and now that
  `EVENTFLOW_INTERNAL_BASE_URL` is present, the bot secret is the only
  missing piece) in whatever environment picks this up next. All four
  extraction-capability gaps this routine originally opened with are now
  closed (`missingTags`, `missingDescription`/cover/gallery, `missingPhone`,
  `packagesMissingPhotos`) — the only remaining backlog item is running the
  script for real once credentials allow it.

**2026-10-01** — Scheduled, unattended run; live queue still blocked on credentials.

- Checked `git log origin/main` (nothing in the last 24h) and open PRs
  (only #73, the dev-ops routine's safety-ceiling tests + acquisition-slot
  release fix, left open for human review; not in this routine's area).
- Re-checked this environment's credentials: `MONGODB_URI`,
  `EVENTFLOW_INTERNAL_BASE_URL` and `EVENTFLOW_OPS_BOT_HMAC_SECRET` are
  present; `EVENTFLOW_BOT_HMAC_SECRET` (what `src/config/env.ts` requires)
  is still absent. Did not substitute the ops secret — it is a different
  credential for a different integration. Nothing was fetched, re-crawled
  or written; no crawl budget was spent.
- Code backlog is empty; nothing to build speculatively.
- **Still open**: the only remaining backlog item — run
  `npm run audit:unclaimed-quality` once `EVENTFLOW_BOT_HMAC_SECRET` is
  provided to this routine's environment.

**2026-10-02** — Scheduled, unattended run; live queue still blocked on credentials.

- `git log origin/main` shows nothing in the last ~30h; no mid-iteration work in this area.
- Credentials re-checked: `MONGODB_URI`, `EVENTFLOW_INTERNAL_BASE_URL` and
  `EVENTFLOW_OPS_BOT_HMAC_SECRET` present; `EVENTFLOW_BOT_HMAC_SECRET` still
  absent. Did not substitute the ops secret. Nothing fetched, re-crawled or
  written; no crawl budget spent.
- **Still open**: provide `EVENTFLOW_BOT_HMAC_SECRET` to this routine's
  environment, then run `npm run audit:unclaimed-quality`.

**2026-10-03** — Scheduled, unattended run; live queue still blocked on credentials.

- `git log origin/main` shows nothing in the last ~30h; no mid-iteration work in this area.
- Credentials re-checked: `MONGODB_URI`, `EVENTFLOW_INTERNAL_BASE_URL` and
  `EVENTFLOW_OPS_BOT_HMAC_SECRET` present; `EVENTFLOW_BOT_HMAC_SECRET` still
  absent (4th consecutive run). Did not substitute the ops secret. Nothing
  fetched, re-crawled or written; no crawl budget spent.
- **Still open**: provide `EVENTFLOW_BOT_HMAC_SECRET` to this routine's
  environment, then run `npm run audit:unclaimed-quality`.

**2026-10-04** — Scheduled, unattended run; live queue still blocked on credentials.

- `git log --all` shows only a dev-ops handoff update (2026-10-03 09:05) in the last ~30h; nothing mid-iteration in this area.
- Credentials re-checked: `MONGODB_URI`, `EVENTFLOW_INTERNAL_BASE_URL` and
  `EVENTFLOW_OPS_BOT_HMAC_SECRET` present; `EVENTFLOW_BOT_HMAC_SECRET` still
  absent (5th consecutive run). Did not substitute the ops secret. Nothing
  fetched, re-crawled or written; no crawl budget spent.
- **Still open**: provide `EVENTFLOW_BOT_HMAC_SECRET` to this routine's
  environment, then run `npm run audit:unclaimed-quality`.

**2026-10-05** — Scheduled, unattended run; live queue still blocked on credentials.

- `git log --all` shows only a dev-ops handoff update (2026-10-04 09:05) in the last ~30h; nothing mid-iteration in this area.
- Credentials re-checked: `MONGODB_URI`, `EVENTFLOW_INTERNAL_BASE_URL` and
  `EVENTFLOW_OPS_BOT_HMAC_SECRET` present; `EVENTFLOW_BOT_HMAC_SECRET` still
  absent (6th consecutive run). Did not substitute the ops secret. Nothing
  fetched, re-crawled or written; no crawl budget spent.
- **Still open**: provide `EVENTFLOW_BOT_HMAC_SECRET` to this routine's
  environment, then run `npm run audit:unclaimed-quality`.

**2026-10-06** — Scheduled, unattended run; live queue still blocked on credentials.

- `git log --all` shows only dev-ops activity (PR #73 merged 2026-10-05, handoff update) in the last ~30h; nothing mid-iteration in this area.
- Credentials re-checked: `MONGODB_URI`, `EVENTFLOW_INTERNAL_BASE_URL` and
  `EVENTFLOW_OPS_BOT_HMAC_SECRET` present; `EVENTFLOW_BOT_HMAC_SECRET` still
  absent (7th consecutive run). Did not substitute the ops secret. Nothing
  fetched, re-crawled or written; no crawl budget spent.
- **Still open**: provide `EVENTFLOW_BOT_HMAC_SECRET` to this routine's
  environment, then run `npm run audit:unclaimed-quality`.

**2026-10-07** — Scheduled, unattended run; live queue still blocked on credentials.

- `git log --all` shows only dev-ops activity (PR #85 merged 2026-10-06, handoff update) in the last ~30h; nothing mid-iteration in this area.
- Credentials re-checked: `MONGODB_URI`, `EVENTFLOW_INTERNAL_BASE_URL` and
  `EVENTFLOW_OPS_BOT_HMAC_SECRET` present; `EVENTFLOW_BOT_HMAC_SECRET` still
  absent (8th consecutive run). Did not substitute the ops secret. Nothing
  fetched, re-crawled or written; no crawl budget spent.
- **Still open**: provide `EVENTFLOW_BOT_HMAC_SECRET` to this routine's
  environment, then run `npm run audit:unclaimed-quality`.

**2026-10-08** — Scheduled, unattended run; live queue still blocked on credentials.

- `git log --all` shows only dev-ops activity (PR #86 merged, handoff update) in the last ~30h; no open PRs; nothing mid-iteration in this area.
- Credentials re-checked: `MONGODB_URI`, `EVENTFLOW_INTERNAL_BASE_URL` and
  `EVENTFLOW_OPS_BOT_HMAC_SECRET` present; `EVENTFLOW_BOT_HMAC_SECRET` still
  absent (9th consecutive run). Did not substitute the ops secret. Nothing
  fetched, re-crawled or written; no crawl budget spent.
- **Still open**: provide `EVENTFLOW_BOT_HMAC_SECRET` to this routine's
  environment, then run `npm run audit:unclaimed-quality`.

**2026-10-09** — Scheduled, unattended run; live queue still blocked on credentials.

- `git log --all` shows only dev-ops activity (handoff update 2026-10-08 09:06) in the last ~30h; nothing mid-iteration in this area.
- Credentials re-checked: `MONGODB_URI`, `EVENTFLOW_INTERNAL_BASE_URL` and
  `EVENTFLOW_OPS_BOT_HMAC_SECRET` present; `EVENTFLOW_BOT_HMAC_SECRET` still
  absent (10th consecutive run). Did not substitute the ops secret. Nothing
  fetched, re-crawled or written; no crawl budget spent.
- **Still open**: provide `EVENTFLOW_BOT_HMAC_SECRET` to this routine's
  environment, then run `npm run audit:unclaimed-quality`.

**2026-10-10** — Scheduled, unattended run; live queue still blocked on credentials.

- `git log --all` shows only the prior routine's own log entry and a dev-ops handoff update (2026-10-09) in the last ~30h; no open PRs; nothing mid-iteration in this area.
- Credentials re-checked: `MONGODB_URI`, `EVENTFLOW_INTERNAL_BASE_URL` and
  `EVENTFLOW_OPS_BOT_HMAC_SECRET` present; `EVENTFLOW_BOT_HMAC_SECRET` still
  absent (11th consecutive run). Did not substitute the ops secret. Nothing
  fetched, re-crawled or written; no crawl budget spent.
- **Still open**: provide `EVENTFLOW_BOT_HMAC_SECRET` to this routine's
  environment, then run `npm run audit:unclaimed-quality`.

**2026-10-10 (second run, scheduled, unattended)** — Credential gap partly closed; live run still not possible.

- `git log --all` shows only this routine's own earlier entry and a dev-ops handoff update; no open PRs; nothing mid-iteration in this area.
- **New:** `EVENTFLOW_BOT_HMAC_SECRET` is now present in the environment (first time in 12 runs), alongside `EVENTFLOW_INTERNAL_BASE_URL`, `EVENTFLOW_OPS_BOT_HMAC_SECRET` and `MONGODB_URI`.
- Built `dist/` and ran `npm run audit:unclaimed-quality`. It exits immediately at env validation: `REDIS_URL`, `CONTROL_ADMIN_KEY` and `CONTROL_SESSION_SECRET` are required by `src/config/env.ts` and are not set here. None are used by the audit path itself, but I did not invent placeholder values to get past validation.
- `MONGODB_URI` points at a Railway proxy host (`hayabusa.proxy.rlwy.net`) with no database name in the path. The script reads bot settings and writes crawl-budget counters and shadow profiles to it. A read-only listing of databases/collections to confirm it is the bot's own database was denied by the permission classifier, and I did not work around that. Same unresolved question as the 2026-09-16 entry.
- Nothing fetched from the audit queue, nothing re-crawled, nothing written; no crawl budget spent.
- **Still open:** provide `REDIS_URL`, `CONTROL_ADMIN_KEY` and `CONTROL_SESSION_SECRET` (or make `env.ts` not require them for scripts — a reasonable small code fix for a future session), and confirm `MONGODB_URI` targets the bot's database. Then run `npm run audit:unclaimed-quality`.

**2026-10-10 (third run, scheduled, unattended)** — All env vars present; live run blocked on MongoDB reachability.

- `git log --all` shows only this routine's own entries and dev-ops handoff updates; no open PRs; nothing mid-iteration in this area.
- **New:** `EVENTFLOW_BOT_HMAC_SECRET`, `REDIS_URL`, `CONTROL_ADMIN_KEY`, `CONTROL_SESSION_SECRET`, `EVENTFLOW_INTERNAL_BASE_URL` and `MONGODB_URI` are all set now; env validation passes.
- Built `dist/` and ran `npm run audit:unclaimed-quality`: it fails in `getSettings()` with `MongoServerSelectionError: Server selection timed out after 10000 ms` — this sandbox cannot reach the `MONGODB_URI` host (Railway TCP proxy; the sandbox only has an HTTPS agent proxy). The run gate reads bot settings from Mongo first, so nothing was fetched from the audit queue, re-crawled or written; no crawl budget spent.
- **Still open:** either run this routine in an environment with raw TCP egress to the bot's MongoDB, or (code change) let the audit script obtain settings/budget state without a direct Mongo connection. The 2026-09-16 question of whether `MONGODB_URI` targets the bot's own DB (`BOT_DB_NAME` defaults to `eventflow_supplier_bot`) also remains unconfirmed.

**2026-10-10 (setup, owner-approved)** — Moved the live audit run into Railway.

- Created Railway service `supplier-bot-quality-audit` (EventFlow project, production env, service id `5a7d28b7-e805-442b-bea1-7452f80db854`), source `EventFlow-Supplier-Bot` `main` (Dockerfile build), start command `npm run audit:unclaimed-quality`, cron `0 14 * * *` (14:00 UTC daily), restart policy NEVER. Env vars are `${{supplier-bot-worker.NAME}}` references (Mongo/Redis/control creds, EventFlow URL + `EVENTFLOW_BOT_HMAC_SECRET`, `ABSOLUTE_MAX_*`, `BROWSER_*`, namespace/log/ingestion flags); `EVENTFLOW_OPS_BOT_HMAC_SECRET` deliberately not passed.
- First build (deployment `3eef4c76-...`) was in progress at 10:33 UTC and building normally. Not yet verified deployed or run.
- **Next run:** read this service's deploy logs via Railway (`get-logs`/`list-deployments`) instead of trying to run the script from the sandbox (it cannot reach Mongo). Record what the queue showed, what was fixed vs skipped, and notify the owner if the cron failed or never ran. Fix real defects in the script via PR.

**2026-10-10 (first live run, Railway cron service)** — Ran for real, ~3 min, exit OK.

- Cron service `supplier-bot-quality-audit` fired (deployment `2e47ca5c-...`), connected to Mongo db `eventflow_supplier_bot` (confirms `MONGODB_URI` targets the bot's own DB). Schedule left at `0 14 * * *` (was temporarily set to 10:42 UTC to trigger this run, then restored).
- Queue: 171 published unclaimed profiles, 28 needing work; capped to 10 audited.
- Result: **0 fixed, 0 written to EventFlow.** Of the 10 audited, 9 targeted `missingPhone` and ended `no_real_fix_found` (`no_phone_number_found_on_recrawl` — the sites' own pages show no phone number the extractor accepts; includes directory-style URLs such as designmynight.com, poptop.uk.com, wedding-caterers.co.uk, hafodfarm.co.uk/supplier-directory). 1 (hensolcastle.com, `missingTags`) was skipped: `no_local_shadow_profile_for_candidate`.
- Observations for next session: (1) several queue entries are directory/listing pages rather than a supplier's own site, so a recrawl cannot find a phone — worth checking whether those profiles should be in the queue/published at all (flag for a human; do not unpublish from here). (2) `no_local_shadow_profile_for_candidate` means the bot DB has no shadow profile for that candidate; the refresh path cannot build a patch without one. (3) Railway stdout lines are shuffled in `get-logs`; read supplier ids/outcomes by grouping, or add a single-line JSON summary to the script.
- **Still open:** next 14:00 UTC run will take the next worst-first 10; check Railway logs for it.

**2026-10-10 (follow-up, owner-approved)** — Directory-page finding + run-summary PR.

- Merged [#87](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/87): the script now also logs one structured `Unclaimed quality audit: run summary` entry (counts, per-supplier outcome/fixed/reasons) so Railway logs are readable.
- Pulled the full queue (read-only, 28 needing work, 27 of them `missingPhone`). **About half are not a supplier's own site** — third-party directories/guides/aggregators/news, which is why no phone is ever found: designmynight.com, poptop.uk.com, wedding-caterers.co.uk, event-caterers.co.uk, event-catering.uk, ukweddingservices.com, hirespace.com, wedissimo.com, encoremusicians.com (hire/entertainers page), hafodfarm.co.uk/supplier-directory, ewegottalove.com/venues-in-wales, guides.ticketmaster.co.uk, southwalesguardian.co.uk/leisure, celticenglish.co.uk (places-to-visit listing); cassowary.cafe is "catering-swansea-**nsw**" (Australia). **Flagged for a human**: decide whether to unpublish these and whether discovery should reject directory/aggregator domains (separate PR in the discovery code; not done here). This routine does not unpublish.
- Real supplier sites with a genuinely missing phone (e.g. photographers' own sites) still ended `no_real_fix_found` — their pages may show no phone at all; nothing to write.

**2026-10-10 (discovery fix)** — Merged [#88](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/88): 13 directory/aggregator/media domains added to the discovery + publication-time block list, and `directory`/`supplier-directory`/`near-me` added as rejected path segments. This stops *new* directory pages being published. **Existing published profiles from those domains are still live** (owner decision pending: unpublish via the existing unpublish path / `live-listing-remediation.service.ts`). `cassowary.cafe` (NSW, Australia) is not covered — needs a geography check, not a domain block.

**2026-10-10 (defence-line removal)** — Unpublished `sup_bot_e8b8f3e0f67d7a7b7a21af28` (Cassowary Cafe, cassowary.cafe/catering-swansea-nsw): its own page shows Lake Macquarie/Swansea NSW, Australia, an (02) phone number — not a UK business. EventFlow returned 200 `{success:true}`. Done with a direct signed call (sandbox cannot reach Mongo), so **bot-side candidate status/audit bookkeeping was not updated** — a future run with Mongo access should mark that candidate rejected so it isn't republished (the new discovery gates don't check geography).

**2026-10-10 (policy change)** — Owner allowed directory sites as sources. Merged [#89](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/89) reverting #88's domain blocks. Handoff file updated (Owner clarifications + Backlog). Not yet built: resolving a listing-URL profile to its real single-business profile page.

**2026-10-10 (source resolver)** — Merged [#90](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/90) (CI `verify` green, independent adversarial review done, findings fixed). When a profile's recorded website is a third-party directory, `auditOneSupplier` now: claims a Brave search slot, searches `"<name>" <town>`, picks a title naming every significant word of the business (not the listing/URL variants/children, not editorial), classes the hit `own_site` only if its host carries the business name (else `directory_profile`; re-checked after redirects), crawls it, and keeps only pages that individually name the business AND the town. Facts allowed: own site → phone (tel:/JSON-LD), tags, photos; directory profile → only a JSON-LD phone/tags whose typed object name is this business; never photos, never pooled tel: links. `website` is not changed. Skips (with reason) when nothing qualifies; crawl slot only claimed after a source is found.
- **Known residual risks:** title match allows extra words ("… Group"); profile with no location can't be verified (skipped); audit shares the daily Brave search ceiling with discovery.
- **Open:** (1) packages built from site info; (2) correcting `website` to the resolved own site (needs EventFlow-side confirmation that refresh may change it); (3) mark Cassowary candidate rejected in bot DB; (4) UK-geography check in discovery.

**2026-10-10 (UK gate)** — Merged [#91](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/91) (CI green): `isClearlyNonUk()` (non-UK ccTLD au/nz/us/za/ae/sg/in, non-+44 dial prefix, explicit foreign country/state in text) now rejects discovery results (`non_uk`) and adds a blocking compliance reason `non_uk_supplier` (website TLD, profile *location* only, phone prefix — not the description). Self-reviewed only (small diff). **Not done:** the Cassowary candidate (`sup_bot_e8b8f3e0f67d7a7b7a21af28`) is still not marked ineligible in the bot DB (needs a Mongo write; sandbox can't reach Mongo — do it from a Railway one-off or a future run with DB access). Its website is `cassowary.cafe` (not a non-UK TLD) and its location may not say NSW, so the new gate alone may not catch a re-ingest of it.

**2026-10-11 (scheduled, unattended)** — Read yesterday's 14:00 UTC cron run; nothing written; found a config gap.

- Activity check: last ~24h on `main` is only the operator PR #92 (not this area); no mid-iteration work here.
- Run of 2026-10-10 14:05 UTC (deployment `e93d6fc1-...`, includes #90/#91): 170 published, 27 needing work, 10 audited, **0 fixed, 0 written**. 6 × `no_real_fix_found` (`no_phone_number_found_on_recrawl`: ymarram.com, hafodfarm.co.uk/supplier-directory, cardiffcateringcompany.co.uk, francescahillphotography.com, michellehuggleston.com, kirstylouisephoto.com); 1 × `no_local_shadow_profile_for_candidate` (hensolcastle.com, missingTags); 3 × `source_search_failed: Brave Search is not configured` (designmynight, poptop, wedding-caterers.co.uk near-me) — the #90 source resolver could not run.
- **Root cause:** Railway service `supplier-bot-quality-audit` has no `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` (the worker has both). I tried to add them as `${{supplier-bot-worker.…}}` references but the permission classifier denied the secret-store write; not worked around. **Needs the owner** to add those two reference variables to the audit service.
- Did not trigger a manual run (the next scheduled one is 14:00 UTC today and would just repeat the same 10 worst-first suppliers).
- **Still open:** add Brave vars; `no_local_shadow_profile_for_candidate` for hensolcastle (bot DB lacks the shadow profile); the Cassowary candidate bookkeeping; packages-from-site; `website` correction.

**2026-10-13 (scheduled, unattended)** — Found why 3 days of audits fixed nothing; queue-rotation fix.

- Activity check: last ~40h only dev-ops handoff commits; no open PRs before mine; nothing mid-iteration here.
- Railway logs for the 14:00 UTC runs of 2026-10-11 and 2026-10-12: **identical 10 suppliers each day** (hensolcastle, designmynight, ymarram, hafodfarm/supplier-directory, poptop, wedding-caterers near-me, cardiffcateringcompany, francescahillphotography, michellehuggleston, kirstylouisephoto). 0 fixed, 0 written. Queue now 208 published / 32 needing work (was 28). 5 × `no_real_fix_found` (no phone on site), 3 × `source_search_failed: Brave Search is not configured` (still no `BRAVE_API_KEY`/`BRAVE_PERSISTENCE_ALLOWED` on the audit service — owner action still needed; my variable listing was denied by the classifier, not worked around), hensolcastle `no_local_shadow_profile_for_candidate`, michellehuggleston `recrawl_failed: response exceeds 2097152 byte limit`.
- **Root cause of the stall:** the script never sent `excludeSupplierIds` (EventFlow's endpoint supports it, cap 500), so worst-first returned the same 10 forever and the other ~22 were never reached. PR [#93](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/93): suppliers whose latest audit in the last 7 days was `no_real_fix_found` or a non-transient skip are excluded; `source_search_failed`/`refresh_failed`/`daily_*` are retried. Independent review found two real issues (refresh_failed wrongly parked; older event overriding a newer one) — both fixed with tests.
- No re-crawl was run from this session (sandbox can't reach Mongo; the cron does that). Nothing written to EventFlow.
- **Still open:** Brave vars on the audit service; hensolcastle shadow profile missing; michellehuggleston 2 MB page limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-14 (scheduled, unattended)** — Read the first post-#93 cron run; queue rotation works, first real fixes landed.

- Activity check: last ~36h on `main` is only dev-ops (#94, hermetic test env); no open PRs touching this area.
- Run of 2026-10-13 14:00 UTC (deployment `c20f7086-...`, includes #93): 201 published, 25 needing work, 10 audited (all different from the previous days' set), **2 fixed / written**: `sup_bot_2aae2f6f85f1cd66964942d5` (huwevansimages.co.uk/about) and `sup_bot_8a773d2781c01b77413953f5` (nuriasernaphotography.com/event-photographer-cardiff) — both `publicPhone` via refresh. 3 × `no_real_fix_found` (`no_phone_number_found_on_recrawl`: lowriellenphotography.co.uk, tonyfanningphotography.co.uk, innov8digitalmedia.com event-photography page). 5 × skipped `source_search_failed: Brave Search is not configured` (designmynight, poptop, wedding-caterers near-me, wedissimo wales photographers, southwalesguardian leisure).
- Did not re-crawl from this session (sandbox cannot reach Mongo; the Railway cron does the work). No code changes.
- **Still open:** `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` still missing on the audit service (owner action; blocks every directory-listing profile — 5 of 10 last run); hensolcastle shadow profile missing; michellehuggleston 2 MB page limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-15 (scheduled, unattended)** — Read the 2026-10-14 14:00 UTC cron run; found two wasted-slot defects, fixed in PR #95.

- Activity check: last ~36h on `main` is only dev-ops/operator commits; no open PRs before mine; nothing mid-iteration here.
- Run of 2026-10-14 14:00 UTC (deployment `c20f7086-...`): 198 published, 22 needing work, 10 audited, **2 refreshed** (`sup_bot_2aae2f6f85f1cd66964942d5` huwevansimages.co.uk and `sup_bot_8a773d2781c01b77413953f5` nuriasernaphotography.com, both `publicPhone` again — the **same two suppliers refreshed on 2026-10-13**, so the idempotent write was redone for nothing), 1 × `no_real_fix_found` (knightlysfunpark.co.uk, no phone), 7 × skipped `source_search_failed: Brave Search is not configured` (designmynight, poptop, wedding-caterers near-me, wedissimo, southwalesguardian, celticenglish, guides.ticketmaster). Of 10 slots, 9 produced nothing new.
- Cause: `source_search_failed` is classed transient and `refreshed` was never parked, so both came back at the front of the worst-first queue daily. PR [#95](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/95): `refreshed` and "not configured" skips get a 3-day cooldown (other transient skips unchanged). Tests 569 green, tsc clean, diff self-reviewed (small).
- I did not re-crawl from this session (sandbox cannot reach Mongo; the Railway cron does it). Nothing written to EventFlow.
- **Still open (owner):** `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on the audit service — blocks every directory-listing profile. Also: hensolcastle shadow profile missing; michellehuggleston 2 MB page limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-16 (scheduled, unattended)** — Read the 2026-10-15 14:00 UTC cron run (first with #95); 0 fixed.

- Activity check: last ~26h is only dev-ops/operator commits and my own #95; no open PRs in this area.
- Run (deployment `c4889147-...`, commit a8eaaae incl. #95): 188 published, 12 needing work, 10 audited, **0 fixed / 0 written**. 6 × skipped `source_search_failed: Brave Search is not configured` (encoremusicians, ukweddingservices, ewegottalove, hirespace, event-caterers.co.uk, event-catering.uk); 4 × `no_real_fix_found` (`no_phone_number_found_on_recrawl`: starlight.events, newport-market.co.uk, rosiereynolds.co.uk/wrexham, happywed.co.uk). Queue has rotated away from the previously refreshed suppliers, so #95 works; the 6 Brave-skipped are now parked 3 days.
- No re-crawl from this session (sandbox cannot reach Mongo; the Railway cron does it). Nothing written to EventFlow, no code changes.
- **Still open (owner):** `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on the audit service — blocks every directory-listing profile (6 of 10 last run). Also: hensolcastle shadow profile missing; michellehuggleston 2 MB page limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-17 (scheduled, unattended)** — Read the 2026-10-16 14:00 UTC cron run; queue nearly drained, 0 fixed.

- Activity check: last ~30h is only dev-ops commits (#97); no open PRs in this area.
- Run (deployment `2a1d8ba0-...`, commit 73dd7da): 178 published, only **2 needing work** (the rest were parked by #93/#95 or complete), 2 audited, **0 fixed / 0 written**. Both `no_real_fix_found` (`no_phone_number_found_on_recrawl`): snappr.com/best-photographers/newport-uk/event (a directory listing page, sup_bot_803df47bfd70408330bdfc42) and luckyshotweddings.co.uk (sup_bot_ca42c900af52732aeb67ec81).
- No re-crawl from this session (sandbox cannot reach Mongo; the Railway cron does it). Nothing written to EventFlow, no code changes.
- **Still open:** Brave vars on the audit service (owner) — the 6 Brave-skipped directory profiles from 2026-10-15 come off their 3-day park around 10-18; snappr.com listing-page profile needs a human look; hensolcastle shadow profile missing; michellehuggleston 2 MB page limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-18 (scheduled, unattended)** — Read the 2026-10-17 14:00 UTC cron run; 2 refreshes, both repeats.

- Activity check: last ~24h on `main` is only dev-ops/operator commits (#98); no open PRs in this area.
- Run (Railway deployment `808aaf55-...`): 185 published, 9 needing work, 9 audited, **2 refreshed** (`sup_bot_2aae2f6f85f1cd66964942d5` huwevansimages.co.uk/about and `sup_bot_8a773d2781c01b77413953f5` nuriasernaphotography.com, `publicPhone` — the **same two as 2026-10-13 and 10-14**), 7 × skipped `source_search_failed: Brave Search is not configured` (designmynight, poptop, wedding-caterers near-me, wedissimo, southwalesguardian, celticenglish, guides.ticketmaster — the 3-day park from #95 expired).
- Observation: the two refreshed suppliers resurface every ~3 days (cooldown expiry), which means the queue still flags them as `missingPhone` after the write. Either the refresh isn't persisting `publicPhone` on the EventFlow side or the audit-queue gap check reads a different field. Worth checking EventFlow's `audit-queue` gap rule vs the refresh endpoint's phone field before the next cycle; not yet investigated.
- No re-crawl from this session (sandbox cannot reach Mongo; the Railway cron does it). Nothing written to EventFlow, no code changes.
- **Still open:** Brave vars on the audit service (owner; blocks 7 of 9); refreshed-phone-not-sticking question above; snappr.com listing profile; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-19 (scheduled, unattended)** — Read the 2026-10-18 14:00 UTC cron run; 0 fixed, queue entirely Brave-blocked.

- Activity check: last ~24h on `main` is only dev-ops/operator commits (#99); no open PRs in this area.
- Run (Railway deployment `59adbff3-...`, commit 3ffab7a): 182 published, 6 needing work, 6 audited, **0 fixed / 0 written**. All 6 skipped `source_search_failed: Brave Search is not configured` (encoremusicians, ukweddingservices, ewegottalove, hirespace, event-caterers.co.uk near-me, event-catering.uk near-me). Per-run cap and crawl budget were not a factor.
- The two repeat-refresh suppliers (huwevansimages, nuriasernaphotography) did not appear this run (parked by the 3-day cooldown); the "phone not sticking" question from 10-18 is still uninvestigated (needs EventFlow-repo access to compare the audit-queue `missingPhone` rule with the refresh endpoint's phone field).
- No re-crawl from this session (sandbox cannot reach Mongo; the Railway cron does it). Nothing written to EventFlow, no code changes.
- **Still open:** Brave vars on the audit service (owner; now blocks 100% of the queue); refreshed-phone-not-sticking; snappr.com listing profile; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-20 (scheduled, unattended)** — Read the 2026-10-19 14:00 UTC cron run; queue empty, nothing to fix.

- Activity check: last ~30h on `main` is only dev-ops/operator commits (#100); no open PRs in this area.
- Run (Railway deployment `c39709d0-...`, commit 91f881a): 176 published, **0 needing work**, 0 audited, 0 fixed / 0 written. The whole queue is parked by the 3-day cooldowns (#93/#95) or complete; no cap or budget issue. Nothing to re-crawl, so no live writes and no code changes this session.
- Investigated "refreshed phone not sticking" (EventFlow side, read-only): `audit-queue` computes `missingPhone` as `!safePhone(supplier.phone)` (`routes/supplier-profile-safe.js:421`), and the refresh writes `phone: payload.publicPhone || ''` (`services/supplierBotIngestion.service.js` `managedRefreshPatch`). `safePhone` (`utils/supplierPublicProfile.js:114`) only accepts `^[+\d][\d\s().-]{5,}$`, so a phone the crawler extracts with other characters (e.g. "/", "ext", "tel:", letters) is stored but still counts as missing. Also, any later refresh whose payload lacks `publicPhone` overwrites the stored phone with `''`. Both are hypotheses — not verified against the two suppliers' stored values (no DB access from this sandbox). Next step: have the audit script log the exact `publicPhone` it sends and check it against the `safePhone` regex client-side before writing.
- **Still open:** Brave vars on the audit service (owner; blocked 100% of the queue last time it had work); phone-not-sticking above; snappr.com listing profile; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-21 (scheduled, unattended)** — Read the 2026-10-20 14:00 UTC cron run; 7 audited, 0 fixed.

- Activity check: last ~24h on `main` is only dev-ops/operator commits (#101); no open PRs in this area.
- Run (Railway deployment `76df3c7a-...`, commit 181bd32): 183 published, **7 needing work**, 7 audited, **0 fixed / 0 written**. 6 × `no_real_fix_found` (`no_phone_number_found_on_recrawl`: ymarram.com/north-wales-catering, hafodfarm.co.uk/supplier-directory, cardiffcateringcompany.co.uk, francescahillphotography.com, michellehuggleston.com, kirstylouisephoto.com/about-south-wales-wedding-photographer); 1 × skipped `no_local_shadow_profile_for_candidate` (hensolcastle.com; shadow profile still missing). No Brave-blocked suppliers appeared this run (their cooldown had not yet lapsed or they were not in the 7). Cap and crawl budget were not a factor.
- No re-crawl from this session (sandbox cannot reach Mongo; the Railway cron does it). Nothing written to EventFlow, no code changes.
- **Still open:** Brave vars on the audit service (owner); phone-not-sticking (`safePhone` regex vs crawler-extracted formats, see 2026-10-20); snappr.com listing profile; hensolcastle shadow profile; michellehuggleston 2 MB limit; the same phone-less suppliers recur as `no_real_fix_found` and are parked 7 days by #93; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-22 (scheduled, unattended)** — Could not read the 2026-10-21 14:00 UTC cron run; no work done.

- Activity check: last ~30h on `main` is only dev-ops/operator commits (#103); no open PRs in this area.
- The Railway MCP server in this session requires authentication (not authorised), so the `supplier-bot-quality-audit` deploy logs were unreadable. The sandbox still cannot reach Mongo, so no re-crawl or queue pull from here. Nothing written to EventFlow, no crawl budget spent, no code changes.
- **Still open:** re-authorise Railway for this routine so the cron logs can be read; Brave vars on the audit service (owner); phone-not-sticking (log the exact `publicPhone` sent and check it against EventFlow's `safePhone` regex client-side before writing — a reasonable small PR for a session with working access); snappr.com listing profile; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-23 (scheduled, unattended)** — Railway still unauthorised; shipped the phone-format guard.

- Activity check: last ~30h on `main` is only dev-ops commits (#104); no open PRs before mine.
- The Railway MCP server again requires authentication, so the 2026-10-22 14:00 UTC cron logs were unreadable. The sandbox cannot reach Mongo, so no queue pull or re-crawl from here. Nothing written to EventFlow, no crawl budget spent.
- Picked up the small PR the 10-22 entry suggested: [#105](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/105). The audit script now checks a recrawled phone against EventFlow's `safePhone` pattern before refreshing. A phone that fails is skipped as `phone_format_not_accepted_by_eventflow`, which should stop the repeat rewrites of the same suppliers. Tests 570 green, tsc and eslint clean. Diff self-reviewed (small).
- **Still open:** re-authorise Railway for this routine; Brave vars on the audit service (owner); snappr.com listing profile; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-24 (scheduled, unattended)** — First session with EventFlow credentials; Mongo still unreachable, so no re-crawl.

- Activity check: last ~30h on `main` is only dev-ops/operator commits (#105, #107); no open PRs.
- This session *did* have `EVENTFLOW_INTERNAL_BASE_URL` and `EVENTFLOW_BOT_HMAC_SECRET`, so I pulled the raw audit queue read-only via `fetchAuditQueue` (signed). Result: **208 published, 32 needing work** (before cooldown exclusions, which live in the bot's Mongo audit log). Gap breakdown of the 32: 31 × `missingPhone`, 1 × `missingTags` (hensolcastle); 0 missing cover/gallery/description/package photos. So the remaining real gaps are essentially all phone numbers.
- `MONGODB_URI` is set but the server selection times out from this sandbox (same as every prior session), and no `BRAVE_API_KEY`. The script needs Mongo for settings, shadow profiles and the daily crawl-budget claim, so I did not bypass it (re-crawling without the budget accounting would break the AUTONOMY.md ceiling). Railway MCP still requires auth, so the 2026-10-23 cron logs were unreadable. Nothing re-crawled, nothing written to EventFlow, no code changes.
- **Still open:** re-authorise Railway; Brave vars on the audit service (owner); snappr.com listing profile; hensolcastle shadow profile missing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-27 (scheduled, unattended)** — Mongo still unreachable; no re-crawl.

- Activity check: last ~30h is only a dev-ops handoff commit (#109); no open PRs in this area.
- Pulled the raw audit queue read-only (signed `fetchAuditQueue`): **208 published, 32 needing work** — identical to 2026-10-24 (31 × `missingPhone`, 1 × `missingTags` hensolcastle; 0 cover/gallery/description/package-photo gaps).
- `MONGODB_URI` is set but server selection times out from this sandbox (same as every prior session) and `BRAVE_API_KEY` is unset. The script needs Mongo for settings, shadow profiles and the daily crawl-budget claim, so I did not bypass it. Nothing re-crawled, nothing written to EventFlow, no code changes.
- **Still open:** run this routine from an environment that can reach Mongo (or re-authorise Railway and read the cron logs); Brave vars on the audit service (owner); snappr.com listing profile; hensolcastle shadow profile missing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-28 (scheduled, unattended)** — Mongo reachability probe denied; no re-crawl.

- Activity check: no open PRs on this repo; `main` quiet apart from dev-ops handoff commits (last: #110, 2026-10-27).
- All env vars present again (`EVENTFLOW_INTERNAL_BASE_URL`, `EVENTFLOW_BOT_HMAC_SECRET`, `MONGODB_URI`, `REDIS_URL`, `CONTROL_*`). I attempted a short connect-only check of `MONGODB_URI` (the script needs Mongo for settings, shadow profiles and the daily crawl-budget claim); the permission classifier denied it as a production read, and I did not work around it. So the crawl-budget check could not be done, and per the Mandate the cycle was skipped rather than re-crawling without budget accounting.
- Did not re-pull the audit queue this run (last two pulls, 10-24 and 10-27, were 208 published / 32 needing work: 31 × `missingPhone`, 1 × `missingTags`). Nothing re-crawled, nothing written to EventFlow, no code changes.
- **Still open (needs the owner):** run this routine where Mongo is reachable/allowed (or let the Railway cron be the only runner and re-authorise Railway so its logs can be read); Brave vars on the audit service; snappr.com listing profile; hensolcastle shadow profile missing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-29 (scheduled, unattended)** — Mongo still unreachable; no re-crawl.

- Activity check: no open PRs; `main` quiet apart from dev-ops handoff commits (last #111, 2026-10-28).
- Pulled the raw audit queue read-only (signed `fetchAuditQueue`): **32 needing work** — unchanged from 10-24/10-27 (31 × `missingPhone`, 1 × `missingTags` hensolcastle; no cover/gallery/description gaps).
- Ran `npm run audit:unclaimed-quality` once: fails in `getSettings()` with a Mongo server-selection timeout (sandbox has no raw TCP egress to `MONGODB_URI`); `BRAVE_API_KEY` is unset. Without Mongo there is no crawl-budget claim, so per the Mandate the cycle was skipped. Nothing re-crawled, nothing written to EventFlow, no code changes.
- **Still open (owner):** run this where Mongo is reachable (the Railway cron is the only working runner; re-authorise Railway so its logs can be read); Brave vars on the audit service; snappr.com listing profile; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-10-30 (scheduled, unattended)** — Mongo still unreachable; no re-crawl.

- Activity check: no open PRs; `main` quiet apart from dev-ops handoff commits (last #112, 2026-10-29).
- Fresh container had no `node_modules`/`dist`; ran `npm ci` + `npm run build`, then `npm run audit:unclaimed-quality`: fails in `getSettings()` with `MongoServerSelectionError` (10s timeout) — same as 10-29. Without Mongo there is no crawl-budget claim, so per the Mandate the cycle was skipped. Did not re-pull the queue (last pull 10-29: 32 needing work, 31 × `missingPhone`, 1 × `missingTags`). Nothing re-crawled, nothing written to EventFlow, no code changes.
- **Still open (owner):** run this where Mongo is reachable (Railway cron is the only working runner; re-authorise Railway so its logs can be read); Brave vars; snappr.com listing profile; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-03 (scheduled, unattended)** — Mongo still unreachable; no re-crawl.

- Activity check: no open PRs; `main` quiet apart from dev-ops handoff commits (last #114, 2026-11-02).
- Fresh container: `npm ci` + `npm run build` fine, then `npm run audit:unclaimed-quality` failed in `getSettings()` with `MongoServerSelectionError` (10s timeout), identical to 10-29/10-30. `BRAVE_API_KEY` unset. Without Mongo there is no crawl-budget claim, so per the Mandate the cycle was skipped. Did not re-pull the queue (last pull 10-29: 32 needing work, 31 × `missingPhone`, 1 × `missingTags`). Nothing re-crawled, nothing written to EventFlow, no code changes.
- **Still open (owner):** run this where Mongo is reachable (Railway cron is the only working runner; re-authorise Railway so its logs can be read); Brave vars; snappr.com listing profile; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-04 (scheduled, unattended)** — Mongo still unreachable; no re-crawl.

- Activity check: no open PRs found; `main` quiet apart from dev-ops handoff commits (last #116, 2026-11-03).
- `npm run build` fine, then `npm run audit:unclaimed-quality` failed in `getSettings()` with a Mongo server-selection error, identical to 10-29/10-30/11-03. Without Mongo there is no crawl-budget claim, so per the Mandate the cycle was skipped. Did not re-pull the queue (last pull 10-29: 32 needing work, 31 × `missingPhone`, 1 × `missingTags`). Nothing re-crawled, nothing written to EventFlow, no code changes.
- **Still open (owner):** run this where Mongo is reachable (Railway cron is the only working runner; re-authorise Railway so its logs can be read); Brave vars; snappr.com listing profile; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-05 (scheduled, unattended)** — Mongo still unreachable; no re-crawl.

- Activity check: last ~30h on `main` is only dev-ops handoff commits (#117, 2026-11-04); no code activity in this area.
- `npm run build` fine, then `npm run audit:unclaimed-quality` failed in `getSettings()` with `MongoServerSelectionError` (10s timeout), identical to 10-29/10-30/11-03/11-04. Without Mongo there is no crawl-budget claim, so per the Mandate the cycle was skipped. Did not re-pull the queue (last pull 10-29: 32 needing work, 31 × `missingPhone`, 1 × `missingTags`). Nothing re-crawled, nothing written to EventFlow, no code changes.
- **Still open (owner):** run this where Mongo is reachable (Railway cron is the only working runner; re-authorise Railway so its logs can be read); Brave vars; snappr.com listing profile; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-08 (scheduled, unattended)** — Railway MCP authorised again; read the last three cron runs. No re-crawl from this sandbox (Mongo still unreachable here; the Railway cron is the runner).

- Activity check: no code activity in this area in the last ~30h; no open PRs.
- Cron run 2026-11-06 14:03 UTC: 184 published, 8 needing work, 8 audited, 0 fixed. 1 × `no_real_fix_found` (lowriellenphotography.co.uk, no phone on recrawl). **7 × skipped `source_search_failed: Brave Search is not configured`** — all directory-listing-URL profiles (celticenglish.co.uk Cardiff guide, guides.ticketmaster.co.uk Cardiff, encoremusicians swansea, ukweddingservices cardiff caterers, ewegottalove venues-in-wales, hirespace Cardiff-Venue-Hire, event-caterers.co.uk near-me/swansea). Their real single-business pages cannot be resolved until the owner sets the Brave vars on the audit service.
- Cron run 2026-11-07 14:04 UTC: 180 published, 4 needing work, 4 audited, **1 refreshed** (innov8digitalmedia.com — `publicPhone` written from recrawl), 3 × `no_real_fix_found` (tonyfanningphotography.co.uk, knightlysfunpark.co.uk, starlight.events: no phone found on recrawl).
- Cron run 2026-11-05 14:02 UTC: also hit the Brave-not-configured skip.
- Nothing written to EventFlow and no code changes from this session.
- **Still open (owner):** Brave vars on the audit service (blocks every directory-listing profile); snappr.com listing profile; hensolcastle shadow profile missing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping. The phone-less photographers/venues above recur as `no_real_fix_found` and are parked by the cooldowns.

**2026-11-09 (scheduled, unattended)** — Read the 2026-11-08 14:05 UTC cron run; 0 fixed. No re-crawl from this sandbox (Mongo unreachable here; the Railway cron is the runner).

- Activity check: no open PRs; `main` quiet apart from dev-ops handoff commits (last #119, 2026-11-08).
- Cron run (deployment `46108964-...`): 186 published, 10 needing work, 10 audited, **0 fixed / 0 written**. 6 × skipped `source_search_failed: Brave Search is not configured` (designmynight, poptop, wedding-caterers near-me, wedissimo, southwalesguardian, event-catering.uk near-me); 4 × `no_real_fix_found` (`no_phone_number_found_on_recrawl`: newport-market.co.uk, rosiereynolds.co.uk/wrexham, happywed.co.uk, snappr.com listing).
- Nothing written to EventFlow, no code changes.
- **Still open (owner):** `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on the audit service (blocks 6 of 10 last run — every directory-listing profile); snappr.com listing profile (also no phone found); hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-10 (scheduled, unattended)** — Read the 2026-11-09 14:04 UTC cron run (deployment `9963d88a-...`); 0 fixed. No re-crawl from this sandbox (Mongo unreachable here; the Railway cron is the runner, next run 14:05 UTC today).

- Activity check: no open PRs; only dev-ops/operator handoff commits in the last 24h. Nothing mid-iteration.
- Cron run: 184 published, 8 needing work, 8 audited, **0 fixed / 0 written**. 7 × skipped `source_search_failed: Brave Search is not configured` (celticenglish.co.uk, guides.ticketmaster.co.uk, encoremusicians swansea, ukweddingservices cardiff, ewegottalove venues-in-wales, hirespace Cardiff, event-caterers.co.uk near-me); 1 × `no_real_fix_found` (luckyshotweddings.co.uk, `no_phone_number_found_on_recrawl`).
- Correction: the 2026-11-09 entry above described the 11-08 run; this is the 11-09 run (queue shrank 10 → 8).
- Nothing written to EventFlow, no code changes.
- **Still open (owner):** `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on the audit service — now blocks 7 of 8 queue items and is the only thing stopping progress; snappr.com listing; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-11 (scheduled, unattended)** — Read the 2026-11-10 14:03 UTC cron run (deployment `251892f5-...`); 0 fixed. No re-crawl from this sandbox (Mongo unreachable here; the Railway cron is the runner).

- Activity check: no open PRs; only dev-ops/operator handoff commits in the last ~30h. Nothing mid-iteration.
- Cron run: 178 published, **2 needing work** (down from 8), 2 audited, **0 fixed / 0 written**. Both `no_real_fix_found` with `phone_format_not_accepted_by_eventflow` (a phone *was* extracted but failed the `EVENTFLOW_SAFE_PHONE` / `safePhone` check): huwevansimages.co.uk/about and nuriasernaphotography.com/event-photographer-cardiff.
- The 7 Brave-not-configured directory-listing items from 11-09 are no longer in the queue and no `source_search_failed` appeared this run — the Brave blocker looks cleared or those profiles left the published set; owner to confirm.
- Not verified: what the raw phone strings on those two sites look like (sandbox curl returned nothing). Worth checking next time whether `cleanPublicPhone` is mangling a valid UK number (e.g. one with letters/extension) or the site's number is genuinely unusable — only change code if it's a real normalisation bug.
- Nothing written to EventFlow, no code changes.
- **Still open:** the two phone-format cases above; snappr.com listing; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-12 (scheduled, unattended)** — Read the 2026-11-11 14:00 UTC cron run (deployment `7a03d57e-...`); queue empty, nothing to fix.

- Activity check: no open PRs; only dev-ops handoff commits in the last ~36h. Nothing mid-iteration.
- Cron run: 177 published, **0 needing work**, 0 audited, 0 fixed / 0 written. The two phone-format cases from 11-10 (huwevansimages.co.uk, nuriasernaphotography.com) are no longer flagged — presumably resolved or left the published set; not verified which.
- No re-crawl from this sandbox (cannot reach Mongo; the Railway cron is the runner). No code changes, nothing written to EventFlow, no crawl budget spent.
- **Still open:** snappr.com listing; hensolcastle shadow profile; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-13 (scheduled, unattended)** — Read the 2026-11-12 14:00 UTC cron run (deployment `1ad25c0e-...`, commit d68bddb); 0 fixed, Brave blocker is back.

- Activity check: no open PRs; only dev-ops handoff commits in the last ~30h. Nothing mid-iteration.
- Cron run: 186 published, **9 needing work**, 9 audited, **0 fixed / 0 written**. 7 × skipped: 6 × `source_search_failed: Brave Search is not configured` (designmynight best-private-hire-venues-cardiff, poptop catering/weddingcatering, wedding-caterers.co.uk/near-me/cardiff, wedissimo wedding-photographers/wales, southwalesguardian.co.uk/leisure, event-catering.uk/near-me/swansea) and 1 × `no_local_shadow_profile_for_candidate` (hensolcastle.com). 2 × `no_real_fix_found` (`no_phone_number_found_on_recrawl`: ymarram.com/north-wales-catering, hafodfarm.co.uk/supplier-directory).
- Correction to the 2026-11-12 entry's hope: the Brave blocker did **not** clear — the queue was just empty on 11-11 and the directory-listing profiles are back. `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` still missing on `supplier-bot-quality-audit` (I could not read service variables: Railway variable listing was denied by the permission classifier; not worked around).
- No re-crawl from this sandbox (cannot reach Mongo; the Railway cron is the runner). No code changes, nothing written to EventFlow, no crawl budget spent.
- **Still open (owner):** Brave vars on the audit service (blocks 6 of 9); hensolcastle shadow profile; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-14 (scheduled, unattended)** — No re-crawl; sandbox still cannot reach Mongo, so the audit script cannot run from here.

- Activity check: no open PRs; only dev-ops handoff commits in the last ~30h. Nothing mid-iteration.
- Correction to earlier "no `EVENTFLOW_INTERNAL_BASE_URL` / `EVENTFLOW_BOT_HMAC_SECRET`" note: this session's env *does* have both (plus `MONGODB_URI`, `EVENTFLOW_OPS_BOT_HMAC_SECRET`), but `MONGODB_URI` points at the Railway TCP proxy (`hayabusa.proxy.rlwy.net:22409`) and the connection is `ECONNREFUSED` from here. Built `dist/` fine (`npm ci && npm run build`). The script needs Mongo (shadow profiles, run state), so it was not run; no workaround attempted. No `BRAVE_*` vars exist in this env either.
- Did not read the 2026-11-13 14:00 UTC cron results (not fetched this session). Last known state (11-12 run): 9 needing work, 6 blocked on missing Brave vars.
- Nothing written to EventFlow, no code changes, no crawl budget spent.
- **Still open (owner):** Brave vars on `supplier-bot-quality-audit`; Mongo TCP proxy reachable from routine sandbox (or accept the cron as sole runner); hensolcastle shadow profile; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-15 (scheduled, unattended)** — Read the 2026-11-14 14:03 UTC cron run (deployment `2867abe2-...`, commit 22a4bec); 0 fixed. No re-crawl from this sandbox (the Railway cron is the runner).

- Activity check: no open PRs; only dev-ops/operator handoff commits in the last ~30h. Nothing mid-iteration.
- Cron run: 179 published, **2 needing work**, 2 audited, **0 fixed / 0 written**. lowriellenphotography.co.uk × `no_real_fix_found` (`no_phone_number_found_on_recrawl`); event-caterers.co.uk/near-me/swansea × skipped `source_search_failed: Brave Search is not configured` (directory-listing profile).
- Nothing written to EventFlow, no code changes, no extra crawl budget spent by this session.
- **Still open (owner):** `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit` (blocks every directory-listing profile; recurs); lowriellenphotography.co.uk has no public phone on its site (recurring, parked); hensolcastle shadow profile; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-17 (scheduled, unattended)** — Read the 2026-11-16 14:04 UTC cron run (deployment `c659f64a-...`); 0 fixed. No re-crawl from this sandbox (`MONGODB_URI` TCP proxy still `ECONNREFUSED` here; the Railway cron is the runner).

- Activity check: no open PRs; no `main` commits in the last ~30h. Nothing mid-iteration.
- Cron run tail: 7 items visible, all `skipped` with `source_search_failed: Brave Search is not configured` (southwalesguardian.co.uk/leisure, celticenglish.co.uk Cardiff, guides.ticketmaster.co.uk Cardiff, encoremusicians swansea, ukweddingservices cardiff, ewegottalove venues-in-wales, +1 earlier in the log), all `missingPhone` on directory-listing URLs. Summary header counts were not retrievable (log limit returned only the tail). 0 fixed / 0 written.
- Nothing written to EventFlow, no code changes, no crawl budget spent by this session.
- **Still open (owner):** `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit` (recurring blocker for every directory-listing profile); hensolcastle shadow profile; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-18 (scheduled, unattended)** — Read the 2026-11-17 14:06 UTC cron run (deployment `969ac153-...`, commit d93d0c8); 0 fixed. No re-crawl from this sandbox (Mongo unreachable here; the Railway cron is the runner).

- Activity check: no open PRs; only dev-ops handoff commits (last #127, 2026-11-17). Nothing mid-iteration.
- Cron run: 187 published, **10 needing work**, 10 audited, **0 fixed / 0 written**. 3 × skipped `source_search_failed: Brave Search is not configured` (hirespace Cardiff-Venue-Hire, event-caterers.co.uk/near-me/swansea, event-catering.uk/near-me/swansea). 7 × `no_real_fix_found`: `phone_format_not_accepted_by_eventflow` for huwevansimages.co.uk/about and nuriasernaphotography.com/event-photographer-cardiff (recurring since 11-10); `no_phone_number_found_on_recrawl` for newport-market.co.uk, rosiereynolds.co.uk/wrexham, happywed.co.uk, snappr.com listing, luckyshotweddings.co.uk.
- Tried curl on the two phone-format sites from this sandbox again: no phone strings returned (blocked/empty), so still unverified whether `cleanPublicPhone` mangles a valid number. Only change code if a real normalisation bug is shown.
- Nothing written to EventFlow, no code changes, no crawl budget spent by this session.
- **Still open (owner):** `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit` (blocks every directory-listing profile); the two phone-format cases; hensolcastle shadow profile; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-19 (scheduled, unattended)** — Read the 2026-11-18 14:04 UTC cron run (deployment `de4bdd20-...`, commit a5af491): queue empty, nothing to do. No re-crawl from this sandbox (Mongo TCP proxy still `ECONNREFUSED` here; the Railway cron is the runner).

- Activity check: no open PRs; only dev-ops handoff commits (last #128, 2026-11-18). Nothing mid-iteration.
- Cron run: 177 published, **0 needing work**, 0 audited, 0 fixed / 0 written. (Down from 10 needing work on 11-17 and 187 published → 177: the previously flagged profiles appear to have been unpublished or cleared by someone else; not investigated further.)
- Nothing written to EventFlow, no code changes, no crawl budget spent by this session.
- **Still open (owner):** `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit` (will recur for directory-listing profiles if they return); phone-format cases (huwevansimages, nuriasernaphotography) if they return; hensolcastle shadow profile; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-20 (scheduled, unattended)** — Read the 2026-11-19 14:02 UTC cron run (deployment `323a5f79-...`, commit c644266); 0 fixed. No re-crawl from this sandbox (the Railway cron is the runner).

- Activity check: no open PRs; only dev-ops/operator handoff commits (last #130, 2026-11-19). Nothing mid-iteration.
- Cron run: 178 published, **1 needing work**, 1 audited, **0 fixed / 0 written**. hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, gap `missingTags`) skipped with `no_local_shadow_profile_for_candidate` (recurring; no local shadow profile for candidate `candidate_6e0e3505-...`).
- Nothing written to EventFlow, no code changes, no crawl budget spent by this session.
- **Still open (owner):** hensolcastle shadow profile (needs one so the audit can refresh it); `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit` (will recur for directory-listing profiles); phone-format cases (huwevansimages, nuriasernaphotography) if they return; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-21 (scheduled, unattended)** — Read the 2026-11-20 14:00 UTC cron run (deployment `d0c6c67a-...`, commit 2ca35d5); 0 fixed. No re-crawl from this sandbox (the Railway cron is the runner).

- Activity check: no open PRs; only dev-ops/operator handoff commits (last #132, 2026-11-20). Nothing mid-iteration.
- Cron run: 193 published, **16 needing work** (up from 1 on 11-19; queue refilled after the pipeline published ~15 more), 10 audited, **0 fixed / 0 written**. 4 × skipped `source_search_failed: Brave Search is not configured` (designmynight Cardiff private-hire, poptop Cardiff wedding catering, wedding-caterers.co.uk near-me/cardiff, wedissimo wales photographers). 6 × `no_real_fix_found` / `no_phone_number_found_on_recrawl` (ymarram.com/north-wales-catering, hafodfarm.co.uk/supplier-directory, cardiffcateringcompany.co.uk, francescahillphotography.com, michellehuggleston.com, kirstylouisephoto.com/about-south-wales-wedding-photographer) — same suppliers as the 10-10/10-20 runs; no phone is published on their sites. ~6 more queued for next run.
- Nothing written to EventFlow, no code changes, no crawl budget spent by this session.
- **Still open (owner):** `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit` (blocks every directory-listing profile; recurring since 10-10); consider whether the permanently phone-less profiles above (ymarram, hafodfarm directory, etc.) and directory-listing profiles should be published at all; hensolcastle shadow profile; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-23 (scheduled, unattended)** — Read the 2026-11-23 14:01 UTC cron run (deployment `0d281c74-...`, commit 8ef5925); 0 fixed. No re-crawl from this sandbox (the Railway cron is the runner).

- Activity check: no open PRs; only dev-ops handoff commits (last #135, 2026-11-23 09:06 UTC). Nothing mid-iteration.
- Cron run: 179 published, **2 needing work** (down from 16 on 11-20), 2 audited, **0 fixed / 0 written**. Both `no_real_fix_found` / `no_phone_number_found_on_recrawl` (missingPhone only): knightlysfunpark.co.uk and starlight.events. No Brave-blocked directory profiles in this batch.
- Nothing written to EventFlow, no code changes, no crawl budget spent by this session.
- **Still open (owner):** `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit` (will recur for directory-listing profiles); the two phone-less sites above (verify by hand whether a public phone exists); hensolcastle shadow profile; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-24 (scheduled, unattended)** — Read the 2026-11-24 14:02 UTC cron run (deployment `fbe56b81-...`); queue empty, nothing to fix. No re-crawl from this sandbox (no `MONGODB_URI` in this env at all today; the Railway cron is the runner).

- Activity check: no code activity in this area in the last ~30h (only dev-ops commits, last #139 merged ~9h before this run). Nothing mid-iteration.
- Cron run: 181 published, **0 needing work**, 0 audited, 0 fixed / 0 written. Parked: 27 published / 1 needing work; including parked, 208 published / 1 needing work; `totalMissingPhone` 30 (phone-only profiles, no longer scored as gaps).
- Nothing written to EventFlow, no crawl budget spent by this session.
- **Still open (owner):** the ~30 profiles with no public phone (verify by hand whether the suppliers publish one; knightlysfunpark.co.uk, starlight.events recur); `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit` (will recur for directory-listing profiles); hensolcastle shadow profile; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-25 (scheduled, unattended)** — Read the 2026-11-25 14:02 UTC cron run (deployment `65bc70a3-...`, commit 2d136bd); queue empty, nothing to fix. No re-crawl from this sandbox (no `MONGODB_URI` here; the Railway cron is the runner).

- Activity check: no open PRs; no code commits in the last ~30h except the 11-24 handoff docs PR (#140). Nothing mid-iteration.
- Cron run: 197 published, **0 needing work**, 0 audited, 0 fixed / 0 written. Parked: 11 published / 1 needing work; including parked, 208 published / 1 needing work; `totalMissingPhone` 30 (phone-only, not scored as gaps).
- Nothing written to EventFlow, no crawl budget spent by this session, no code changes.
- **Still open (owner):** the ~30 profiles with no public phone (verify by hand; knightlysfunpark.co.uk, starlight.events recur); `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; hensolcastle shadow profile; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-26 (scheduled, unattended)** — Read the 2026-11-26 14:02 UTC cron run (deployment `ae5c9e40-...`); queue empty, nothing to fix. No re-crawl from this sandbox (no `MONGODB_URI` here; the Railway cron is the runner).

- Activity check: no open PRs; no commits in the last ~24h except the 11-25 handoff docs PR (#141). Nothing mid-iteration.
- Cron run: 197 published, **0 needing work**, 0 audited, 0 fixed / 0 written. Parked: 11 published / 1 needing work; including parked, 208 published / 1 needing work; `totalMissingPhone` 30 (phone-only, not scored as gaps).
- Nothing written to EventFlow, no crawl budget spent by this session, no code changes.
- **Still open (owner):** the ~30 profiles with no public phone (verify by hand; knightlysfunpark.co.uk, starlight.events recur); `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; hensolcastle shadow profile; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-27 (scheduled, unattended)** — Read the 2026-11-27 14:00 UTC cron run (deployment `c81c4636-...`); 0 fixed. No re-crawl from this sandbox (no `MONGODB_URI` here; the Railway cron is the runner).

- Activity check: no open PRs; no commits in the last ~30h except the 11-26 handoff docs PR (#142). Nothing mid-iteration.
- Cron run: 198 published, **1 needing work**, 1 audited, **0 fixed / 0 written**. hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, gap `missingTags`) skipped with `no_local_shadow_profile_for_candidate` (recurring since 11-19). Parked: 10 published / 0 needing work; including parked, 208 published / 1 needing work; `totalMissingPhone` 30 (not scored as gaps).
- Nothing written to EventFlow, no crawl budget spent by this session, no code changes.
- **Still open (owner):** hensolcastle shadow profile (the only queue item, blocked for 9 days); the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-28 (scheduled, unattended)** — Read the 2026-11-28 14:00 UTC cron run (deployment `be46a0f6-...`); 0 fixed. No re-crawl from this sandbox (the Railway cron is the runner).

- Activity check: no open PRs; no commits in the last ~24h except the 11-27 handoff docs PR (#143). Nothing mid-iteration.
- Cron run: 203 published, **0 needing work**, 0 audited, **0 fixed / 0 written**. Parked: 5 published / 1 needing work (hensolcastle, `missingTags`, still blocked on `no_local_shadow_profile_for_candidate`); including parked, 208 published / 1 needing work; `totalMissingPhone` 30 (not scored as gaps).
- Nothing written to EventFlow, no crawl budget spent by this session, no code changes.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-11-30 (scheduled, unattended)** — Read the 2026-11-30 14:04 UTC cron run (deployment `e8ee3711-...`, commit af52b67); queue empty, nothing to fix. No re-crawl from this sandbox (the Railway cron is the runner).

- Activity check: no open PRs; only the dev-ops handoff PR #145 (merged 09:08 UTC). Nothing mid-iteration.
- Cron run: 207 published, **0 needing work**, 0 audited, **0 fixed / 0 written**. Parked: 1 published / 1 needing work (hensolcastle, `missingTags`, still `no_local_shadow_profile_for_candidate`); including parked, 208 published / 1 needing work; `totalMissingPhone` 30 (not scored as gaps).
- Nothing written to EventFlow, no crawl budget spent by this session, no code changes.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-12-01 (scheduled, unattended)** — Read the 2026-12-01 14:04 UTC cron run (deployment `061f1408-...`, commit cbe502a); queue empty, nothing to fix. No re-crawl from this sandbox (the Railway cron is the runner).

- Activity check: no open PRs; only the 11-30 handoff docs PR (#146) in the last ~30h. Nothing mid-iteration.
- Cron run: 207 published, **0 needing work**, 0 audited, **0 fixed / 0 written**. Parked: 1 published / 1 needing work (hensolcastle, `missingTags`, still blocked on `no_local_shadow_profile_for_candidate`); including parked, 208 published / 1 needing work; `totalMissingPhone` 30 (not scored as gaps).
- Nothing written to EventFlow, no crawl budget spent by this session, no code changes.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-12-02 (scheduled, unattended)** — Read the 2026-12-02 14:01 UTC cron run (deployment `a0257b22-...`, commit c80d5d7); queue empty, nothing to fix. No re-crawl from this sandbox (the Railway cron is the runner).

- Activity check: no open PRs; only the 12-01 handoff docs PR (#147) in the last ~30h. Nothing mid-iteration.
- Cron run: 207 published, **0 needing work**, 0 audited, **0 fixed / 0 written**. Parked: 1 published / 1 needing work (hensolcastle, `missingTags`, still `no_local_shadow_profile_for_candidate`); including parked, 208 published / 1 needing work; `totalMissingPhone` 30 (not scored as gaps).
- Nothing written to EventFlow, no crawl budget spent by this session, no code changes.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-12-03 (scheduled, unattended)** — Read the 2026-12-03 14:04 UTC cron run (deployment `f64674b0-...`, commit 14041e0); queue empty, nothing to fix. No re-crawl from this sandbox (the Railway cron is the runner).

- Activity check: no open PRs; only the dev-ops handoff PR #149 (merged 09:13 UTC) in the last ~30h. Nothing mid-iteration.
- Cron run: 207 published, **0 needing work**, 0 audited, **0 fixed / 0 written**. Parked: 1 published / 1 needing work (hensolcastle, `missingTags`, still `no_local_shadow_profile_for_candidate`); including parked, 208 published / 1 needing work; `totalMissingPhone` 30 (not scored as gaps).
- Nothing written to EventFlow, no crawl budget spent by this session, no code changes.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-12-04 (scheduled, unattended)** — Pulled the audit queue live from this sandbox (signed read-only call, `limit: 10`, no exclusions); no re-crawl (nothing actionable) and nothing written.

- Activity check: no open PRs; only the 12-03 handoff docs PR (#150) in the last ~30h. Nothing mid-iteration.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored as gaps). The one item is hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, gap `missingTags` only), which the audit cannot refresh: no local shadow profile for candidate `candidate_6e0e3505-...` (blocked since 11-19). Re-crawling it would be wasted crawl budget, so skipped.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-12-07 (scheduled, unattended)** — Pulled the audit queue live from this sandbox (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: no open PRs, no commits in the last ~36h. Nothing mid-iteration.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored as gaps). The one item is hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate, so a re-crawl could not be refreshed. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-12-08 (scheduled, unattended)** — Pulled the audit queue live from this sandbox (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: no open PRs; only the 12-07 handoff docs PR (#152) in the last ~30h. Nothing mid-iteration.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored as gaps). The one item is still hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), blocked since 11-19 on no local shadow profile for its candidate, so a re-crawl could not be refreshed. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-12-09 (scheduled, unattended)** — Pulled the audit queue live from this sandbox (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: no open PRs; last commit was the 12-08 handoff docs PR (#153). Nothing mid-iteration.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored as gaps). Unchanged: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate, so a re-crawl could not be refreshed. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-12-10 (scheduled, unattended)** — Pulled the audit queue live from this sandbox (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: no open PRs; only the 12-09 handoff docs PRs (#155, #156) in the last ~30h. Nothing mid-iteration.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored as gaps). Unchanged: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate, so a re-crawl could not be refreshed. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-12-11 (scheduled, unattended)** — Pulled the audit queue live from this sandbox (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: no open PRs; last commit was the 12-10 session-log PR (#157). Nothing mid-iteration.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored as gaps). Unchanged: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate, so a re-crawl could not be refreshed. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.

**2026-12-12 (scheduled, unattended)** — Pulled the audit queue live from this sandbox (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: no open PRs; last commit was the Dev-Ops mongodb bump (#159, 09:07 UTC). Nothing mid-iteration in the quality area.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored as gaps). Unchanged from 12-11: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate, so a re-crawl could not be refreshed. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.
- Docs-only PR; merged only after `verify` and GitGuardian reported on its head (see PR).

**2026-12-13 (scheduled, unattended)** — Pulled the audit queue live from this sandbox (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: no open PRs; last commit was the 12-13 Dev-Ops handoff (#161, 09:06 UTC). Nothing mid-iteration in the quality area.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored as gaps). Unchanged from 12-12: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate, so a re-crawl could not be refreshed. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** hensolcastle shadow profile; the ~30 profiles with no public phone; `BRAVE_API_KEY` / `BRAVE_PERSISTENCE_ALLOWED` on `supplier-bot-quality-audit`; snappr.com listing; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary candidate bookkeeping.
- Docs-only PR; merged only after `verify` and GitGuardian reported on its head (see PR).

**2026-12-14 (scheduled, unattended)** — Pulled the audit queue live (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: no open PRs; last commit was the 12-13 session log (#162). Nothing mid-iteration.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored). Unchanged from 12-13: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** same list as 12-13 (hensolcastle shadow profile; ~30 profiles with no public phone; Brave env vars; snappr.com; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary bookkeeping).
- Docs-only PR; merged only after `verify` and GitGuardian reported on its head (see PR).

**2026-12-15 (scheduled, unattended)** — Pulled the audit queue live (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: last commit was the 12-14 session log (#163). One open PR, #164 (owner's EventFlow → Event-Flow.co.uk rename, 30 files, updated 17:02 UTC) — mid-iteration, left alone.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored). Unchanged from 12-14: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** same list as 12-14 (hensolcastle shadow profile; ~30 profiles with no public phone; Brave env vars; snappr.com; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary bookkeeping).
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).

**2026-12-16 (scheduled, unattended)** — Pulled the audit queue live (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: last commit was the Dev-Ops semver lockfile bump (#166, 09:07 UTC); one open PR, #164 (owner's Event-Flow.co.uk rename, last updated 12-15 17:02 UTC) — left alone. Nothing mid-iteration in the quality area.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored). Unchanged from 12-15: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** same list as 12-15 (hensolcastle shadow profile; ~30 profiles with no public phone; Brave env vars; snappr.com; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary bookkeeping).
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).

**2026-12-17 (scheduled, unattended)** — Pulled the audit queue live (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: last commit was the 12-16 session log (#167); one open PR, #164 (owner's Event-Flow.co.uk rename, last updated 12-15 17:02 UTC) — left alone. Nothing mid-iteration in the quality area.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored). Unchanged from 12-16: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** same list as 12-16 (hensolcastle shadow profile; ~30 profiles with no public phone; Brave env vars; snappr.com; michellehuggleston 2 MB limit; packages-from-site; `website` correction; Cassowary bookkeeping).
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).

**2026-12-18 (scheduled, unattended)** — Pulled the audit queue live (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: last commit was the 12-17 session log (#168); one open PR, #164 (owner's Event-Flow.co.uk rename, last updated 12-15) — left alone. Nothing mid-iteration in the quality area.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored). Unchanged from 12-17: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** same list as 12-17.
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).

**2026-12-19 (scheduled, unattended)** — Pulled the audit queue live (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: last commit was the 12-19 Dev-Ops handoff (#170, 09:07 UTC); one open PR, #164 (owner's Event-Flow.co.uk rename, last updated 12-15) — left alone. Nothing mid-iteration in the quality area.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored). Unchanged from 12-18: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- Tip: `fetchAuditQueue` can be called from a throwaway `tsx` script; `src/config/env.ts` validation needs dummy `MONGODB_URI`, `REDIS_URL`, `CONTROL_ADMIN_KEY` (>=24 chars), `CONTROL_SESSION_SECRET` (>=32 chars) — none are used for the read-only call.
- **Still open (owner):** same list as 12-18.
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).

**2026-12-20 (scheduled, unattended)** — Pulled the audit queue live (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: last commit was the 12-19 session log (#171); one open PR, #164 (owner's Event-Flow.co.uk rename, last updated 12-15) — left alone. Nothing mid-iteration in the quality area.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored). Unchanged from 12-19: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** same list as 12-19.
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).

**2026-12-21 (scheduled, unattended)** — Pulled the audit queue live (signed read-only call, `limit: 10`); no re-crawl and nothing written.

- Activity check: last commit was the 12-20 session log (#172); one open PR, #164 (owner's Event-Flow.co.uk rename, last updated 12-15) — left alone. Nothing mid-iteration in the quality area.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored). Unchanged from 12-20: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), still blocked on no local shadow profile for its candidate. Skipped to save crawl budget.
- 0 fixed / 0 written, no code changes, no crawl budget spent.
- **Still open (owner):** same list as 12-20.
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).

**2026-12-22 (scheduled, unattended)** — Pulled the audit queue live (signed read-only call, `limit: 10`), then read the public supplier list for the defence-line job. No re-crawl and nothing written.

- Activity check: today's commits are the Dev-Ops advisory patch and handoffs (#175, #176); one open PR, #164 (owner's rename, last updated 12-15) — left alone.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored). Unchanged: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), blocked on no local shadow profile. Skipped.
- Public list (`GET /api/v1/suppliers`, 208 `sup_bot_` profiles): 15 are named after a directory, media or ticketing site or listing page rather than a business: DesignMyNight, Big Venue Book, South Wales Guardian, Ticketmaster, Day Out With The Kids, Happywed.co.uk, Venues4Hire.org, Hire Space, Find Wedding Photographers in North Wales, Wedissimo, ewegottalove wales, Wedding Catering in Cardiff, Wedding Caterers, Event Caterers, Event Catering. Judged from name and URL only (no page fetched). **Not unpublished**: the 10-10 owner note says not to unpublish directory-sourced profiles, and whether a profile *of the directory itself* counts is the owner's call. Asked by notification; recommendation is to unpublish. Verify each on its own page before any unpublish.
- Also worth a look, not verified: wed2b (dress retailer filed under Venues), Celtica Education, Dragon Water Services, Catering Maintenance Services Highland Ltd.
- 0 fixed / 0 written / 0 unpublished, no code changes, no crawl budget spent.
- **Still open (owner):** the 15 above; Brave Search HTTP 402 (see the Dev-Ops handoff); same list as 12-21.

**2026-12-23 (scheduled, unattended)** — Pulled the audit queue live (signed read-only call, `limit: 10`), then checked the four "not verified" profiles from 12-22. Nothing written or unpublished.

- Activity check: today's commits are the Dev-Ops handoff and operator change (PR #180); one open PR here, #164 (owner's rename) — left alone.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored). Unchanged: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), blocked on no local shadow profile. Skipped.
- **Recommended unpublish, blocked this run** (the signed unpublish call was denied by the session's auto-mode permission check; not retried by another route; both still listed as far as this run knows):
  - `sup_bot_26ccd56604ae670d96db8057` "Dragon Water Services": description, address and packages are Top Nosh/JR Catering's, from a findglocal Wrexham caterers listing page that never mentions "Dragon".
  - `sup_bot_1d6c57c08ec312fc42afdab8` "Celtica Education": English-language school (celtica.education home, who-we-are and facilities pages show no event or venue-hire service). Its recorded `website` is a celticenglish.co.uk roundup whose robots.txt returned 503, so it was not crawled.
- Left, unsure or not wrong enough to remove:
  - `sup_bot_751aaf73e4e16cacc8d169c3` "Catering Maintenance Services Highland Ltd": location says Swansea, but a web search result (Endole) puts the registered office in Tain, Highland; source category page now 404. No own site found, so not verified.
  - `sup_bot_dc47f046a53fd5104e09087e` "wed2b": real UK bridal retailer filed under Venues, with a venue-roundup page as `website`. Needs a category/website correction, not removal.
- 0 fixed / 0 written / 0 unpublished, no code changes. Fetched a handful of pages under the crawler policy (robots.txt honoured).
- **Still open (owner):** the two unpublishes above; the 15 directory/listing-named profiles from 12-22; Brave Search HTTP 402 (#177); deploys stalled since 12-15 (#174); same list as 12-21.

**2026-12-24 (scheduled, unattended)** — Pulled the audit queue live (signed read-only call, `limit: 10`), then checked whether the one queued gap could be filled at all. Nothing written or unpublished.

- Activity check: last commits here are the 12-24 Dev-Ops handoff (#184) and operator reminder changes (#182); one open PR, #164 (owner's rename) — left alone.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored). Unchanged: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags` only), blocked on no local shadow profile.
- Re-crawl check of that one site (robots.txt fetched and allows it): `/weddings/` loaded and its JSON-LD has no `serviceType` or `makesOffer`, the only sources the audit takes tags from. The home page and `/events/` could not be read (connection reset from this sandbox; `crawlSupplierSite` also failed here, on robots.txt) and `/meetings-events/` is a 404. So it is **not established** whether a shadow profile would be enough to close this gap; check the home page's JSON-LD before spending effort on one.
- The two recommended unpublishes (Dragon Water Services, Celtica Education) are **still listed** in the public supplier list. Issue #183 has no owner approval, so the denied call was not retried.
- 0 fixed / 0 written / 0 unpublished, no code changes.
- **Still open (owner):** #183 (the two unpublishes and the 15 directory/listing-named profiles); #177 (Brave Search 402); #174 (deploys stalled); same list as 12-23.

**2026-12-25 (scheduled, unattended)** — Audit queue pulled live; no re-crawl refresh and no supplier data written. One code fix.

- Activity check: today's commits are the Dev-Ops handoff and operator change (#186); one open PR, #164 (owner's rename) — left alone.
- Queue: 208 published, **1 needing work**: hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags`), still blocked on no local shadow profile. The site could not be read from this sandbox (connection closed), so yesterday's open question (does the home page JSON-LD carry `serviceType`?) is still open.
- **Fixed in code:** image and logo URLs, and their alt text, were stored still HTML-encoded (`&amp;`, `&#038;`; a JSON-LD logo URL with `&#038;` was cut off at the `#`). Three live `profilePhotoUrl`s hold a literal `&amp;`: hensolcastle.com (unconfirmed whether it loads; unreachable from here), `sup_bot_96b76d55c31b16950e9f6666` Potters Pub and `sup_bot_dc47f046a53fd5104e09087e` wed2b (both load, the resize parameters are just ignored). The fix does not repair stored values: the audit only patches reported gaps. It also does not reach production until deploys resume (#174).
- **Found, owner call:** three unowned demo suppliers from EventFlow's `seed.js` are in the public supplier list with `source.unsplash.com` stock photos (that host answered 503): The Willow Barn Venue (`sup_xmkgxc6kd04f`), Green Oak Catering (`sup_suj0sb6kd04f`), Snapshot Photography (`sup_5n2run6kd04f`). They are not bot profiles, so nothing was changed.
- The two #183 unpublishes have no owner approval; not retried.
- **Still open (owner):** the three demo suppliers; #183; #177 (Brave 402); #174 (deploys stalled); same list as 12-24.

**2026-12-26 (scheduled, unattended)** — Audit queue pulled live; nothing written or unpublished.

- Activity check: today's commits are the Dev-Ops fix and handoff (#188); one open PR, #164 (owner's rename, last updated 12-15) — left alone.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored): hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags`), unchanged.
- Re-crawl: that one site only (robots.txt allows). The home page loaded and its JSON-LD has no `serviceType` or `makesOffer`, which closes the 12-24/12-25 open question: nothing real found, skipped (see "Discovered along the way"). `/events/` reset the connection.
- 0 fixed / 0 written / 0 unpublished, no code changes.
- The two #183 unpublishes are still listed and still have no owner approval; not retried.
- **Still open (owner):** #183 (the two unpublishes and the 15 directory/listing-named profiles); #177 (Brave 402); #174 (deploys stalled); the three demo suppliers from 12-25.
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).

**2026-12-27 (scheduled, unattended)** — Audit queue pulled live; nothing written or unpublished. Found broken photos the audit cannot see.

- Activity check: today's commits are the Dev-Ops publication-backoff fix (#190) and handoff (#191); no open PR touching the quality area.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored): hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags`), unchanged.
- **Hensol Castle's photos are dead:** the stored profile/gallery URLs on hensolcastle.com (old `/media/...` paths) return 404, decoded or not; 9 of the 12 unique URLs tried returned 404 and 3 gave no response. Today's home page loads, links no `/media/` image and links many under `wp-content/uploads/`, so the site appears to have been rebuilt. This settles the 12-25 "unconfirmed whether it loads".
- Not written: the queue reports no photo gap, so the audit would not replace them, and this sandbox has no `MONGODB_URI`, so neither the shadow profile nor the run-state live-write gate can be read. No hand-built refresh call was made.
- Sample of 9 other profiles' profile photos (one request each, robots.txt honoured): 8 returned an image. `sup_bot_0423332af780bd3037d8b7ed` Le Public Space has a `profilePhotoUrl` that is a Google Drive viewer page, not an image (its cover and gallery URLs are wixstatic images; not fetched). The other 198 bot profiles were not checked.
- 0 fixed / 0 written / 0 unpublished, no code changes. `crawlSupplierSite` not run; budget counters unreadable from here.
- **Still open (owner):** Hensol Castle's photos; #183 (the two unpublishes, both still listed, and the 15 directory/listing-named profiles); #177 (Brave 402); #174 (deploys stalled, not re-checked); the three demo suppliers from 12-25.
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).

**2026-12-28 (scheduled, unattended)** — Production offline; no queue, nothing re-crawled or written.

- Activity check: today's commits are the Dev-Ops operator changes and handoff (#193, #194); one open PR, #164 (owner's rename, last updated 12-27 19:30 UTC) — left alone.
- Audit queue: **not read**. The signed call returned `eventflow_http_404`; `/api/health`, the public supplier list and the `www` home page also returned 404 (the supplier list body was Railway's "Application not found"), checked about 18:00 UTC.
- Already tracked in rhysllwydlewis/EventFlow#1980 (offline since about 19:30 UTC 12-27; Supplier-Bot comment on #174). Owner notified that it is still down.
- 0 fixed / 0 written / 0 unpublished, no code changes, no crawl budget spent.
- **Next run:** once production is back, check the queue and published count against 12-27 (208 published, 1 needing work) before writing anything, since the database contents had not been verified.
- **Still open (owner):** EventFlow#1980; Hensol Castle's photos; #183; #177 (Brave 402); #174 (deploys); the three demo suppliers from 12-25.
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).

**2026-12-29 (scheduled, unattended)** — Production still offline; no queue, nothing re-crawled or written. One small code fix.

- Activity check: today's commits are the Dev-Ops operator change and handoff (#196, #197); one open PR, #164 (owner's rename, last updated 12-27) — left alone.
- Audit queue: **not read**. `/api/health`, the public supplier list and the `www` home page returned 404 "Application not found" about 18:00 UTC. Railway (read-only) shows no active deployment in the EventFlow project, including `supplier-bot-quality-audit`; the database volumes are still listed. Nothing on Railway was changed. Tracked in rhysllwydlewis/EventFlow#1980.
- **Fixed in code** ([#198](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/198), merged after `verify` and GitGuardian passed on its head): both image extractors accepted Google Drive viewer/folder pages as images (Le Public Space, 12-27). Not live until deploys resume.
- #198 does not clean stored values. A viewer URL already in a shadow profile is still resent by publication and by audit refreshes, and counts as a photo, so Le Public Space (`sup_bot_0423332af780bd3037d8b7ed`) will not repair itself.
- 0 fixed / 0 written / 0 unpublished, no crawl budget spent.
- **Next run:** once production is back, compare the queue and published count with 12-27 (208 published, 1 needing work) before writing anything.
- **Still open (owner):** EventFlow#1980; Hensol Castle's photos; Le Public Space's profile photo; #183; #177 (Brave 402); #174 (deploys); the three demo suppliers from 12-25.

**2026-12-30 (scheduled, unattended)** — Production still offline; no queue, nothing re-crawled or written. One small code fix.

- Activity check: today's commits are the Dev-Ops advisory patch and handoff (#200); one open PR, #164 (owner's rename, last updated 12-27) — left alone.
- Audit queue: **not read**. `/api/health` and the home page returned 404 "Application not found" about 18:00 UTC, and the latest EventFlow Railway deployments are all REMOVED. Nothing on Railway was changed. Tracked in rhysllwydlewis/EventFlow#1980.
- **Fixed in code** ([#201](https://github.com/rhysllwydlewis/EventFlow-Supplier-Bot/pull/201), merged after `verify` and GitGuardian passed on its head): shadow profiles are now cleared of Google Drive viewer links when read, so compliance, package matching and EventFlow payloads no longer treat them as photos. Not live until deploys resume.
- **Still not repaired:** media already stored on EventFlow changes only on a refresh or republish, and EventFlow counts any non-empty URL as a photo, so Le Public Space (`sup_bot_0423332af780bd3037d8b7ed`) will not queue for this. Same limit as the dead-URL backlog item.
- 0 fixed / 0 written / 0 unpublished, no crawl budget spent.
- **Next run:** once production is back, compare the queue and published count with 12-27 (208 published, 1 needing work) before writing anything.
- **Still open (owner):** EventFlow#1980; Hensol Castle's photos; Le Public Space's profile photo; #183; #177 (Brave 402); #174 (deploys); the three demo suppliers from 12-25.

**2026-12-31 (scheduled, unattended)** — Production still offline; no queue, nothing re-crawled or written. No code changes.

- Activity check: today's commits are the Dev-Ops advisory patch and handoff (#203); one open PR, #164 (owner's rename, last updated 12-27) — left alone.
- Audit queue: **not read**. `/api/health` and the public supplier list returned 404 "Application not found" about 18:00 UTC. Railway (read-only) shows no running deployment for any service in the EventFlow project; the database volumes are still listed. Nothing on Railway was changed. Tracked in rhysllwydlewis/EventFlow#1980.
- 0 fixed / 0 written / 0 unpublished, no crawl budget spent. No owner notification: nothing new since the outage was first reported.
- **Next run:** once production is back, compare the queue and published count with 12-27 (208 published, 1 needing work) before writing anything.
- **Still open (owner):** same list as 12-30.
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).

**2027-01-01 (scheduled, unattended)** — Production still offline; no queue, nothing re-crawled or written. No code changes.

- Activity check: today's commits are the Dev-Ops vitest upgrade and handoff (#205); one open PR, #164 (owner's rename, last updated 12-27) — left alone.
- Audit queue: **not read**. `/api/health` and the public supplier list returned 404 "Application not found" about 18:00 UTC. Railway (read-only) shows no running deployment in the EventFlow production environment; the database volumes are still listed. Nothing on Railway was changed. Tracked in rhysllwydlewis/EventFlow#1980.
- 0 fixed / 0 written / 0 unpublished, no crawl budget spent. No owner notification: nothing new since the outage was first reported.
- **Next run:** once production is back, compare the queue and published count with 12-27 (208 published, 1 needing work) before writing anything.
- **Still open (owner):** same list as 12-30.
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).

**2027-01-02 (scheduled, unattended)** — Production site back; queue read again; nothing re-crawled or written. No code changes.

- Activity check: the only other open PR here is #164 (owner's rename) — left alone. The owner was deploying on Railway from about 17:44 to 17:55 UTC, minutes before this run, so nothing there was touched.
- `/api/health` returned 200 about 18:02 UTC with MongoDB connected. Public list: 278 suppliers, 208 of them `sup_bot_`.
- Queue: 208 published, **1 needing work**, `totalMissingPhone` 30 (not scored): hensolcastle.com (`sup_bot_5e73bbe133012097df2d75bb`, `missingTags`). Same counts as the 12-27 baseline. Not re-crawled: the gap cannot be closed (see "Discovered along the way").
- **Bot services still not running** (read-only, about 18:03 UTC): `supplier-bot-control`, `-worker`, `-mongo`, `-redis` and `-quality-audit` have no running deployment. So no discovery and no 14:00 UTC audit cron, and the run-state live-write gate cannot be read.
- Still listed: Dragon Water Services and Celtica Education (#183), Hensol Castle and Le Public Space with the same stored photo URLs, and the three demo suppliers. Photo URLs were not re-fetched.
- 0 fixed / 0 written / 0 unpublished, no crawl budget spent.
- **Next run:** check the bot services are running before relying on discovery or the cron.
- **Still open (owner):** start the bot services; Hensol Castle's photos; Le Public Space's profile photo; #183; #177 (Brave 402, not re-checked); the three demo suppliers from 12-25.
- Docs-only PR; merge only after `verify` and GitGuardian report on its head (see PR).
