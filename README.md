## Sonnet's Personal Website

Hosted on Cloudflare Workers. Deploy with `yarn deploy`, or push to `main` once Workers Builds is connected.

### Two sites, one build

- `sonnetlamb.com` is the doula site.
- `acting.sonnetlamb.com` is the acting site. Its pages live in `src/pages/acting`, and `src/worker.ts` serves them without the `/acting` prefix.

Both run on the `sonnet-website` Worker, and neither is in `cloudflare.config.ts`: the acting site is a custom domain, and the doula site is a Worker route with placeholder DNS records. New acting pages must be added to `ACTING_LINKS` in `src/sites.ts`.

Previews have no acting subdomain, so use `/acting` there. Locally, use `/acting` or `acting.localhost`.

### Contact form tests

`yarn test` runs Playwright against the built site in Cloudflare's local Workers runtime, where emails are written to `.cloudflare/tmp/email` instead of being sent. Build with Cloudflare's Turnstile test keys first:

```sh
echo "TURNSTILE_SECRET=1x0000000000000000000000000000000AA" > .dev.vars
PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA yarn build
yarn test
```

CI runs the same on every pull request (`.github/workflows/contact-form.yml`).
