/**
 * Register the precache service worker in production builds. When a newer
 * worker takes over an already-controlled page, `onUpdate` fires so the UI can
 * offer a reload. Returns a cleanup function (useful for StrictMode remounts).
 */
export function registerPwa(onUpdate: () => void): () => void {
  if (!import.meta.env.PROD) return () => {};
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return () => {};

  const base = import.meta.env.BASE_URL;
  const hadController = Boolean(navigator.serviceWorker.controller);
  const onControllerChange = () => {
    if (hadController) onUpdate();
  };
  navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

  const register = () => {
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch((error: unknown) => {
      console.warn("All For One Tool: service worker registration failed", error);
    });
  };

  if (document.readyState === "complete") {
    register();
  } else {
    window.addEventListener("load", register, { once: true });
  }

  return () => {
    navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  };
}
