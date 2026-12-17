(() => {
  const tooltip = document.createElement("div");
  tooltip.className = "fm-tooltip";
  tooltip.setAttribute("role", "tooltip");
  document.body.appendChild(tooltip);

  let activeElement = null;

  function positionTooltip(x, y) {
    const left = Math.max(8, Math.min(
      window.innerWidth - tooltip.offsetWidth - 8,
      x
    ));
    const top = Math.max(8, Math.min(
      window.innerHeight - tooltip.offsetHeight - 8,
      y
    ));

    tooltip.style.left = left + "px";
    tooltip.style.top = top + "px";
  }

  function showTooltip(element, x, y) {
    if (!element) return;

    if (activeElement !== element) {
      hideTooltip();
      activeElement = element;
      element.dataset.fmTooltipTitle = element.getAttribute("title") || "";
      element.removeAttribute("title");
      tooltip.textContent = element.dataset.fmTooltipTitle;
    }

    if (!tooltip.textContent) return;

    positionTooltip(x, y);
    tooltip.classList.add("visible");
  }

  function hideTooltip() {
    if (activeElement?.dataset.fmTooltipTitle !== undefined) {
      activeElement.setAttribute("title", activeElement.dataset.fmTooltipTitle);
      delete activeElement.dataset.fmTooltipTitle;
    }

    activeElement = null;
    tooltip.classList.remove("visible");
  }

  document.addEventListener("pointerover", (event) => {
    const element = event.target.closest?.("[title], [data-fm-tooltip-title]");
    if (!element || element === activeElement) return;

    showTooltip(element, event.clientX + 12, event.clientY + 12);
  });

  document.addEventListener("pointermove", (event) => {
    if (!activeElement) return;
    positionTooltip(event.clientX + 12, event.clientY + 12);
  });

  document.addEventListener("pointerout", (event) => {
    if (!activeElement || activeElement.contains(event.relatedTarget)) return;
    hideTooltip();
  });

  document.addEventListener("focusin", (event) => {
    const element = event.target.closest?.("[title], [data-fm-tooltip-title]");
    if (!element) return;

    const rect = element.getBoundingClientRect();
    showTooltip(element, rect.left, rect.bottom + 6);
  });

  document.addEventListener("focusout", (event) => {
    if (activeElement && !activeElement.contains(event.relatedTarget)) {
      hideTooltip();
    }
  });

  window.addEventListener("blur", hideTooltip);
})();
