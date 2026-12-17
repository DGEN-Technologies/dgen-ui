// Runs before the app starts. Chrome, Edge and Samsung Internet can fire the
// install offer very early, so catch it here and keep it for the Install
// button (see captureInstallPrompt in src/lib/install.ts).
window.addEventListener("beforeinstallprompt", function (event) {
  event.preventDefault();
  window.__dgenInstallEvent = event;
});

// Landing page on phones: if the "Add to home screen" card will appear,
// mark it before the first paint so the hero starts at its final size
// instead of shrinking a couple of seconds after the page opens.
(function () {
  try {
    if (location.pathname !== "/") return;
    var ua = navigator.userAgent || "";
    var isIOS =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var isAndroid = /Android/i.test(ua);
    // The card only appears on iOS and Android browsers here.
    if (!isIOS && !isAndroid) return;
    var standalone =
      (window.matchMedia &&
        window.matchMedia("(display-mode: standalone)").matches) ||
      navigator.standalone === true;
    if (standalone) return;
    var get = function (k) {
      try {
        return localStorage.getItem(k);
      } catch (e) {
        return null;
      }
    };
    if (get("dgen-install-installed") === "true") return;
    if (get("dgen-install-never") === "true") return;
    // On public pages the card is hidden after any dismissal.
    if ((parseInt(get("dgen-install-dismissals") || "0", 10) || 0) > 0) return;
    if (
      Date.now() < (parseInt(get("dgen-install-hidden-until") || "0", 10) || 0)
    )
      return;
    var mark = function () {
      if (!document.body) return false;
      document.body.classList.add("dgen-install-pending");
      document.body.setAttribute("data-dgen-install-early", "");
      return true;
    };
    // This file loads in the head, before the body exists.
    if (mark()) return;
    var observer = new MutationObserver(function () {
      if (mark()) observer.disconnect();
    });
    observer.observe(document.documentElement, { childList: true });
  } catch (e) {}
})();
