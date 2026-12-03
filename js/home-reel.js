// Start the muted reel on desktop; wait for it to come into view on narrow screens.
(() => {
  const reel = document.getElementById('home-showreel');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  if (!reel || reducedMotion.matches || navigator.connection?.saveData) return;

  function playReel() {
    if (reducedMotion.matches || navigator.connection?.saveData || !reel.paused) return;

    reel.play().catch(() => {
      // Browsers that block autoplay still show the native play button.
    });
  }

  if (matchMedia('(min-width: 701px)').matches) {
    playReel();
    return;
  }

  if (!('IntersectionObserver' in window)) return;

  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    playReel();
  }, { threshold: 0.25 });

  observer.observe(reel);
})();
