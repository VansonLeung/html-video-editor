import { $, formatTime } from './utils.js';
import { initCrop } from './crop.js';
import { initTimeline } from './timeline.js';
import { exportVideo } from './engine.js';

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

const muteAudio = $('muteAudio');
const audioVolume = $('audioVolume');
const audioVolumeLabel = $('audioVolumeLabel');
const qualityProfile = $('qualityProfile');

const exportPanel = $('exportPanel');
const progressBar = $('progress');
const statusEl = $('status');
const downloadLink = $('downloadLink');

let sourceFile = null;
let sourceObjectURL = null;
let outputObjectURL = null;

const cropManager = initCrop(preview);
const timelineManager = initTimeline(preview);

function updateVolumeLabel() {
  audioVolumeLabel.textContent = `${Number(audioVolume.value).toFixed(2)}x`;
  preview.volume = Number(audioVolume.value);
  preview.muted = muteAudio.checked;
}

audioVolume.addEventListener('input', updateVolumeLabel);
muteAudio.addEventListener('change', updateVolumeLabel);

videoFileInput.addEventListener('change', () => {
  const file = videoFileInput.files?.[0];
  if (!file) return;

  if (file.type !== 'video/mp4') {
    alert('Please select an MP4 file.');
    return;
  }

  sourceFile = file;
  if (sourceObjectURL) URL.revokeObjectURL(sourceObjectURL);
  sourceObjectURL = URL.createObjectURL(file);
  preview.src = sourceObjectURL;
  preview.load();
  exportBtn.disabled = false;
  
  exportPanel.hidden = true;
  downloadLink.hidden = true;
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
