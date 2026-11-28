const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { rmSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const executableSuffix = process.platform === 'win32' ? '.exe' : '';
const ffmpeg = app.isPackaged ? path.join(process.resourcesPath, 'media', `ffmpeg${executableSuffix}`) : require('ffmpeg-static');
const ffprobe = app.isPackaged ? path.join(process.resourcesPath, 'media', `ffprobe${executableSuffix}`) : require('ffprobe-static').path;
const { encode, validateRegions, selectEncoder, selectFastEncoder } = require('./export');
const { createProjectStore } = require('./projects');
const exec = promisify(execFile);
let window, current, job, previewJob, temporaryExport, cancelled = false, savedPath, tempDirectory;
let projects, allowClose = false, encoderReady;
const encoderProfiles = new Map();
function encoderKey(info) { return `${info.width}x${info.height}:${Math.round(info.fps)}:${info.codec}`; }
const encoderNames = { h264_videotoolbox: 'Mac hardware acceleration', h264_videotoolbox_decode: 'Mac hardware decoding and encoding', h264_nvenc: 'NVIDIA hardware acceleration', h264_qsv: 'Intel hardware acceleration', h264_amf: 'AMD hardware acceleration', libx264: 'Software export' };

function status(value) { if (!window.isDestroyed()) window.webContents.send('export-progress', value); }

async function openVideo(filePath, saved) {
  const file = await fs.stat(filePath).catch(() => { throw new Error('The original video is missing or moved. Open its new location to start a new project. Your saved project has been kept.'); });
  if (saved && (saved.fileSize !== file.size || saved.modified !== file.mtimeMs)) throw new Error('The original video has changed since this project was saved. Open it as a new video so the blur positions can be checked.');
  const { stdout } = await exec(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', filePath], { maxBuffer: 8 * 1024 * 1024 });
  const metadata = JSON.parse(stdout);
  const stream = metadata.streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!stream) throw new Error('This file does not contain a video.');
  const duration = Number(stream.duration || metadata.format.duration);
  const rotation = Number(stream.side_data_list?.find(s => s.rotation !== undefined)?.rotation || stream.tags?.rotate || 0);
  const rotated = Math.abs(rotation % 180) === 90;
  const width = rotated ? stream.height : stream.width, height = rotated ? stream.width : stream.height;
  if (!Number.isFinite(duration) || duration <= 0 || !width || !height) throw new Error('Could not read the video length or size.');
  const [numerator, denominator] = (stream.avg_frame_rate || '30/1').split('/').map(Number);
  const fps = Number.isFinite(numerator / denominator) && numerator / denominator > 0 ? Math.min(240, numerator / denominator) : 30;
  const details = { path: filePath, name: path.basename(filePath), duration, width, height, fps, audioCodec: metadata.streams.find(s => s.codec_type === 'audio')?.codec_name, codec: stream.codec_name, fileSize: file.size, modified: file.mtimeMs };
  current = saved ? { ...saved, ...details } : projects.create(details);
  const key = encoderKey(current);
  if (!encoderProfiles.has(key)) encoderProfiles.set(key, encoderReady.then(hardware => selectFastEncoder(ffmpeg, filePath, details, hardware)).catch(() => 'libx264'));
  return { ...current, path: undefined, url: pathToFileURL(filePath).href };
}

app.whenReady().then(async () => {
  tempDirectory = await fs.mkdtemp(path.join(app.getPath('temp'), 'blur-studio-'));
  try { projects = createProjectStore(app.getPath('userData')); }
  catch (error) { dialog.showErrorBox('Saved projects need attention', error.message); app.quit(); return; }
  encoderReady = selectEncoder(ffmpeg).catch(() => 'libx264');
  window = new BrowserWindow({ width: 1400, height: 940, minWidth: 1000, minHeight: 720, backgroundColor: '#17191b', title: 'Blur Studio', titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 20, y: 22 }, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { label: 'File', submenu: [{ label: 'Open video…', accelerator: 'CmdOrCtrl+O', click: () => window.webContents.send('open-video') }, { role: 'close' }] }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
  await window.loadFile('index.html');
  window.on('close', event => {
    if (allowClose) return;
    if (job) {
      const choice = dialog.showMessageBoxSync(window, { type: 'question', buttons: ['Keep exporting', 'Cancel export and close'], defaultId: 0, cancelId: 0, message: 'A video is still exporting.' });
      if (choice === 0) { event.preventDefault(); return; }
      cancelled = true;
      job.kill('SIGTERM');
    }
    event.preventDefault();
    window.webContents.send('save-before-close');
  });
});

ipcMain.handle('open-video', async () => {
  if (job) throw new Error('Wait for the current export to finish.');
  const result = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Videos', extensions: ['mp4', 'mov', 'm4v', 'mkv', 'webm', 'avi', 'mts', 'm2ts'] }, { name: 'All files', extensions: ['*'] }] });
  if (result.canceled) return null;
  return openVideo(result.filePaths[0]);
});
ipcMain.handle('list-projects', () => projects.list());
ipcMain.handle('open-project', async (_, id) => {
  if (job || previewJob) throw new Error('Wait for the current video operation to finish.');
  const saved = projects.get(id);
  return openVideo(saved.path, saved);
});
ipcMain.handle('save-project', (_, id, state) => projects.save(id, state));
ipcMain.handle('delete-project', (_, id) => projects.remove(id));
ipcMain.on('finish-close', () => { allowClose = true; window.close(); });

ipcMain.handle('preview-video', async () => {
  if (!current || job) throw new Error('Open a video first.');
  const input = current.path;
  const output = path.join(tempDirectory, `preview-${Date.now()}.mp4`);
  await new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, ['-hide_banner', '-nostdin', '-y', '-i', input, '-map', '0:v:0', '-map', '0:a:0?', '-vf', 'scale=1280:1280:force_original_aspect_ratio=decrease:force_divisible_by=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-c:a', 'aac', '-movflags', '+faststart', output]);
    previewJob = child;
    let errors = '';
    child.stderr.on('data', d => { errors = (errors + d).slice(-2000); });
    child.on('error', reject);
    child.on('close', code => { previewJob = null; code === 0 ? resolve() : reject(new Error(errors || 'Could not prepare this video for playback.')); });
  });
  return pathToFileURL(output).href;
});

