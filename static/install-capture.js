// Runs before the app starts. Chrome, Edge and Samsung Internet can fire the
// install offer very early, so catch it here and keep it for the Install
// button (see captureInstallPrompt in src/lib/install.ts).
window.addEventListener("beforeinstallprompt", function (event) {
  event.preventDefault();
  window.__dgenInstallEvent = event;
});
