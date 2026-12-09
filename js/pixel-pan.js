// Pan a zoomed canvas without drawing. Touch uses native momentum scrolling.
(() => {
  const button = document.getElementById('pixel-pan');
  const viewport = document.getElementById('pixel-canvas-shell');
  if (!button || !viewport) return;

  let pan = null;

  function endPan() {
    pan = null;
    viewport.dataset.panning = 'false';
  }

  function setPan(enabled) {
    const label = enabled ? 'Resume drawing' : 'Pan canvas';
    button.setAttribute('aria-pressed', String(enabled));
    button.setAttribute('aria-label', label);
    button.title = label;
    viewport.dataset.pan = String(enabled);
    if (!enabled) endPan();
  }

  button.addEventListener('click', () => {
    setPan(button.getAttribute('aria-pressed') !== 'true');
  });

  viewport.addEventListener('pointerdown', event => {
    if (viewport.dataset.pan !== 'true' || event.pointerType === 'touch' || event.button !== 0) return;
    pan = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
    viewport.dataset.panning = 'true';
    viewport.setPointerCapture(event.pointerId);
  });

  viewport.addEventListener('pointermove', event => {
    if (pan?.id !== event.pointerId) return;
    viewport.scrollLeft = pan.left - event.clientX + pan.x;
    viewport.scrollTop = pan.top - event.clientY + pan.y;
  });

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    viewport.addEventListener(type, event => {
      if (pan?.id === event.pointerId) endPan();
    });
  }
})();
