import { describe, expect, it } from 'vitest';
import { extractSitemapUrls, parseRobots, robotsAllows } from '../src/crawler/robots.js';

describe('robots and sitemap policy', () => {
  it('prefers EventFlowBot-specific rules over wildcard rules', () => {
    const policy = parseRobots(`
User-agent: *
Disallow: /private

User-agent: EventFlowBot
Disallow: /admin
Allow: /admin/public
Crawl-delay: 2
Sitemap: https://example.com/sitemap.xml
`, 'https://example.com/robots.txt');
    expect(robotsAllows(policy, 'https://example.com/private')).toBe(true);
    expect(robotsAllows(policy, 'https://example.com/admin/secret')).toBe(false);
    expect(robotsAllows(policy, 'https://example.com/admin/public')).toBe(true);
    expect(policy.crawlDelayMs).toBe(2000);
    expect(policy.sitemaps).toEqual(['https://example.com/sitemap.xml']);
  });

  it('uses the longest matching rule and allow on ties', () => {
    const policy = parseRobots('User-agent: *\nDisallow: /packages\nAllow: /packages/public', 'https://example.com/robots.txt');
    expect(robotsAllows(policy, 'https://example.com/packages/private')).toBe(false);
    expect(robotsAllows(policy, 'https://example.com/packages/public')).toBe(true);
  });

  it('matches rules written with a different percent-encoding from the crawled URL', () => {
    const blocked = (pattern: string, path: string) =>
      !robotsAllows(parseRobots(`User-agent: *\nDisallow: ${pattern}`, 'https://example.com/robots.txt'), `https://example.com${path}`);
    expect(blocked('/café', '/café')).toBe(true);
    expect(blocked('/caf%c3%a9', '/café')).toBe(true);
    expect(blocked('/my page', '/my%20page')).toBe(true);
    expect(blocked('/%7Estaff', '/~staff')).toBe(true);
    expect(blocked('/~staff', '/%7estaff')).toBe(true);
    expect(blocked('/a%2Fb', '/a/b')).toBe(false);
  });

  it('never lets percent-encoding normalisation permit a URL the literal rules block', () => {
    const policy = parseRobots('User-agent: *\nDisallow: /caf%C3%A9\nAllow: /café/menu', 'https://example.com/robots.txt');
    expect(robotsAllows(policy, 'https://example.com/café/menu')).toBe(false);
  });

  it('extracts and deduplicates sitemap locations', () => {
    const urls = extractSitemapUrls('<urlset><url><loc>https://example.com/about</loc></url><url><loc>/pricing?x=1&amp;y=2</loc></url><url><loc>https://example.com/about</loc></url></urlset>', 'https://example.com/sitemap.xml');
    expect(urls).toEqual(['https://example.com/about', 'https://example.com/pricing?x=1&y=2']);
  });
});
