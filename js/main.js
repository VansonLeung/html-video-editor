import { $, formatTime } from './utils.js';
import { initCrop } from './crop.js';
import { initTimeline } from './timeline.js';
import { exportVideo } from './engine.js';
import { HybridFrameExtractor, downloadFramesAsZip, reencodeFrameBlob } from './frame-extractor.js';

const QUALITY_PRESETS = {
  fast: { vPreset: 'ultrafast', crf: '30', aBitrate: '128k' },
  balanced: { vPreset: 'veryfast', crf: '23', aBitrate: '192k' },
  high: { vPreset: 'slow', crf: '18', aBitrate: '256k' },
};

const videoFileInput = $('videoFile');
const preview = $('preview');
const videoMeta = $('videoMeta');
const exportBtn = $('exportBtn');
const playPauseBtn = $('playPauseBtn');
const timeDisplay = $('timeDisplay');
const videoUrlInput = $('videoUrlInput');
const importUrlBtn = $('importUrlBtn');

const muteAudio = $('muteAudio');
const audioVolume = $('audioVolume');
const audioVolumeLabel = $('audioVolumeLabel');
const qualityProfile = $('qualityProfile');

const exportPanel = $('exportPanel');
const progressBar = $('progress');
const statusEl = $('status');
const downloadLink = $('downloadLink');
const frameMethod = $('frameMethod');
const frameFormat = $('frameFormat');
const frameCount = $('frameCount');
const frameMax = $('frameMax');
const frameQuality = $('frameQuality');
const frameQualityLabel = $('frameQualityLabel');
const extractFramesBtn = $('extractFramesBtn');
const downloadFramesZipBtn = $('downloadFramesZipBtn');
const frameStatus = $('frameStatus');
const frameGallery = $('frameGallery');

let sourceFile = null;
let sourceObjectURL = null;
let outputObjectURL = null;
let extractedFrames = [];

const cropManager = initCrop(preview);
const timelineManager = initTimeline(preview);
const frameExtractor = new HybridFrameExtractor();

function updateFrameQualityLabel() {
  frameQualityLabel.textContent = String(Math.max(10, Math.min(100, Number(frameQuality.value) || 85)));
}

function updateVolumeLabel() {
  audioVolumeLabel.textContent = `${Number(audioVolume.value).toFixed(2)}x`;
  preview.volume = Number(audioVolume.value);
  preview.muted = muteAudio.checked;
}

audioVolume.addEventListener('input', updateVolumeLabel);
muteAudio.addEventListener('change', updateVolumeLabel);
frameQuality.addEventListener('input', updateFrameQualityLabel);
updateFrameQualityLabel();
frameFormat.addEventListener('change', () => {
  const isJpeg = frameFormat.value === 'image/jpeg';
  frameQuality.disabled = !isJpeg;
  frameQualityLabel.textContent = isJpeg ? frameQualityLabel.textContent : 'lossless';
  if (isJpeg) updateFrameQualityLabel();
});
frameFormat.dispatchEvent(new Event('change'));

function loadSourceFile(file) {
  revokeFrameObjectUrls(extractedFrames);
  sourceFile = file;
  if (sourceObjectURL) URL.revokeObjectURL(sourceObjectURL);
  sourceObjectURL = URL.createObjectURL(file);
  preview.src = sourceObjectURL;
  preview.load();
  exportBtn.disabled = false;

  exportPanel.hidden = true;
  downloadLink.hidden = true;
  extractedFrames = [];
  frameGallery.innerHTML = '';
  frameStatus.textContent = 'Select start/end in timeline, then generate frames.';
  downloadFramesZipBtn.disabled = true;
}

function revokeFrameObjectUrls(frames) {
  for (const frame of frames) {
    if (frame?.objectUrl) {
      URL.revokeObjectURL(frame.objectUrl);
      frame.objectUrl = null;
    }
  }
}

