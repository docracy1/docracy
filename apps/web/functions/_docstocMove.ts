// docracy.io moves to docstoc.io (owner 25.11.2026: "docracy kannst du gleich heute auf docstoc umstellen"; no paying
// customers, e-signature pages brought impressions but no business). Every public marketing page answers 301 to its
// docstoc.io counterpart: the same template where docstoc has it (_docstocMap.json, built from the Search Console and
// sitemap comparison of 25.11.2026), otherwise the matching docstoc hub, otherwise the docstoc home page.
//
// Until 1.12.2026 the running app (signing links, login, dashboard, API) stayed for documents already sent; since then
// everything redirects (see staysOnDocracy).
import MAP from "./_docstocMap.json";

const DOCSTOC = "https://docstoc.io";
const map = MAP as Record<string, string>;

/**
 * Since 1.12.2026 (owner: "docracy app --> sollte schon umgeleitet auf docstoc sein") the app is off as well: every
 * path answers 301 to docstoc.io, signing, status and login links included. Only robots.txt and sitemap.xml stay, so
 * search engines keep finding the old addresses and follow their redirects.
 */
const KEEP_EXACT = new Set(["/robots.txt", "/sitemap.xml"]);

/** Whether a path is still served on docracy.io. */
export function staysOnDocracy(pathname: string): boolean {
  return KEEP_EXACT.has(pathname);
}

/** The docstoc.io address for a docracy.io marketing path. */
export function docstocTarget(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (map[path]) return map[path];
  if (path === "/") return `${DOCSTOC}/`;
  if (/^\/(free-templates|es\/plantillas-gratis|marketplace|template-marketplace|es\/marketplace-de-plantillas|packets|industry|llc-legal-templates|startup-legal-templates|submit-template)(\/|$)/.test(path)) {
    return `${DOCSTOC}/document-templates/`;
  }
  if (path === "/blog" || path.startsWith("/blog/")) return `${DOCSTOC}/blog/`;
  if (path === "/es" || path.startsWith("/es/")) return `${DOCSTOC}/es/`;
  return `${DOCSTOC}/`;
}
