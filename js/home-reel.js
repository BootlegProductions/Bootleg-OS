// Play the muted trailer inline when it comes into view, including on phones.
(() => {
  const reel = document.getElementById('home-showreel');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  if (!reel || reducedMotion.matches || navigator.connection?.saveData) return;
  if (!('IntersectionObserver' in window)) return;

  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();

    if (reducedMotion.matches || navigator.connection?.saveData || !reel.paused) return;
    reel.play().catch(() => {
      // Browsers that block autoplay still show the native play button.
    });
  }, { threshold: 0.25 });

  observer.observe(reel);
})();
