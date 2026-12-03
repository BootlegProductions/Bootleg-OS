// Leave the reel tap-to-play on phones and for reduced-motion visitors.
(() => {
  const reel = document.getElementById('home-showreel');
  const desktopMotion = matchMedia('(min-width: 761px) and (prefers-reduced-motion: no-preference)');
  if (!reel || !desktopMotion.matches || navigator.connection?.saveData) return;
  if (!('IntersectionObserver' in window)) return;

  // On desktop, autoplay only once the reel comes into view.
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    reel.play().catch(() => {
      // The native play button remains available if autoplay is blocked.
    });
  }, { threshold: 0.25 });
  observer.observe(reel);
})();
