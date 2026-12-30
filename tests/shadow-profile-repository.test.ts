import { describe, expect, it, vi } from 'vitest';
import { assessShadowProfileCompliance } from '../src/services/compliance.service.js';

const records: unknown[] = [];
vi.mock('../src/lib/mongo.js', () => ({
  getDatabase: async () => ({
    collection: () => ({
      findOne: async () => records[0] ?? null,
      find: () => ({
        toArray: async () => records,
        sort: () => ({ limit: () => ({ toArray: async () => records }) }),
      }),
    }),
  }),
}));

const { getShadowProfile, getShadowProfilesForCandidateIds, listShadowProfiles } = await import(
  '../src/repositories/shadow-profile.repository.js'
);

const viewer = 'https://drive.google.com/file/d/abc123/view';
const photo = 'https://venue.example/hero.jpg';

const evidence = (url: string) => ({
  url,
  sourcePageUrl: 'https://venue.example/',
  kind: 'open_graph' as const,
  alt: null,
  width: null,
  height: null,
  score: 50,
  sameSite: true,
});

const pkg = (image: string) => ({
  name: 'Hire',
  description: 'Room hire',
  price: '',
  features: [],
  sourceUrl: 'https://venue.example/',
  image,
});

function stored(overrides: Record<string, unknown> = {}) {
  return {
    candidateId: 'candidate_1',
    businessName: 'Example Venue',
    category: 'Venues',
    location: 'Cardiff',
    website: 'https://venue.example/',
    description: 'A venue in Cardiff.',
    publicEmail: null,
    publicPhone: null,
    advertisedPrices: [],
    services: [],
    packages: [pkg(viewer), pkg(photo)],
    evidenceIds: [],
    coverImage: viewer,
    images: [viewer, photo],
    mediaEvidence: [evidence(viewer), evidence(photo)],
    dataConfidence: 60,
    publicationQuality: 60,
    generatedAt: '2026-12-01T00:00:00.000Z',
    generatorVersion: 'test',
    ...overrides,
  };
}

describe('stored viewer-page media', () => {
  it('is left out of every read', async () => {
    records.splice(0, records.length, stored());
    const reads = [
      await getShadowProfile('candidate_1'),
      (await listShadowProfiles())[0],
      (await getShadowProfilesForCandidateIds(['candidate_1']))[0],
    ];
    for (const profile of reads) {
      expect(profile).toMatchObject({
        coverImage: photo,
        images: [photo],
        packages: [{ image: null }, { image: photo }],
        mediaEvidence: [{ url: photo }],
      });
    }
  });

  it('does not satisfy the publication media requirement', async () => {
    records.splice(0, records.length, stored({ images: [viewer] }));
    const profile = (await getShadowProfile('candidate_1'))!;
    expect(profile).toMatchObject({ coverImage: null, images: [] });
    const assessment = assessShadowProfileCompliance({ profile, evidence: [], minimumPublicationQuality: 0 });
    expect(JSON.stringify(assessment)).toContain('missing_media');
  });
});
