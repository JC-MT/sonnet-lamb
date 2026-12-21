import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import tailwindcss from "@tailwindcss/vite";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://sonnetlamb.com",
  base: "/",
  trailingSlash: "never",
  build: {
    format: "file",
  },
  adapter: cloudflare({
    // Optimize images with sharp at build time, as on Netlify (imageCDN: false).
    imageService: "compile",
  }),
  // No sessions used; stops the adapter from provisioning a KV namespace.
  session: false,
  prefetch: true,
  vite: {
    plugins: [
      tailwindcss({
        optimize: true,
      }),
    ],
    build: {
      cssMinify: true,
    },
  },
  integrations: [sitemap()],
});
