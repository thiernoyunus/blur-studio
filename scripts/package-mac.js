const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

if (process.platform !== 'darwin' || !['arm64', 'x64'].includes(process.arch)) {
  throw new Error('Build the macOS release on an Apple silicon or Intel Mac.');
}
const mediaDirectory = process.argv[2];
if (!mediaDirectory) {
  throw new Error('Build the video tools first, then run npm run package -- <media-directory>.');
}

const source = path.resolve(__dirname, '..');
const { version } = require('../package.json');
const output = path.join(source, 'dist', `Blur-Studio-${version}-macOS-${process.arch}.zip`);
const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'blur-studio-build-'));
const bundle = path.join(staging, 'Blur Studio.app');
const resources = path.join(bundle, 'Contents', 'Resources');
const app = path.join(resources, 'app');
const media = path.join(resources, 'media');
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });

try {
  const runtime = path.resolve(require('electron'), '../../..');
  run('cp', ['-cR', runtime, bundle]);
  const executables = path.join(bundle, 'Contents', 'MacOS');
  fs.renameSync(path.join(executables, 'Electron'), path.join(executables, 'Blur Studio'));
  for (const name of ['LICENSE', 'LICENSES.chromium.html']) {
    fs.copyFileSync(path.join(path.dirname(runtime), name), path.join(resources, name));
  }
  fs.mkdirSync(app, { recursive: true });
  for (const name of ['main.js', 'preload.js', 'export.js', 'projects.js', 'geometry.js', 'tracker.js', 'renderer.js', 'index.html', 'styles.css', 'package.json']) {
    fs.copyFileSync(path.join(source, name), path.join(app, name));
  }
  fs.mkdirSync(media);
  for (const name of ['ffmpeg', 'ffprobe', 'COPYING.GPLv2']) {
    fs.copyFileSync(path.join(mediaDirectory, name), path.join(media, name));
  }
  fs.copyFileSync(path.join(source, 'THIRD-PARTY.md'), path.join(media, 'THIRD-PARTY.md'));

  const plist = path.join(bundle, 'Contents', 'Info.plist');
  for (const [key, value] of Object.entries({
    CFBundleName: 'Blur Studio',
    CFBundleDisplayName: 'Blur Studio',
    CFBundleExecutable: 'Blur Studio',
    CFBundleIdentifier: 'com.local.blur-studio',
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    LSApplicationCategoryType: 'public.app-category.video'
  })) {
    execFileSync('plutil', ['-replace', key, '-string', value, plist]);
  }

  run('xattr', ['-cr', bundle]);
  for (const name of ['ffmpeg', 'ffprobe']) {
    const binary = path.join(media, name);
    run('codesign', ['--force', '--sign', '-', binary]);
    run(binary, ['-version']);
  }
  run('codesign', ['--force', '--deep', '--sign', '-', bundle]);
  run('codesign', ['--verify', '--deep', '--strict', bundle]);

  fs.mkdirSync(path.dirname(output), { recursive: true });
  const temporary = `${output}.partial`;
  try {
    run('ditto', ['-c', '-k', '--keepParent', bundle, temporary]);
    run('unzip', ['-tq', temporary]);
    fs.renameSync(temporary, output);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  console.log(`Created ${output}`);
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}
