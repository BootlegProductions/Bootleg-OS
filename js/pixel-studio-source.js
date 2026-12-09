// Bootleg OS Pixel Studio. Edit this source, then rebuild the browser bundle.
import { GIFEncoder } from 'gifenc';
import { zipSync } from 'fflate';
import { floodRegion, plotPixelShape, SHAPE_TOOLS } from './editor-paint.mjs';
import { pixelBrushBounds } from './brush-geometry.js';
import { readImportGroups, decodeGroup } from './pixel-import.js';
import { selectionBounds, selectionContains, moveSelection } from './pixel-selection.js';
(() => {
  const $=id=>document.getElementById(id), canvas=$('pixel-canvas');
  if(!canvas)return;
  const ctx=canvas.getContext('2d');
  let size=32, height=32, frames=[], current=0, layer=0, tool='pencil', grid=true, playing=null, drawing=false;
  let history=[], colour=0xff0000ff;
  let selection = null;
  let selectionGesture = null;
  let activePointer = null;
  let shapeGesture = null;
  const selectionControls = $('pixel-selection-controls');
  const nudgeButtons = [...document.querySelectorAll('[data-pixel-nudge]')];
  const shell=$('pixel-canvas-shell'), brushPreview=document.createElement('div');
  brushPreview.className='pixel-brush-preview';brushPreview.hidden=true;
  brushPreview.setAttribute('aria-hidden','true');shell.append(brushPreview);
  let hoverPoint=null;
  function updateBrushPreview(event){
    if(event)hoverPoint={clientX:event.clientX,clientY:event.clientY,pointerType:event.pointerType};
    if(!hoverPoint || hoverPoint.pointerType==='touch' || playing || !['pencil','eraser'].includes(tool) || +$('pixel-brush').value===1){brushPreview.hidden=true;return;}
    const rect=canvas.getBoundingClientRect(),parent=shell.getBoundingClientRect();
    if(hoverPoint.clientX<rect.left || hoverPoint.clientX>=rect.right || hoverPoint.clientY<rect.top || hoverPoint.clientY>=rect.bottom){brushPreview.hidden=true;return;}
    const p=point(hoverPoint),bounds=pixelBrushBounds(p.x,p.y,size,+$('pixel-brush').value,height);
    brushPreview.hidden=false;brushPreview.dataset.mode=tool;
    brushPreview.style.left=(rect.left-parent.left-shell.clientLeft+shell.scrollLeft+bounds.left*rect.width/size)+'px';
    brushPreview.style.top=(rect.top-parent.top-shell.clientTop+shell.scrollTop+bounds.top*rect.height/height)+'px';
    brushPreview.style.width=((bounds.right-bounds.left)*rect.width/size)+'px';
    brushPreview.style.height=((bounds.bottom-bounds.top)*rect.height/height)+'px';
  }
  canvas.addEventListener('pointerenter',updateBrushPreview);
  canvas.addEventListener('pointerleave',()=>{hoverPoint=null;brushPreview.hidden=true;});
  window.addEventListener('resize',()=>updateBrushPreview());
  window.addEventListener('scroll',()=>{hoverPoint=null;brushPreview.hidden=true;},true);

  const palettes={
    classic:['#000000','#ffffff','#ff0000','#00ff00','#0000ff','#ffff00','#00ffff','#ff00ff','#ff8000','#8000ff','#008000','#800000','#000080','#808080','#c0c0c0','#804000'],
    pastel:['#ffffff','#ffd1dc','#ffb7b2','#ffdac1','#fff1ad','#e2f0cb','#b5ead7','#b7e5ff','#c7ceea','#d7bde2','#f8c8dc','#cdb4db','#a2d2ff','#bde0fe','#a8d5ba','#77758b'],
    retro:['#000000','#0000aa','#00aa00','#00aaaa','#aa0000','#aa00aa','#aa5500','#aaaaaa','#555555','#5555ff','#55ff55','#55ffff','#ff5555','#ff55ff','#ffff55','#ffffff'],
    grey:['#000000','#111111','#222222','#333333','#444444','#555555','#666666','#777777','#888888','#999999','#aaaaaa','#bbbbbb','#cccccc','#dddddd','#eeeeee','#ffffff']
  };
  function setColour(hex){
    if(!/^#[0-9a-f]{6}$/i.test(hex))return;
    hex=hex.toLowerCase();colour=(parseInt(hex.slice(1),16)*256+255)>>>0;
    $('pixel-colour').value=hex;$('pixel-hex').value=hex;
    ['red','green','blue'].forEach((name,i)=>{const value=parseInt(hex.slice(1+i*2,3+i*2),16);$('pixel-'+name).value=value;$('pixel-'+name+'-value').value=value;});
  }
  function backgroundColour(){const mode=$('pixel-background').value;return mode==='transparent'?null:mode==='white'?'#ffffff':$('pixel-background-colour').value;}
  function exportComposite(frame){
    const pixels=composite(frame),bg=backgroundColour();
    if(bg){const rgb=parseInt(bg.slice(1),16),back=[rgb>>>16,(rgb>>>8)&255,rgb&255];
      for(let i=0;i<pixels.length;i++){const front=rgba(pixels[i]),alpha=front[3]/255;
        const mix=back.map((v,c)=>Math.round(front[c]*alpha+v*(1-alpha)));
        pixels[i]=((mix[0]<<24)|(mix[1]<<16)|(mix[2]<<8)|255)>>>0;
      }
    }return pixels;
  }
  function renderPalette(){
    $('pixel-palette').replaceChildren();palettes[$('pixel-palette-set').value].forEach(hex=>{const button=document.createElement('button');button.type='button';button.style.background=hex;button.title=hex;button.setAttribute('aria-label',`Choose ${hex}`);button.addEventListener('click',()=>setColour(hex));$('pixel-palette').append(button);});
  }
  function freshLayer(name='Layer 1'){return {name,visible:true,pixels:new Uint32Array(size*height)};}
  function freshFrame(){return {duration:1000/(+$('pixel-fps').value),layers:frames[0]?.layers.map(x=>freshLayer(x.name)) || [freshLayer()]};}
  function copyFrame(frame){return {duration:frame.duration,layers:frame.layers.map(x=>({name:x.name,visible:x.visible,pixels:new Uint32Array(x.pixels)}))};}
  function setDimensions(w,h=w){
    size=w;height=h;const cell=Math.max(1,Math.floor(512/Math.max(w,h)));
    canvas.width=w*cell;canvas.height=h*cell;
    canvas.style.width=canvas.width+'px';canvas.style.maxWidth='100%';$('pixel-zoom').value=100;$('pixel-zoom-value').value='100%';
    [...$('pixel-size').options].filter(o=>o.value==='imported').forEach(o=>o.remove());
    let option=[...$('pixel-size').options].find(o=>+o.value===w&&w===h);
    if(!option){option=document.createElement('option');option.value='imported';option.textContent=`Imported ${w} × ${h}`;$('pixel-size').append(option);}
    $('pixel-size').value=option.value;
  }
  function init(n=32,h=n){stop();setDimensions(n,h);frames=[{duration:125,layers:[freshLayer()]}];current=0;layer=0;history=[];selection=null;update();}
  function rgba(n){return [(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];}
  function composite(frame){
    const out=new Uint32Array(size*height);
    for(const item of frame.layers)if(item.visible)for(let i=0;i<out.length;i++){
      const front=item.pixels[i],alpha=(front&255)/255;if(!alpha)continue;
      if(alpha===1||!(out[i]&255)){out[i]=front;continue;}
      const f=rgba(front),back=rgba(out[i]),ba=back[3]/255,a=alpha+ba*(1-alpha);
      const c=[0,1,2].map(j=>Math.round((f[j]*alpha+back[j]*ba*(1-alpha))/a));
      out[i]=((c[0]<<24)|(c[1]<<16)|(c[2]<<8)|Math.round(a*255))>>>0;
    }return out;
  }
  function draw(){
    const cell=canvas.width/size;ctx.clearRect(0,0,canvas.width,canvas.height);const bg=backgroundColour();if(bg){ctx.fillStyle=bg;ctx.fillRect(0,0,canvas.width,canvas.height);}
    if($('pixel-onion').checked && current>0 && !playing){const back=composite(frames[current-1]);for(let i=0;i<back.length;i++)if(back[i]&255){const c=rgba(back[i]);ctx.fillStyle=`rgba(${c[0]},${c[1]},${c[2]},0.22)`;ctx.fillRect(i%size*cell,Math.floor(i/size)*cell,cell,cell);}}
    const frame = frames[current];
    const shapePreview = shapeGesture?.frame === frame && shapeGesture.layer === layer ? shapeGesture : null;
    const preview = selectionGesture?.preview || shapePreview;
    const displayedFrame = preview ? {
      ...frame,
      layers: frame.layers.map((item, index) => index === layer ? {
        ...item,
        pixels: preview.pixels,
      } : item),
    } : frame;
    const data=composite(displayedFrame);for(let i=0;i<data.length;i++)if(data[i]&255){const c=rgba(data[i]);ctx.fillStyle=`rgba(${c[0]},${c[1]},${c[2]},${c[3]/255})`;ctx.fillRect(i%size*cell,Math.floor(i/size)*cell,cell,cell);}
    if(grid && !playing){ctx.beginPath();for(let i=0;i<=Math.max(size,height);i++){const p=i*cell+.5;if(i<=size){ctx.moveTo(p,0);ctx.lineTo(p,canvas.height);}if(i<=height){ctx.moveTo(0,p);ctx.lineTo(canvas.width,p);}}ctx.strokeStyle=`rgba(0,0,0,${+$('pixel-grid-opacity').value/100})`;ctx.lineWidth=1;ctx.stroke();}
    drawSelection(cell);
    updateBrushPreview();
    $('pixel-info').textContent=`${size} × ${height} · frame ${current+1}/${frames.length} · ${frames[current].layers[layer].name}`;
  }
  function renderLists(){
    $('pixel-layers').replaceChildren();frames[current].layers.forEach((item,i)=>{
      const row=document.createElement('div');row.className='pixel-list-row'+(i===layer?' is-active':'');
      const select=document.createElement('button');select.type='button';select.textContent=item.name;select.addEventListener('click',()=>{if (layer !== i) selection = null; layer=i;update();});
      const visible=document.createElement('button');visible.type='button';visible.textContent=item.visible?'◉':'○';visible.title=item.visible?'Hide layer':'Show layer';visible.setAttribute('aria-label',visible.title);visible.addEventListener('click',()=>{item.visible=!item.visible;update();});
      row.append(select,visible);$('pixel-layers').append(row);
    });
    $('pixel-frames').replaceChildren();frames.forEach((frame,i)=>{const b=document.createElement('button');b.type='button';b.className=i===current?'is-active':'';const thumb=document.createElement('canvas');thumb.width=size;thumb.height=height;thumb.getContext('2d').putImageData(new ImageData(pixelsToRGBA(composite(frame)),size,height),0,0);const number=document.createElement('span');number.textContent=String(i+1).padStart(2,'0');b.append(thumb,number);b.setAttribute('aria-label',`Frame ${i+1}, ${Math.round(frame.duration||125)} milliseconds`);b.addEventListener('click',()=>{stop();if (current !== i) selection = null;current=i;layer=Math.min(layer,frames[i].layers.length-1);update();});$('pixel-frames').append(b);});
    $('pixel-undo').disabled=!history.length;
  }
  function update(){renderLists();updateSelectionControls();draw();}
  function checkpoint(){history.push({frame:current,data:copyFrame(frames[current]),selection});if(history.length>25)history.shift();$('pixel-undo').disabled=false;}
  function point(e){const rect=canvas.getBoundingClientRect();return {x:Math.min(size-1,Math.max(0,Math.floor((e.clientX-rect.left)/rect.width*size))),y:Math.min(height-1,Math.max(0,Math.floor((e.clientY-rect.top)/rect.height*height)))};}
  function stamp(pixels, x, y, value, width) {
    const bounds = pixelBrushBounds(x, y, size, width, height);
    for (let py = bounds.top; py < bounds.bottom; py++) {
      for (let px = bounds.left; px < bounds.right; px++) pixels[py * size + px] = value;
    }
  }

  function paintStroke(from, to) {
    const pixels = frames[current].layers[layer].pixels;
    const width = +$('pixel-brush').value;
    const value = tool === 'eraser' ? 0 : colour;
    plotPixelShape('line', from, to, (x, y) => stamp(pixels, x, y, value, width));
    draw();
  }

  function previewShape(to) {
    const {pixels, from, width, value, mode} = shapeGesture;
    pixels.set(frames[current].layers[layer].pixels);
    plotPixelShape(mode, from, to, (x, y) => stamp(pixels, x, y, value, width));
    draw();
  }

  function flood(x, y) {
    const frame = frames[current];
    const pixels = frame.layers[layer].pixels;
    const seed = y * size + x;

    if (!frame.layers[layer].visible) {
      $('pixel-status').textContent = 'Show this layer before filling it.';
      return;
    }

    // Use the visible artwork as well as the active layer; ink on another
    // visible layer can bound the region, but only the selected layer is edited.
    const visible = composite(frame);
    const target = visible[seed];
    const layerValue = pixels[seed];
    if (layerValue === colour) return;
    checkpoint();
    floodRegion(size, height, x, y,
      index => visible[index] === target && pixels[index] === layerValue,
      index => { pixels[index] = colour; });
    draw();
  }
  function pick(x,y){const val=composite(frames[current])[y*size+x];if(!(val&255))return;setColour('#'+(val>>>8).toString(16).padStart(6,'0'));}
  function drawSelection(cell) {
    const bounds = selectionGesture?.preview?.bounds || selection;
    if (!bounds || tool !== 'select' || playing) return;
    const x = bounds.left * cell + 0.5;
    const y = bounds.top * cell + 0.5;
    const w = Math.min(canvas.width - 1, bounds.right * cell) - x;
    const h = Math.min(canvas.height - 1, bounds.bottom * cell) - y;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#101629';
    ctx.strokeRect(x, y, w, h);
    ctx.strokeStyle = '#fff';
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  function updateSelectionControls() {
    const active = tool === 'select';
    const enabled = active && Boolean(selection) && !playing;
    selectionControls.hidden = !active;
    nudgeButtons.forEach(button => { button.disabled = !enabled; });
    $('pixel-clear-selection').disabled = !enabled;
  }

  function clearSelection() {
    selection = null;
    canvas.dataset.moving = 'false';
    updateSelectionControls();
    draw();
  }

  function finishMove(result) {
    if (!result) return;
    if (result.hasPixels) {
      checkpoint();
      frames[current].layers[layer].pixels = result.pixels;
    }
    selection = result.bounds;
  }

  function nudge(dx, dy) {
    if (!selection || selectionGesture || playing || tool !== 'select') return;
    const pixels = frames[current].layers[layer].pixels;
    finishMove(moveSelection(pixels, size, height, selection, dx, dy));
    update();
  }

  function updateSelectionGesture(p) {
    const gesture = selectionGesture;
    if (gesture.last?.x === p.x && gesture.last?.y === p.y) return;
    gesture.last = p;
    if (gesture.moving) {
      const pixels = frames[current].layers[layer].pixels;
      gesture.preview = moveSelection(pixels, size, height, selection,
        p.x - gesture.start.x, p.y - gesture.start.y);
    } else {
      selection = selectionBounds(gesture.start, p);
    }
    draw();
  }

  let previous;
  canvas.addEventListener('pointerdown', event => {
    if (playing || activePointer !== null || event.button !== 0) return;
    event.preventDefault();
    canvas.focus({preventScroll: true});
    const p = point(event);
    if (tool === 'picker') {
      pick(p.x, p.y);
      return;
    }
    if (tool === 'fill') {
      flood(p.x, p.y);
      renderLists();
      return;
    }
    activePointer = event.pointerId;
    canvas.setPointerCapture(activePointer);
    if (tool === 'select') {
      const moving = selection && selectionContains(selection, p);
      selectionGesture = {start: p, moving, former: selection};
      updateSelectionGesture(p);
      return;
    }
    if (SHAPE_TOOLS.includes(tool)) {
      shapeGesture = {
        from: p,
        pixels: new Uint32Array(size * height),
        mode: tool,
        width: +$('pixel-brush').value,
        value: colour,
        frame: frames[current],
        layer,
      };
      previewShape(p);
      return;
    }
    checkpoint();
    drawing = true;
    previous = p;
    paintStroke(p, p);
  });

  canvas.addEventListener('pointermove', event => {
    updateBrushPreview(event);
    const p = point(event);
    canvas.dataset.moving = String(Boolean(selection && selectionContains(selection, p)));
    if (activePointer !== event.pointerId) return;
    if (selectionGesture) {
      updateSelectionGesture(p);
    } else if (shapeGesture && shapeGesture.frame === frames[current] && shapeGesture.layer === layer) {
      previewShape(p);
    } else if (drawing) {
      paintStroke(previous, p);
      previous = p;
    }
  });

  function finishPointer(event, cancelled = false) {
    if (activePointer !== event.pointerId) return;
    if (selectionGesture) {
      if (cancelled) {
        selection = selectionGesture.former;
      } else {
        updateSelectionGesture(point(event));
        finishMove(selectionGesture.preview);
      }
      selectionGesture = null;
    }
    if (shapeGesture) {
      if (!cancelled && shapeGesture.frame === frames[current] && shapeGesture.layer === layer) {
        previewShape(point(event));
        checkpoint();
        frames[current].layers[layer].pixels.set(shapeGesture.pixels);
      }
      shapeGesture = null;
    }
    activePointer = null;
    drawing = false;
    update();
  }

  canvas.addEventListener('pointerup', event => finishPointer(event));
  canvas.addEventListener('pointercancel', event => finishPointer(event, true));
  canvas.addEventListener('lostpointercapture', event => finishPointer(event, true));

  function selectTool(nextTool) {
    if (activePointer !== null) return;
    tool = nextTool;
    const activeTool = [...document.querySelectorAll('[data-pixel-tool]')].find(button => button.dataset.pixelTool === tool);
    $('pixel-active-tool').textContent = activeTool.getAttribute('aria-label');
    $('pixel-brush-field').hidden = !['pencil', 'eraser', ...SHAPE_TOOLS].includes(tool);
    canvas.dataset.tool = tool;
    if (shell.dataset.pan === 'true') $('pixel-pan').click();
    document.querySelectorAll('[data-pixel-tool]').forEach(button => {
      const active = button.dataset.pixelTool === tool;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    updateSelectionControls();
    draw();
  }

  document.querySelectorAll('[data-pixel-tool]').forEach(button => {
    button.addEventListener('click', () => selectTool(button.dataset.pixelTool));
  });
  nudgeButtons.forEach(button => {
    button.addEventListener('click', () => nudge(...button.dataset.pixelNudge.split(',').map(Number)));
  });
  $('pixel-clear-selection').addEventListener('click', clearSelection);
  const arrowDeltas = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  canvas.addEventListener('keydown', event => {
    if (tool !== 'select' || !selection || playing || selectionGesture) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      clearSelection();
    } else if (Object.prototype.hasOwnProperty.call(arrowDeltas, event.key)) {
      event.preventDefault();
      nudge(...arrowDeltas[event.key]);
    }
  });
  renderPalette();setColour('#ff0000');
  $('pixel-palette-set').addEventListener('change',renderPalette);
  $('pixel-colour').addEventListener('input',e=>setColour(e.target.value));
  $('pixel-hex').addEventListener('change',e=>{let hex=e.target.value;if(!hex.startsWith('#'))hex='#'+hex;setColour(hex);});
  ['red','green','blue'].forEach(name=>$('pixel-'+name).addEventListener('input',()=>setColour('#'+['red','green','blue'].map(n=>(+$('pixel-'+n).value).toString(16).padStart(2,'0')).join(''))));
  $('pixel-grid-opacity').addEventListener('input',e=>{$('pixel-grid-opacity-value').value=e.target.value+'%';draw();});
  $('pixel-background').addEventListener('change',()=>{$('pixel-background-colour').hidden=$('pixel-background').value!=='colour';draw();});
  $('pixel-background-colour').addEventListener('input',draw);
  $('pixel-brush').addEventListener('input',e=>{ $('pixel-brush-value').value=e.target.value;updateBrushPreview(); });
  $('pixel-fps').addEventListener('input',e=>{$('pixel-fps-value').value=e.target.value;frames.forEach(f=>f.duration=1000/(+e.target.value));if(playing){stop();play();}});
  $('pixel-onion').addEventListener('change',draw);
  $('pixel-grid').addEventListener('click',()=>{grid=!grid;$('pixel-grid').textContent=grid?'Hide grid':'Show grid';$('pixel-grid').setAttribute('aria-pressed',String(grid));draw();});
  $('pixel-undo').addEventListener('click',()=>{const last=history.pop();if(!last)return;stop();current=last.frame;frames[current]=last.data;selection=last.selection;layer=Math.min(layer,frames[current].layers.length-1);update();});
  $('pixel-new').addEventListener('click',()=>{if(frames.some(f=>f.layers.some(l=>l.pixels.some(Boolean))) && !confirm('Start a new blank canvas? Your current drawing will be cleared.'))return;init(Number.isFinite(+$('pixel-size').value)?+$('pixel-size').value:size,Number.isFinite(+$('pixel-size').value)?+$('pixel-size').value:height);});
  $('pixel-size').addEventListener('change',()=>{$('pixel-status').textContent='Press New blank canvas to apply this size.';});
  $('pixel-add-layer').addEventListener('click',()=>{const name=`Layer ${frames[current].layers.length+1}`;frames.forEach(f=>f.layers.push(freshLayer(name)));layer=frames[current].layers.length-1;selection=null;update();});
  $('pixel-add-frame').addEventListener('click',()=>{stop();history=[];frames.splice(current+1,0,freshFrame());current++;selection=null;update();});
  $('pixel-duplicate-frame').addEventListener('click',()=>{stop();history=[];frames.splice(current+1,0,copyFrame(frames[current]));current++;update();});
  $('pixel-delete-frame').addEventListener('click',()=>{if(frames.length===1)return;stop();history=[];frames.splice(current,1);selection=null;current=Math.min(current,frames.length-1);layer=Math.min(layer,frames[current].layers.length-1);update();});
  function stop(){if(playing){clearTimeout(playing);playing=null;$('pixel-play').textContent='Play';}if(frames.length){updateSelectionControls();draw();}}
  function play(){
    if(frames.length<2){$('pixel-status').textContent='Add another frame to preview an animation.';return;}
    function advance(){current=(current+1)%frames.length;draw();highlightFrame();playing=setTimeout(advance,frames[current].duration||125);}
    selection = null;
    playing=setTimeout(advance,frames[current].duration||125);$('pixel-play').textContent='Stop';
    updateSelectionControls();
    draw();
  }
  function highlightFrame(){[...$('pixel-frames').children].forEach((b,i)=>b.classList.toggle('is-active',i===current));}
  $('pixel-play').addEventListener('click',()=>playing?stop():play());
  function pixelsToRGBA(pixels){const out=new Uint8ClampedArray(size*height*4);for(let i=0;i<pixels.length;i++){const c=rgba(pixels[i]);out.set(c,i*4);}return out;}
  function save(blob,filename){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
  function frameFilename(index) {
    return `frame-${String(index + 1).padStart(4, '0')}.png`;
  }

  function framePng(frame) {
    // Snapshot artwork and settings before the browser encodes the PNG.
    const output = document.createElement('canvas');
    output.width = size;
    output.height = height;
    output.getContext('2d').putImageData(
      new ImageData(pixelsToRGBA(exportComposite(frame)), size, height), 0, 0,
    );
    return new Promise((resolve, reject) => {
      output.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error('The browser could not encode this frame.'));
      }, 'image/png');
    });
  }

  const status = $('pixel-status');
  $('pixel-download-png').addEventListener('click', async () => {
    const index = current;
    try {
      save(await framePng(frames[index]), frameFilename(index));
      status.textContent = `Exported frame ${index + 1} as PNG.`;
    } catch (error) {
      status.textContent = `PNG export failed: ${error.message}`;
    }
  });

  const zipButton = $('pixel-download-zip');
  zipButton.addEventListener('click', async () => {
    zipButton.disabled = true;
    const count = frames.length;
    status.textContent = `Packing ${count} frame${count === 1 ? '' : 's'}…`;
    try {
      const files = await Promise.all(frames.map(async (frame, index) => {
        const blob = await framePng(frame);
        return [`frames/${frameFilename(index)}`, new Uint8Array(await blob.arrayBuffer())];
      }));
      // PNGs are already compressed. A stored ZIP is faster and stays local.
      const archive = zipSync(Object.fromEntries(files), {level: 0});
      save(new Blob([archive], {type: 'application/zip'}), 'bootleg-pixel-frames.zip');
      status.textContent = `Exported ${count} numbered PNG frame${count === 1 ? '' : 's'} as ZIP.`;
    } catch (error) {
      status.textContent = `ZIP export failed: ${error.message}`;
    } finally {
      zipButton.disabled = false;
    }
  });

  $('pixel-download-gif').addEventListener('click',()=>{
    const colors=new Map(), palette=[[0,0,0]];
    for(const frame of frames)for(const c of exportComposite(frame)){if(!(c&255))continue;const rgb=c>>>8;if(!colors.has(rgb)&&palette.length<256){colors.set(rgb,palette.length);palette.push([(rgb>>16)&255,(rgb>>8)&255,rgb&255]);}}
    const gif=GIFEncoder();for(const frame of frames){const merged=exportComposite(frame),indexed=new Uint8Array(size*height);for(let i=0;i<merged.length;i++){const c=merged[i];if(!(c&255))continue;const rgb=c>>>8;let index=colors.get(rgb);if(index===undefined){let best=Infinity;for(let j=1;j<palette.length;j++){const p=palette[j],d=(p[0]-(rgb>>16))**2+(p[1]-((rgb>>8)&255))**2+(p[2]-(rgb&255))**2;if(d<best){best=d;index=j;}}}indexed[i]=index;}gif.writeFrame(indexed,size,height,{palette,transparent:true,transparentIndex:0,delay:Math.round(frame.duration||1000/(+$('pixel-fps').value)),repeat:0,dispose:2});}
    gif.finish();save(new Blob([gif.bytes()],{type:'image/gif'}),'bootleg-pixel-animation.gif');$('pixel-status').textContent=`Exported ${frames.length} frame${frames.length===1?'':'s'} as GIF.`;
  });
  let importGroups=[],busy=false;
  const hasArt=()=>frames.some(f=>f.layers.some(l=>l.pixels.some(Boolean)));
  async function importSelection(){
    if(busy||!importGroups.length)return;
    const group=importGroups[+$('pixel-import-group').value||0];
    if(hasArt()&&!confirm('Replace the current drawing with this import? Download your work first if you want to keep it.'))return;
    busy=true;$('pixel-import-load').disabled=true;$('pixel-status').textContent='Reading sprite frames…';
    try{
      const result=await decodeGroup(group);stop();setDimensions(result.width,result.height);
      frames=result.frames.map(f=>({duration:f.duration,layers:[{name:'Imported artwork',visible:true,pixels:f.pixels}]}));
      current=0;layer=0;history=[];selection=null;$('pixel-background').value='transparent';$('pixel-background-colour').hidden=true;
      const fps=Math.min(60,Math.max(1,Math.round(1000/frames[0].duration)));
      $('pixel-fps').value=fps;$('pixel-fps-value').value=fps;update();
      $('pixel-status').textContent=`Imported ${frames.length} frame${frames.length===1?'':'s'} at ${size} × ${height}, keeping original pixels and transparency.`;
    }catch(error){$('pixel-status').textContent='Import failed: '+error.message;}
    finally{busy=false;$('pixel-import-load').disabled=false;}
  }
  async function importFiles(files){
    if(busy||!files.length)return;
    busy=true;$('pixel-status').textContent='Opening files locally…';
    try{
      const groups=await readImportGroups([...files]);importGroups=groups;
      $('pixel-import-group').replaceChildren();groups.forEach((g,i)=>{const o=document.createElement('option');o.value=i;o.textContent=g.name+` (${g.entries.length} file${g.entries.length===1?'':'s'})`;$('pixel-import-group').append(o);});
      $('pixel-import-choice').hidden=groups.length===1;busy=false;
      if(groups.length===1)await importSelection();
      else $('pixel-status').textContent=`Found ${groups.length} image groups. Choose an animation, then press Load frames. Animation folders take priority over rotation poses.`;
    }catch(error){$('pixel-status').textContent='Import failed: '+error.message;}
    finally{busy=false;$('pixel-import').value='';}
  }
  $('pixel-import').addEventListener('change',e=>importFiles(e.target.files));
  $('pixel-import-load').addEventListener('click',importSelection);
  shell.addEventListener('dragover',e=>{e.preventDefault();shell.classList.add('is-dragging');});
  shell.addEventListener('dragleave',()=>shell.classList.remove('is-dragging'));
  shell.addEventListener('drop',e=>{e.preventDefault();shell.classList.remove('is-dragging');importFiles(e.dataTransfer.files);});
  $('pixel-zoom').addEventListener('input',e=>{
    $('pixel-zoom-value').value=e.target.value+'%';canvas.style.width=(canvas.width*+e.target.value/100)+'px';
    canvas.style.maxWidth=+e.target.value<=100?'100%':'none';updateBrushPreview();
  });
  init();
  selectTool(tool);
})();

