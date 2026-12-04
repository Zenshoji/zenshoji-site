(() => {
  "use strict";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "site-page-top";
  button.hidden = true;
  button.setAttribute("aria-label", "ページの先頭へ戻る");

  const arrow = document.createElement("span");
  arrow.className = "site-page-top-arrow";
  arrow.setAttribute("aria-hidden", "true");
  arrow.textContent = "↑";
  button.append(arrow, "上へ");

  const heading = document.querySelector("main h1");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function updateVisibility() {
    button.hidden = window.scrollY < window.innerHeight;
  }

  button.addEventListener("click", () => {
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    window.scrollTo({
      top: 0,
      behavior: reducedMotion.matches ? "instant" : "smooth"
    });
  });

  document.body.append(button);
  updateVisibility();
  window.addEventListener("scroll", updateVisibility, { passive: true });
  window.addEventListener("resize", updateVisibility);
  window.addEventListener("pageshow", updateVisibility);
})();