ipcMain.handle('export-video', async (_, regions) => {
  if (!current || job) throw new Error('Open a video and wait for any current export.');
  const input = { ...current };
  const checked = validateRegions(regions, input.duration);
  const result = await dialog.showSaveDialog(window, { defaultPath: path.join(path.dirname(input.path), `${path.parse(input.name).name}-blurred.mp4`), filters: [{ name: 'MP4 video', extensions: ['mp4'] }] });
  if (result.canceled) return null;
  let destination = result.filePath;
  if (path.extname(destination).toLowerCase() !== '.mp4') destination += '.mp4';
  const realInput = await fs.realpath(input.path);
  const realDestination = await fs.realpath(destination).catch(() => destination);
  if (realDestination === realInput) throw new Error('Choose a different name to keep your original video safe.');
  const temporary = path.join(path.dirname(destination), `.blur-studio-${Date.now()}.mp4`);
  temporaryExport = temporary;
  cancelled = false;
  try {
    status({ percent: 0, engine: 'Checking the fastest available export' });
    const preferred = await encoderProfiles.get(encoderKey(input)) || 'libx264';
    const candidates = preferred === 'h264_videotoolbox_decode' ? [preferred, 'h264_videotoolbox', 'libx264'] : preferred === 'libx264' ? ['libx264'] : [preferred, 'libx264'];
    for (const encoder of candidates) {
      if (cancelled) return { cancelled: true };
      status({ percent: 0, engine: encoderNames[encoder] });
      try {
        const task = encode(ffmpeg, input.path, temporary, checked, input, percent => status({ percent, engine: encoderNames[encoder] }), encoder);
        job = task.process;
        await task.done;
        break;
      } catch (error) {
        if (cancelled || encoder === 'libx264') throw error;
        status({ percent: 0, engine: 'Hardware unavailable · retrying with software' });
      }
    }
    if (cancelled) return { cancelled: true };
    await fs.rename(temporary, destination);
    savedPath = destination;
    status({ percent: 1 });
    return { path: destination };
  } catch (error) {
    if (cancelled) return { cancelled: true };
    throw new Error(`Export could not finish. ${error.message.slice(-1800)}`);
  } finally {
    job = null;
    await fs.rm(temporary, { force: true }).catch(() => {});
    temporaryExport = null;
  }
});
ipcMain.handle('cancel-export', () => { cancelled = true; if (job) job.kill('SIGTERM'); });
ipcMain.handle('reveal-export', () => { if (savedPath) shell.showItemInFolder(savedPath); });
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  if (job) job.kill('SIGTERM');
  if (previewJob) previewJob.kill('SIGTERM');
  for (const target of [temporaryExport, tempDirectory]) if (target) { try { rmSync(target, { recursive: true, force: true }); } catch {} }
});
