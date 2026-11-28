const { test } = require('node:test');
const assert = require('node:assert/strict');
const { positionAt, setPosition } = require('../geometry');
const tracker = require('../tracker');
test('position points interpolate, hold at the ends, and clamp to video edges', () => {
  const area = { x: .1, y: .2, w: .2, h: .2, start: 0 };
  setPosition(area, 0, .1, .2, true); setPosition(area, 2, .5, .6);
  assert.deepEqual(positionAt(area, -1), { x: .1, y: .2 });
  assert.ok(Math.abs(positionAt(area, 1).x - .3) < 1e-10);
  assert.deepEqual(positionAt(area, 3), { x: .5, y: .6 });
  setPosition(area, 2, 2, -1); assert.deepEqual(positionAt(area, 2), { x: .8, y: 0 });
});
test('tracking follows a translated textured patch and refuses blank or lost detail', () => {
  const width = 160, height = 120;
  function frame(x, y, visible = true) {
    const pixels = new Float32Array(width * height).fill(40);
    if (visible) for (let row = 0; row < 30; row++) for (let col = 0; col < 30; col++) pixels[(y + row) * width + x + col] = 80 + ((row * 37 + col * 17 + row * col * 13) % 175);
    return pixels;
  }
  const state = tracker.start(frame(20, 30), width, height, { x: 20 / width, y: 30 / height, w: 30 / width, h: 30 / height });
  for (const [x, y] of [[23, 32], [28, 35], [35, 39]]) { const match = tracker.next(state, frame(x, y)); assert.ok(match); assert.ok(Math.abs(match.x * width - x) <= 1); assert.ok(Math.abs(match.y * height - y) <= 1); }
  assert.equal(tracker.next(state, frame(0, 0, false)), null);
  assert.throws(() => tracker.start(frame(0, 0, false), width, height, { x: .1, y: .1, w: .2, h: .2 }));
  const reduced = tracker.simplify([{ time: 0, x: 0, y: 0 }, { time: 1, x: .1, y: .1 }, { time: 2, x: .2, y: .2 }], .001);
  assert.equal(reduced.length, 2);
});
