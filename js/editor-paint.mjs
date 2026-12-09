// Four-connected scanline fill: diagonal contact doesn't carry paint across a line.
// Only one entry per adjacent run is queued, rather than four entries per pixel.
export function floodRegion(width, height, x, y, matches, replace) {
  if (x < 0 || x >= width || y < 0 || y >= height || !matches(y * width + x)) return 0;

  const pending = [y * width + x];
  let count = 0;
  while (pending.length) {
    const seed = pending.pop();
    if (!matches(seed)) continue;

    const row = Math.floor(seed / width);
    const start = row * width;
    let left = seed;
    let right = seed;
    while (left > start && matches(left - 1)) left--;
    while (right + 1 < start + width && matches(right + 1)) right++;

    let above = false;
    let below = false;
    for (let index = left; index <= right; index++) {
      replace(index);
      count++;

      const matchAbove = row > 0 && matches(index - width);
      const matchBelow = row + 1 < height && matches(index + width);
      if (matchAbove && !above) pending.push(index - width);
      if (matchBelow && !below) pending.push(index + width);
      above = matchAbove;
      below = matchBelow;
    }
  }

  return count;
}

export function fillRgba(pixels, width, height, x, y, colour, tolerance = 0) {
  if (x < 0 || x >= width || y < 0 || y >= height) return 0;
  const offset = (y * width + x) * 4;
  const source = pixels.slice(offset, offset + 4);
  const exact = source.every((component, i) => component === colour[i]);
  if (exact && tolerance === 0) return 0;

  // Ignore hidden RGB in erased pixels; transparency itself is always a boundary.
  const matchesColour = index => {
    const i = index * 4;
    if (source[3] === 0 || pixels[i + 3] === 0) return source[3] === pixels[i + 3];
    for (let channel = 0; channel < 4; channel++) {
      if (Math.abs(source[channel] - pixels[i + channel]) > tolerance) return false;
    }
    return true;
  };

  // Paint colours that also match the source range require explicit visited state.
  const overlaps = source[3] === 0 ? colour[3] === 0
    : colour[3] > 0 && source.every((component, i) => Math.abs(component - colour[i]) <= tolerance);
  const visited = overlaps ? new Uint8Array(width * height) : null;
  return floodRegion(width, height, x, y, index => !visited?.[index] && matchesColour(index), index => {
    if (visited) visited[index] = 1;
    pixels.set(colour, index * 4);
  });
}

export const SHAPE_TOOLS = ['line', 'rectangle', 'ellipse'];

export function plotPixelShape(tool, from, to, plot) {
  const segment = (a, b) => {
    const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y), 1);
    for (let i = 0; i <= steps; i++) {
      plot(Math.round(a.x + (b.x - a.x) * i / steps), Math.round(a.y + (b.y - a.y) * i / steps));
    }
  };
  if (tool === 'line' || from.x === to.x || from.y === to.y) {
    segment(from, to);
  } else if (tool === 'rectangle') {
    const top = {x: to.x, y: from.y};
    const bottom = {x: from.x, y: to.y};
    segment(from, top);
    segment(top, to);
    segment(to, bottom);
    segment(bottom, from);
  } else if (tool === 'ellipse') {
    const rx = Math.abs(to.x - from.x) / 2;
    const ry = Math.abs(to.y - from.y) / 2;
    const cx = (from.x + to.x) / 2;
    const cy = (from.y + to.y) / 2;
    const steps = Math.ceil(2 * Math.PI * Math.max(rx, ry));
    let previous = {x: Math.round(cx + rx), y: Math.round(cy)};
    for (let i = 1; i <= steps; i++) {
      const angle = i * 2 * Math.PI / steps;
      const next = {x: Math.round(cx + rx * Math.cos(angle)), y: Math.round(cy + ry * Math.sin(angle))};
      segment(previous, next);
      previous = next;
    }
  }
}

export function strokeImageShape(ctx, tool, from, to, colour, width) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (!dx && !dy) {
    ctx.arc(from.x, from.y, width / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    if (tool === 'line' || !dx || !dy) {
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
    } else if (tool === 'rectangle') {
      ctx.rect(from.x, from.y, dx, dy);
    } else if (tool === 'ellipse') {
      ctx.ellipse(from.x + dx / 2, from.y + dy / 2, Math.abs(dx / 2), Math.abs(dy / 2), 0, 0, Math.PI * 2);
    }
    ctx.stroke();
  }
  ctx.restore();
}
