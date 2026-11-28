(function (root) {
  function positionAt(area, time) {
    const points = area.keyframes;
    if (!points?.length) return { x: area.x, y: area.y };
    if (time <= points[0].time) return { x: points[0].x, y: points[0].y };
    for (let i = 1; i < points.length; i++) {
      if (time <= points[i].time) {
        const before = points[i - 1], after = points[i], amount = (time - before.time) / (after.time - before.time);
        return { x: before.x + (after.x - before.x) * amount, y: before.y + (after.y - before.y) * amount };
      }
    }
    return { x: points.at(-1).x, y: points.at(-1).y };
  }
  function setPosition(area, time, x, y, addPoint = false) {
    x = Math.max(0, Math.min(1 - area.w, x)); y = Math.max(0, Math.min(1 - area.h, y));
    if (area.keyframes?.length || addPoint) {
      if (!area.keyframes?.length) area.keyframes = [{ time: area.start, x: area.x, y: area.y }];
      const point = area.keyframes.find(p => Math.abs(p.time - time) < .0001);
      if (point) Object.assign(point, { x, y });
      else area.keyframes.push({ time, x, y });
      area.keyframes.sort((a, b) => a.time - b.time);
    } else Object.assign(area, { x, y });
  }
  const api = { positionAt, setPosition };
  if (typeof module !== 'undefined') module.exports = api;
  else root.geometry = api;
})(typeof window === 'undefined' ? globalThis : window);
