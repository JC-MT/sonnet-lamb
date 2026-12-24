import { expect, test, type Page } from "@playwright/test";
import { clearOutbox, sentEmails } from "./outbox";

// Turnstile test keys always produce this token and always pass verification.
const TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

// The local runtime keys the rate limiter on CF-Connecting-IP, so each API test
// gets its own address, random per run because limiter state persists between
// runs. (In production Cloudflare sets this header itself; visitors can't.)
const runPrefix = `10.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}`;
let ipCounter = 0;
const nextIp = () => `${runPrefix}.${++ipCounter}`;

const validContact = {
  form: "contact",
  name: "Test Person",
  email: "test@example.com",
  subject: "Hello",
  message: "Line one of the message\nLine two",
  "cf-turnstile-response": TOKEN,
};

const validDoula = {
  form: "doula",
  first_name: "Ana",
  last_name: "Diaz",
  email: "ana@example.com",
  phone: "(212) 555-0100",
  message: "We'd love a calm, low-intervention birth.",
  "cf-turnstile-response": TOKEN,
};

async function fillContactForm(page: Page) {
  await page.getByPlaceholder("Name").fill("Jamie Rivera");
  await page.getByPlaceholder("Email").fill("jamie@example.com");
  await page.getByPlaceholder("Subject").fill("Audition");
  await page
    .getByPlaceholder("Type your message here...")
    .fill("Are you available in March?");
}

/** Waits for the Turnstile widget to hand the form a token. */
async function waitForTurnstile(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (
              document.querySelector(
                '[name="cf-turnstile-response"]',
              ) as HTMLInputElement | null
            )?.value ?? "",
        ),
      { timeout: 20_000, message: "Turnstile never produced a token" },
    )
    .not.toBe("");
}

/** Waits for the local runtime to write the email(s), then returns their bodies. */
async function waitForEmails(count: number) {
  await expect
    .poll(() => sentEmails().length, { message: "email was not sent" })
    .toBe(count);
  return sentEmails();
}

/** Resolves with the text of the next alert() and dismisses it. */
function nextAlert(page: Page) {
  return new Promise<string>((resolve) => {
    page.once("dialog", async (dialog) => {
      resolve(dialog.message());
      await dialog.accept();
    });
  });
}

test.beforeEach(async ({ page }) => {
  clearOutbox();
  // Only on our endpoint: Cloudflare's own servers (Turnstile) reject this header.
  const ip = nextIp();
  await page.route("**/api/contact", (route) =>
    route.continue({
      headers: { ...route.request().headers(), "CF-Connecting-IP": ip },
    }),
  );
});

