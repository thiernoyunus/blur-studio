const $ = id => document.getElementById(id);
const video = $('video'), canvas = $('preview'), ctx = canvas.getContext('2d'), stage = $('stage');
let info = null, areas = [], selected = null, drawing = true, busy = false, ready = false, proxyAttempted = false;
let history = ['[]'], historyIndex = 0, nextId = 1, drag = null, toastTimer;
let zoom = 1, atHome = true, pendingSave = Promise.resolve(), positionSaveTimer, trackingCancelled = false;
let revealedArea = null, revealFrame;
const { positionAt, setPosition } = window.geometry;
const pixelCanvas = document.createElement('canvas'), pixelContext = pixelCanvas.getContext('2d');
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const current = () => areas.find(a => a.id === selected);
const format = time => { const t = Math.max(0, Number(time) || 0); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`; };
function notify(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6500); }
function remember() {
  const value = JSON.stringify(areas);
  if (value !== history[historyIndex]) { history = history.slice(0, historyIndex + 1); history.push(value); historyIndex++; }
  $('undoButton').disabled = historyIndex === 0;
  $('redoButton').disabled = historyIndex === history.length - 1;
  if (ready) saveProject().catch(error => notify(`Changes could not be saved: ${error.message}`));
}
function saveProject() {
  clearTimeout(positionSaveTimer);
  if (!info?.id) return pendingSave;
  const id = info.id, state = { areas: structuredClone(areas), position: clamp(video.currentTime || 0, 0, info.duration), zoom };
  $('saveStatus').textContent = 'Saving…';
  pendingSave = pendingSave.catch(() => {}).then(() => window.studio.saveProject(id, state));
  pendingSave.then(() => { $('saveStatus').textContent = 'Saved'; $('saveStatus').classList.remove('save-error'); }, () => { $('saveStatus').textContent = 'Not saved'; $('saveStatus').classList.add('save-error'); });
  return pendingSave;
}
function savePositionSoon() { if (!atHome && info && !busy) { clearTimeout(positionSaveTimer); positionSaveTimer = setTimeout(() => saveProject().catch(e => notify(e.message)), 350); } }
window.studio.onBeforeClose(async () => { try { await saveProject(); window.studio.finishClose(); } catch (error) { notify(`The app stayed open because your project could not be saved. ${error.message}`); } });
async function showHome() {
  if (busy) return;
  try {
    video.pause(); await saveProject();
    atHome = true; $('welcome').hidden = false; $('editor').hidden = true; $('homeButton').hidden = true; $('exportButton').hidden = true; $('saveStatus').hidden = true;
    $('projectName').textContent = 'A little privacy. A lot less effort.';
    const projects = await window.studio.listProjects();
    $('welcome').classList.toggle('has-projects', projects.length > 0); $('projectLibrary').hidden = !projects.length; $('projectCards').replaceChildren();
    for (const project of projects) {
      const card = document.createElement('article'); card.className = 'project-card';
      const open = document.createElement('button'); open.className = 'project-open';
      const icon = document.createElement('span'); icon.className = 'project-icon'; icon.textContent = '▧'; icon.ariaHidden = 'true';
      const text = document.createElement('span');
      const name = document.createElement('strong'); name.textContent = project.name;
      const details = document.createElement('small'); details.textContent = `${format(project.duration)} · ${project.areaCount} ${project.areaCount === 1 ? 'area' : 'areas'} · ${new Date(project.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
      text.append(name, details); open.append(icon, text); open.ariaLabel = `Continue ${project.name}`;
      open.onclick = async () => {
        if (busy) return;
        busy = true; $('openButton').disabled = true;
        try { await saveProject(); loadProject(await window.studio.openProject(project.id)); }
        catch (error) { notify(error.message); }
        finally { busy = false; $('openButton').disabled = false; render(); }
      };
      const remove = document.createElement('button'); remove.className = 'project-delete'; remove.textContent = '×'; remove.ariaLabel = `Delete project ${project.name}`;
      remove.onclick = async () => {
        if (busy) return;
        if (!confirm('Delete this saved project? Your original video and exported copies will stay.')) return;
        try { await pendingSave; await window.studio.deleteProject(project.id); if (info?.id === project.id) { info = null; areas = []; video.removeAttribute('src'); video.load(); } await showHome(); }
        catch (error) { notify(error.message); }
      };
      card.append(open, remove); $('projectCards').append(card);
    }
  } catch (error) { notify(error.message); }
}
$('homeButton').onclick = showHome;
function undo(redo = false) {
  if (busy || !info) return;
  historyIndex = clamp(historyIndex + (redo ? 1 : -1), 0, history.length - 1);
  areas = JSON.parse(history[historyIndex]); selected = areas.some(a => a.id === selected) ? selected : areas.at(-1)?.id ?? null;
  render(); remember();
}
function setDrawing(value) { drawing = value; $('regions').classList.toggle('drawing', value); $('drawButton').classList.toggle('active', value); $('drawButton').ariaPressed = String(value); $('toolHint').textContent = value ? 'Drag to draw a box · Press Enter for a centered box' : 'Drag a box to move it · Pull a corner to resize'; }
function fitStage() {
  if (!info) return;
  const bounds = $('stageSpace').getBoundingClientRect(), ratio = info.width / info.height;
  const w = Math.max(1, Math.min(bounds.width, (bounds.height - 40) * ratio));
  stage.style.width = `${w}px`; stage.style.height = `${w / ratio}px`;
  canvas.width = Math.min(info.width, 1600); canvas.height = Math.round(canvas.width / ratio);
  paint();
}
new ResizeObserver(fitStage).observe($('stageSpace'));
new ResizeObserver(() => { if (info && !atHome) resizeTimeline(); }).observe($('timelineViewport'));

