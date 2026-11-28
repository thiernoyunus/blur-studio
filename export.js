const { spawn, execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { positionAt } = require('./geometry');
const graphFileOptions = new Map();

function hardwareCandidates(platform = process.platform) {
  return platform === 'darwin' ? ['h264_videotoolbox'] : platform === 'win32' ? ['h264_nvenc', 'h264_qsv', 'h264_amf'] : [];
}

function encoderOptions(encoder, info) {
  if (encoder === 'h264_videotoolbox_decode') encoder = 'h264_videotoolbox';
  const bitrate = String(Math.round(Math.max(2000000, Math.min(80000000, info.width * info.height * (info.fps || 30) * .2))));
  const options = {
    h264_videotoolbox: ['-allow_sw', '0', '-prio_speed', '1', '-b:v', bitrate],
    h264_nvenc: ['-preset', 'p2', '-rc', 'vbr', '-cq', '20', '-b:v', bitrate],
    h264_qsv: ['-preset', 'veryfast', '-b:v', bitrate],
    h264_amf: ['-quality', 'speed', '-b:v', bitrate],
    libx264: ['-preset', 'veryfast', '-crf', '18']
  };
  if (!options[encoder]) throw new Error('Unsupported video encoder.');
  return ['-c:v', encoder, ...options[encoder]];
}

async function selectEncoder(binary, platform = process.platform) {
  const { stdout } = await exec(binary, ['-hide_banner', '-encoders'], { timeout: 10000, maxBuffer: 1024 * 1024 });
  for (const candidate of hardwareCandidates(platform)) {
    if (!stdout.includes(` ${candidate} `)) continue;
    try {
      await exec(binary, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=128x128:r=30', '-frames:v', '1', ...encoderOptions(candidate, { width: 128, height: 128 }), '-f', 'null', '-'], { timeout: 10000 });
      return candidate;
    } catch { /* A listed encoder may have no working device or driver. */ }
  }
  return 'libx264';
}

async function selectFastEncoder(binary, input, info, hardware) {
  if (hardware === 'libx264') return hardware;
  const duration = Math.min(1, info.duration);
  const sampleAreas = [
    { x: .1, y: .2, w: .25, h: .2, start: 0, end: duration, strength: 24 },
    { x: .6, y: .1, w: .2, h: .15, start: 0, end: duration, strength: 24 }
  ];
  const graph = filterGraph(sampleAreas, { ...info, duration });
  const results = [];
  const candidates = ['libx264', hardware];
  if (hardware === 'h264_videotoolbox' && ['h264', 'hevc'].includes(info.codec)) candidates.push('h264_videotoolbox_decode');
  for (const encoder of candidates) {
    const start = performance.now();
    try {
      await exec(binary, ['-hide_banner', '-loglevel', 'error', '-t', String(duration), ...(encoder === 'h264_videotoolbox_decode' ? ['-hwaccel', 'videotoolbox'] : []), '-i', input, '-filter_complex_threads', '2', '-filter_complex', graph, '-map', '[out]', '-an', ...encoderOptions(encoder, info), '-f', 'null', '-'], { timeout: 15000 });
      results.push({ encoder, elapsed: performance.now() - start });
    } catch { /* An unavailable encoder must not prevent exporting. */ }
  }
  return results.sort((a, b) => a.elapsed - b.elapsed)[0]?.encoder || 'libx264';
}

function validateRegions(regions, duration) {
  if (!Array.isArray(regions) || !regions.length || regions.length > 50) throw new Error('Add between 1 and 50 blur areas.');
  return regions.map(r => {
    if (!r || !['x', 'y', 'w', 'h', 'start', 'end', 'strength'].every(k => Number.isFinite(r[k]))) throw new Error('A blur area has invalid values.');
    if (r.x < 0 || r.y < 0 || r.w <= 0 || r.h <= 0 || r.x + r.w > 1.00001 || r.y + r.h > 1.00001 || r.start < 0 || r.end <= r.start || r.end > duration + 0.01 || r.strength < 4 || r.strength > 60) throw new Error('A blur area is outside the video or its timeline.');
    if (r.effect !== undefined && !['blur', 'pixelate', 'cover'].includes(r.effect)) throw new Error('Invalid effect.');
    if (r.shape !== undefined && !['rectangle', 'ellipse'].includes(r.shape)) throw new Error('Invalid mask shape.');
    if (r.opacity !== undefined && (!Number.isFinite(r.opacity) || r.opacity < .1 || r.opacity > 1)) throw new Error('Invalid effect opacity.');
    if (r.keyframes !== undefined) {
      if (!Array.isArray(r.keyframes) || r.keyframes.length > 600) throw new Error('Use no more than 600 position points per area.');
      let last = -1;
      for (const point of r.keyframes) {
        if (!point || !['time', 'x', 'y'].every(k => Number.isFinite(point[k])) || point.time < 0 || point.time > duration + .01 || point.time <= last || point.x < 0 || point.y < 0 || point.x + r.w > 1.00001 || point.y + r.h > 1.00001) throw new Error('A movement point is outside the video.');
        last = point.time;
      }
    }
    return { ...r };
  });
}

function filterGraph(regions, info, legacyCommandNames = false) {
  validateRegions(regions, info.duration);
  const filters = ['[0:v:0]setpts=PTS-STARTPTS,setsar=1[base0]'];
  const commands = [];
  const fps = info.fps || 30;
  regions.forEach((r, index) => {
    if (!r.keyframes?.length || r.keyframes.length === 1) return;
    const crop = legacyCommandNames ? `crop${index}` : `crop@crop${index}`;
    const overlay = legacyCommandNames ? `overlay${index}` : `overlay@overlay${index}`;
    let previous = '';
    const start = Math.max(r.start, r.keyframes[0].time), end = Math.min(r.end, r.keyframes.at(-1).time);
    for (let frame = Math.floor(start * fps); frame <= Math.ceil(end * fps); frame++) {
      const time = frame / fps, point = positionAt(r, time);
      const x = Math.min(info.width - 2, Math.floor(point.x * info.width)), y = Math.min(info.height - 2, Math.floor(point.y * info.height));
      const next = `${x},${y}`;
      if (next === previous) continue;
      commands.push({ time, value: `${crop} x ${x},${crop} y ${y},${overlay} x ${x},${overlay} y ${y}` });
      previous = next;
    }
  });
  if (commands.length) {
    commands.sort((a, b) => a.time - b.time);
    filters[0] = `[0:v:0]setpts=PTS-STARTPTS,setsar=1,sendcmd=c='${commands.map(c => `${c.time.toFixed(6)} ${c.value}`).join(';')}'[base0]`;
  }
  regions.forEach((r, i) => {
    const initial = positionAt(r, 0);
    const x = Math.min(info.width - 2, Math.floor(initial.x * info.width));
    const y = Math.min(info.height - 2, Math.floor(initial.y * info.height));
    const w = Math.max(2, Math.min(info.width - x, Math.ceil(r.w * info.width)));
    const h = Math.max(2, Math.min(info.height - y, Math.ceil(r.h * info.height)));
    const radius = Math.max(1, Math.min(Math.round(r.strength), Math.floor(Math.min(w, h) / 2) - 1));
    filters.push(`[base${i}]split[original${i}][crop${i}]`);
    const chromaRadius = Math.max(0, Math.min(Math.round(radius / 2), Math.floor(Math.min(w, h) / 4) - 1));
    const effect = r.effect === 'cover' ? 'drawbox=color=0x151719:t=fill' : r.effect === 'pixelate' ? `scale=${Math.max(2, Math.round(w / r.strength))}:${Math.max(2, Math.round(h / r.strength))}:flags=neighbor,scale=${w}:${h}:flags=neighbor` : `boxblur=luma_radius=${radius}:luma_power=3:chroma_radius=${chromaRadius}:chroma_power=3:enable='gte(t,${r.start})*lt(t,${r.end})'`;
    const opacity = r.opacity ?? 1;
    const ellipse = r.shape === 'ellipse';
    const masked = ellipse || opacity < 1;
    filters.push(`[crop${i}]crop@crop${i}=${w}:${h}:${x}:${y}:exact=1,${effect}[effect${i}]`);
    if (masked) {
      const alpha = Math.round(255 * opacity);
      const formula = ellipse ? `if(lte(pow((X-${w / 2})/${w / 2},2)+pow((Y-${h / 2})/${h / 2},2),1),${alpha},0)` : String(alpha);
      filters.push(`nullsrc=s=${w}x${h}:r=${fps},format=gray,geq=lum='${formula}',trim=end_frame=1,loop=loop=-1:size=1:start=0,setpts=N/(${fps}*TB)[alpha${i}]`);
      filters.push(`[effect${i}][alpha${i}]alphamerge=shortest=1[masked${i}]`);
    }
    filters.push(`[original${i}][${masked ? 'masked' : 'effect'}${i}]overlay@overlay${i}=${x}:${y}:format=yuv420:enable='gte(t,${r.start})*lt(t,${r.end})'[base${i + 1}]`);
  });
  filters.push(`[base${regions.length}]pad=ceil(iw/2)*2:ceil(ih/2)*2,format=yuv420p[out]`);
  return filters.join(';');
}

function encode(binary, input, output, regions, info, onProgress = () => {}, encoder = 'libx264') {
  if (!graphFileOptions.has(binary)) {
    // Older FFmpeg builds use a dedicated option to read a filter graph from a file.
    const help = execFileSync(binary, ['-hide_banner', '-h', 'full'], { encoding: 'utf8', timeout: 10000, maxBuffer: 8 * 1024 * 1024 });
    graphFileOptions.set(binary, help.includes('-filter_complex_script') ? '-filter_complex_script' : '-/filter_complex');
  }
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'blur-filter-'));
  const graphFile = path.join(directory, 'filters.txt');
  const graphFileOption = graphFileOptions.get(binary);
  try { fs.writeFileSync(graphFile, filterGraph(regions, info, graphFileOption === '-filter_complex_script')); }
  catch (error) { fs.rmSync(directory, { recursive: true, force: true }); throw error; }
  const audioOptions = info.audioCodec === 'aac' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k'];
  const process = spawn(binary, ['-hide_banner', '-nostdin', '-y', ...(encoder === 'h264_videotoolbox_decode' ? ['-hwaccel', 'videotoolbox'] : []), '-i', input, '-filter_complex_threads', '2', graphFileOption, graphFile, '-map', '[out]', '-map', '0:a:0?', ...encoderOptions(encoder, info), ...audioOptions, '-movflags', '+faststart', '-progress', 'pipe:1', output]);
  let errors = '', progressBuffer = '';
  process.stderr.on('data', data => { errors = (errors + data).slice(-6000); });
  process.stdout.on('data', data => {
    progressBuffer += data;
    const lines = progressBuffer.split('\n');
    progressBuffer = lines.pop();
    for (const line of lines) if (line.startsWith('out_time_us=')) onProgress(Math.min(0.99, Number(line.slice(12)) / 1e6 / info.duration));
  });
  const done = new Promise((resolve, reject) => {
    process.once('error', reject);
    process.once('close', code => { fs.rmSync(directory, { recursive: true, force: true }); code === 0 ? resolve() : reject(new Error(errors || 'Video export stopped.')); });
  });
  return { process, done };
}

module.exports = { validateRegions, filterGraph, encode, hardwareCandidates, encoderOptions, selectEncoder, selectFastEncoder };