function renderFrameGallery(frames) {
  frameGallery.innerHTML = '';

  for (const frame of frames) {
    const item = document.createElement('div');
    item.className = 'frame-item';

    const image = document.createElement('img');
    image.src = frame.objectUrl || frame.image;
    image.alt = `Frame at ${frame.timestamp.toFixed(3)}s`;

    const meta = document.createElement('div');
    meta.className = 'frame-meta';

    const text = document.createElement('p');
    text.className = 'meta';
    text.textContent = `${frame.filename} • ${frame.timestamp.toFixed(3)}s`;

    const qualityRow = document.createElement('div');
    qualityRow.className = 'frame-quality-row';

    const qualityTitle = document.createElement('span');
    qualityTitle.textContent = 'Q';

    const qualitySlider = document.createElement('input');
    qualitySlider.type = 'range';
    qualitySlider.min = '10';
    qualitySlider.max = '100';
    qualitySlider.step = '1';
    qualitySlider.value = String(Math.round((frame.quality || 0.85) * 100));

    const qualityValue = document.createElement('span');
    qualityValue.textContent = `${qualitySlider.value}%`;

    if (frame.imageType === 'image/png') {
      qualitySlider.disabled = true;
      qualityValue.textContent = 'lossless';
    } else {
      qualitySlider.addEventListener('change', async () => {
        try {
          qualitySlider.disabled = true;
          const q = Math.max(0.1, Math.min(1, Number(qualitySlider.value) / 100));
          qualityValue.textContent = `${Math.round(q * 100)}%`;

          const nextBlob = await reencodeFrameBlob(frame.rawBlob, 'image/jpeg', q);
          if (frame.objectUrl) URL.revokeObjectURL(frame.objectUrl);

          frame.blob = nextBlob;
          frame.quality = q;
          frame.imageType = 'image/jpeg';
          frame.filename = frame.filename.replace(/\.[^.]+$/i, '.jpg');
          frame.objectUrl = URL.createObjectURL(nextBlob);

          image.src = frame.objectUrl;
          link.href = frame.objectUrl;
          link.download = frame.filename;
          text.textContent = `${frame.filename} • ${frame.timestamp.toFixed(3)}s`;
        } catch (error) {
          console.error(error);
          alert(`Failed to re-encode frame: ${error.message || error}`);
        } finally {
          qualitySlider.disabled = false;
        }
      });
    }

    qualityRow.appendChild(qualityTitle);
    qualityRow.appendChild(qualitySlider);
    qualityRow.appendChild(qualityValue);

    const link = document.createElement('a');
    link.className = 'btn frame-download';
    link.href = frame.objectUrl || frame.image;
    link.download = frame.filename;
    link.textContent = 'Download';

    meta.appendChild(text);
    meta.appendChild(qualityRow);
    meta.appendChild(link);
    item.appendChild(image);
    item.appendChild(meta);
    frameGallery.appendChild(item);
  }
}

videoFileInput.addEventListener('change', () => {
  const file = videoFileInput.files?.[0];
  if (!file) return;

  if (file.type !== 'video/mp4') {
    alert('Please select an MP4 file.');
    return;
  }

  loadSourceFile(file);
});

