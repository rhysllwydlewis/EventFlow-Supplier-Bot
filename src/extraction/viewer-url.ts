// A Google Drive share link opens an HTML viewer (or folder) page, so it never
// loads as an <img>. Drive's direct forms (/uc, /thumbnail) are left alone.
const DRIVE_PAGE_PATH_RE =
  /^(?:\/a\/[^/]+)?(?:\/drive)?(?:\/u\/\d+)?(?:\/mobile)?\/(?:file(?:\/u\/\d+)?\/d\/|folders\/|(?:embedded)?folderview\/?$|open\/?$)/i;
const DRIVE_HOSTS = new Set(['drive.google.com', 'docs.google.com']);

export function isViewerPageUrl(url: URL): boolean {
  return DRIVE_HOSTS.has(url.hostname.toLowerCase()) && DRIVE_PAGE_PATH_RE.test(url.pathname);
}
