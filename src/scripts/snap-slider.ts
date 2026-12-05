/**
 * <snap-slider> — progressive enhancement for a CSS scroll-snap track.
 *
 * Swiping/trackpad/keyboard scrolling is handled natively by the track
 * (overflow-x + scroll-snap). This element only wires optional controls:
 *
 *   [data-slider-track]  the scroll container; its children are the slides
 *   [data-slider-prev]   button, disabled at the start
 *   [data-slider-next]   button, disabled at the end
 *   [data-slider-dot]    buttons; `data-active` is set on dots whose slide is in view
 *
 * Host attributes:
 *   data-align="start|center"  must match the slides' snap-align (default start)
 *   data-overflowing           set by JS ("true"/"false") so CSS can hide controls
 *                              when everything fits
 */
class SnapSlider extends HTMLElement {
  #track: HTMLElement | null = null;
  #frame = 0;
  #resizeObserver: ResizeObserver | null = null;

  connectedCallback() {
    this.#track = this.querySelector("[data-slider-track]");
    if (!this.#track) return;

    this.addEventListener("click", this.#onClick);
    this.#track.addEventListener("scroll", this.#scheduleUpdate, {
      passive: true,
    });
    this.#resizeObserver = new ResizeObserver(this.#scheduleUpdate);
    this.#resizeObserver.observe(this.#track);
    this.#update();
  }

  disconnectedCallback() {
    this.removeEventListener("click", this.#onClick);
    this.#track?.removeEventListener("scroll", this.#scheduleUpdate);
    this.#resizeObserver?.disconnect();
    cancelAnimationFrame(this.#frame);
  }

  get #slides() {
    return Array.from(this.#track?.children ?? []) as HTMLElement[];
  }

  get #maxScroll() {
    const track = this.#track!;
    return track.scrollWidth - track.clientWidth;
  }

  #onClick = (event: Event) => {
    const target = event.target as Element;
    const control = target.closest<HTMLButtonElement>(
      "[data-slider-prev], [data-slider-next], [data-slider-dot]",
    );
    if (!control || !this.contains(control)) return;

    if (control.hasAttribute("data-slider-prev")) {
      this.goTo(this.#currentIndex() - 1);
    } else if (control.hasAttribute("data-slider-next")) {
      this.goTo(this.#currentIndex() + 1);
    } else {
      this.goTo(Number(control.dataset.sliderDot));
    }
  };

  /** Scroll position at which `slide` is snapped, clamped to the track. */
  #positionOf(slide: HTMLElement) {
    const track = this.#track!;
    const offset =
      slide.getBoundingClientRect().left -
      track.getBoundingClientRect().left +
      track.scrollLeft;

    const position =
      this.dataset.align === "center"
        ? offset + slide.offsetWidth / 2 - track.clientWidth / 2
        : offset - (parseFloat(getComputedStyle(track).scrollPaddingLeft) || 0);

    return Math.min(Math.max(position, 0), this.#maxScroll);
  }

  /** Index of the slide whose snap position is closest to the current scroll. */
  #currentIndex() {
    const scrollLeft = this.#track!.scrollLeft;
    let closest = 0;
    let smallest = Infinity;
    this.#slides.forEach((slide, index) => {
      const distance = Math.abs(this.#positionOf(slide) - scrollLeft);
      if (distance < smallest) {
        smallest = distance;
        closest = index;
      }
    });
    return closest;
  }

  goTo(index: number) {
    const slides = this.#slides;
    if (!this.#track || slides.length === 0) return;

    const slide = slides[Math.min(Math.max(index, 0), slides.length - 1)];
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.#track.scrollTo({
      left: this.#positionOf(slide),
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }

  #scheduleUpdate = () => {
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => this.#update());
  };

  #update() {
    const track = this.#track;
    if (!track) return;

    // 1px tolerance for sub-pixel scroll positions.
    const max = this.#maxScroll;
    this.dataset.overflowing = String(max > 1);

    const prev = this.querySelector<HTMLButtonElement>("[data-slider-prev]");
    const next = this.querySelector<HTMLButtonElement>("[data-slider-next]");
    if (prev) prev.disabled = track.scrollLeft <= 1;
    if (next) next.disabled = track.scrollLeft >= max - 1;

    const dots = this.querySelectorAll<HTMLElement>("[data-slider-dot]");
    if (dots.length === 0) return;

    // A dot is active when most of its slide is visible, so layouts that show
    // several slides at once light up several dots.
    const view = track.getBoundingClientRect();
    this.#slides.forEach((slide, index) => {
      const rect = slide.getBoundingClientRect();
      const visible =
        Math.min(rect.right, view.right) - Math.max(rect.left, view.left);
      const active = visible / rect.width > 0.6;
      dots[index]?.toggleAttribute("data-active", active);
      dots[index]?.setAttribute("aria-current", String(active));
    });
  }
}

if (!customElements.get("snap-slider")) {
  customElements.define("snap-slider", SnapSlider);
}
