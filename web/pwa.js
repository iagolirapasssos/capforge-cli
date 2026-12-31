// Registers the service worker, which makes the site installable.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register(new URL('sw.js', document.currentScript.src)).catch(() => {});
}
