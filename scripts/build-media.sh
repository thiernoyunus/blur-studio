#!/bin/bash
set -euo pipefail

if [[ $# != 3 ]]; then
  echo "Usage: $0 <ffmpeg.tar.xz> <x264.tar.gz> <output-directory>" >&2
  exit 2
fi

mkdir -p "$3"
output="$(cd "$3" && pwd)"
stage="$(mktemp -d "${TMPDIR:-/tmp}/blur-media.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/ffmpeg" "$stage/x264"
tar -xJf "$1" -C "$stage/ffmpeg" --strip-components=1
tar -xzf "$2" -C "$stage/x264" --strip-components=1
case "$(uname -s)" in
  Darwin)
    jobs="$(sysctl -n hw.ncpu)"
    export MACOSX_DEPLOYMENT_TARGET=12.0
    platform_flags=(--enable-videotoolbox --enable-audiotoolbox)
    suffix=''
    ;;
  MINGW*|UCRT*|MSYS*)
    jobs="$(nproc)"
    platform_flags=(--extra-ldflags=-static)
    suffix='.exe'
    ;;
  *) echo 'Build on macOS or in the MSYS2 UCRT64 shell.' >&2; exit 1 ;;
esac

cd "$stage/x264"
./configure --prefix="$stage/tools" --enable-static --disable-cli
make -j "$jobs"
make install

cd "$stage/ffmpeg"
PKG_CONFIG_PATH="$stage/tools/lib/pkgconfig" ./configure \
  --disable-autodetect --disable-doc --disable-debug --disable-ffplay \
  --disable-network --enable-gpl --enable-libx264 --enable-zlib \
  --pkg-config-flags=--static "${platform_flags[@]}"
make -j "$jobs" "ffmpeg$suffix" "ffprobe$suffix"
cp "ffmpeg$suffix" "ffprobe$suffix" COPYING.GPLv2 "$output/"
