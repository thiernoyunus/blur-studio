# Third-party software

Blur Studio uses [Electron](https://www.electronjs.org/) under the MIT license. Electron's license and Chromium's notices are included in the app bundle.

The release includes **FFmpeg and FFprobe 9.1**, built with **x264** revision `b35605ace3ddf7c1a5d67a2eb553f034aef41d55` under the GNU General Public License, version 2 or later. The app runs these tools as separate processes. The license is included next to the tools in the app bundle.

Download the corresponding source and build script from the same [release page](https://github.com/thiernoyunus/blur-studio/releases/tag/v1.1.3) as the app. Extract the source archive and run `./build-media-mac.sh ffmpeg-9.1.tar.xz x264-b35605a.tar.gz media` on an Apple silicon Mac with Xcode Command Line Tools and pkg-config.
