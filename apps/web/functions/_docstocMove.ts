// docracy.io moves to docstoc.io (owner 25.11.2026: "docracy kannst du gleich heute auf docstoc umstellen"; no paying
// customers, e-signature pages brought impressions but no business). Every public marketing page answers 301 to its
// docstoc.io counterpart: the same template where docstoc has it (_docstocMap.json, built from the Search Console and
// sitemap comparison of 25.11.2026), otherwise the matching docstoc hub, otherwise the docstoc home page.
//
// Still served on docracy.io during the wind-down: signing and status links of documents already sent (they expire
// after 9 days), login, dashboard, admin, team invites, the verification page, the token pages (income proof, 1099,
// constancia) and the legal pages, plus every file and /api route. New documents can no longer be started from the site
// (/prepare, /try and the landing pages redirect).
import MAP from "./_docstocMap.json";

const DOCSTOC = "https://docstoc.io";
const map = MAP as Record<string, string>;

const KEEP_EXACT = new Set([
  "/login",
  "/dashboard",
  "/prepare/sent",
  "/verify",
  "/es/verificar",
  "/privacy",
  "/terms",
  "/imprint",
  "/dpa",
  "/trust",
]);
const KEEP_PREFIX = [
  "/api/",
  "/sign/",
  "/signed/",
  "/status/",
  "/embed/",
  "/auth/",
  "/admin/",
  "/team/",
  "/income-proof/",
  "/es/constancia/",
  "/es/firmado/",
  "/1099-season/",
  "/es/temporada-1099/",
];

/** Whether a path still belongs to the running app on docracy.io. */
export function staysOnDocracy(pathname: string): boolean {
  if (/\.[a-z0-9]+$/i.test(pathname)) return true; // files: scripts, styles, PDFs, sitemaps, robots.txt
  if (KEEP_EXACT.has(pathname)) return true;
  return KEEP_PREFIX.some((p) => pathname.startsWith(p));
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