test.describe("forms in the browser", () => {
  test("acting contact form sends an email", async ({ page }) => {
    await page.goto("/acting/contact");
    await page.getByPlaceholder("Name").fill("Jamie Rivera");
    await page.getByPlaceholder("Email").fill("jamie@example.com");
    await page.getByPlaceholder("Subject").fill("Audition");
    await page
      .getByPlaceholder("Type your message here...")
      .fill("Are you available in March?");
    await waitForTurnstile(page);

    const alert = nextAlert(page);
    await page.getByRole("button", { name: "Submit" }).click();
    expect(await alert).toBe("Message successfully sent!");

    const [email] = await waitForEmails(1);
    expect(email).toContain("Name: Jamie Rivera");
    expect(email).toContain("Email: jamie@example.com");
    expect(email).toContain("Subject: Audition");
    expect(email).toContain("Are you available in March?");
    await expect(page.getByPlaceholder("Name")).toHaveValue(""); // form was reset
  });

  test("doula inquiry form sends an email", async ({ page }) => {
    await page.goto("/contact");
    await page.locator("#first_name").fill("Ana");
    await page.locator("#last_name").fill("Diaz");
    await page.locator("#email").fill("ana@example.com");
    await page.locator("#phone").fill("212-555-0100");
    await page.locator("#partner_first_name").fill("Luis");
    await page.locator("#due_date").fill("2027-05-01");
    await page
      .locator("#message")
      .fill("We'd love a calm, low-intervention birth.");
    await waitForTurnstile(page);

    const alert = nextAlert(page);
    await page.getByRole("button", { name: "Send Inquiry Form" }).click();
    expect(await alert).toBe(
      "Inquiry was successfully sent! We'll be in touch soon.",
    );

    const [email] = await waitForEmails(1);
    expect(email).toContain("First name: Ana");
    expect(email).toContain("Last name: Diaz");
    expect(email).toContain("Phone: 212-555-0100");
    expect(email).toContain("Partner first name: Luis");
    expect(email).toContain("Due date: 2027-05-01");
    expect(email).toContain("We'd love a calm, low-intervention birth.");
    expect(email).not.toContain("Partner email:"); // optional fields left blank are omitted
  });

  test("?test fills in the form for a manual check", async ({ page }) => {
    await page.goto("/contact?test");
    await expect(page.locator("#first_name")).toHaveValue("[TEST]");
    await expect(page.locator("#due_date")).toHaveValue("2027-06-01");
    await expect(page.locator("#message")).toHaveValue(
      /^Test inquiry from the doula form, sent .+\. Safe to delete\.$/,
    );
    await expect(page.locator("#doula_website")).toHaveValue(""); // never the honeypot

    await page.goto("/acting/contact?test");
    await expect(page.getByPlaceholder("Subject")).toHaveValue(
      "[TEST] Contact form check",
    );
    await waitForTurnstile(page);
    const alert = nextAlert(page);
    await page.getByRole("button", { name: "Submit" }).click();
    expect(await alert).toBe("Message successfully sent!");
    const [email] = await waitForEmails(1);
    expect(email).toContain("[TEST] Website check");
  });

  test("waits for a slow Turnstile instead of failing", async ({ page }) => {
    await page.route("**/turnstile/v0/api.js*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      await route.continue();
    });
    await page.goto("/acting/contact");
    await fillContactForm(page);

    const alert = nextAlert(page);
    await page.getByRole("button", { name: "Submit" }).click();
    await expect(
      page.getByRole("button", { name: "Sending..." }),
    ).toBeVisible();
    expect(await alert).toBe("Message successfully sent!");
    await waitForEmails(1);
  });

  test("offers the email address when Turnstile is blocked, and keeps the message", async ({
    page,
  }) => {
    await page.route("**/turnstile/v0/api.js*", (route) => route.abort());
    await page.goto("/acting/contact");
    await fillContactForm(page);

    const alert = nextAlert(page);
    await page.getByRole("button", { name: "Submit" }).click();
    expect(await alert).toContain("sayhello@sonnetlamb.com");
    await expect(page.getByPlaceholder("Name")).toHaveValue("Jamie Rivera");
    await expect(page.getByRole("button", { name: "Submit" })).toBeVisible();
    expect(sentEmails()).toHaveLength(0);
  });

  test("asks the visitor to complete an interactive check", async ({
    page,
  }) => {
    // The test keys never need interaction, so stand in for Turnstile here.
    await page.route("**/turnstile/v0/api.js*", (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: `window.turnstile = {
          render: (el, options) => (options["before-interactive-callback"](), "widget"),
          getResponse: () => undefined, reset() {}, remove() {},
        };`,
      }),
    );
    await page.goto("/acting/contact");
    await fillContactForm(page);

    const alert = nextAlert(page);
    await page.getByRole("button", { name: "Submit" }).click();
    expect(await alert).toContain(
      "complete the verification check above the button",
    );
  });

  test("pressing Enter twice sends once", async ({ page }) => {
    let requests = 0;
    await page.route("**/api/contact", async (route) => {
      requests++;
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      await route.fallback();
    });
    await page.goto("/acting/contact");
    await fillContactForm(page);
    await waitForTurnstile(page);

    const alert = nextAlert(page);
    await page.getByPlaceholder("Subject").press("Enter");
    await page.getByPlaceholder("Subject").press("Enter");
    expect(await alert).toBe("Message successfully sent!");
    await waitForEmails(1);
    expect(requests).toBe(1);
  });

  test("browser blocks a short phone number and message", async ({ page }) => {
    await page.goto("/contact");
    const valid = (selector: string) =>
      page
        .locator(selector)
        .evaluate((el) => (el as HTMLInputElement).checkValidity());

    await page.locator("#phone").fill("555-0100");
    expect(await valid("#phone")).toBe(false);
    await page.locator("#phone").fill("+1 (212) 555-0100");
    expect(await valid("#phone")).toBe(true);

    await page.locator("#message").pressSequentially("hi");
    expect(await valid("#message")).toBe(false);
  });

  test("honeypot field is hidden from people", async ({ page }) => {
    await page.goto("/contact");
    await expect(page.locator("#doula_website")).not.toBeInViewport();
  });
});

