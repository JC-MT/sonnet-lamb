import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

export const prerender = false;

const MAX_FIELD = 200;
const MAX_MESSAGE = 5000;
// Low bars that a real inquiry clears but one-character junk doesn't.
// Keep in sync with `minlength` and `pattern` in the form components.
const MIN_MESSAGE = 20;
const MIN_PHONE_DIGITS = 10;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LINK_RE = /https?:\/\/|www\./i;
// Links are fine in a message, but never belong in these.
const NO_LINK_FIELDS = [
  "name",
  "subject",
  "first_name",
  "last_name",
  "partner_first_name",
  "partner_last_name",
];

type FormKind = "contact" | "doula";

// Fields each form may send. Every field except `message` is a single line,
// so it is checked for newlines (no header injection through name/email).
const FIELDS: Record<FormKind, { required: string[]; optional: string[] }> = {
  contact: { required: ["name", "email", "subject", "message"], optional: [] },
  doula: {
    required: ["first_name", "last_name", "email", "phone", "message"],
    optional: [
      "partner_first_name",
      "partner_last_name",
      "partner_email",
      "due_date",
    ],
  },
};

const LABELS: Record<string, string> = {
  name: "Name",
  email: "Email",
  subject: "Subject",
  first_name: "First name",
  last_name: "Last name",
  phone: "Phone",
  partner_first_name: "Partner first name",
  partner_last_name: "Partner last name",
  partner_email: "Partner email",
  due_date: "Due date",
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

async function verifyTurnstile(
  token: string,
  ip: string | null,
): Promise<boolean> {
  const body = new FormData();
  body.append("secret", env.TURNSTILE_SECRET);
  body.append("response", token);
  if (ip) body.append("remoteip", ip);

  try {
    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body,
      },
    );
    const data = (await res.json()) as {
      success?: boolean;
      "error-codes"?: string[];
      hostname?: string;
    };
    if (data.success !== true) {
      // e.g. invalid-input-response (bad token), missing/invalid-input-secret (config problem)
      console.warn(
        "Turnstile rejected:",
        data["error-codes"],
        "hostname:",
        data.hostname,
      );
    }
    return data.success === true;
  } catch (err) {
    console.error("Turnstile verification request failed:", err);
    return false;
  }
}

function buildEmail(kind: FormKind, v: Record<string, string>) {
  const lines = (keys: string[]) =>
    keys.filter((k) => v[k]).map((k) => `${LABELS[k]}: ${v[k]}`);

  if (kind === "contact") {
    return {
      replyName: v.name,
      subject: `Website message: ${v.subject} (from ${v.name})`,
      text: [...lines(["name", "email", "subject"]), "", v.message].join("\n"),
    };
  }

  const fullName = `${v.first_name} ${v.last_name}`;
  return {
    replyName: fullName,
    subject: `New doula inquiry from ${fullName}`,
    text: [
      ...lines([
        "first_name",
        "last_name",
        "email",
        "phone",
        "partner_first_name",
        "partner_last_name",
        "partner_email",
        "due_date",
      ]),
      "",
      "Beliefs, needs, and how they'd like to be supported:",
      v.message,
    ].join("\n"),
  };
}

export const POST: APIRoute = async ({ request }) => {
  // Same-origin only: the forms live on this site.
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return json({ error: "Forbidden" }, 403);
  }

  const ip = request.headers.get("CF-Connecting-IP");

  // 1. Rate limit per IP (cheap, so first).
  const { success: allowed } = await env.CONTACT_LIMITER.limit({
    key: ip ?? "unknown",
  });
  if (!allowed) {
    return json(
      { error: "Too many messages. Please try again in a minute." },
      429,
    );
  }

  // 2. Parse.
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  // 3. Honeypot: humans never fill the hidden `website` field. Pretend success so bots move on.
  if (String(body.website ?? "")) {
    // Logged without the submitted values, to show how much spam this catches.
    console.warn("Contact form spam blocked: honeypot");
    return json({ ok: true }, 200);
  }

  const kind = body.form;
  if (kind !== "contact" && kind !== "doula") {
    return json({ error: "Invalid request." }, 400);
  }

  // 4. Validate.
  const { required, optional } = FIELDS[kind];
  const values: Record<string, string> = {};
  for (const key of [...required, ...optional]) {
    const value = String(body[key] ?? "").trim();
    const isMessage = key === "message";
    if (required.includes(key) && !value) {
      return json({ error: "Please fill in all required fields." }, 400);
    }
    if (value.length > (isMessage ? MAX_MESSAGE : MAX_FIELD)) {
      return json({ error: "One of the fields is too long." }, 400);
    }
    if (!isMessage && /[\r\n]/.test(value)) {
      return json({ error: "Invalid input." }, 400);
    }
    if (NO_LINK_FIELDS.includes(key) && LINK_RE.test(value)) {
      console.warn("Contact form rejected: link in", key);
      return json(
        { error: "Please remove links from the name and subject fields." },
        400,
      );
    }
    values[key] = value;
  }
  if (
    !EMAIL_RE.test(values.email) ||
    (values.partner_email && !EMAIL_RE.test(values.partner_email))
  ) {
    return json({ error: "Please enter a valid email address." }, 400);
  }

  if (
    kind === "doula" &&
    values.phone.replace(/\D/g, "").length < MIN_PHONE_DIGITS
  ) {
    console.warn("Contact form rejected: short phone number");
    return json(
      { error: "Please enter a phone number with at least 10 digits." },
      400,
    );
  }
  if (values.message.length < MIN_MESSAGE) {
    console.warn("Contact form rejected: short message");
    return json(
      {
        error:
          "Please write a little more in your message (at least 20 characters).",
      },
      400,
    );
  }

  // 5. Turnstile.
  const token = String(body["cf-turnstile-response"] ?? "");
  if (!token || !(await verifyTurnstile(token, ip))) {
    return json({ error: "Verification failed. Please try again." }, 403);
  }

  // 6. Send to the site owner, with Reply-To set to the visitor.
  const { replyName, subject, text } = buildEmail(kind, values);
  try {
    await env.EMAIL.send({
      to: env.CONTACT_TO,
      from: { name: "sonnetlamb.com", email: env.CONTACT_FROM },
      replyTo: { name: replyName, email: values.email },
      subject,
      text,
    });
    return json({ ok: true }, 200);
  } catch (err) {
    const code =
      err instanceof Error && "code" in err
        ? (err as { code?: string }).code
        : undefined;
    console.error(
      "Contact form send failed:",
      code,
      err instanceof Error ? err.message : err,
    );
    return json(
      { error: "Could not send your message. Please try again later." },
      500,
    );
  }
};
