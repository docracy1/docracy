import { Hono } from "hono";
import { cors } from "hono/cors";
import documents from "./routes/documents";
import sign from "./routes/sign";
import feedback from "./routes/feedback";
import auth from "./routes/auth";
import billing from "./routes/billing";
import account from "./routes/account";
import templates from "./routes/templates";
import webhooksRoute from "./routes/webhooks";
import connectorsRoute from "./routes/connectors";
import teamRoute from "./routes/team";
import brandingRoute from "./routes/branding";
import brandingPublicRoute from "./routes/brandingPublic";
import contactsRoute from "./routes/contacts";
import bulkSendRoute from "./routes/bulkSend";
import embedRoute from "./routes/embed";
import zapierRoute from "./routes/zapier";
import aiRoute from "./routes/ai";
import analyticsRoute from "./routes/analytics";
import adminRoute from "./routes/admin";
import statusRoute from "./routes/status";
import unsubscribeRoute from "./routes/unsubscribe";
import remitWaitlistRoute from "./routes/remitWaitlist";
import transakRoute from "./routes/transak";
import resendWebhook from "./routes/resendWebhook";
import whatsappWebhook from "./routes/whatsappWebhook";
import { blogPostsAdmin, blogPostsPublic } from "./routes/blogPosts";
import { automation } from "./routes/automation";
import { verifyPublic } from "./routes/verify";
import { importGoogleDoc } from "./routes/importGoogleDoc";
import { marketplaceAccount, marketplacePublic, marketplaceAdmin } from "./routes/marketplace";
import constanciaRoute from "./routes/constancia";
import payerRoute from "./routes/payer";
import { roadmapAdmin, roadmapPublic } from "./routes/roadmap";
import { runReminderSweep } from "./lib/reminders";
import { runArchiveNagSweep } from "./lib/archiveNag";
import { runCobroRemindSweep } from "./lib/cobro";
import { reconcileD1Index } from "./lib/index-d1";
import { runExpiredDocCleanup } from "./lib/cleanup";
import { cleanupVisitorCount } from "./lib/visitorCountDb";
import { runHealthCheckAndAlert } from "./lib/healthcheck";
import { runCryptoReminderSweep, runPaymentFreezeSweep } from "./lib/paymentFreeze";
import { runOnboardingEmailSweep } from "./lib/onboardingEmails";
import { runCompletionEmailSweep } from "./lib/completionEmails";
import { runSpaSmokeAndAlert } from "./lib/spaSmoke";
import { BLOG_WEEKLY_CRON, runWeeklyBlogPublish, isWeeklyBlogMondayUtc } from "./lib/blogWeekly";
import { runCappedWeeklyTemplatePublish, runHourlyLegacyBatchDrain, runWeeklyTemplateCatchUpIfEmpty } from "./lib/templateWeekly";
import { reconcileStaleCheckouts } from "./lib/billingReconcile";
import { runDuePinDeliverySweep } from "./lib/pinDelivery";
import type { Env } from "@docracy/shared";
import { isWiseSyncHour, runWiseSync } from "./lib/wiseSync";
import { isDailySweepHour } from "./lib/cronSchedule";

/**
 * Off since 25.11.2026 (owner: docracy.io moves to docstoc.io, "die seite ist komplett umsonst und bringt nichts"):
 * no more AI-drafted blog posts or templates (weekly publish, catch-up, legacy queue drain). Their pages would only
 * redirect, and mass AI pages are what the Google core update of November 2026 demoted. Reminders and sweeps for
 * documents already sent keep running.
 */
const AI_PUBLISHING = false;

const app = new Hono<{ Bindings: Env }>();

// credentials: true + an explicit echoed origin — session cookies need both; a wildcard origin
// is browser-rejected once credentialed requests are involved.
/**
 * docracy is discontinued (owner 1.12.2026: "Schnittstelle und Jobs abschalten"; the site redirects to docstoc.io since
 * 25.11. and fully since 1.12.). Every request answers 410 (API paths, JSON) or 301 to docstoc.io; no sweep, mail or
 * reminder runs any more. The one exception is the owner's Wise cash-flow dashboard, which has no cron of its own and is
 * synced from this trigger every 6 hours. Data in KV, R2 and D1 stays untouched. false brings the old service back.
 */
export const DOCRACY_OFF = true;

app.use(
  "/api/*",
  cors({
    origin: (_origin, c) => c.env.PUBLIC_APP_URL,
    credentials: true,
  })
);

