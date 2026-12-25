const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
};

// Attribute values pulled out of raw HTML with a regex are still entity-encoded.
// The URL constructor does not decode them, so `?a=1&amp;width=1920` (or
// WordPress's `&#038;`) would be stored on a live profile with the query mangled.
// A single pass, so `&amp;lt;` decodes to the literal text `&lt;`, not `<`.
export function decodeHtmlEntities(value: string): string {
  return value.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|(amp|quot|apos|lt|gt));/g, (entity, decimal, hex, named) => {
    if (named) return NAMED_ENTITIES[named as string] ?? entity;
    const code = decimal ? Number.parseInt(decimal as string, 10) : Number.parseInt(hex as string, 16);
    const surrogate = code >= 0xd800 && code <= 0xdfff;
    return code > 0 && code <= 0x10ffff && !surrogate ? String.fromCodePoint(code) : entity;
  });
}
