// Shared client code for the contact forms: Turnstile widget + POST to /api/contact.

declare global {
  interface Window {
    turnstile?: {
      render(container: HTMLElement, options: Record<string, unknown>): string;
      reset(widgetId: string): void;
      remove(widgetId: string): void;
      getResponse(widgetId: string): string | undefined;
    };
  }
}

// Cloudflare's always-pass test key, used in local dev when no real key is set.
const TEST_SITE_KEY = "1x00000000000000000000AA";
const SITE_KEY: string =
  import.meta.env.PUBLIC_TURNSTILE_SITE_KEY ||
  (import.meta.env.DEV ? TEST_SITE_KEY : "");

let turnstileReady: Promise<NonNullable<Window["turnstile"]>> | undefined;

function loadTurnstile() {
  turnstileReady ??= new Promise((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : script.onerror?.("error");
    script.onerror = () => {
      turnstileReady = undefined; // allow a retry on submit or the next page view
      reject(new Error("Could not load Turnstile"));
    };
    document.head.appendChild(script);
  });
  return turnstileReady;
}

// How long a submission waits for Turnstile before offering email instead.
const TOKEN_TIMEOUT = 10_000;
const TOKEN_POLL = 200;
const VERIFICATION_FAILED =
  "We couldn't verify your browser, so your message was not sent. Please try again, or email sayhello@sonnetlamb.com.";
const INTERACTION_NEEDED =
  "Please complete the verification check above the button, then send again.";

export type FormKind = "contact" | "doula";

export class ContactFormBase extends HTMLElement {
  protected kind: FormKind = "contact";
  protected idleLabel = "Submit";
  protected successMessage = "Message successfully sent!";
  protected failureMessage = "Failed to send message. Try again later.";
  /** Sample values for a manual test: open the page with `?test` to fill them in. */
  protected testData: Record<string, string> = {};

  #form: HTMLFormElement | null = null;
  #button: HTMLButtonElement | null = null;
  #widgetId: string | undefined;
  #sending = false;
  /** True while Turnstile is showing a check the visitor has to complete. */
  #needsInteraction = false;

  connectedCallback() {
    this.#form = this.querySelector("form");
    this.#button = this.querySelector("button[type='submit']");
    this.#form?.addEventListener("submit", this.#onSubmit);

    if (new URLSearchParams(location.search).has("test")) this.#fillTestData();

    this.#mountWidget().catch((err) => console.error(err));
  }

  disconnectedCallback() {
    this.#form?.removeEventListener("submit", this.#onSubmit);
    if (this.#widgetId) window.turnstile?.remove(this.#widgetId);
    this.#widgetId = undefined;
    this.#needsInteraction = false;
  }

  async #mountWidget() {
    const container = this.querySelector<HTMLElement>("[data-turnstile]");
    if (!container || !SITE_KEY) throw new Error("Turnstile is not configured");
    const turnstile = await loadTurnstile();
    if (!this.isConnected || this.#widgetId) return;
    this.#widgetId = turnstile.render(container, {
      sitekey: SITE_KEY,
      theme: "light",
      // Stay hidden unless Cloudflare needs the visitor to interact.
      appearance: "interaction-only",
      "before-interactive-callback": () => (this.#needsInteraction = true),
      "after-interactive-callback": () => (this.#needsInteraction = false),
    });
  }

  /** Resolves with a token, or undefined if the visitor must act or Turnstile is unavailable. */
  async #waitForToken(): Promise<string | undefined> {
    let failed = false;
    // Usually already mounted; otherwise this waits for, or retries, the script.
    if (!this.#widgetId) {
      this.#mountWidget().catch((err) => {
        console.error(err);
        failed = true;
      });
    }
    const deadline = Date.now() + TOKEN_TIMEOUT;
    while (this.isConnected && !failed && Date.now() < deadline) {
      const token =
        this.#widgetId && window.turnstile?.getResponse(this.#widgetId);
      if (token) return token;
      if (this.#needsInteraction) return undefined;
      await new Promise((resolve) => setTimeout(resolve, TOKEN_POLL));
    }
    return undefined;
  }

  #fillTestData() {
    const sentAt = new Date().toLocaleString();
    for (const [key, value] of Object.entries(this.testData)) {
      const field = this.querySelector<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >(`[data-email="${key}"]`);
      if (field) field.value = value.replace("{time}", sentAt);
    }
  }

  #setLoading(loading: boolean) {
    if (!this.#button) return;
    this.#button.setAttribute("data-loading", `${loading}`);
    this.#button.textContent = loading ? "Sending..." : this.idleLabel;
  }

  #onSubmit = async (e: SubmitEvent) => {
    e.preventDefault();
    const form = this.#form;
    // Pressing Enter submits even while the button ignores clicks.
    if (!form || this.#sending) return;

    this.#sending = true;
    this.#setLoading(true);
    const token = await this.#waitForToken();
    if (!token) {
      this.#sending = false;
      this.#setLoading(false);
      if (this.isConnected)
        alert(
          this.#needsInteraction ? INTERACTION_NEEDED : VERIFICATION_FAILED,
        );
      return;
    }

    const payload: Record<string, string> = {
      form: this.kind,
      "cf-turnstile-response": token,
    };
    form
      .querySelectorAll<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >("[data-email]")
      .forEach((el) => {
        payload[el.dataset.email!] = el.value.trim();
      });

    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || this.failureMessage);
      alert(this.successMessage);
      form.reset();
    } catch (error) {
      console.error("Contact form error", error);
      alert(
        error instanceof Error && error.message
          ? error.message
          : this.failureMessage,
      );
    } finally {
      // Tokens are single-use: get a fresh one for the next submission.
      if (this.#widgetId) window.turnstile?.reset(this.#widgetId);
      this.#sending = false;
      this.#setLoading(false);
    }
  };
}