test.describe("/api/contact", () => {
  const post = (
    request: import("@playwright/test").APIRequestContext,
    data: unknown,
    headers = {},
  ) =>
    request.post("/api/contact", {
      data,
      headers: { "CF-Connecting-IP": nextIp(), ...headers },
    });

  test("accepts a valid contact message", async ({ request }) => {
    const res = await post(request, validContact);
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    await waitForEmails(1);
  });

  test("accepts a valid doula inquiry, with links allowed in the message", async ({
    request,
  }) => {
    const res = await post(request, {
      ...validDoula,
      message: "Our birth plan is at https://example.com/plan",
    });
    expect(res.status()).toBe(200);
    await waitForEmails(1);
  });

  for (const [name, data, status] of [
    ["short message", { ...validContact, message: "x" }, 400],
    [
      "message padded with spaces",
      { ...validContact, message: `x${" ".repeat(30)}` },
      400,
    ],
    [
      "link in name",
      { ...validContact, name: "Win big https://spam.example" },
      400,
    ],
    [
      "link in subject",
      { ...validContact, subject: "Visit WWW.spam.example" },
      400,
    ],
    [
      "link in partner name",
      { ...validDoula, partner_first_name: "http://spam.example" },
      400,
    ],
    ["short phone number", { ...validDoula, phone: "555-0100" }, 400],
    ["phone number without digits", { ...validDoula, phone: "x" }, 400],
    ["missing required field", { ...validContact, subject: "" }, 400],
    ["invalid email", { ...validContact, email: "not-an-email" }, 400],
    [
      "newline in a header field",
      { ...validContact, name: "A\nBcc: x@example.com" },
      400,
    ],
    ["field too long", { ...validContact, name: "a".repeat(201) }, 400],
    ["message too long", { ...validContact, message: "a".repeat(5001) }, 400],
    ["unknown form type", { ...validContact, form: "other" }, 400],
    [
      "missing Turnstile token",
      { ...validContact, "cf-turnstile-response": "" },
      403,
    ],
  ] as const) {
    test(`rejects ${name}`, async ({ request }) => {
      const res = await post(request, data);
      expect(res.status()).toBe(status);
      expect((await res.json()).error).toBeTruthy();
      expect(sentEmails()).toHaveLength(0);
    });
  }

  test("rejects invalid JSON", async ({ request }) => {
    const res = await request.post("/api/contact", {
      data: "not json",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": nextIp(),
      },
    });
    expect(res.status()).toBe(400);
  });

  test("rejects cross-origin requests", async ({ request }) => {
    const res = await post(request, validContact, {
      Origin: "https://evil.example",
    });
    expect(res.status()).toBe(403);
    expect(sentEmails()).toHaveLength(0);
  });

  test("pretends success for honeypot hits without sending", async ({
    request,
  }) => {
    const res = await post(request, {
      ...validContact,
      website: "https://spam.example",
    });
    expect(res.status()).toBe(200);
    expect(sentEmails()).toHaveLength(0);
  });

  test("rate limits after 5 requests per minute from one IP", async ({
    request,
  }) => {
    const ip = nextIp();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await post(
        request,
        { form: "other" },
        { "CF-Connecting-IP": ip },
      );
      statuses.push(res.status());
    }
    expect(statuses.slice(0, 5)).toEqual([400, 400, 400, 400, 400]);
    expect(statuses[5]).toBe(429);
  });
});
