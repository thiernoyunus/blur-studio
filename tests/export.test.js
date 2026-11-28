const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ffmpeg = require('ffmpeg-static');
const ffprobe = process.env.FFPROBE_BIN || require('ffprobe-static').path;
const { validateRegions, filterGraph, encode, hardwareCandidates, encoderOptions, selectEncoder, selectFastEncoder } = require('../export');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'blur-studio-test-'));
const input = path.join(directory, 'sample $ video.mp4'), output = path.join(directory, 'blurred.mp4');
const info = { width: 640, height: 360, duration: 4 };
const region = { x: .1, y: .2, w: .5, h: .5, start: 1, end: 2, strength: 24 };
function run(args) { return execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...args], { maxBuffer: 20 * 1024 * 1024 }); }
function frame(file, time) { return run(['-ss', String(time), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']); }
function difference(a, b, box) {
  let sum = 0, count = 0;
  for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) for (let c = 0; c < 3; c++) { const i = (y * 640 + x) * 3 + c; sum += Math.abs(a[i] - b[i]); count++; }
  return sum / count;
}
test('rejects invalid geometry, time, and untrusted values', () => {
  for (const change of [{ x: -1 }, { w: 2 }, { end: 8 }, { end: 1 }, { strength: NaN }, { x: '0;file' }]) assert.throws(() => validateRegions([{ ...region, ...change }], 4));
  assert.throws(() => validateRegions([], 4));
  assert.doesNotThrow(() => filterGraph([{ ...region, x: .999, y: .999, w: .001, h: .001 }], info));
});
test('Mac, NVIDIA, Intel, and AMD hardware choices retain a software fallback', () => {
  assert.deepEqual(hardwareCandidates('darwin'), ['h264_videotoolbox']); assert.deepEqual(hardwareCandidates('win32'), ['h264_nvenc', 'h264_qsv', 'h264_amf']); assert.deepEqual(hardwareCandidates('unknown'), []);
  assert.ok(encoderOptions('libx264', info).includes('veryfast'));
  assert.throws(() => encoderOptions('untrusted', info));
});
test('moving ellipse masks, pixelation, opacity, and hardware export affect only their intended pixels', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'blur-effects-test-')), source = path.join(folder, 'source.mp4'), result = path.join(folder, 'result.mp4');
  try {
    run(['-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:duration=2:rate=30', '-c:v', 'libx264', '-crf', '18', source]);
    const moving = { ...region, x: .1, y: .1, w: .2, h: .3, start: 0, end: 2, effect: 'cover', shape: 'ellipse', keyframes: [{ time: 0, x: .1, y: .1 }, { time: 2, x: .7, y: .1 }] };
    const faded = { ...region, x: .1, y: .65, w: .25, h: .25, start: 0, end: 2, effect: 'cover', opacity: .5 };
    const pixelated = { ...faded, x: .6, effect: 'pixelate', opacity: 1 };
    const available = await selectEncoder(ffmpeg), encoder = available === 'h264_videotoolbox' ? 'h264_videotoolbox_decode' : available;
    await encode(ffmpeg, source, result, [moving, faded, pixelated], { ...info, duration: 2, fps: 30 }, () => {}, encoder).done;
    for (const time of [.5, 1.5]) {
      const before = frame(source, time), after = frame(result, time), left = Math.floor((.1 + .3 * time) * 640);
      let sum = 0;
      for (let y = 85; y < 95; y++) for (let x = left + 60; x < left + 68; x++) for (let c = 0; c < 3; c++) sum += after[(y * 640 + x) * 3 + c];
      assert.ok(sum / 240 < 32, `moving cover follows position at ${time}`);
      assert.ok(difference(before, after, { x: left + 2, y: 38, w: 5, h: 5 }) < 10, 'ellipse corners stay clear');
      assert.ok(difference(before, after, { x: 400, y: 255, w: 110, h: 50 }) > 8, 'pixelation changes the selected patch');
      let opacityError = 0;
      for (let y = 250; y < 270; y++) for (let x = 90; x < 120; x++) for (let c = 0; c < 3; c++) { const index = (y * 640 + x) * 3 + c; opacityError += Math.abs(after[index] - (before[index] * .5 + [21, 23, 25][c] * .5)); }
      assert.ok(opacityError / 1800 < 15, 'half opacity mixes the effect with the original');
    }
    console.log(`Verified moving mask pixels and effects with ${encoder}.`);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});
test('saves multiple timed blurs, preserves audio, and leaves other times and areas clear', async () => {
  try {
    run(['-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', input]);
    const hash = () => require('node:crypto').createHash('sha256').update(fs.readFileSync(input)).digest('hex');
    const originalHash = hash(), hardware = await selectEncoder(ffmpeg);
    const preferred = await selectFastEncoder(ffmpeg, input, { ...info, fps: 30 }, hardware);
    assert.ok(['libx264', hardware].includes(preferred));
    assert.equal(await selectFastEncoder(ffmpeg, input, info, 'missing_encoder'), 'libx264');
    const second = { ...region, x: .7, y: .1, w: .25, h: .3, start: 2, end: 3 };
    await encode(ffmpeg, input, output, [region, second], info).done;
    const metadata = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output]));
    assert.ok(metadata.streams.some(s => s.codec_type === 'audio'));
    assert.ok(Math.abs(Number(metadata.format.duration) - 4) < .15);
    const inside = { x: 80, y: 90, w: 280, h: 140 }, outside = { x: 5, y: 280, w: 100, h: 60 };
    for (const time of [.5, 2, 3.5]) assert.ok(difference(frame(input, time), frame(output, time), inside) < 5, `clear at ${time}`);
    assert.ok(difference(frame(input, 1.5), frame(output, 1.5), inside) > 10, 'first area blurred during its time');
    assert.ok(difference(frame(input, 2.5), frame(output, 2.5), { x: 460, y: 50, w: 130, h: 80 }) > 10, 'second area blurred independently');
    assert.ok(difference(frame(input, 1.5), frame(output, 1.5), outside) < 5, 'outside the box stays clear');
    assert.equal(hash(), originalHash, 'calibration and export preserve every original byte');
    console.log('Verified exported pixels, exact end time, two areas, audio, and video length.');
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
