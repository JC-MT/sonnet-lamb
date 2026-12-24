import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import tailwindcss from "@tailwindcss/vite";
import sitemap from "@astrojs/sitemap";
import { publicUrl } from "./src/sites.ts";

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
  // Lets the tests ask the local server for the real hostnames.
  server: { allowedHosts: [".sonnetlamb.com"] },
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
  integrations: [
    sitemap({
      serialize: (item) => ({
        ...item,
        url: publicUrl(new URL(item.url).pathname).replace(/\/$/, ""),
      }),
    }),
  ],
});
