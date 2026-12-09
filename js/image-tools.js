import {fillRgba, SHAPE_TOOLS, strokeImageShape} from './editor-paint.mjs?v=1';
import {clampZoom, fitZoom, wheelZoom} from './image-viewport.mjs?v=1';
import {eraseSelected} from './line-erase.mjs?v=1';
// Bootleg OS Image Tools. Edits are made on a real RGBA canvas; checkerboard is preview only.
(() => {
  const $ = id => document.getElementById(id);
  const canvas = $('bg-canvas');
  if (!canvas) return;
  canvas.hidden = true;
  canvas.tabIndex = 0;
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  const input = $('bg-input'), status = $('image-status');
  const header = document.querySelector('.site-header');
  function sizeWorkspace() {
    document.documentElement.style.setProperty('--image-header-height', (header?.getBoundingClientRect().height || 0) + 'px');
  }
  sizeWorkspace();
  if (header && typeof ResizeObserver !== 'undefined') new ResizeObserver(sizeWorkspace).observe(header);
  let original = null, originalFile = null, fileName = 'cutout', working = null, brush = 'erase';
  let picking = false, drawing = false, lastPoint = null, busy = false, generation = 0;
  const history = [], future = [];
  let drawingPointer = null;
  let shapeGesture = null;
  let cleanupTool = null;
  let selection = null, lineSeed = null, selectionWorker = null, selectionRequest = 0;
  const setStatus = value => { status.textContent = value; };
  const controls = ['auto-remove', 'key-remove', 'download-png', 'reset-edit',
    'clean-white-fringe', 'pick-colour', 'pan-tool'];
  const brushButtons = document.querySelectorAll('[data-brush]');
  const cleanupButtons = document.querySelectorAll('[data-cleanup]');
  function enable(loaded) {
    controls.forEach(id => $(id).disabled = !loaded || busy || drawing);
    for (const button of [...brushButtons, ...cleanupButtons]) {
      button.disabled = !loaded || busy || drawing;
    }
    $('bg-input').disabled = busy || drawing;
    $('undo-edit').disabled = busy || !history.length;
    $('redo-edit').disabled = busy || !future.length;
    $('line-apply').disabled = busy || !selection;
    $('line-cancel').disabled = !selection && !selectionWorker;
  }
  function render() {
    if (!working) return;
    if (!selection) { ctx.putImageData(working, 0, 0); return; }
    // Highlight only the display copy; working pixels and PNG export remain untouched.
    const preview = new ImageData(new Uint8ClampedArray(working.data), canvas.width, canvas.height);
    for (let i = 0; i < selection.length; i++) if (selection[i]) {
      const p = i * 4;
      preview.data[p] = Math.round(preview.data[p] * .45 + 255 * .55);
      preview.data[p + 1] = Math.round(preview.data[p + 1] * .45 + 45 * .55);
      preview.data[p + 2] = Math.round(preview.data[p + 2] * .45 + 150 * .55);
    }
    ctx.putImageData(preview, 0, 0);
  }
  function clearSelection(redraw = true) {
    selectionRequest++; selectionWorker?.terminate(); selectionWorker = null;
    selection = null; lineSeed = null;
    enable(!!working); if (redraw) render();
  }
  function snapshot() {
    if (!working) return;
    clearSelection(false);
    history.push(new ImageData(new Uint8ClampedArray(working.data), canvas.width, canvas.height));
    // Keep at least one undo, but don't retain many full-resolution phone photos.
    const limit = Math.max(1, Math.min(8, Math.floor(96 * 1024 * 1024 / working.data.byteLength)));
    while (history.length > limit) history.shift();
    future.length = 0; enable(true);
  }
  function setBusy(value) { busy = value; enable(!!working); updateBrushPreview(); }
  function coords(event) { const r = canvas.getBoundingClientRect(); return {x:(event.clientX-r.left)*canvas.width/r.width,y:(event.clientY-r.top)*canvas.height/r.height}; }
  async function openFile(file) {
    if (busy || drawing) { setStatus('Let the current edit finish before opening another image.'); return; }
    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) { setStatus('Choose a PNG, JPG or WebP image.'); return; }
    const id = ++generation;
    try {
      const image = await createImageBitmap(file);
      if (id !== generation) { image.close(); return; }
      canvas.width = image.width; canvas.height = image.height;
      canvas.hidden = false;
      ctx.clearRect(0,0,canvas.width,canvas.height); ctx.drawImage(image,0,0); image.close();
      original = ctx.getImageData(0,0,canvas.width,canvas.height);
      working = ctx.getImageData(0,0,canvas.width,canvas.height);
      originalFile = file;
      clearSelection(false); history.length = 0; future.length = 0; fileName = file.name.replace(/\.[^.]+$/,'');
      $('image-dimensions').textContent = `${canvas.width} × ${canvas.height} px`;
      $('empty-stage').hidden = true; enable(true); requestAnimationFrame(fitCanvas);
      setStatus('Image ready. Remove its background or use the brush to edit it.');
    } catch (error) { setStatus(`Could not open that image: ${error.message}`); }
  }
  input.addEventListener('change', () => openFile(input.files[0]));
  const wrap = $('image-canvas-wrap');
  const sheet = $('image-viewport-content');
  let zoom = 1, fitMode = true, handMode = false, spaceDown = false, pan = null;
  function layoutCanvas() {
    if (!working) return;
    canvas.style.width = (canvas.width * zoom) + 'px';
    canvas.style.height = (canvas.height * zoom) + 'px';
    sheet.style.width = Math.max(wrap.clientWidth, canvas.width * zoom) + 'px';
    sheet.style.height = Math.max(wrap.clientHeight, canvas.height * zoom) + 'px';
    $('canvas-zoom').value = Math.round(zoom * 100);
    $('canvas-zoom-value').value = Math.round(zoom * 100) + '%';
    updateBrushPreview();
  }
  function setZoom(value, clientX, clientY) {
    if (!working || drawing || pan) return;
    const bounds = wrap.getBoundingClientRect(), before = canvas.getBoundingClientRect();
    clientX ??= bounds.left + wrap.clientWidth / 2;
    clientY ??= bounds.top + wrap.clientHeight / 2;
    const imageX = (clientX - before.left) / zoom, imageY = (clientY - before.top) / zoom;
    zoom = clampZoom(value); fitMode = false; layoutCanvas();
    const after = canvas.getBoundingClientRect();
    wrap.scrollLeft += after.left + imageX * zoom - clientX;
    wrap.scrollTop += after.top + imageY * zoom - clientY;
    hoverPoint = null; brushPreview.hidden = true;
  }
  function fitCanvas() {
    if (!working || drawing || pan) return;
    zoom = fitZoom(canvas.width, canvas.height, wrap.clientWidth, wrap.clientHeight);
    fitMode = true; layoutCanvas(); wrap.scrollLeft = 0; wrap.scrollTop = 0;
  }
  $('canvas-zoom').addEventListener('input', e => setZoom(+e.target.value / 100));
  $('zoom-in').addEventListener('click', () => setZoom(zoom * 1.25));
  $('zoom-out').addEventListener('click', () => setZoom(zoom / 1.25));
  $('zoom-actual').addEventListener('click', () => setZoom(1));
  $('zoom-fit').addEventListener('click', fitCanvas);
  wrap.addEventListener('wheel', e => {
    if (!working) return;
    e.preventDefault();
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? wrap.clientHeight : 1);
    setZoom(wheelZoom(zoom, delta), e.clientX, e.clientY);
  }, {passive:false});
  function panCursor() {
    wrap.dataset.pan = String(handMode || spaceDown); $('pan-tool').setAttribute('aria-pressed', String(handMode));
    updateBrushPreview();
  }
  $('pan-tool').addEventListener('click', () => {
    handMode = !handMode;
    picking = false;
    panCursor();
    syncToolOptions();
  });
  document.addEventListener('keydown', e => {
    if (e.code === 'Space' && !e.target.matches('input,textarea,button,[contenteditable=true]') && document.activeElement?.closest('.image-editor')) {
      e.preventDefault(); spaceDown = true; panCursor();
    }
  });
  document.addEventListener('keyup', e => {if (e.code === 'Space') {spaceDown = false; panCursor();}});
  window.addEventListener('blur', () => {spaceDown = false; pan = null; wrap.dataset.panning = 'false'; panCursor();});
  wrap.addEventListener('pointerdown', e => {
    if (!working || (!handMode && !spaceDown && e.button !== 1) || (e.button !== 0 && e.button !== 1)) return;
    e.preventDefault(); e.stopImmediatePropagation(); canvas.focus({preventScroll:true});
    pan = {id:e.pointerId,x:e.clientX,y:e.clientY,left:wrap.scrollLeft,top:wrap.scrollTop};
    wrap.dataset.panning = 'true'; wrap.setPointerCapture(e.pointerId); brushPreview.hidden = true;
  }, true);
  wrap.addEventListener('pointermove', e => {
    if (!pan || pan.id !== e.pointerId) return;
    e.preventDefault(); wrap.scrollLeft = pan.left - (e.clientX - pan.x); wrap.scrollTop = pan.top - (e.clientY - pan.y);
  });
  function endPan(e) {if (pan?.id === e.pointerId) {pan = null; wrap.dataset.panning = 'false';}}
  for (const type of ['pointerup','pointercancel','lostpointercapture']) wrap.addEventListener(type, endPan);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => {if (fitMode) fitCanvas(); else layoutCanvas();}).observe(wrap);
  const brushPreview = document.createElement('div');
  brushPreview.className = 'image-brush-preview'; brushPreview.hidden = true;
  brushPreview.setAttribute('aria-hidden', 'true'); wrap.append(brushPreview);
  let hoverPoint = null;
  function updateBrushPreview(event) {
    if (event) hoverPoint = { x:event.clientX, y:event.clientY, type:event.pointerType };
    if (!hoverPoint || hoverPoint.type === 'touch' || !working || busy || cleanupTool || handMode || spaceDown || pan || brush === 'fill' || SHAPE_TOOLS.includes(brush)) { brushPreview.hidden = true; return; }
    const rect = canvas.getBoundingClientRect(), parent = wrap.getBoundingClientRect();
    if (hoverPoint.x < rect.left || hoverPoint.x >= rect.right || hoverPoint.y < rect.top || hoverPoint.y >= rect.bottom) { brushPreview.hidden = true; return; }
    brushPreview.hidden = false; brushPreview.dataset.mode = brush;
    brushPreview.style.width = (+$('brush-size').value * rect.width / canvas.width) + 'px';
    brushPreview.style.height = (+$('brush-size').value * rect.height / canvas.height) + 'px';
    brushPreview.style.left = (hoverPoint.x - parent.left - wrap.clientLeft + wrap.scrollLeft) + 'px';
    brushPreview.style.top = (hoverPoint.y - parent.top - wrap.clientTop + wrap.scrollTop) + 'px';
  }
  canvas.addEventListener('pointerenter', updateBrushPreview);
  canvas.addEventListener('pointerleave', () => { hoverPoint = null; brushPreview.hidden = true; });
  window.addEventListener('resize', () => updateBrushPreview());
  window.addEventListener('scroll', () => { hoverPoint = null; brushPreview.hidden = true; }, true);

  wrap.addEventListener('dragover', e => { e.preventDefault(); wrap.classList.add('dragging'); });
  wrap.addEventListener('dragleave', () => wrap.classList.remove('dragging'));
  wrap.addEventListener('drop', e => { e.preventDefault(); wrap.classList.remove('dragging'); openFile(e.dataTransfer.files[0]); });
  $('key-tolerance').addEventListener('input', e => $('key-tolerance-value').value = e.target.value);
  $('brush-size').addEventListener('input', e => { $('brush-size-value').value = e.target.value; updateBrushPreview(); });
  brushButtons.forEach(button => button.addEventListener('click', () => {
    if (!working || busy || drawing) return;
    brush = button.dataset.brush;
    cleanupTool = null;
    picking = false;
    handMode = false;
    clearSelection();
    panCursor();
    syncToolOptions();
    setStatus(brush === 'fill' ? 'Click inside a closed area to fill it. Open gaps can leak.' : button.title + ' selected.');
  }));
  const cleanupHints = {
    line: 'Click unwanted colour on the canvas. Check the pink preview before erasing.',
    key: 'Choose or sample a background colour, then select Remove colour.',
    fringe: 'Clean white edges that touch transparency. The Dark preview makes them easier to spot.'
  };
  cleanupButtons.forEach(button => button.addEventListener('click', () => {
    if (!working || busy || drawing) return;
    const nextTool = button.dataset.cleanup;
    if (cleanupTool !== nextTool) {
      clearSelection();
      picking = false;
    }
    cleanupTool = nextTool;
    handMode = false;
    panCursor();
    syncToolOptions();
    setStatus(selection
      ? 'Pink shows what will be erased. Choose Erase selection or Cancel.'
      : cleanupHints[cleanupTool]);
  }));
  document.querySelectorAll('[data-preview]').forEach(button => button.addEventListener('click', () => {
    wrap.dataset.preview = button.dataset.preview;
    document.querySelectorAll('[data-preview]').forEach(b => b.classList.toggle('is-active', b === button));
  }));
  $('pick-colour').addEventListener('click', () => {
    if (!working || busy || cleanupTool !== 'key' || handMode) return;
    picking = !picking;
    syncToolOptions();
    setStatus(picking ? 'Click the background colour in the image.' : cleanupHints.key);
  });
  $('key-remove').addEventListener('click', () => {
    if (!working || busy || cleanupTool !== 'key' || handMode) return;
    picking = false;
    syncToolOptions();
    snapshot(); const target = $('key-colour').value.match(/[0-9a-f]{2}/gi).map(n=>parseInt(n,16));
    const tolerance = +$('key-tolerance').value, pixels = working.data;
    for (let i=0;i<pixels.length;i+=4) {
      const distance = Math.hypot(pixels[i]-target[0],pixels[i+1]-target[1],pixels[i+2]-target[2]);
      const keep = Math.max(0, Math.min(1,(distance-tolerance+12)/24));
      pixels[i+3] = Math.round(pixels[i+3]*keep);
    }
    render(); setStatus('Colour removed. Use Erase or Restore to touch up the result.');
  });
  $('fringe-tolerance').addEventListener('input', e => $('fringe-tolerance-value').value = e.target.value);
  $('clean-white-fringe').addEventListener('click', async () => {
    if (!working || busy || cleanupTool !== 'fringe' || handMode) return;
    clearSelection(); setBusy(true);
    const id = generation;
    try {
      const { cleanWhiteFringe } = await import('./edge-cleanup.js?v=1');
      if (id !== generation) return;
      const cleaned = cleanWhiteFringe(working.data, canvas.width, canvas.height, +$('fringe-tolerance').value);
      if (!cleaned.removed) { setStatus('No connected white fringe found. Try a slightly higher tolerance or use the brush.'); return; }
      snapshot(); working = new ImageData(cleaned.data, canvas.width, canvas.height); render();
      setStatus('White fringe cleaned. Check with the Dark preview; Undo restores the previous result.');
    } catch (error) { setStatus(`Edge cleanup failed: ${error.message}`); }
    finally { setBusy(false); }
  });
  // On iOS, start with the compact model: the detailed engine can exhaust tab memory
  // before it has a chance to fall back.
  const preferCompactCutout = /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  async function makeCompactInput(file, width, height) {
    const scale = Math.min(1, 512 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const bitmap = await createImageBitmap(file, {
      resizeWidth: w,
      resizeHeight: h,
      resizeQuality: 'high'
    });
    const small = document.createElement('canvas');
    try {
      small.width = w; small.height = h;
      small.getContext('2d').drawImage(bitmap, 0, 0, w, h);
      const blob = await new Promise(resolve => small.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Could not prepare the image for cutout');
      return {blob, w, h};
    } finally {
      bitmap.close();
      small.width = small.height = 0;
    }
  }
  // Expand only the one-channel mask; keep the editable photo and PNG at full resolution.
  function resizeMask(mask, sw, sh, dw, dh) {
    if (mask.length !== sw * sh) throw new Error('Unexpected cutout mask dimensions');
    if (sw === dw && sh === dh) return mask;
    const result = new Uint8Array(dw * dh);
    const left = new Uint16Array(dw);
    const fractions = new Float32Array(dw);
    for (let x = 0; x < dw; x++) {
      const sx = Math.max(0, Math.min(sw - 1, (x + .5) * sw / dw - .5));
      left[x] = Math.floor(sx);
      fractions[x] = sx - left[x];
    }
    for (let y = 0; y < dh; y++) {
      const sy = Math.max(0, Math.min(sh - 1, (y + .5) * sh / dh - .5));
      const iy = Math.floor(sy);
      const t = sy - iy;
      const a = iy * sw;
      const b = Math.min(iy + 1, sh - 1) * sw;
      for (let x = 0; x < dw; x++) {
        const l = left[x];
        const r = Math.min(l + 1, sw - 1);
        const f = fractions[x];
        const top = mask[a + l] * (1 - f) + mask[a + r] * f;
        const bottom = mask[b + l] * (1 - f) + mask[b + r] * f;
        result[y * dw + x] = Math.round(top * (1 - t) + bottom * t);
      }
    }
    return result;
  }
  $('auto-remove').addEventListener('click', async () => {
    if (!working || busy) return;
    clearSelection(); setBusy(true);
    const id = generation, sourceOriginal = original;
    setStatus('Loading the cutout model. The first download may take several minutes...');
    try {
      const { checkRetainedSubject } = await import('./matte-utils.js?v=2');
      const report = message => { if (id === generation) setStatus(message); };
      let mask;
      if (preferCompactCutout) {
        const { blob, w, h } = await makeCompactInput(originalFile, canvas.width, canvas.height);
        const { compactMask } = await import('./compact-matte.bundle.js?v=1');
        mask = resizeMask(await compactMask(blob, report), w, h, canvas.width, canvas.height);
      } else {
        const { cutoutMask } = await import('./auto-matte.bundle.js?v=6');
        // Always segment the original, even if the current preview has been edited.
        const sourceCanvas = document.createElement('canvas');
        sourceCanvas.width = canvas.width; sourceCanvas.height = canvas.height;
        let sourceBlob;
        try {
          sourceCanvas.getContext('2d').putImageData(sourceOriginal, 0, 0);
          sourceBlob = await new Promise(resolve => sourceCanvas.toBlob(resolve, 'image/png'));
          if (!sourceBlob) throw new Error('Could not prepare the image for cutout');
        } finally {
          sourceCanvas.width = sourceCanvas.height = 0;
        }
        mask = await cutoutMask(sourceBlob, report, candidate => checkRetainedSubject(candidate, sourceOriginal.data));
      }
      if (id !== generation) return;
      checkRetainedSubject(mask, sourceOriginal.data); // Validate before taking a snapshot or changing a pixel.
      snapshot(); const pixels = working.data;
      for (let i=0;i<mask.length;i++) {
        const offset=i*4;
        pixels[offset]=sourceOriginal.data[offset]; pixels[offset+1]=sourceOriginal.data[offset+1]; pixels[offset+2]=sourceOriginal.data[offset+2];
        pixels[offset+3]=Math.round(sourceOriginal.data[offset+3]*mask[i]/255);
      }
      render(); setStatus('Cutout ready. Check the edges, touch up with the brush, then download PNG.');
    } catch (error) { const message = typeof error?.message === 'string' && error.message ? error.message : typeof error === 'string' ? error : typeof error === 'number' ? `Runtime stopped with code ${error}` : 'The cutout engine stopped unexpectedly'; console.error('Automatic cutout failed', error); setStatus(`Automatic cutout failed: ${message}. Colour key and brush remain available.`); }
    finally { setBusy(false); }
  });
  function syncToolOptions() {
    const showBrush = !handMode && !cleanupTool;
    wrap.dataset.tool = !handMode && cleanupTool === 'line' ? 'line' : 'brush';

    for (const button of brushButtons) {
      const active = showBrush && button.dataset.brush === brush;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    for (const button of cleanupButtons) {
      const active = !handMode && button.dataset.cleanup === cleanupTool;
      button.setAttribute('aria-pressed', String(active));
      $(button.getAttribute('aria-controls')).hidden = !active;
    }

    const selected = handMode
      ? $('pan-tool')
      : [...cleanupButtons, ...brushButtons].find(button =>
        cleanupTool ? button.dataset.cleanup === cleanupTool : button.dataset.brush === brush);
    $('image-active-tool').textContent = selected.title;
    $('pick-colour').setAttribute('aria-pressed', String(picking));
    $('image-fill-field').hidden = !showBrush || brush !== 'fill';
    $('image-paint-colour').hidden = !showBrush || !['paint', 'fill', ...SHAPE_TOOLS].includes(brush);
    $('image-brush-field').hidden = !showBrush || brush === 'fill';
    updateBrushPreview();
  }
  function previewLineRegion(point) {
    if (!working || busy) return;
    clearSelection(false); lineSeed = point;
    const request = ++selectionRequest;
    setStatus('Finding the connected colour area and protecting dark outlines…');
    try {
      selectionWorker = new Worker('js/line-erase-worker.js?v=1', {type:'module'});
      setBusy(true);
      const finish = () => { selectionWorker?.terminate(); selectionWorker = null; setBusy(false); };
      selectionWorker.onmessage = ({data}) => {
        if (request !== selectionRequest) return;
        finish();
        if (data.error) { setStatus('Line-aware selection failed: ' + data.error); return; }
        if (!data.selected) {
          const message = data.reason === 'line' ? 'That point is protected linework. Click the excess colour beside it.' : 'Click a visible colour blob outside the outline.';
          setStatus(message); render(); return;
        }
        selection = data.mask; enable(true); render();
        const warning = data.selected > data.visible * .5 ? ' Large area selected: check that the character is not highlighted.' : '';
        setStatus('Pink shows what will be erased. Check the outline, then choose Erase selection. Nothing has changed yet.' + warning);
      };
      selectionWorker.onerror = event => {
        event.preventDefault(); if (request !== selectionRequest) return;
        finish(); setStatus('Line-aware selection could not run. Your image is unchanged; the regular brush is still available.');
      };
      // Transfer a copy; the editor retains its own full-quality RGBA data.
      const rgba = new Uint8ClampedArray(working.data);
      selectionWorker.postMessage({rgba, width:canvas.width, height:canvas.height, x:point.x, y:point.y,
        options:{tolerance:+$('line-tolerance').value, lineThreshold:+$('line-strength').value, gap:+$('line-gap').value}}, [rgba.buffer]);
    } catch (error) {
      selectionWorker?.terminate(); selectionWorker = null; setBusy(false);
      setStatus('Line-aware selection is unavailable: ' + error.message + '. Your image is unchanged.');
    }
  }
  for (const name of ['line-tolerance','line-strength','line-gap']) $(name).addEventListener('input', e => {
    $(name + '-value').value = e.target.value;
    // Cancel an older calculation before recomputing from the same click.
    const seed = lineSeed;
    if (selectionWorker) { selectionWorker.terminate(); selectionWorker = null; selectionRequest++; setBusy(false); }
    if (seed && cleanupTool === 'line') previewLineRegion(seed);
  });
  $('line-apply').addEventListener('click', () => {
    if (!working || !selection || busy) return;
    const mask = selection;
    snapshot(); working = new ImageData(eraseSelected(working.data, mask), canvas.width, canvas.height);
    render(); setStatus('Selected spill erased. The outline is protected. Click another blob, or Undo to restore this edit.');
  });
  $('line-cancel').addEventListener('click', () => {
    if (selectionWorker) { selectionWorker.terminate(); selectionWorker = null; setBusy(false); }
    clearSelection(); setStatus('Selection cancelled. Your image is unchanged.');
  });
  function paintColour() {
    return $('image-ink').value.match(/[0-9a-f]{2}/gi).map(channel => parseInt(channel, 16)).concat(255);
  }

  function dab(from, to) {
    const radius = +$('brush-size').value / 2;
    const pixels = working.data;
    const source = original.data;
    const ink = brush === 'paint' ? paintColour() : null;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.max(1, Math.ceil(length / (radius * .4)));

    for (let step = 0; step <= steps; step++) {
      const x = from.x + (to.x - from.x) * step / steps;
      const y = from.y + (to.y - from.y) * step / steps;
      for (let py = Math.max(0, Math.floor(y - radius)); py < Math.min(canvas.height, Math.ceil(y + radius)); py++) {
        for (let px = Math.max(0, Math.floor(x - radius)); px < Math.min(canvas.width, Math.ceil(x + radius)); px++) {
          if ((px + .5 - x) ** 2 + (py + .5 - y) ** 2 > radius * radius) continue;
          const index = (py * canvas.width + px) * 4;
          if (brush === 'erase') {
            pixels[index + 3] = 0;
          } else if (ink) {
            pixels.set(ink, index);
          } else {
            for (let channel = 0; channel < 4; channel++) pixels[index + channel] = source[index + channel];
          }
        }
      }
    }
    render();
  }

  function stampShape(to) {
    render();
    const {mode, from, colour, width} = shapeGesture;
    strokeImageShape(ctx, mode, from, to, colour, width);
  }

  function commitShape(to) {
    // Read back only the stroke bounds. Preserve hidden and translucent RGB
    // elsewhere instead of round-tripping the entire original through Canvas.
    const {from, width} = shapeGesture;
    const margin = Math.ceil(width / 2) + 2;
    const left = Math.max(0, Math.floor(Math.min(from.x, to.x) - margin));
    const right = Math.min(canvas.width, Math.ceil(Math.max(from.x, to.x) + margin));
    const top = Math.max(0, Math.floor(Math.min(from.y, to.y) - margin));
    const bottom = Math.min(canvas.height, Math.ceil(Math.max(from.y, to.y) + margin));
    const area = ctx.getImageData(left, top, right - left, bottom - top);
    const stride = area.width * 4;
    for (let row = 0; row < area.height; row++) {
      working.data.set(area.data.subarray(row * stride, (row + 1) * stride),
        ((top + row) * canvas.width + left) * 4);
    }
  }

  function fillAt(point) {
    snapshot();
    const count = fillRgba(working.data, canvas.width, canvas.height,
      Math.floor(point.x), Math.floor(point.y), paintColour(), +$('image-fill-tolerance').value);
    render();
    setStatus(count ? 'Connected area filled.' : 'That area is already this colour.');
  }

  $('image-fill-tolerance').addEventListener('input', event => {
    $('image-fill-tolerance-value').value = event.target.value;
  });

  canvas.addEventListener('pointerdown', event => {
    if (!working || busy || drawing || event.button !== 0) return;
    updateBrushPreview(event);
    event.preventDefault();
    canvas.focus({preventScroll: true});
    const point = coords(event);

    if (picking) {
      const x = Math.min(canvas.width - 1, Math.max(0, Math.floor(point.x)));
      const y = Math.min(canvas.height - 1, Math.max(0, Math.floor(point.y)));
      const index = (y * canvas.width + x) * 4;
      $('key-colour').value = '#' + Array.from(working.data.slice(index, index + 3),
        number => number.toString(16).padStart(2, '0')).join('');
      picking = false;
      syncToolOptions();
      setStatus('Background colour selected. Adjust tolerance, then remove colour.');
      return;
    }

    // Colour key and fringe don't paint on the canvas. Line erase only previews
    // the chosen region; Apply is what changes the underlying image.
    if (cleanupTool) {
      if (cleanupTool === 'line') previewLineRegion(point);
      return;
    }
    if (brush === 'fill') {
      fillAt(point);
      return;
    }

    clearSelection(false);
    drawing = true;
    drawingPointer = event.pointerId;
    canvas.setPointerCapture(event.pointerId);
    enable(true);
    lastPoint = point;
    if (SHAPE_TOOLS.includes(brush)) {
      shapeGesture = {mode: brush, from: point, colour: $('image-ink').value, width: +$('brush-size').value};
      stampShape(point);
    } else {
      snapshot();
      dab(point, point);
    }
  });

  canvas.addEventListener('pointermove', event => {
    updateBrushPreview(event);
    if (drawingPointer !== event.pointerId) return;
    const point = coords(event);
    if (shapeGesture) {
      stampShape(point);
    } else {
      dab(lastPoint, point);
      lastPoint = point;
    }
  });

  function finishStroke(event, cancelled = false) {
    if (drawingPointer !== event.pointerId) return;
    if (shapeGesture) {
      if (cancelled) {
        render();
      } else {
        const to = coords(event);
        snapshot();
        stampShape(to);
        commitShape(to);
      }
    }
    shapeGesture = null;
    drawing = false;
    drawingPointer = null;
    lastPoint = null;
    enable(true);
  }

  canvas.addEventListener('pointerup', event => finishStroke(event));
  canvas.addEventListener('pointercancel', event => finishStroke(event, true));
  canvas.addEventListener('lostpointercapture', event => finishStroke(event, true));
  function undo() {
    if (busy || drawing || !history.length) return;
    clearSelection(false); future.push(working); working = history.pop(); render(); enable(true); setStatus('Last edit undone. Redo is available.');
  }
  function redo() {
    if (busy || drawing || !future.length) return;
    clearSelection(false); history.push(working); working = future.pop(); render(); enable(true); setStatus('Edit restored.');
  }
  $('undo-edit').addEventListener('click', undo);
  $('redo-edit').addEventListener('click', redo);
  document.addEventListener('keydown', event => {
    if (event.target.matches('input,textarea,[contenteditable="true"]')) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y') && working) {
      event.preventDefault(); if (key === 'y' || event.shiftKey) redo(); else undo();
    }
    if (event.key === 'Escape' && (selection || selectionWorker)) $('line-cancel').click();
    if (event.key === 'Escape' && picking) {
      picking = false;
      syncToolOptions();
      setStatus(cleanupHints.key);
    }
  });
  $('reset-edit').addEventListener('click',()=>{if(!original || busy || drawing)return;snapshot();working=new ImageData(new Uint8ClampedArray(original.data),canvas.width,canvas.height);render();setStatus('Original image restored. Undo can reverse this reset.');});
  $('download-png').addEventListener('click',()=>{
    if(!working || busy || drawing)return;
    // Export the actual edit buffer, never the pink selection preview or checkerboard.
    const output = document.createElement('canvas'); output.width = canvas.width; output.height = canvas.height;
    output.getContext('2d').putImageData(working,0,0);
    output.toBlob(blob=>{if(!blob){setStatus('Could not create a PNG.');return;}const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=fileName+'-transparent.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);},'image/png');
  });
  syncToolOptions();
  enable(false);
})();
