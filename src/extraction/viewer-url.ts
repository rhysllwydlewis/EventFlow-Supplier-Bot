// A Google Drive share link opens an HTML viewer (or folder) page, so it never
// loads as an <img>. Drive's direct forms (/uc, /thumbnail) are left alone.
const DRIVE_PAGE_PATH_RE =
  /^(?:\/a\/[^/]+)?(?:\/drive)?(?:\/u\/\d+)?(?:\/mobile)?\/(?:file(?:\/u\/\d+)?\/d\/|folders\/|(?:embedded)?folderview\/?$|open\/?$)/i;
const DRIVE_HOSTS = new Set(['drive.google.com', 'docs.google.com']);

export function isViewerPageUrl(url: URL): boolean {
  return DRIVE_HOSTS.has(url.hostname.toLowerCase()) && DRIVE_PAGE_PATH_RE.test(url.pathname);
}

function isViewerPageLink(value: string): boolean {
  return URL.canParse(value) && isViewerPageUrl(new URL(value));
}

// Shadow profiles saved before the extractors rejected viewer pages still hold
// them. Cleaned on read, so compliance, the audit and every EventFlow payload
// see only media that can load.
export function withoutViewerPageMedia<
  P extends { image: string | null },
  E extends { url: string },
>(media: { coverImage: string | null; images: string[]; packages: P[]; mediaEvidence: E[] }) {
  const images = media.images.filter(url => !isViewerPageLink(url));
  const coverIsViewer = media.coverImage !== null && isViewerPageLink(media.coverImage);
  return {
    coverImage: coverIsViewer ? images[0] ?? null : media.coverImage,
    images,
    packages: media.packages.map(pkg =>
      pkg.image && isViewerPageLink(pkg.image) ? { ...pkg, image: null } : pkg),
    mediaEvidence: media.mediaEvidence.filter(item => !isViewerPageLink(item.url)),
  };
}
