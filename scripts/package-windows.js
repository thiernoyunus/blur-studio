const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('Build this release with x64 Node.js on Windows.');
}
const mediaDirectory = process.argv[2];
if (!mediaDirectory) throw new Error('Run npm run package:windows -- <media-directory>.');

const source = path.resolve(__dirname, '..');
const { version } = require('../package.json');
const output = path.join(source, 'dist', `Blur-Studio-${version}-Windows-x64.zip`);
const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'blur-studio-build-'));
const bundle = path.join(staging, 'BlurStudio');
const resources = path.join(bundle, 'resources');
const app = path.join(resources, 'app');
const media = path.join(resources, 'media');

try {
  fs.cpSync(path.dirname(require('electron')), bundle, { recursive: true });
  fs.renameSync(path.join(bundle, 'electron.exe'), path.join(bundle, 'BlurStudio.exe'));
  fs.mkdirSync(app, { recursive: true });
  for (const name of ['main.js', 'preload.js', 'export.js', 'projects.js', 'geometry.js', 'tracker.js', 'renderer.js', 'index.html', 'styles.css', 'package.json']) {
    fs.copyFileSync(path.join(source, name), path.join(app, name));
  }
  fs.mkdirSync(media);
  for (const name of ['ffmpeg.exe', 'ffprobe.exe', 'COPYING.GPLv2']) {
    fs.copyFileSync(path.join(mediaDirectory, name), path.join(media, name));
  }
  fs.copyFileSync(path.join(source, 'THIRD-PARTY.md'), path.join(media, 'THIRD-PARTY.md'));

  for (const name of ['ffmpeg.exe', 'ffprobe.exe']) {
    execFileSync(path.join(media, name), ['-version'], { stdio: 'inherit' });
  }
  fs.mkdirSync(path.dirname(output), { recursive: true });
  execFileSync('tar.exe', ['-a', '-cf', output, '-C', staging, 'BlurStudio'], { stdio: 'inherit' });
  console.log(`Created ${output}`);
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}
