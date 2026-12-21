import { defineConfig } from "cf/config";

// Entrypoint and the ASSETS binding are filled in by @astrojs/cloudflare.
export default defineConfig(() => ({
  worker: {
    name: "sonnet-website",
    compatibilityDate: "2026-12-01",
    assets: {
      // Matches the old Netlify `/* /index.html 200` rule: unknown URLs serve the homepage.
      notFoundHandling: "single-page-application",
    },
    observability: { enabled: true },
  },
}));
