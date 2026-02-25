import { FFmpeg } from 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js';
import { fetchFile, toBlobURL } from 'https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js';

const ffmpeg = new FFmpeg();
let ffmpegLoaded = false;

export async function loadFFmpegIfNeeded(onLog, onProgress) {
  if (ffmpegLoaded) return;

  const baseURL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm';

  ffmpeg.on('log', ({ message }) => {
    if (message && /time=|frame=|speed=/.test(message)) {
      onLog(message);
    }
  });

  ffmpeg.on('progress', ({ progress }) => {
    onProgress(Math.max(0, Math.min(100, Math.round(progress * 100))));
  });

  // Workaround for Safari/Firefox cross-origin worker SecurityError
  const workerCode = `import "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/worker.js";`;
  const workerBlob = new Blob([workerCode], { type: 'text/javascript' });
  const workerURL = URL.createObjectURL(workerBlob);

  await ffmpeg.load({
    classWorkerURL: workerURL,
    coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
    wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
  });

  ffmpegLoaded = true;
}

export async function exportVideo(sourceFile, edits, onLog, onProgress) {
  await loadFFmpegIfNeeded(onLog, onProgress);

  onLog('Preparing input...');
  await ffmpeg.writeFile('input.mp4', await fetchFile(sourceFile));

  const args = ['-ss', String(edits.start), '-to', String(edits.end), '-i', 'input.mp4'];

  const cropChanged =
    edits.crop.x !== 0 ||
    edits.crop.y !== 0 ||
    edits.crop.w !== edits.crop.srcW ||
    edits.crop.h !== edits.crop.srcH;

  if (cropChanged) {
    args.push('-vf', `crop=${edits.crop.w}:${edits.crop.h}:${edits.crop.x}:${edits.crop.y}`);
  }

  if (edits.mute) {
    args.push('-an');
  } else if (Math.abs(edits.volume - 1) > 0.001) {
    args.push('-af', `volume=${edits.volume.toFixed(2)}`);
  }

  args.push('-c:v', 'libx264', '-preset', edits.quality.vPreset, '-crf', edits.quality.crf);

  if (!edits.mute) {
    args.push('-c:a', 'aac', '-b:a', edits.quality.aBitrate);
  }

  args.push('-movflags', '+faststart', 'output.mp4');

  onLog('Exporting MP4...');
  await ffmpeg.exec(args);

  const outputData = await ffmpeg.readFile('output.mp4');
  const blob = new Blob([outputData.buffer], { type: 'video/mp4' });

  await ffmpeg.deleteFile('input.mp4');
  await ffmpeg.deleteFile('output.mp4');

  return blob;
}
