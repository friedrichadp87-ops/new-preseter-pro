/*
 * Register the WebPresenter Pro PWA service worker.
 * Works on HTTPS deployments (Netlify) and localhost development.
 */
(function registerWebPresenterPWA() {
  if (!("serviceWorker" in navigator)) return;

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    window.location.reload();
  });

  const isLocalhost =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

  if (window.location.protocol !== "https:" && !isLocalhost) return;

  function register() {
    navigator.serviceWorker
      .register("/service-worker.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        console.info("[WebPresenter PWA] Service Worker aktif.", registration.scope);
      })
      .catch((error) => {
        console.warn("[WebPresenter PWA] Registrasi Service Worker gagal:", error);
      });
  }

  if (document.readyState === "complete") {
    register();
  } else {
    window.addEventListener("load", register, { once: true });
  }
})();
