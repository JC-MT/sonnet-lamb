// The doula and acting sites are one build. Acting pages live in src/pages/acting
// and are served from their own subdomain by src/worker.ts.
export const DOULA_HOST = "sonnetlamb.com";
export const DOULA_ORIGIN = `https://${DOULA_HOST}`;
export const ACTING_ORIGIN = `https://acting.${DOULA_HOST}`;

/** Every acting page, in menu order. The home page is not in the menu. */
export const ACTING_LINKS = [
  { href: "/acting/reels", label: "Reels" },
  { href: "/acting/gallery", label: "Gallery" },
  { href: "/acting/about", label: "About" },
  { href: "/acting/news", label: "News" },
  { href: "/acting/contact", label: "Contact" },
];

/** Astro builds pages as files, so Astro.url is `/acting.html` rather than `/acting`. */
export const pagePath = (url: URL) =>
  url.pathname.replace(/(\/index)?\.html$/, "") || "/";

export const isActingPath = (pathname: string) =>
  pathname === "/acting" || pathname.startsWith("/acting/");

/** `/acting/reels` -> `/reels`, `/acting` -> `/` */
export const stripActing = (pathname: string) =>
  pathname.replace(/^\/acting\/?/, "/");

/** The public address of a page, from its path in the build. */
export const publicUrl = (pathname: string) =>
  isActingPath(pathname)
    ? new URL(stripActing(pathname), ACTING_ORIGIN).href
    : new URL(pathname, DOULA_ORIGIN).href;
