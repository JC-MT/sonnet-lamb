import { bindings, defineConfig } from "cf/config";

const CONTACT_TO = "sayhello@sonnetlamb.com";
const CONTACT_FROM = "website@sonnetlamb.com";

// The ASSETS binding is filled in by @astrojs/cloudflare.
export default defineConfig(() => ({
  worker: {
    name: "sonnet-website",
    compatibilityDate: "2026-12-01",
    // Serves the acting pages on acting.sonnetlamb.com. The domains are set up
    // in Cloudflare, not here (see README).
    entrypoint: "./src/worker.ts",
    assets: {
      // Matches the old Netlify `/* /index.html 200` rule: unknown URLs serve the homepage.
      notFoundHandling: "single-page-application",
      // The Worker picks the site by hostname. Built files are the same on both.
      runWorkerFirst: ["/*", "!/_astro/*"],
    },
    observability: { enabled: true },
    env: {
      // Contact form (src/pages/api/contact.ts).
      // Pinned: this binding can only ever deliver to CONTACT_TO, from CONTACT_FROM.
      EMAIL: bindings.sendEmail({
        destinationAddress: CONTACT_TO,
        allowedSenderAddresses: [CONTACT_FROM],
      }),
      // 5 submissions per IP per minute.
      CONTACT_LIMITER: bindings.rateLimit({
        namespace: "1001",
        simple: { limit: 5, period: 60 },
      }),
      // Set with: npx cf workers secrets update (or the dashboard). Locally: .dev.vars
      TURNSTILE_SECRET: bindings.secret(),
      CONTACT_TO: bindings.text(CONTACT_TO),
      CONTACT_FROM: bindings.text(CONTACT_FROM),
    },
  },
}));
