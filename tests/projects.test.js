const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createProjectStore } = require('../projects');
test('projects survive restart and deletion keeps source and exported video files', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'blur-project-test-'));
  try {
    const original = path.join(directory, 'original.mp4'), exported = path.join(directory, 'export.mp4'); fs.writeFileSync(original, 'original'); fs.writeFileSync(exported, 'export');
    let store = createProjectStore(directory);
    const project = store.create({ name: 'original.mp4', path: original, width: 640, height: 360, duration: 10 });
    const area = { id: 1, name: 'Blur 01', x: .1, y: .2, w: .3, h: .4, start: 1, end: 4, strength: 24, keyframes: [{ time: 1, x: .1, y: .2 }, { time: 4, x: .5, y: .2 }] };
    store.save(project.id, { areas: [area], position: 2, zoom: 8 });
    store = createProjectStore(directory);
    assert.deepEqual(store.get(project.id).areas, [area]); assert.equal(store.get(project.id).zoom, 8); assert.equal(store.get(project.id).position, 2);
    assert.throws(() => store.save(project.id, { areas: [{ ...area, keyframes: [{ time: 1, x: .99, y: .2 }] }], position: 0, zoom: 1 }));
    assert.deepEqual(store.get(project.id).areas, [area]);
    store.remove(project.id); assert.deepEqual(createProjectStore(directory).list(), []);
    assert.equal(fs.readFileSync(original, 'utf8'), 'original'); assert.equal(fs.readFileSync(exported, 'utf8'), 'export');
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
test('a damaged project file is preserved instead of silently clearing the library', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'blur-project-test-'));
  try { const file = path.join(directory, 'projects.json'); fs.writeFileSync(file, 'damaged'); assert.throws(() => createProjectStore(directory)); assert.equal(fs.readFileSync(file, 'utf8'), 'damaged'); }
  finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
