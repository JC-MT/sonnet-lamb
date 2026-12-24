import { handle } from "@astrojs/cloudflare/handler";
import {
  ACTING_LINKS,
  ACTING_ORIGIN,
  DOULA_HOST,
  isActingPath,
  stripActing,
} from "./sites";

type Handle = typeof handle;

const ACTING_PAGES = new Set(["/acting", ...ACTING_LINKS.map((l) => l.href)]);

// Permanent for search engines, but browsers recheck hourly in case it changes.
const redirect = (location: string, status = 301) =>
  new Response(null, {
    status,
    headers: { Location: location, "Cache-Control": "public, max-age=3600" },
  });

export default {
  async fetch(...[request, env, ctx]: Parameters<Handle>): Promise<Response> {
    const url = new URL(request.url);

    if (!url.hostname.startsWith("acting.")) {
      // Old acting links. Only on the real domain: previews and localhost have no
      // acting subdomain, so /acting keeps working there.
      if (url.hostname === DOULA_HOST && isActingPath(url.pathname)) {
        return redirect(ACTING_ORIGIN + stripActing(url.pathname) + url.search);
      }
      return handle(request, env, ctx);
    }

    if (isActingPath(url.pathname)) {
      return redirect(url.origin + stripActing(url.pathname) + url.search);
    }
    // The contact endpoint, and files such as /favicon.svg, are shared.
    if (url.pathname.startsWith("/api/") || /\.\w+$/.test(url.pathname)) {
      return handle(request, env, ctx);
    }

    const page = `/acting${url.pathname}`.replace(/\/$/, "");
    if (!ACTING_PAGES.has(page)) return redirect(`${url.origin}/`, 302);

    const doulaOrigin = `${url.protocol}//${url.host.replace(/^acting\./, "")}`;
    url.pathname = page;
    const response = await handle(new Request(url, request), env, ctx);

    // Pages are built with /acting links; point them at this host instead.
    return new HTMLRewriter()
      .on("a[href^='/']", {
        element(a) {
          const href = a.getAttribute("href")!;
          a.setAttribute(
            "href",
            isActingPath(href) ? stripActing(href) : doulaOrigin + href,
          );
        },
      })
      .transform(response);
  },
};
