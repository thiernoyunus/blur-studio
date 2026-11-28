# Export speed, Mediabunny, and the compact editor

The original exporter always rebuilt video with the same software settings. Version 1.1 compares a short sample on the current machine and chooses between the faster software settings and working hardware acceleration. It also avoids unnecessary audio conversion, skips inactive blur processing, and limits excess filter threading. The editing screen gains no export settings to manage.

## Measurements on this Mac

Apple M1 Pro, 8 cores, 16 GB RAM; Electron 45.3.2; bundled FFmpeg 6.0. Times are seconds of processing. These are local samples, not promises for every video. Other running apps and video detail affect timings.

| Sample | Original exporter | Updated software | Mac hardware encoding |
| --- | ---: | ---: | ---: |
| 10 seconds, 1080p / 30 fps / H.264, two blur areas | 4.76 | 2.71 | 2.76 |
| 8 seconds, 4K / 30 fps / H.264, two blur areas | 10.55 | 5.09 | 7.34 |

For a two-second sample from the existing **4K / 24 fps / HEVC** project, using two representative blur areas, the updated software path took **2.36 seconds**, Mac hardware encoding took **1.40 seconds**, and hardware decoding plus encoding took **1.29 seconds**. That is why the app checks the video's format and tests a sample instead of always assuming that hardware is faster. The entire seven-minute video was not benchmarked end to end.

A separate filter comparison found two filter threads quicker than the default on this machine. Compatible AAC audio is copied directly; other audio is converted to AAC. Software encoding uses the same quality target with a quicker preset. Hardware output can be larger. The hardware selection is checked with a real encoding attempt, not just an advertised encoder name.

Mac acceleration uses Apple's video-processing system (VideoToolbox). FFmpeg exposes this hardware path directly. Windows tries NVIDIA's dedicated encoder (NVENC), Intel's video encoder (Quick Sync), and AMD's encoder (AMF) when the bundled build and installed driver support them. Hardware failures fall back to software. Windows hardware was not available for a live test. Sources: [Apple VideoToolbox](https://developer.apple.com/documentation/videotoolbox), [FFmpeg VideoToolbox encoder options](https://www.ffmpeg.org/doxygen/8.1/videotoolboxenc_8c_source.html), [NVIDIA's FFmpeg guide](https://docs.nvidia.com/video-technologies/video-codec-sdk/13.0/ffmpeg-with-nvidia-gpu/index.html).

## Mediabunny trial

Mediabunny **1.66.0** was installed only in a separate research folder. A real Electron conversion read the same eight-second 4K fixture, applied two timed Canvas blurs, kept the original audio, and wrote a playable MP4 containing all 240 video frames. It took **10.53 seconds**. The trial requested hardware acceleration, but the runtime emitted an OpenH264 software-encoder warning. This result describes that implementation in this Electron runtime; it does not prove that Mediabunny is always slower.

Mediabunny's processing callback supports Canvas-based effects and hardware preference settings. Its server extension uses NodeAV and FFmpeg and advertises automatic hardware acceleration and shared video buffers. That server route was researched but not benchmarked. A completely different GPU rendering and buffer-sharing pipeline would require more implementation and platform checks. The measured native improvements can ship without adding a new media dependency or changing the user's workflow. Sources: [Mediabunny conversion and processing](https://mediabunny.dev/guide/converting-media-files), [hardware preference and processing options](https://mediabunny.dev/api/ConversionVideoOptions), [Mediabunny server extension](https://mediabunny.dev/guide/extensions/server).

## Small, readable controls

The main actions remain **Open → Draw → Set timing → Export**. Home keeps projects. The timeline adds one compact **− / percentage / + / Fit** group; Command/Control + scroll zooms at the pointer. Optional **Style** and **Movement** controls stay collapsed under the selected area. There are no new accounts, subscriptions, model downloads, or unrelated editing panels.

Editor labels now have a 12-pixel minimum, larger primary controls, stronger contrast, and clear keyboard focus. Critical active editor text was checked against a 4.5:1 contrast target; the interface was also exercised at 200% zoom. This is a focused readability check rather than a claim of a full accessibility audit. Sources: [W3C text contrast guidance](https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html), [W3C text resizing guidance](https://www.w3.org/WAI/WCAG21/Understanding/resize-text).

## Verification and limits

Automated checks cover saved projects across restart, safe deletion, original-file protection, independent timed blur areas, moving ellipse masks, pixelation, opacity, audio preservation, and exported pixels inside and outside each mask. The packaged Electron app passed drawing, resizing, timeline dragging, zoom buttons and Command-scroll, movement points, automatic tracking, and enlarged-text checks. The installed app also reopened the recovered four-area project successfully, then returned to Home with the project saved.

Automatic tracking follows image detail across the picture for sections up to 60 seconds. It was tested on controlled translated subjects and stops without applying a partial result when confidence falls. It does not reliably handle rotation, major size changes, disappearance, or look-alike objects. Review the track and exported video before sharing sensitive material. Mask resizing applies throughout an area's duration.

The original app's unsaved editing window became unresponsive during the preservation work. Its most recent export description was recovered, including all four mask rectangles and full timing values. Those were saved in the new library and checked to reproduce the same integer pixel bounds. The original video's contents were not changed. Earlier undo steps were not recovered; review the restored project before sharing an export.