function resizeTimeline() {
  if (!info || atHome) return;
  const viewport = $('timelineViewport'), width = Math.max(1, viewport.clientWidth * zoom);
  $('timeline').style.width = `${width}px`; $('zoomValue').textContent = `${Math.round(zoom * 100)}%`;
  $('zoomOut').disabled = zoom <= 1; $('zoomIn').disabled = zoom >= 128;
  const targetStep = info.duration * 115 / width, power = 10 ** Math.floor(Math.log10(Math.max(targetStep, 1 / (info.fps || 30))));
  const step = Math.max(1 / (info.fps || 30), [1, 2, 5, 10].map(n => n * power).find(n => n >= targetStep) || power * 10);
  $('ruler').replaceChildren();
  for (let time = 0; time <= info.duration + .0001; time += step) {
    const tick = document.createElement('span'); tick.className = 'tick'; tick.style.left = `${time / info.duration * 100}%`;
    tick.textContent = step < 1 ? frameTime(time) : format(time).replace(/\.0$/, ''); $('ruler').append(tick);
  }
  paint();
}
function changeZoom(next, anchor) {
  if (!info || busy || atHome) return;
  const viewport = $('timelineViewport'), oldWidth = $('timeline').getBoundingClientRect().width;
  const pixel = anchor ?? clamp(video.currentTime / info.duration * oldWidth - viewport.scrollLeft, 0, viewport.clientWidth);
  const fraction = (viewport.scrollLeft + pixel) / oldWidth;
  zoom = clamp(next, 1, 128); resizeTimeline(); viewport.scrollLeft = zoom === 1 ? 0 : fraction * $('timeline').getBoundingClientRect().width - pixel;
  savePositionSoon();
}
$('zoomIn').onclick = () => changeZoom(zoom * 1.5); $('zoomOut').onclick = () => changeZoom(zoom / 1.5); $('zoomFit').onclick = () => changeZoom(1, 0);
$('timelineViewport').addEventListener('wheel', event => { if (event.metaKey || event.ctrlKey) { event.preventDefault(); changeZoom(zoom * Math.exp(-event.deltaY * .008), event.clientX - $('timelineViewport').getBoundingClientRect().left); } }, { passive: false });
function frameTime(time) { const fps = info?.fps || 30, seconds = Math.max(0, time); return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}:${String(Math.min(Math.ceil(fps) - 1, Math.floor((seconds % 1) * fps + .0001))).padStart(2, '0')}`; }
function stepFrame(direction) { if (!info || busy || !ready) return; video.pause(); video.currentTime = clamp((Math.round(video.currentTime * info.fps) + direction) / info.fps, 0, info.duration); }
function loadProject(opened) {
  revealedArea = null;
  video.pause(); info = opened; areas = opened.areas || []; selected = areas.at(-1)?.id ?? null; nextId = Math.max(0, ...areas.map(a => a.id)) + 1; zoom = opened.zoom || 1; ready = false; proxyAttempted = false; history = [JSON.stringify(areas)]; historyIndex = 0; atHome = false;
  $('welcome').hidden = true; $('editor').hidden = false; $('homeButton').hidden = false; $('exportButton').hidden = false; $('saveStatus').hidden = false; $('saveStatus').textContent = 'Saved';
  $('projectName').textContent = info.name; $('videoInfo').textContent = `${info.width} × ${info.height} · ${Math.round(info.fps * 100) / 100} fps`;
  $('trackName').textContent = info.name; $('duration').textContent = frameTime(info.duration);
  const position = opened.position || 0;
  video.addEventListener('loadedmetadata', () => { video.currentTime = clamp(position, 0, info.duration); resizeTimeline(); $('timelineViewport').scrollLeft = Math.max(0, position / info.duration * $('timeline').getBoundingClientRect().width - $('timelineViewport').clientWidth / 2); }, { once: true });
  video.src = info.url; video.load(); setDrawing(!areas.length); render(); remember(); fitStage(); resizeTimeline();
}

async function openVideo() {
  if (busy) return;
  video.pause(); busy = true; $('openButton').disabled = true;
  try {
    await saveProject();
    const opened = await window.studio.open();
    if (!opened) return;
    loadProject(opened);
  } catch (error) { notify(error.message); }
  finally { busy = false; $('openButton').disabled = false; render(); }
}
$('openButton').onclick = openVideo; $('welcomeOpen').onclick = openVideo; window.studio.onOpen(openVideo);
video.addEventListener('loadeddata', () => { ready = true; fitStage(); paint(); });
video.addEventListener('error', async () => {
  if (!info || atHome) return;
  if (proxyAttempted) { notify('This video could not be opened. Try another video file.'); return; }
  proxyAttempted = true; busy = true; $('openButton').disabled = true;
  $('toolHint').textContent = 'Preparing this video for playback. This may take a moment…';
  notify('Preparing a playable preview. Your export will use the original video.');
  try { video.src = await window.studio.preview(); video.load(); }
  catch (error) { notify(error.message); }
  finally { busy = false; $('openButton').disabled = false; setDrawing(drawing); render(); }
});

function paint() {
  if (!info || atHome || video.readyState < 2) return;
  ctx.filter = 'none'; ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  for (const a of areas) {
    if (video.currentTime < a.start || video.currentTime >= a.end) continue;
    const point = positionAt(a, video.currentTime), x = point.x * canvas.width, y = point.y * canvas.height, w = a.w * canvas.width, h = a.h * canvas.height;
    ctx.save(); ctx.beginPath();
    if (a.shape === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    else ctx.rect(x, y, w, h);
    ctx.clip(); ctx.globalAlpha = a.opacity ?? 1;
    // shortcut: browser blur approximates the exported blur; review the saved video for sensitive details.
    if (a.effect === 'cover') { ctx.fillStyle = '#151719'; ctx.fillRect(x, y, w, h); }
    else if (a.effect === 'pixelate') {
      pixelCanvas.width = Math.max(2, Math.round(a.w * info.width / a.strength)); pixelCanvas.height = Math.max(2, Math.round(a.h * info.height / a.strength));
      pixelContext.drawImage(video, point.x * video.videoWidth, point.y * video.videoHeight, a.w * video.videoWidth, a.h * video.videoHeight, 0, 0, pixelCanvas.width, pixelCanvas.height);
      ctx.imageSmoothingEnabled = false; ctx.drawImage(pixelCanvas, x, y, w, h);
    } else { ctx.filter = `blur(${Math.max(1, a.strength * canvas.width / info.width)}px)`; ctx.drawImage(video, 0, 0, canvas.width, canvas.height); }
    ctx.restore();
  }
  $('currentTime').textContent = frameTime(video.currentTime);
  $('playhead').style.left = `${100 * video.currentTime / info.duration}%`;
  for (const box of $('regions').children) { const a = areas.find(a => a.id === Number(box.dataset.id)); if (a) { box.classList.toggle('inactive', video.currentTime < a.start || video.currentTime >= a.end); positionBox(box, { ...a, ...positionAt(a, video.currentTime) }); } }
  if (!video.paused) { const viewport = $('timelineViewport'), x = video.currentTime / info.duration * $('timeline').getBoundingClientRect().width; if (x < viewport.scrollLeft || x > viewport.scrollLeft + viewport.clientWidth) viewport.scrollLeft = Math.max(0, x - viewport.clientWidth / 3); }
}
function playFrames() { paint(); if (!video.paused && !video.ended) requestAnimationFrame(playFrames); }
video.addEventListener('play', () => { $('playButton').textContent = 'Ⅱ'; $('playButton').ariaLabel = 'Pause video'; requestAnimationFrame(playFrames); });
video.addEventListener('pause', () => { $('playButton').textContent = '▶'; $('playButton').ariaLabel = 'Play video'; paint(); });
video.addEventListener('timeupdate', paint); video.addEventListener('seeked', paint);
video.addEventListener('pause', savePositionSoon); video.addEventListener('seeked', savePositionSoon);
function togglePlay() { if (!ready || busy) return; if (video.paused) { setDrawing(false); if (video.ended) video.currentTime = 0; video.play().catch(e => notify(e.message)); } else video.pause(); }
$('playButton').onclick = togglePlay;
$('backButton').onclick = () => stepFrame(-1);
$('forwardButton').onclick = () => stepFrame(1);
$('muteButton').onclick = () => { video.muted = !video.muted; $('muteButton').textContent = video.muted ? 'Sound off' : 'Sound on'; $('muteButton').ariaLabel = video.muted ? 'Unmute video' : 'Mute video'; };
$('drawButton').onclick = () => { if (!busy) { video.pause(); setDrawing(!drawing); } };

function positionBox(box, a) { Object.assign(box.style, { left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${a.w * 100}%`, height: `${a.h * 100}%` }); }
function updateProperties() {
  const a = current(); $('properties').hidden = !a; $('noSelection').hidden = !!a;
  if (!a) return;
  $('selectedName').textContent = a.name.toUpperCase(); $('strength').value = a.strength; $('strengthValue').textContent = a.strength;
  $('strengthLabel').firstChild.nodeValue = a.effect === 'pixelate' ? 'Pixel size ' : 'Blur strength ';
  $('strengthLabel').hidden = a.effect === 'cover'; $('strength').hidden = a.effect === 'cover';
  $('startTime').value = a.start.toFixed(2); $('endTime').value = a.end.toFixed(2);
  $('startTime').max = info.duration; $('endTime').max = info.duration;
  $('startTime').step = 1 / info.fps; $('endTime').step = 1 / info.fps;
  $('effect').value = a.effect || 'blur'; $('shape').value = a.shape || 'rectangle'; $('opacity').value = Math.round((a.opacity ?? 1) * 100); $('opacityValue').textContent = `${$('opacity').value}%`;
  $('opacityWarning').hidden = (a.opacity ?? 1) === 1; $('pointCount').textContent = a.keyframes?.length ? `${a.keyframes.length} points` : 'Fixed'; $('clearPoints').hidden = !a.keyframes?.length;
  $('trackButton').disabled = busy || !ready;
}
function revealSelectedBar() {
  cancelAnimationFrame(revealFrame);
  const id = selected;
  revealFrame = requestAnimationFrame(() => {
    if (atHome || selected !== id) return;
    const bar = $('blurTracks').querySelector(`[data-id="${id}"]`);
    if (!bar) return;
    const scroller = document.querySelector('.timeline-scroll'), row = bar.parentElement.getBoundingClientRect(), bounds = scroller.getBoundingClientRect();
    if (row.top < bounds.top) scroller.scrollTop += row.top - bounds.top - 6;
    else if (row.bottom > bounds.bottom) scroller.scrollTop += row.bottom - bounds.bottom + 6;
    const viewport = $('timelineViewport'), visible = viewport.getBoundingClientRect(), clip = bar.getBoundingClientRect();
    if (clip.width < visible.width - 24) {
      if (clip.left < visible.left + 12) viewport.scrollLeft += clip.left - visible.left - 12;
      else if (clip.right > visible.right - 12) viewport.scrollLeft += clip.right - visible.right + 12;
    } else if (clip.right <= visible.left || clip.left >= visible.right) viewport.scrollLeft += clip.left - visible.left - 12;
  });
}
function render(reveal = false) {
  const previousLane = $('blurTracks').querySelector(`[data-id="${selected}"]`)?.parentElement.dataset.lane;
  $('regions').replaceChildren(); $('areaList').replaceChildren(); $('blurTracks').replaceChildren();
  $('areaCount').textContent = areas.length; $('exportButton').disabled = !areas.length || busy || !ready;
  for (const a of areas) {
    const box = document.createElement('div'); box.className = `region${a.id === selected ? ' selected' : ''}${a.shape === 'ellipse' ? ' ellipse' : ''}`; box.dataset.id = a.id; box.ariaLabel = a.name; positionBox(box, { ...a, ...positionAt(a, video.currentTime) });
    const label = document.createElement('span'); label.className = 'region-label'; label.textContent = a.name; box.append(label);
    if (a.id === selected) for (const corner of ['nw', 'ne', 'sw', 'se']) { const handle = document.createElement('button'); handle.className = 'handle'; handle.dataset.corner = corner; handle.ariaLabel = `Resize ${a.name} ${corner} corner with arrow keys`; handle.addEventListener('keydown', event => resizeWithKeyboard(event, a, corner)); box.append(handle); }
    $('regions').append(box);
    const item = document.createElement('button'); item.className = `area-item${a.id === selected ? ' selected' : ''}`; item.dataset.id = a.id;
    item.ariaPressed = String(a.id === selected);
    const swatch = document.createElement('span'); swatch.className = 'swatch';
    const name = document.createElement('span'); name.textContent = a.name;
    const time = document.createElement('small'); time.textContent = `${format(a.start)} — ${format(a.end)}`;
    item.append(swatch, name, time); item.onclick = () => { selected = a.id; setDrawing(false); render(true); }; $('areaList').append(item);
  }
  const lanes = [];
  for (const a of [...areas].sort((a, b) => a.start - b.start || a.end - b.end || a.id - b.id)) {
    let lane = lanes.find(lane => lane.end <= a.start);
    if (!lane) {
      const row = document.createElement('div'); row.className = 'blur-row'; row.dataset.lane = lanes.length;
      $('blurTracks').append(row); lane = { row, end: a.end }; lanes.push(lane);
    }
    lane.end = a.end;
    const row = lane.row;
    const bar = document.createElement('div'); bar.className = `blur-bar${a.id === selected ? ' selected' : ''}`; bar.dataset.id = a.id;
    bar.style.left = `${a.start / info.duration * 100}%`; bar.style.width = `${(a.end - a.start) / info.duration * 100}%`;
    bar.title = `${a.name} · ${format(a.start)} — ${format(a.end)}`;
    for (const side of ['start', 'end']) { const handle = document.createElement('span'); handle.className = `bar-handle ${side}`; handle.dataset.edge = side; bar.append(handle); }
    const barLabel = document.createElement('span'); barLabel.className = 'bar-label'; barLabel.textContent = a.name; bar.append(barLabel); row.append(bar);
    if (a.id === selected) for (const point of a.keyframes || []) { const marker = document.createElement('button'); marker.className = 'position-marker'; marker.style.left = `${point.time / info.duration * 100}%`; marker.title = `${a.name} position at ${frameTime(point.time)}`; marker.ariaLabel = marker.title; marker.onclick = () => { selected = a.id; video.currentTime = point.time; render(true); }; row.append(marker); }
  }
  updateProperties(); paint();
  if (reveal === true || selected !== revealedArea || previousLane !== $('blurTracks').querySelector(`[data-id="${selected}"]`)?.parentElement.dataset.lane) {
    revealedArea = selected;
    if (selected !== null && drag?.kind !== 'timeline') revealSelectedBar();
  }
}
video.addEventListener('loadeddata', () => render(true));
function point(event) { const rect = stage.getBoundingClientRect(); return { x: clamp((event.clientX - rect.left) / rect.width, 0, 1), y: clamp((event.clientY - rect.top) / rect.height, 0, 1) }; }
$('regions').addEventListener('pointerdown', event => {
  if (!info || !ready || busy || event.button !== 0) return;
  event.preventDefault(); video.pause();
  const p = point(event), targetBox = event.target.closest('.region'), corner = event.target.dataset.corner;
  if (drawing && !corner) {
    if (areas.length >= 50) { notify('You can add up to 50 blur areas.'); return; }
    const id = nextId++;
    const start = Math.min(video.currentTime, Math.max(0, info.duration - .05));
    const a = { id, name: `Blur ${String(id).padStart(2, '0')}`, x: p.x, y: p.y, w: 0.001, h: 0.001, start, end: info.duration, strength: 24 };
    areas.push(a); selected = id; drag = { kind: 'draw', origin: p, a };
  } else if (targetBox) {
    selected = Number(targetBox.dataset.id); const a = current(); drag = { kind: corner || 'move', origin: p, a, before: { ...a, ...positionAt(a, video.currentTime) } };
  } else { selected = null; render(); return; }
  $('regions').setPointerCapture(event.pointerId); render();
});
function moveBox(event) {
  if (!drag || drag.kind === 'timeline' || drag.kind === 'seek') return;
  const p = point(event), { a, before: b, origin: o, kind } = drag;
  if (kind === 'draw') { a.x = Math.min(p.x, o.x); a.y = Math.min(p.y, o.y); a.w = Math.abs(p.x - o.x); a.h = Math.abs(p.y - o.y); }
  else if (kind === 'move') { setPosition(a, video.currentTime, b.x + p.x - o.x, b.y + p.y - o.y); }
  else {
    let left = b.x, right = b.x + b.w, top = b.y, bottom = b.y + b.h;
    if (kind.includes('w')) left = clamp(b.x + p.x - o.x, 0, right - .005);
    if (kind.includes('e')) right = clamp(b.x + b.w + p.x - o.x, left + .005, 1);
    if (kind.includes('n')) top = clamp(b.y + p.y - o.y, 0, bottom - .005);
    if (kind.includes('s')) bottom = clamp(b.y + b.h + p.y - o.y, top + .005, 1);
    Object.assign(a, { w: right - left, h: bottom - top });
    a.x = clamp(a.x, 0, 1 - a.w); a.y = clamp(a.y, 0, 1 - a.h);
    for (const point of a.keyframes || []) { point.x = clamp(point.x, 0, 1 - a.w); point.y = clamp(point.y, 0, 1 - a.h); }
    setPosition(a, video.currentTime, left, top);
  }
  const box = $('regions').querySelector(`[data-id="${a.id}"]`); if (box) positionBox(box, a); paint();
}
function finishDrag() {
  if (!drag) return;
  if (drag.kind === 'draw') { if (drag.a.w * info.width < 3 || drag.a.h * info.height < 3) { areas = areas.filter(a => a !== drag.a); selected = null; } else setDrawing(false); }
  drag = null; remember(); render();
}
window.addEventListener('pointermove', event => {
  if (!drag) return;
  if (drag.kind === 'seek') { seek(event); return; }
  if (drag.kind !== 'timeline') { moveBox(event); return; }
  const viewport = $('timelineViewport'), bounds = viewport.getBoundingClientRect();
  if (event.clientX > bounds.right - 20) viewport.scrollLeft += 12; else if (event.clientX < bounds.left + 20) viewport.scrollLeft -= 12;
  const delta = (event.clientX - drag.origin + viewport.scrollLeft - drag.scroll) / $('timeline').getBoundingClientRect().width * info.duration;
  const { a, before: b, edge } = drag, minLength = Math.min(.05, info.duration);
  if (edge === 'start') a.start = clamp(b.start + delta, 0, b.end - minLength);
  else if (edge === 'end') a.end = clamp(b.end + delta, b.start + minLength, info.duration);
  else {
    a.start = clamp(b.start + delta, 0, info.duration - (b.end - b.start)); a.end = a.start + b.end - b.start;
    if (b.keyframes?.length) {
      const points = new Map();
      for (const point of b.keyframes) { const time = clamp(point.time + a.start - b.start, 0, info.duration); points.set(time, { ...point, time }); }
      a.keyframes = [...points.values()];
    }
  }
  const bar = $('blurTracks').querySelector(`[data-id="${a.id}"]`); if (bar) { bar.style.left = `${a.start / info.duration * 100}%`; bar.style.width = `${(a.end - a.start) / info.duration * 100}%`; }
  updateProperties(); paint();
});
window.addEventListener('pointerup', finishDrag); window.addEventListener('pointercancel', finishDrag);
function seek(event) { if (!info) return; const rect = $('timeline').getBoundingClientRect(); video.currentTime = clamp((event.clientX - rect.left) / rect.width * info.duration, 0, info.duration); paint(); }
$('timeline').addEventListener('pointerdown', event => {
  if (!info || busy || event.button !== 0) return;
  event.preventDefault(); video.pause();
  const bar = event.target.closest('.blur-bar');
  if (event.target.closest('.position-marker')) return;
  if (bar) { selected = Number(bar.dataset.id); const a = current(); drag = { kind: 'timeline', a, before: structuredClone(a), edge: event.target.dataset.edge, origin: event.clientX, scroll: $('timelineViewport').scrollLeft }; setDrawing(false); render(); }
  else { drag = { kind: 'seek' }; seek(event); }
  $('timeline').setPointerCapture(event.pointerId);
});
$('strength').oninput = () => { const a = current(); if (!a || busy) return; a.strength = Number($('strength').value); $('strengthValue').textContent = a.strength; paint(); };
$('strength').onchange = remember;
for (const name of ['effect', 'shape']) $(name).onchange = () => { const a = current(); if (!a || busy) return; a[name] = $(name).value; remember(); render(); };
$('opacity').oninput = () => { const a = current(); if (!a || busy) return; a.opacity = Number($('opacity').value) / 100; $('opacityValue').textContent = `${$('opacity').value}%`; $('opacityWarning').hidden = a.opacity === 1; paint(); };
$('opacity').onchange = remember;
function timingChanged(event) {
  const a = current(); if (!a || busy) return;
  const value = Number(event.target.value), minLength = Math.min(.05, info.duration);
  if (!Number.isFinite(value)) { updateProperties(); return; }
  if (event.target.id === 'startTime') a.start = clamp(value, 0, a.end - minLength);
  else a.end = clamp(value, a.start + minLength, info.duration);
  remember(); render();
}
$('startTime').onchange = timingChanged; $('endTime').onchange = timingChanged;
$('fullLength').onclick = () => { const a = current(); if (a && !busy) { a.start = 0; a.end = info.duration; remember(); render(); } };
function deleteArea() { if (!current() || busy) return; areas = areas.filter(a => a.id !== selected); selected = areas.at(-1)?.id ?? null; remember(); render(); }
$('deleteButton').onclick = deleteArea; $('undoButton').onclick = () => undo(); $('redoButton').onclick = () => undo(true);
document.addEventListener('keydown', event => {
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || $('exportDialog').open || busy || atHome) return;
  if (event.altKey && event.key.startsWith('Arrow') && current()) { event.preventDefault(); const a = current(), p = positionAt(a, video.currentTime), pixels = event.shiftKey ? 10 : 1; setPosition(a, video.currentTime, p.x + (event.key === 'ArrowRight' ? pixels : event.key === 'ArrowLeft' ? -pixels : 0) / info.width, p.y + (event.key === 'ArrowDown' ? pixels : event.key === 'ArrowUp' ? -pixels : 0) / info.height); remember(); render(); return; }
  if (event.key === 'Enter' && drawing && [document.body, $('drawButton'), $('timelineViewport')].includes(document.activeElement)) { event.preventDefault(); addCenteredArea(); return; }
  if (event.code === 'Space') { event.preventDefault(); togglePlay(); }
  else if (event.key.toLowerCase() === 'b' && info) { setDrawing(true); video.pause(); }
  else if (event.key === 'Escape') setDrawing(false);
  else if (event.key === 'Backspace' || event.key === 'Delete') { event.preventDefault(); deleteArea(); }
  else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); undo(event.shiftKey); }
  else if (event.key === 'ArrowLeft') { event.preventDefault(); if (event.shiftKey) video.currentTime = Math.max(0, video.currentTime - 1); else stepFrame(-1); }
  else if (event.key === 'ArrowRight' && info) { event.preventDefault(); if (event.shiftKey) video.currentTime = Math.min(info.duration, video.currentTime + 1); else stepFrame(1); }
});
window.studio.onProgress(({ percent, engine }) => { $('exportProgress').value = percent; $('exportPercent').textContent = `${Math.round(percent * 100)}%${engine ? ` · ${engine}` : ''}`; });
$('exportButton').onclick = async () => {
  if (busy || !areas.length) return;
  video.pause(); busy = true; render(); $('openButton').disabled = true;
  $('exportTitle').textContent = 'Making your video private.'; $('exportMessage').textContent = 'Saving your blur areas into a new video.';
  $('exportProgress').value = 0; $('exportPercent').textContent = '0%'; $('cancelExport').hidden = false; $('cancelExport').disabled = false; $('cancelExport').textContent = 'Cancel export'; $('revealExport').hidden = true; $('closeExport').hidden = true;
  $('exportDialog').showModal();
  try {
    const result = await window.studio.export(areas.map(a => ({ ...a })));
    if (!result || result.cancelled) { $('exportDialog').close(); if (result?.cancelled) notify('Export cancelled. Your original video is safe.'); }
    else { $('exportTitle').textContent = 'Your video. A little more private.'; $('exportMessage').textContent = 'Saved! Play the exported video to check every private detail before sharing.'; $('exportProgress').value = 1; $('exportPercent').textContent = '100% · Original kept safe'; $('cancelExport').hidden = true; $('revealExport').hidden = false; $('closeExport').hidden = false; }
  } catch (error) { $('exportDialog').close(); notify(error.message); }
  finally { busy = false; $('openButton').disabled = false; render(); }
};
$('cancelExport').onclick = () => { $('cancelExport').disabled = true; $('cancelExport').textContent = 'Cancelling…'; window.studio.cancel().catch(e => notify(e.message)); };
$('revealExport').onclick = () => window.studio.reveal(); $('closeExport').onclick = () => $('exportDialog').close();
$('exportDialog').addEventListener('cancel', event => { if (busy) event.preventDefault(); });
function addCenteredArea() {
  if (!ready || busy || areas.length >= 50) return;
  const id = nextId++, start = Math.min(video.currentTime, Math.max(0, info.duration - .05));
  areas.push({ id, name: `Blur ${String(id).padStart(2, '0')}`, x: .35, y: .35, w: .3, h: .3, start, end: info.duration, strength: 24 });
  selected = id; setDrawing(false); remember(); render();
}
function resizeWithKeyboard(event, area, corner) {
  if (busy || !event.key.startsWith('Arrow')) return;
  event.preventDefault(); event.stopPropagation();
  const point = positionAt(area, video.currentTime), amount = event.shiftKey ? 10 : 1;
  const dx = (event.key === 'ArrowRight' ? amount : event.key === 'ArrowLeft' ? -amount : 0) / info.width;
  const dy = (event.key === 'ArrowDown' ? amount : event.key === 'ArrowUp' ? -amount : 0) / info.height;
  const left = corner.includes('w') ? clamp(point.x + dx, 0, point.x + area.w - 3 / info.width) : point.x;
  const right = corner.includes('e') ? clamp(point.x + area.w + dx, point.x + 3 / info.width, 1) : point.x + area.w;
  const top = corner.includes('n') ? clamp(point.y + dy, 0, point.y + area.h - 3 / info.height) : point.y;
  const bottom = corner.includes('s') ? clamp(point.y + area.h + dy, point.y + 3 / info.height, 1) : point.y + area.h;
  area.w = right - left; area.h = bottom - top; area.x = clamp(area.x, 0, 1 - area.w); area.y = clamp(area.y, 0, 1 - area.h);
  for (const key of area.keyframes || []) { key.x = clamp(key.x, 0, 1 - area.w); key.y = clamp(key.y, 0, 1 - area.h); }
  setPosition(area, video.currentTime, left, top); remember(); render();
  $('regions').querySelector(`[data-corner="${corner}"]`)?.focus();
}
$('addPoint').onclick = () => { const a = current(); if (!a || busy) return; const p = positionAt(a, video.currentTime); setPosition(a, video.currentTime, p.x, p.y, true); remember(); render(); notify('Position saved. Seek to another moment and move the box to add its next position.'); };
$('clearPoints').onclick = () => { const a = current(); if (!a || busy) return; const p = positionAt(a, video.currentTime); delete a.keyframes; Object.assign(a, p); remember(); render(); };
function seekTo(time) {
  if (Math.abs(video.currentTime - time) < .0001 && video.readyState >= 2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { video.removeEventListener('seeked', done); reject(new Error('The video took too long to seek.')); }, 8000);
    function done() { clearTimeout(timeout); resolve(); }
    video.addEventListener('seeked', done, { once: true }); video.currentTime = time;
  });
}
$('trackButton').onclick = async () => {
  const a = current(); if (!a || busy || !ready) return;
  if (a.end - a.start > 60) { notify('Choose a section of 60 seconds or less for automatic tracking. Position points work with any length.'); return; }
  video.pause(); const originalTime = video.currentTime; busy = true; trackingCancelled = false; render();
  $('trackingProgress').value = 0; $('cancelTracking').disabled = false; $('cancelTracking').textContent = 'Cancel tracking'; $('trackingDialog').showModal();
  const trackingCanvas = document.createElement('canvas'); trackingCanvas.width = Math.min(320, video.videoWidth); trackingCanvas.height = Math.round(trackingCanvas.width * video.videoHeight / video.videoWidth);
  const trackingContext = trackingCanvas.getContext('2d', { willReadFrequently: true });
  function pixels() { trackingContext.drawImage(video, 0, 0, trackingCanvas.width, trackingCanvas.height); return window.motionTracker.gray(trackingContext.getImageData(0, 0, trackingCanvas.width, trackingCanvas.height).data); }
  try {
    await seekTo(a.start);
    const initial = positionAt(a, a.start), state = window.motionTracker.start(pixels(), trackingCanvas.width, trackingCanvas.height, { ...a, ...initial });
    const points = [{ time: a.start, ...initial }];
    const end = Math.max(a.start, a.end - 1 / info.fps);
    const samples = Math.max(1, Math.ceil((end - a.start) / .2));
    for (let i = 1; i <= samples; i++) {
      if (trackingCancelled) break;
      const time = a.start + (end - a.start) * i / samples;
      await seekTo(time);
      if (trackingCancelled) break;
      const match = window.motionTracker.next(state, pixels());
      if (!match) throw new Error(`Could not reliably follow this area at ${format(time)}. No movement changes were applied. Try position points instead.`);
      if (time > points.at(-1).time) points.push({ time, x: clamp(match.x, 0, 1 - a.w), y: clamp(match.y, 0, 1 - a.h) });
      $('trackingProgress').value = i / samples;
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    if (!trackingCancelled) {
      a.keyframes = window.motionTracker.simplify(points, 1 / Math.max(info.width, info.height));
      notify('Movement added. Play this section to check the track, and adjust any position point before sharing.');
    } else notify('Tracking cancelled. Your area was kept unchanged.');
  } catch (error) { notify(error.message); }
  finally {
    try { await seekTo(originalTime); } catch {}
    busy = false; $('trackingDialog').close(); remember(); render();
  }
};
$('cancelTracking').onclick = () => { trackingCancelled = true; $('cancelTracking').disabled = true; $('cancelTracking').textContent = 'Cancelling…'; };
$('trackingDialog').addEventListener('cancel', event => { event.preventDefault(); $('cancelTracking').click(); });
showHome();
