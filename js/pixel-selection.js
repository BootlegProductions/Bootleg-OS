// Coordinates are in artwork pixels, not CSS pixels. Right and bottom are exclusive.
export function selectionBounds(start, end) {
  return {
    left: Math.min(start.x, end.x),
    top: Math.min(start.y, end.y),
    right: Math.max(start.x, end.x) + 1,
    bottom: Math.max(start.y, end.y) + 1,
  };
}

export function selectionContains(bounds, point) {
  return point.x >= bounds.left && point.x < bounds.right &&
    point.y >= bounds.top && point.y < bounds.bottom;
}

export function moveSelection(pixels, width, height, bounds, dx, dy) {
  dx = Math.max(-bounds.left, Math.min(width - bounds.right, dx));
  dy = Math.max(-bounds.top, Math.min(height - bounds.bottom, dy));
  if (!dx && !dy) return null;

  const moved = new Uint32Array(pixels);
  let hasPixels = false;
  for (let y = bounds.top; y < bounds.bottom; y++) {
    moved.fill(0, y * width + bounds.left, y * width + bounds.right);
  }
  // Read from the original so overlapping moves never read pixels already shifted.
  // Transparent cells leave any artwork at their destination alone.
  for (let y = bounds.top; y < bounds.bottom; y++) {
    for (let x = bounds.left; x < bounds.right; x++) {
      const pixel = pixels[y * width + x];
      if (!(pixel & 255)) continue;
      hasPixels = true;
      moved[(y + dy) * width + x + dx] = pixel;
    }
  }

  return {
    pixels: moved,
    hasPixels,
    bounds: {
      left: bounds.left + dx,
      top: bounds.top + dy,
      right: bounds.right + dx,
      bottom: bounds.bottom + dy,
    },
  };
}
