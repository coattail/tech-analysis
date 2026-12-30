/* Progressive enhancement: all settings remain visible without JavaScript. */
(() => {
  const panel = document.querySelector('.control-panel');
  if (!panel) return;
  const media = window.matchMedia("(max-width: 760px), (max-width: 1024px) and (max-height: 600px) and (pointer: coarse)");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mobile-controls-toggle";
  let expanded = false;
  const paint = () => {
    panel.dataset.mobileCollapsed = String(!expanded);
    button.setAttribute("aria-expanded", String(!media.matches || expanded));
    const english = document.documentElement.lang.startsWith("en");
    button.textContent = (english ? "Company & period settings" : '公司与时间设置') + (expanded ? (english ? " · Collapse −" : " · 收起 −") : (english ? " · Expand ＋" : " · 展开 ＋"));
  };
  button.addEventListener("click", () => { expanded = !expanded; paint(); window.dispatchEvent(new Event("resize")); });
  panel.prepend(button);
  paint();
  media.addEventListener("change", paint);
  new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  const applyButtons = panel.querySelectorAll("#renderBtn, #run-backtest, #generateBtn, #sumCompaniesBtn");
  applyButtons.forEach(apply => apply.addEventListener("click", () => {
    if (!media.matches) return;
    expanded = false;
    paint();
    window.dispatchEvent(new Event("resize"));
    button.scrollIntoView({ block: "start" });
  }));
})();

// This separate entry point still runs when a required chart module failed to load.
(() => {
  const status = document.getElementById("statusText");
  const retry = document.getElementById("retryData");
  if (!status || !retry) return;
  retry.onclick = () => location.reload();
  if (!status.dataset.initialized) {
    status.textContent = document.documentElement.lang.startsWith("en") ?
      "Dashboard failed to start. Check your connection and reload." : "图表组件加载失败，请检查网络后重新加载。";
    status.classList.add("is-error");
    retry.hidden = false;
  }
})();
