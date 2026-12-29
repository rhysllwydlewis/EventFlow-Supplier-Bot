import { describe, expect, it } from 'vitest';
import type { SiteCrawlResult } from '../src/crawler/site-crawler.js';
import { extractSupplierMedia } from '../src/extraction/image-extractor.js';
import { extractSupplierProfileImage } from '../src/extraction/profile-image-extractor.js';
import { isViewerPageUrl } from '../src/extraction/viewer-url.js';

function crawl(html: string): SiteCrawlResult {
  return {
    rootUrl: 'https://venue.example/',
    finalRootUrl: 'https://venue.example/',
    pages: [{ url: 'https://venue.example/', contentType: 'text/html', html, bytes: Buffer.byteLength(html) }],
    failures: [],
  };
}

describe('Google Drive viewer links', () => {
  it.each([
    'https://drive.google.com/file/d/abc123/view?usp=sharing',
    'https://drive.google.com/file/u/0/d/abc123/view',
    'https://drive.google.com/u/1/file/d/abc123/preview',
    'https://drive.google.com/a/venue.example/file/d/abc123/view',
    'https://drive.google.com/open?id=abc123',
    'https://drive.google.com/drive/folders/abc123',
    'https://drive.google.com/drive/u/0/folders/abc123',
    'https://drive.google.com/drive/u/0/mobile/folders/abc123',
    'https://drive.google.com/folderview?id=abc123',
    'https://drive.google.com/embeddedfolderview?id=abc123',
    'https://docs.google.com/file/d/abc123/view',
  ])('treats %s as a page, not an image', url => {
    expect(isViewerPageUrl(new URL(url))).toBe(true);
  });

  it.each([
    'https://drive.google.com/uc?export=view&id=abc123',
    'https://drive.google.com/thumbnail?id=abc123&sz=w1200',
    'https://lh3.googleusercontent.com/d/abc123',
    'https://venue.example/file/d/photo.jpg',
    'https://docs.google.com/uc?export=view&id=abc123',
  ])('keeps %s', url => {
    expect(isViewerPageUrl(new URL(url))).toBe(false);
  });

  it('never picks a viewer page as the logo', () => {
    const result = extractSupplierProfileImage(crawl(`
      <script type="application/ld+json">
        {"@type":"LocalBusiness","name":"Venue Example","logo":"https://drive.google.com/file/d/abc123/view"}
      </script>
    `));
    expect(result).toBeNull();
  });

  it('never picks a viewer page as a photo', () => {
    const result = extractSupplierMedia(crawl(
      '<meta property="og:image" content="https://drive.google.com/file/d/abc123/view">',
    ));
    expect(result).toEqual([]);
  });
});
