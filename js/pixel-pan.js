// On narrow screens, let a swipe move a zoomed canvas instead of drawing.
(() => {
  const button = document.getElementById('pixel-pan');
  const viewport = document.getElementById('pixel-canvas-shell');
  const compact = matchMedia('(max-width: 760px)');
  if (!button || !viewport) return;

  function setPan(enabled) {
    button.setAttribute('aria-pressed', String(enabled));
    button.textContent = enabled ? 'Resume drawing' : 'Pan';
    viewport.dataset.pan = String(enabled);
  }

  button.addEventListener('click', () => {
    setPan(button.getAttribute('aria-pressed') !== 'true');
  });

  compact.addEventListener('change', () => {
    if (!compact.matches) setPan(false);
  });
})();