// Security headers on every response (1.11.2026). The API answers JSON, PDFs and a few small HTML
// pages (unsubscribe); nothing here is meant to be framed. The CSP applies to text responses only:
// a PDF opened directly in the browser keeps the viewer's own defaults.
app.use("*", async (c, next) => {
  await next();
  const h = c.res.headers;
  h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("X-Frame-Options", "DENY");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  const contentType = h.get("content-type") ?? "";
  if (!h.has("Content-Security-Policy")) {
    if (contentType.includes("text/html")) {
      h.set(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
      );
    } else if (contentType.includes("application/json") || contentType.includes("text/plain")) {
      h.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    }
  }
});

// docracy is discontinued (DOCRACY_OFF below): every request except robots.txt answers 410 (API, JSON) or 301 to
// docstoc.io, after the security headers above are set.
app.use("*", async (c, next) => {
  if (!DOCRACY_OFF || c.req.path === "/robots.txt") return next();
  const url = new URL(c.req.url);
  if (c.req.path.startsWith("/api") || url.hostname.startsWith("api.")) {
    return c.json({ error: "gone", message: "docracy has been discontinued.", see: "https://docstoc.io/" }, 410);
  }
  return c.redirect("https://docstoc.io/", 301);
});

// An unset TOKEN_SECRET would otherwise silently become the string "undefined" wherever it's
// used to sign/verify links — every link would still "work" but with a predictable, guessable
// key. Fail loudly instead of shipping that quietly.
app.use("/api/*", async (c, next) => {
  if (!c.env.TOKEN_SECRET) {
    return c.json({ error: "Server misconfigured: TOKEN_SECRET is not set" }, 500);
  }
  await next();
});

// api.docracy.io serves no browsable pages — every route is a JSON API endpoint (many auth-gated,
// returning 401/404 for unauthenticated or bare requests). Without this, Cloudflare's own default
// robots.txt permits Googlebot to crawl the domain, which then reports those API responses as
// indexing errors in Search Console for a page that was never meant to be indexed.
// The two sitemaps served here (listed in docracy.io/robots.txt) stay readable; a blanket Disallow kept
// Google from fetching them.
app.get("/robots.txt", (c) =>
  c.text(
    "User-agent: *\nAllow: /api/blog-posts/sitemap.xml$\nAllow: /api/marketplace/sitemap.xml$\nDisallow: /\n"
  )
);

app.route("/api/documents", documents);
app.route("/api", sign);
app.route("/api/feedback", feedback);
app.route("/api/auth", auth);
app.route("/api/billing", billing);
app.route("/api/account", account);
app.route("/api/account/templates", templates);
app.route("/api/account/marketplace", marketplaceAccount);
app.route("/api/marketplace", marketplacePublic);
app.route("/api/admin/marketplace", marketplaceAdmin);
app.route("/api/account/webhooks", webhooksRoute);
app.route("/api/account/connectors", connectorsRoute);
app.route("/api/account/team", teamRoute);
app.route("/api/account/branding", brandingRoute);
app.route("/api/account/contacts", contactsRoute);
app.route("/api/account/bulk-send", bulkSendRoute);
app.route("/api/embed", embedRoute);
app.route("/api/branding", brandingPublicRoute);
app.route("/api/zapier", zapierRoute);
app.route("/api/account/ai", aiRoute);
app.route("/api/analytics", analyticsRoute);
app.route("/api/admin", adminRoute);
app.route("/api/admin/blog-posts", blogPostsAdmin);
app.route("/api/blog-posts", blogPostsPublic);
app.route("/api/automation", automation);
app.route("/api/verify", verifyPublic);
app.route("/api/import/google-doc", importGoogleDoc);
app.route("/api/admin/roadmap", roadmapAdmin);
app.route("/api/roadmap", roadmapPublic);
app.route("/api/remit-waitlist", remitWaitlistRoute);
app.route("/api/transak", transakRoute);
app.route("/api/status", statusRoute);
app.route("/api/constancia", constanciaRoute);
app.route("/api/payer", payerRoute);
app.route("/api/unsubscribe", unsubscribeRoute);
app.route("/api/webhooks/resend", resendWebhook);
app.route("/api/webhooks/whatsapp", whatsappWebhook);

// Hourly cron runs onboarding drip + completion nudges, a Stripe checkout reconcile for unpaid
// accounts whose Checkout Session already completed (missed webhook), and a weekly-template
// catch-up when /api/marketplace?origin=weekly is still empty (D1 migrations often never apply
// in CI). In the 08 UTC hour the same trigger runs the daily sweeps instead (reminders/cleanup/health,
// and on Mondays (UTC) one queued SEO blog post plus up to 10 FreeTemplate-quality Marketplace
// templates, docracy.com taxonomy) — one trigger only, account limit (src/lib/cronSchedule.ts).
// Offset to :07, not :00 — see wrangler.toml's [triggers] comment for why (thundering-herd 522s
// observed right at the hour mark). Must exactly match the hourly entry in wrangler.toml's crons.
const HOURLY_CRON = "7 * * * *";


