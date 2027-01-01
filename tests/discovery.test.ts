import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync('src/services/discovery.service.ts', 'utf8');

describe('discovery cycle', () => {
  it('skips a domain that is already a published Event-Flow.co.uk supplier before claiming a daily slot', () => {
    // A Hard Reset wipes candidate history so the operator can start over,
    // but must never make the bot forget a domain it has already published
    // -- otherwise every future discovery cycle re-crawls, re-extracts and
    // re-assesses (real crawl/AI spend) suppliers that are already live.
    // Checked before tryClaimDailyAcquisitionSlot so an already-published
    // domain doesn't even consume a daily acquisition slot, let alone a
    // crawl.
    expect(source).toContain(
      "import { getPublishedSupplierByDomain } from '../repositories/published-supplier.repository.js';",
    );
    const checkIndex = source.indexOf('await getPublishedSupplierByDomain(domain)');
    const claimIndex = source.indexOf('await tryClaimDailyAcquisitionSlot(');
    expect(checkIndex).toBeGreaterThan(-1);
    expect(checkIndex).toBeLessThan(claimIndex);
    expect(source).toContain('alreadyPublishedSkipped');
  });

  it('checks Event-Flow.co.uk directly for a business that signed up on its own, before claiming a daily slot', () => {
    // published_suppliers only ever gets a row from this bot's own
    // successful publishes -- it structurally cannot know about a business
    // that registered on EventFlow directly. Checked after every free local
    // check (published_suppliers, candidate dedup) so the network call is
    // only ever spent on a domain that's genuinely new to the bot, and
    // before tryClaimDailyAcquisitionSlot so it doesn't even consume a slot.
    expect(source).toContain(
      "import { eventFlowAlreadyHasSupplierForDomain } from './eventflow-supplier-lookup.service.js';",
    );
    const publishedCheckIndex = source.indexOf('await getPublishedSupplierByDomain(domain)');
    const candidateCheckIndex = source.indexOf('await getCandidateByCanonicalDomain(domain)');
    const eventFlowCheckIndex = source.indexOf('await eventFlowAlreadyHasSupplierForDomain(domain)');
    const claimIndex = source.indexOf('await tryClaimDailyAcquisitionSlot(');
    expect(eventFlowCheckIndex).toBeGreaterThan(publishedCheckIndex);
    expect(eventFlowCheckIndex).toBeGreaterThan(candidateCheckIndex);
    expect(eventFlowCheckIndex).toBeLessThan(claimIndex);
    expect(source).toContain('alreadyOnEventFlowSkipped');
  });

  it('claims a daily provider-search slot before every search call, not just an acquisition slot', () => {
    // A search is issued once per query regardless of how many results
    // survive quality filtering, suppression or dedup -- without its own
    // ceiling, a campaign with many query combinations could keep issuing
    // provider searches indefinitely even once the candidate-acquisition
    // limit for the day is already spent.
    expect(source).toContain(
      "import { tryClaimProviderSearch } from './provider-usage.service.js';",
    );
    const claimIndex = source.indexOf(
      'await tryClaimProviderSearch(providerName, env.ABSOLUTE_MAX_PROVIDER_SEARCHES_PER_DAY)',
    );
    const searchIndex = source.indexOf('await provider.search({');
    expect(claimIndex).toBeGreaterThan(-1);
    expect(claimIndex).toBeLessThan(searchIndex);
  });

  it('records result volume for every search, not just the ones that survive to become candidates', () => {
    // resultsSeen used to only ever live on the in-memory DiscoveryCycleResult
    // (visible in the audit event and worker logs for that one cycle) --
    // recordProviderUsage persists it to the same per-day ledger
    // tryClaimProviderSearch writes searches to, so it's queryable as a
    // running daily total instead of only ever appearing per-cycle.
    expect(source).toContain("import { recordProviderUsage } from './provider-usage.service.js';");
    const searchIndex = source.indexOf('await provider.search({');
    const recordIndex = source.indexOf('await recordProviderUsage({ provider: providerName, resultsSeen: items.length });');
    expect(recordIndex).toBeGreaterThan(searchIndex);
  });
});
