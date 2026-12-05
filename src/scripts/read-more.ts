// Trim text to `limit` characters in place, keeping the HTML structure intact.
function truncate(root: HTMLElement, limit: number) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let count = 0;
  let node: Text | null;

  while ((node = walker.nextNode() as Text | null)) {
    const len = node.data.length;
    if (count + len <= limit) {
      count += len;
      continue;
    }

    // Cut at the last full word that fits, then add an ellipsis.
    const slice = node.data.slice(0, limit - count);
    const lastSpace = slice.lastIndexOf(" ");
    node.data =
      (lastSpace > 0 ? slice.slice(0, lastSpace) : slice).trimEnd() + "…";

    // Remove everything that comes after this node.
    let current: Node = node;
    while (current !== root) {
      while (current.nextSibling) current.nextSibling.remove();
      current = current.parentNode!;
    }
    return;
  }
}

class ReadMore extends HTMLElement {
  connectedCallback() {
    if (
      this.dataset.layout === "grid" ||
      window.matchMedia("(min-width: 768px)").matches
    )
      return;

    const quote = this.querySelector<HTMLElement>("[data-quote]");
    const button = this.querySelector<HTMLButtonElement>("[data-toggle]");
    if (!quote || !button) return;

    const limit = Number(this.dataset.limit) || 400;
    if ((quote.textContent ?? "").length <= limit) return;

    const fullHTML = quote.innerHTML;
    truncate(quote, limit);
    const shortHTML = quote.innerHTML;

    let expanded = false;

    // Sets the quote content and puts the button in the right place:
    // inline after the "…" when collapsed, below the quote when expanded.
    const render = (isExpanded: boolean) => {
      quote.innerHTML = isExpanded ? fullHTML : shortHTML;
      quote.toggleAttribute("data-collapsed", !isExpanded);
      button.classList.toggle("ml-1", !isExpanded);

      if (isExpanded) {
        this.append(button);
      } else {
        const last = quote.lastElementChild;
        (last?.tagName === "P" ? last : quote).append(button);
      }
    };

    // Natural height of the quote in the given state.
    const heightOf = (state: boolean) => {
      const prev = quote.style.height;
      quote.style.height = "auto";
      render(state);
      const h = quote.offsetHeight;
      render(expanded); // restore the current state
      quote.style.height = prev;
      return h;
    };

    const finish = () => {
      quote.style.height = ""; // back to auto
      if (!expanded) render(false);
    };

    render(false);
    button.hidden = false;

    quote.addEventListener("transitionend", (e) => {
      if (e.target === quote && e.propertyName === "height") finish();
    });

    button.addEventListener("click", () => {
      const next = !expanded;
      const from = quote.offsetHeight;
      const to = heightOf(next);

      expanded = next;
      button.setAttribute("aria-expanded", String(expanded));
      button.textContent = expanded ? "Read less" : "Read more";

      // Expanding: show the full text now so it's revealed as the box grows.
      // Collapsing: keep the full text until the box has shrunk (see finish).
      if (expanded) render(true);

      quote.style.height = `${from}px`;
      quote.getBoundingClientRect(); // force reflow so the transition runs
      quote.style.height = `${to}px`;

      // No transition will fire (reduced motion or no height change).
      if (from === to || getComputedStyle(quote).transitionDuration === "0s") {
        finish();
      }
    });
  }
}

if (!customElements.get("read-more")) {
  customElements.define("read-more", ReadMore);
}