importUrlBtn.addEventListener('click', async () => {
  const rawUrl = (videoUrlInput.value || '').trim();
  if (!rawUrl) {
    alert('Enter a direct MP4 URL first.');
    return;
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    alert('Invalid URL.');
    return;
  }

  const host = parsed.hostname.toLowerCase();
  if (host.includes('youtube.com') || host.includes('youtu.be')) {
    alert('YouTube download is not supported here. Please use a local file or a direct MP4 URL you are authorized to use.');
    return;
  }

  importUrlBtn.disabled = true;
  importUrlBtn.textContent = 'Importing...';
  try {
    const response = await fetch(parsed.toString(), { mode: 'cors' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const contentType = response.headers.get('content-type') || '';
    if (!/video\/mp4|application\/octet-stream/i.test(contentType)) {
      throw new Error(`Unsupported content type: ${contentType || 'unknown'}`);
    }

    const blob = await response.blob();
    const file = new File([blob], 'imported.mp4', { type: 'video/mp4' });
    loadSourceFile(file);
  } catch (error) {
    console.error(error);
    alert(`Failed to import URL: ${error.message || error}`);
  } finally {
    importUrlBtn.disabled = false;
    importUrlBtn.textContent = 'Import URL';
  }
});

preview.addEventListener('loadedmetadata', () => {
  const duration = Number.isFinite(preview.duration) ? preview.duration : 0;
  const width = preview.videoWidth || 0;
  const height = preview.videoHeight || 0;

  timelineManager.resetTrim(duration);
  cropManager.resetCrop();

  videoMeta.textContent = `Res: ${width}x${height} | Dur: ${duration.toFixed(2)}s`;
  updateTimeDisplay();
});

preview.addEventListener('timeupdate', updateTimeDisplay);

function updateTimeDisplay() {
  timeDisplay.textContent = `${formatTime(preview.currentTime)} / ${formatTime(preview.duration)}`;
}

playPauseBtn.addEventListener('click', () => {
  if (preview.paused) {
    preview.play();
    playPauseBtn.textContent = '⏸';
  } else {
    preview.pause();
    playPauseBtn.textContent = '▶';
  }
});

preview.addEventListener('play', () => playPauseBtn.textContent = '⏸');
preview.addEventListener('pause', () => playPauseBtn.textContent = '▶');

exportBtn.addEventListener('click', async () => {
  if (!sourceFile) return;

  exportBtn.disabled = true;
  exportPanel.hidden = false;
  progressBar.value = 0;
  downloadLink.hidden = true;
  statusEl.textContent = 'Starting...';

  const trim = timelineManager.getTrim();
  const crop = cropManager.getCrop();
  const selectedProfile = QUALITY_PRESETS[qualityProfile.value] || QUALITY_PRESETS.balanced;

  const edits = {
    start: trim.start,
    end: trim.end,
    crop,
    mute: muteAudio.checked,
    volume: Number(audioVolume.value),
    quality: selectedProfile,
  };

  try {
    const blob = await exportVideo(
      sourceFile, 
      edits, 
      (msg) => { statusEl.textContent = msg; },
      (prog) => { progressBar.value = prog; }
    );

    if (outputObjectURL) URL.revokeObjectURL(outputObjectURL);
    outputObjectURL = URL.createObjectURL(blob);

    downloadLink.href = outputObjectURL;
    downloadLink.hidden = false;
    statusEl.textContent = 'Done! Click to download.';
    progressBar.value = 100;
  } catch (error) {
    console.error(error);
    statusEl.textContent = `Error: ${error.message || error}`;
    alert(`Export failed: ${error.message || error}`);
  } finally {
    exportBtn.disabled = false;
  }
});

extractFramesBtn.addEventListener('click', async () => {
  if (!sourceObjectURL) {
    alert('Load a video first.');
    return;
  }

  const trim = timelineManager.getTrim();
  const method = frameMethod.value;
  const imageType = frameFormat.value;
  const numFrames = Math.max(1, Math.min(120, Number(frameCount.value) || 12));
  const maxFrames = Math.max(numFrames, Math.min(200, Number(frameMax.value) || 30));
  const quality = imageType === 'image/jpeg'
    ? Math.max(0.1, Math.min(1, Number(frameQuality.value) / 100 || 0.85))
    : 1;
  const crop = cropManager.getCrop();

  extractFramesBtn.disabled = true;
  downloadFramesZipBtn.disabled = true;
  frameStatus.textContent = 'Preparing extraction...';

  try {
    revokeFrameObjectUrls(extractedFrames);
    extractedFrames = await frameExtractor.extractFrames({
      videoUrl: sourceObjectURL,
      startTime: trim.start,
      endTime: trim.end,
      numFrames,
      maxFrames,
      method,
      imageType,
      quality,
      crop,
      onProgress: (msg) => {
        frameStatus.textContent = msg;
      },
    });

    for (const frame of extractedFrames) {
      frame.objectUrl = URL.createObjectURL(frame.blob);
    }

    renderFrameGallery(extractedFrames);
    frameStatus.textContent = `Done. ${extractedFrames.length} frame(s) generated.`;
    downloadFramesZipBtn.disabled = extractedFrames.length === 0;
  } catch (error) {
    console.error(error);
    frameStatus.textContent = `Frame extraction failed: ${error.message || error}`;
    alert(`Frame extraction failed: ${error.message || error}`);
  } finally {
    extractFramesBtn.disabled = false;
  }
});

downloadFramesZipBtn.addEventListener('click', async () => {
  if (!extractedFrames.length) return;

  downloadFramesZipBtn.disabled = true;
  frameStatus.textContent = 'Packaging ZIP...';
  try {
    await downloadFramesAsZip(extractedFrames, 'video-frames.zip');
    frameStatus.textContent = `ZIP downloaded (${extractedFrames.length} frames).`;
  } catch (error) {
    console.error(error);
    frameStatus.textContent = `ZIP download failed: ${error.message || error}`;
    alert(`ZIP download failed: ${error.message || error}`);
  } finally {
    downloadFramesZipBtn.disabled = extractedFrames.length === 0;
  }
});

// Fetch and display GitHub star count
async function updateGitHubStars() {
  const starCountEl = $('starCount');
  if (!starCountEl) return;

  try {
    const response = await fetch('https://api.github.com/repos/VansonLeung/html-video-editor');
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    const starCount = data.stargazers_count || 0;
    starCountEl.textContent = starCount.toLocaleString();
  } catch (error) {
    console.warn('Failed to fetch GitHub star count:', error);
    starCountEl.textContent = '0';
  }
}

// Initialize GitHub star count on page load
updateGitHubStars();
