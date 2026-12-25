import { describe, expect, it } from 'vitest';
import { decodeHtmlEntities } from '../src/extraction/html-entities.js';

describe('decodeHtmlEntities', () => {
  it('decodes named, decimal and hex references once', () => {
    expect(decodeHtmlEntities('a&amp;b&#38;c&#x26;d&#39;e')).toBe("a&b&c&d'e");
    expect(decodeHtmlEntities('&amp;lt;')).toBe('&lt;');
  });

  it('leaves unknown, out-of-range and unterminated references alone', () => {
    expect(decodeHtmlEntities('&copy; &#0; &#9999999; &#xD800; &amp')).toBe('&copy; &#0; &#9999999; &#xD800; &amp');
  });
});
