import { expect, test } from "@playwright/test";

const DOULA = "http://localhost:4329";
// Browsers resolve *.localhost to this machine.
const ACTING = "http://acting.localhost:4329";

const theme = "html[data-theme]";

test("acting subdomain serves the acting site at short URLs", async ({
  page,
}) => {
  await page.goto(ACTING);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /SONNET\s*LAMB/,
  );
  await expect(page.locator(theme)).toHaveAttribute("data-theme", "acting");

  // Moving between pages keeps the URL short and the theme in place.
  await page.getByRole("link", { name: "Reels" }).click();
  await expect(page).toHaveURL(`${ACTING}/reels`);
  await expect(page.locator(theme)).toHaveAttribute("data-theme", "acting");
  await expect(page.getByRole("link", { name: "Reels" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(await page.locator("a[href*='/acting']").count()).toBe(0);
});

test("acting site links back to the doula site", async ({ page }) => {
  await page.goto(ACTING);
  await page.getByRole("link", { name: "birth doula" }).click();
  await expect(page).toHaveURL(`${DOULA}/`);
  await expect(page.locator(theme)).toHaveAttribute("data-theme", "earthy");
});

test("without the subdomain, /acting still works (previews, localhost)", async ({
  page,
}) => {
  await page.goto(DOULA);
  await page.getByRole("link", { name: "acting work" }).click();
  await expect(page).toHaveURL(`${DOULA}/acting`);
  await expect(page.locator(theme)).toHaveAttribute("data-theme", "acting");
});

test("acting contact form posts to its own subdomain", async ({ page }) => {
  await page.goto(`${ACTING}/contact`);
  const status = await page.evaluate(async () => {
    const res = await fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ form: "other" }),
    });
    return res.status;
  });
  expect(status).toBe(400); // reached the endpoint and passed its same-origin check
});

test("each site has its own link preview", async ({ page }) => {
  for (const [url, name, folder] of [
    [
      `${ACTING}/reels`,
      "Sonnet Lamb, Actor",
      "acting.sonnetlamb.com/assets/acting",
    ],
    [
      `${DOULA}/services`,
      "Sonnet Lamb, Birth Doula",
      "//sonnetlamb.com/assets/doula",
    ],
  ]) {
    await page.goto(url);
    await expect(page.locator("meta[property='og:site_name']")).toHaveAttribute(
      "content",
      name,
    );
    const image = await page
      .locator("meta[property='og:image']")
      .getAttribute("content");
    expect(image).toContain(folder);
    const res = await page.request.get(DOULA + new URL(image!).pathname);
    expect(res.headers()["content-type"]).toBe("image/jpeg");
  }
});

test("search engines see one address per page", async ({ page }) => {
  const canonical = page.locator("link[rel=canonical]");
  await page.goto(`${ACTING}/reels`);
  await expect(canonical).toHaveAttribute(
    "href",
    "https://acting.sonnetlamb.com/reels",
  );
  await page.goto(`${DOULA}/services`);
  await expect(canonical).toHaveAttribute(
    "href",
    "https://sonnetlamb.com/services",
  );

  const sitemap = await (
    await page.request.get(`${DOULA}/sitemap-0.xml`)
  ).text();
  expect(sitemap).toContain("<loc>https://acting.sonnetlamb.com/reels</loc>");
  expect(sitemap).not.toContain("sonnetlamb.com/acting");
});

test.describe("redirects", () => {
  for (const [name, host, path, status, location] of [
    [
      "old acting home",
      "sonnetlamb.com",
      "/acting",
      301,
      "https://acting.sonnetlamb.com/",
    ],
    [
      "old acting page, keeping the query",
      "sonnetlamb.com",
      "/acting/contact?test",
      301,
      "https://acting.sonnetlamb.com/contact?test",
    ],
    [
      "/acting on the subdomain",
      "acting.sonnetlamb.com",
      "/acting/reels",
      301,
      "/reels",
    ],
    ["unknown acting page", "acting.sonnetlamb.com", "/services", 302, "/"],
  ] as const) {
    test(name, async ({ request }) => {
      const res = await request.get(DOULA + path, {
        headers: { Host: host },
        maxRedirects: 0,
      });
      expect(res.status()).toBe(status);
      expect(res.headers().location).toMatch(
        new RegExp(`${location.replace(/[?.]/g, "\\$&")}$`),
      );
    });
  }

  test("shared files load on the subdomain", async ({ request }) => {
    const res = await request.get(`${DOULA}/favicon.svg`, {
      headers: { Host: "acting.sonnetlamb.com" },
    });
    expect(res.headers()["content-type"]).toContain("svg");
  });
});
