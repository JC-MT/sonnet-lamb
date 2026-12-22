## Sonnet's Personal Website

Hosted on Cloudflare Workers. Deploy with `yarn deploy`, or push to `main` once Workers Builds is connected.

### Contact form tests

`yarn test` runs Playwright against the built site in Cloudflare's local Workers runtime, where emails are written to `.cloudflare/tmp/email` instead of being sent. Build with Cloudflare's Turnstile test keys first:

```sh
echo "TURNSTILE_SECRET=1x0000000000000000000000000000000AA" > .dev.vars
PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA yarn build
yarn test
```

CI runs the same on every pull request (`.github/workflows/contact-form.yml`).
