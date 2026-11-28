(function (root) {
  const cells = 16;
  function gray(rgba) {
    const pixels = new Float32Array(rgba.length / 4);
    for (let i = 0; i < pixels.length; i++) pixels[i] = rgba[i * 4] * .299 + rgba[i * 4 + 1] * .587 + rgba[i * 4 + 2] * .114;
    return pixels;
  }
  function sample(pixels, width, height, box, x, y) {
    const values = new Float32Array(cells * cells);
    let sum = 0;
    for (let row = 0; row < cells; row++) for (let col = 0; col < cells; col++) {
      const px = Math.min(width - 1, Math.round(x + (col + .5) * box.w / cells));
      const py = Math.min(height - 1, Math.round(y + (row + .5) * box.h / cells));
      const value = pixels[py * width + px]; values[row * cells + col] = value; sum += value;
    }
    const mean = sum / values.length;
    let energy = 0;
    for (let i = 0; i < values.length; i++) { values[i] -= mean; energy += values[i] ** 2; }
    return { values, energy };
  }
  function start(pixels, width, height, rect) {
    const box = { x: rect.x * width, y: rect.y * height, w: rect.w * width, h: rect.h * height };
    const template = sample(pixels, width, height, box, box.x, box.y);
    if (box.w < 8 || box.h < 8 || template.energy / (cells * cells) < 25) throw new Error('Choose a larger area with visible detail to track.');
    return { width, height, box, template };
  }
  function next(state, pixels) {
    const { width, height, box, template } = state;
    const radius = Math.min(60, Math.max(18, Math.round(Math.max(box.w, box.h) * .6)));
    let best = { score: -1, x: box.x, y: box.y };
    function check(x, y) {
      x = Math.max(0, Math.min(width - box.w, x)); y = Math.max(0, Math.min(height - box.h, y));
      const patch = sample(pixels, width, height, box, x, y);
      if (patch.energy < 1) return;
      let correlation = 0;
      for (let i = 0; i < template.values.length; i++) correlation += template.values[i] * patch.values[i];
      const score = correlation / Math.sqrt(template.energy * patch.energy);
      if (score > best.score) best = { score, x, y };
    }
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) check(box.x + dx, box.y + dy);
    if (best.score < .7) return null;
    box.x = best.x; box.y = best.y;
    return { x: best.x / width, y: best.y / height, confidence: best.score };
  }
  function simplify(points, tolerance) {
    if (points.length <= 2) return points;
    const first = points[0], last = points.at(-1), duration = last.time - first.time;
    let largest = 0, split = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const amount = duration ? (points[i].time - first.time) / duration : 0;
      const error = Math.hypot(points[i].x - first.x - (last.x - first.x) * amount, points[i].y - first.y - (last.y - first.y) * amount);
      if (error > largest) { largest = error; split = i; }
    }
    if (largest <= tolerance) return [first, last];
    return [...simplify(points.slice(0, split + 1), tolerance).slice(0, -1), ...simplify(points.slice(split), tolerance)];
  }
  const api = { gray, start, next, simplify };
  if (typeof module !== 'undefined') module.exports = api;
  else root.motionTracker = api;
})(typeof window === 'undefined' ? globalThis : window);
