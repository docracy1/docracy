import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(__dirname, "_middleware.ts");
const out = path.join(os.tmpdir(), `middleware-test-${process.pid}.cjs`);
buildSync({
  entryPoints: [src],
  outfile: out,
  bundle: true,
  platform: "node",
  format: "cjs",
  logLevel: "silent",
});
const { onRequest } = createRequire(import.meta.url)(out);

// Prerendered homepage shell: what the ASSETS binding returns for /index.html AND, through the
// `/* /index.html 200` catch-all, for every path that has no real file of its own.
const INDEX_HTML = `<!doctype html><html><head><title>Home</title><link rel="canonical" href="https://docracy.io/"/></head>
<body><div id="root"><h1>Stop chasing the invoice</h1></div><script type="module" src="/assets/index-abc123.js"></script></body></html>`;

// Simulates the Cloudflare Pages asset layer: `_redirects` rules first (301), then real files,
// then the SPA catch-all serving index.html as a 200 for anything else.
function makeContext(url, { redirects = {}, files = {} } = {}) {
  const assetFetch = async (input) => {
    const u = new URL(input instanceof Request ? input.url : String(input));
    if (redirects[u.pathname]) {
      return new Response(null, { status: 301, headers: { Location: new URL(redirects[u.pathname], u.origin).toString() } });
    }
    // Pages serves an extensionless URL from its `<path>.html` file.
    const file = files[u.pathname] ?? files[`${u.pathname}.html`];
    if (file) {
      return new Response(file, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    }
    return new Response(INDEX_HTML, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  };
  const request = new Request(url, { method: "GET" });
  const nextCalls = [];
  return {
    nextCalls,
    context: {
      request,
      env: { ASSETS: { fetch: assetFetch } },
      waitUntil() {},
      next: async () => {
        nextCalls.push(request.url);
        return assetFetch(request);
      },
    },
  };
}

const LEAF_HTML = `<!doctype html><html><head><title>Pricing</title></head><body><div id="root"><h1>Pricing</h1></div><script type="module" src="/assets/index-abc123.js"></script></body></html>`;

// docracy.io moved to docstoc.io (owner 25.11.2026, functions/_docstocMove.ts): marketing pages answer one 301 to
// docstoc, the same template where docstoc has it, otherwise the matching hub or the home page.
for (const [path, target] of [
  ["/", "https://docstoc.io/"],
  ["/templates", "https://docstoc.io/"],
  ["/pricing", "https://docstoc.io/"],
  ["/docusign-alternative", "https://docstoc.io/"],
  ["/free-templates/mutual-nda", "https://docstoc.io/document-templates/mutual-nda-template"],
  ["/free-templates/no-such-template", "https://docstoc.io/document-templates/"],
  ["/blog/anything", "https://docstoc.io/blog/"],
  ["/es/crear-firma-digital", "https://docstoc.io/es/"],
  ["/esign-ueta", "https://docstoc.io/"],
  ["/this-does-not-exist", "https://docstoc.io/"],
]) {
  const { context, nextCalls } = makeContext(`https://docracy.io${path}`);
  const res = await onRequest(context);
  assert.equal(res.status, 301, path);
  assert.equal(res.headers.get("location"), target, path);
  assert.equal(nextCalls.length, 0, path);
}

// The running app stays: signing and status links, files and the API are not redirected.
for (const path of ["/sign/abc", "/signed/abc", "/status/abc", "/verify", "/privacy", "/assets/index-abc123.js", "/sitemap.xml"]) {
  const { context } = makeContext(`https://docracy.io${path}`);
  const res = await onRequest(context);
  assert.notEqual(res.status, 301, path);
}

// Client-only app routes keep the emptied, noindex SPA shell (status 200) — no redirect probe.
{
  const { context } = makeContext("https://docracy.io/dashboard");
  const res = await onRequest(context);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
  const body = await res.text();
  assert.ok(!body.includes("Stop chasing the invoice"));
  assert.ok(body.includes('type="module"'));
}

fs.rmSync(out, { force: true });
console.log("_middleware.test.mjs OK");