export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    if (!env.TOKEN_SECRET) {
      console.error("Skipping scheduled sweeps: TOKEN_SECRET is not set");
      return;
    }
    if (DOCRACY_OFF) {
      // Only the owner's Wise dashboard sync, at its hours (see the comment on DOCRACY_OFF).
      if (event.cron === HOURLY_CRON && isWiseSyncHour(event.scheduledTime)) await runWiseSync(env).catch((err) => console.error("Wise sync failed:", err));
      return;
    }

    // The former "22 8 * * *" trigger still takes the daily path if it ever fires (e.g. during a rollout).
    if (event.cron === HOURLY_CRON && !isDailySweepHour(event.scheduledTime)) {
      // The owner's Wise dashboard rides this trigger every 6 hours. Awaited at the end of the handler, not in
      // waitUntil: its /api/sync answers only when the whole sync is done, and from waitUntil the call was cut off
      // (25.10.2026: both runs "clientDisconnected" on the dashboard, nothing written).
      const wiseSync = isWiseSyncHour(event.scheduledTime);
      // SPA smoke must finish before onboarding/completion sweeps. They share one cron invocation
      // (account trigger limit — see wrangler.toml); concurrent waitUntil used to starve the smoke
      // check's public Pages fetches of subrequest/CPU budget and produced false 522 alerts on the
      // old api.docracy.io self-fetch. Auth shape is now in-process; Pages probes still need a quiet
      // window first.
      ctx.waitUntil(
        (async () => {
          try {
            await runSpaSmokeAndAlert(env);
          } catch (err) {
            console.error("SPA smoke sweep failed:", err);
          }
          await Promise.all([
            runOnboardingEmailSweep(env).catch((err) => console.error("Onboarding email sweep failed:", err)),
            runCompletionEmailSweep(env).catch((err) => console.error("Completion-email sweep failed:", err)),
            reconcileStaleCheckouts(env).catch((err) => console.error("Billing checkout reconcile failed:", err)),
            runDuePinDeliverySweep(env).catch((err) => console.error("PIN delivery sweep failed:", err)),
          ]);
          // After smoke + email so this AI/PDF batch cannot starve the public Pages probes.
          if (AI_PUBLISHING) {
            await runWeeklyTemplateCatchUpIfEmpty(env).catch((err) =>
              console.error("Weekly template catch-up failed:", err)
            );
          // Unattended continuation of whatever's left in template_topic_queue (the legacy-batch-2
          // redraft backlog) — up to HOURLY_LEGACY_DRAIN_BATCH per firing, hard-capped for the day
          // by the same KV budget the admin drain-template-queue route uses (adminDrainBudget.ts).
            await runHourlyLegacyBatchDrain(env).catch((err) => console.error("Hourly legacy batch drain failed:", err));
          }
        })()
      );
      if (wiseSync) await runWiseSync(env).catch((err) => console.error("Wise sync failed:", err));
      return;
    }

    // Daily path: the hourly trigger in the 08 UTC hour (never a Wise sync hour, see cronSchedule.test.ts),
    // and any unmatched cron string — keep previous behavior.
    if (AI_PUBLISHING && (isWeeklyBlogMondayUtc(new Date()) || event.cron === BLOG_WEEKLY_CRON)) {
      ctx.waitUntil(runWeeklyBlogPublish(env).catch((err) => console.error("Weekly blog publish failed:", err)));
      ctx.waitUntil(runCappedWeeklyTemplatePublish(env).catch((err) => console.error("Weekly template publish failed:", err)));
    }

    ctx.waitUntil(runReminderSweep(env));
    ctx.waitUntil(runArchiveNagSweep(env).catch((err) => console.error("Archive nag sweep failed:", err)));
    ctx.waitUntil(runCobroRemindSweep(env).catch((err) => console.error("Cobro remind sweep failed:", err)));
    ctx.waitUntil(reconcileD1Index(env).catch((err) => console.error("D1 reconciliation sweep failed:", err)));
    ctx.waitUntil(runExpiredDocCleanup(env).catch((err) => console.error("Expired doc cleanup sweep failed:", err)));
    ctx.waitUntil(cleanupVisitorCount(env).catch((err) => console.error("Visitor count cleanup failed:", err)));
    ctx.waitUntil(runHealthCheckAndAlert(env).catch((err) => console.error("Healthcheck sweep failed:", err)));
    ctx.waitUntil(runPaymentFreezeSweep(env).catch((err) => console.error("Payment freeze sweep failed:", err)));
    ctx.waitUntil(runCryptoReminderSweep(env).catch((err) => console.error("Crypto reminder sweep failed:", err)));
  },
};
