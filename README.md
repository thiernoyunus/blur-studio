# Blur Studio

[Download Blur Studio](https://github.com/thiernoyunus/blur-studio/releases/latest) for Apple silicon Macs, Intel Macs, or 64-bit Windows. Extract the ZIP to find the complete editor with its video tools. The Mac builds are not notarized by Apple, and the Windows executable does not carry a publisher signature.

Draw over a private part of a video, choose when the effect appears, and save a new MP4. Everything stays on your device.

Export previously always used the same software encoder. Version 1.1 checks the available video hardware, compares a short sample with the faster software settings, and remembers the quicker option for that video size and frame rate during the session. Mac hardware decoding and encoding, NVIDIA, Intel, and AMD encoding are supported when the installed video tools and drivers allow them. If acceleration fails, export retries with software. Compatible AAC sound is copied directly.

## Your regular workflow

1. **Open video**, then draw a box on the preview.
2. Move the box, or pull a corner to resize it.
3. All areas share one **Blur** track. Bars share a line when their times do not overlap; simultaneous blurs stack on extra lines automatically. After you adjust the timing, the bars settle into the fewest lines needed. Drawing or selecting an area brings its bar into view, including while zoomed in. Drag the edges of its timeline bar to choose its start and end. You can also enter the times in seconds.
4. **Export video** saves a new MP4 with sound. Your original stays safe.

Use **Home** to return to your saved projects. Editing choices, movement points, playback position, and timeline zoom are saved automatically. Closing and reopening the app keeps them. Deleting a project removes its editing choices; it keeps the original video and exported files. Projects refer to the original video, so keep that file in its original location.

## Precise timing and clearer text

Use **− / + / Fit** above the timeline, or hold **Command** on Mac / **Control** on Windows while scrolling over the timeline. The area under the pointer stays in view as you zoom. Scroll sideways to move along an enlarged timeline.

**Left / Right arrow** moves in frame-sized steps using the video's reported frame rate. **Shift + Left / Right** moves one second. Variable-frame-rate videos can have uneven frame spacing.

Text and timeline labels are larger and brighter. Use **View → Zoom In** or **Command + +** to enlarge the whole interface. At larger sizes, the workspace scrolls vertically so the controls stay reachable. Keyboard focus has a clear outline. Press **B**, focus **Draw a blur area**, then press **Enter** to add a centered box without drawing. **Alt + arrow keys** moves the selected box a pixel; hold **Shift** for ten pixels. Focus a corner handle and use arrow keys to resize it.

## Optional styles and movement

Select an area and expand **Style** for Blur, Pixelate, or Solid cover, with Rectangle or Ellipse masks. Opacity starts at 100%; lower values can reveal private details.

Expand **Movement** when the area needs to move:

- **Position point** saves its location at the current time. Seek elsewhere and move the box to add another point. The app moves smoothly between them. The diamonds on the timeline jump to those positions. These points are also called *keyframes*.
- **Follow automatically** follows visible image detail on a section up to 60 seconds long. It supports movement across the picture. It does not reliably handle rotation, large size changes, disappearance, or similar-looking objects. If it loses confidence, it keeps your previous editing choices unchanged.
- **Clear movement** keeps the box fixed at its current location.

Resizing changes the mask size throughout that area's duration. Always play through automatic tracking and check the exported video before sharing private information. Tracking was checked with controlled moving subjects; it is not a guarantee that every face or object will remain hidden.

## Development

`npm install`, then `npm start`. Run `npm test` to check saved projects, motion, exported pixels, drawing, zoom, larger text, and the full Electron workflow. Tests use a separate project library.

The **Build desktop release** workflow builds the packaged app, tests it on each supported platform, and prepares a draft GitHub release. For a local package, build the video tools with `scripts/build-media.sh`. Then run `npm run package -- <media-directory>` on Mac or `npm run package:windows -- <media-directory>` on Windows. The ZIP lands in `dist/`. See [third-party notices](THIRD-PARTY.md) for details.

Mediabunny was evaluated in a separate local trial and is not added to the app. See [export research and measurements](EXPORT-RESEARCH.md).
