# HTML Video Editor (MP4)

A browser-based video editor with:

- Local MP4 file loading (file picker)
- Trim (start/end seconds)
- Crop (x, y, width, height)
- Audio edit (mute / volume)
- Export back to MP4 and download locally

## Tech choice: JavaScript vs WebAssembly

**Recommended:** JavaScript UI + WebAssembly processing.

- JavaScript alone is great for UI and playback.
- For reliable MP4 editing/export (trim/crop/re-encode), **WebAssembly is better**.
- This project uses `ffmpeg.wasm` (FFmpeg compiled to WebAssembly), which runs fully in the browser.

## Run

Use a local web server (not `file://`), for example:

- VS Code Live Server extension, or
- any static server (Python/Node)

Then open `index.html` in the browser.

## Notes

- First export can be slow because FFmpeg core is downloaded and initialized.
- Large videos need more memory and CPU in the browser.
