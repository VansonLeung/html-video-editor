function waitForEvent(target, eventName) {
  return new Promise((resolve, reject) => {
    const onEvent = () => {
      cleanup();
      resolve();
    };
    const onError = (e) => {
      cleanup();
      reject(e instanceof Error ? e : new Error(`Failed on ${eventName}`));
    };
    const cleanup = () => {
      target.removeEventListener(eventName, onEvent);
      target.removeEventListener('error', onError);
    };

    target.addEventListener(eventName, onEvent, { once: true });
    target.addEventListener('error', onError, { once: true });
  });
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function formatTimestamp(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = Math.floor(seconds % 60).toString().padStart(2, '0');
  const ms = Math.floor((seconds % 1) * 1000).toString().padStart(3, '0');
  return `${m}-${s}-${ms}`;
}

function grayscaleFromImageData(imageData) {
  const { data, width, height } = imageData;
  const out = new Float32Array(width * height);

  for (let i = 0, j = 0; i < data.length; i += 4, j += 1) {
    out[j] = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  }
  return out;
}

function diffStats(prev, curr) {
  const len = Math.min(prev.length, curr.length);
  let sumAbs = 0;
  let sum = 0;
  let sumSq = 0;

  for (let i = 0; i < len; i += 1) {
    const d = Math.abs(curr[i] - prev[i]);
    sumAbs += d;
    sum += d;
    sumSq += d * d;
  }

  const mean = len ? sumAbs / len : 0;
  const avg = len ? sum / len : 0;
  const variance = len ? Math.max(0, sumSq / len - avg * avg) : 0;
  const std = Math.sqrt(variance);
  return { mean, std };
}

async function seekVideo(video, seconds) {
  const target = clamp(seconds, 0, Number(video.duration) || 0);
  if (Math.abs(video.currentTime - target) < 0.002) return;
  video.currentTime = target;
  await waitForEvent(video, 'seeked');
}

async function blobFromCanvas(canvas, mimeType, quality) {
  const q = mimeType === 'image/jpeg' ? quality : undefined;
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to create image blob from frame.'));
        return;
      }
      resolve(blob);
    }, mimeType, q);
  });
}

function loadImageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image blob.'));
    };
    img.src = url;
  });
}

async function dataUrlFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to convert frame to data URL.'));
    reader.readAsDataURL(blob);
  });
}

export class HybridFrameExtractor {
  constructor(sceneThreshold = 30.0, motionThreshold = 5.0) {
    this.sceneThreshold = sceneThreshold;
    this.motionThreshold = motionThreshold;
  }

  async extractFrames({
    videoUrl,
    startTime = 0,
    endTime = null,
    numFrames = 10,
    maxFrames = 30,
    method = 'hybrid',
    imageType = 'image/jpeg',
    quality = 0.85,
    crop = null,
    onProgress = () => {},
  }) {
    if (!videoUrl) throw new Error('No video source URL provided.');

    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = videoUrl;

    await waitForEvent(video, 'loadedmetadata');

    const duration = Number(video.duration) || 0;
    const from = clamp(startTime, 0, duration);
    const to = clamp(endTime ?? duration, 0, duration);

    if (to <= from) {
      throw new Error('Selected end time must be greater than start time.');
    }

    const sampleCount = Math.max(24, Math.min(320, Math.max(numFrames * 8, 100)));
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 320;
    sampleCanvas.height = 180;
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!sampleCtx) throw new Error('Unable to initialize sampling canvas.');

    const samples = [];
    onProgress('Analyzing timeline...');

    for (let i = 0; i < sampleCount; i += 1) {
      const ratio = sampleCount === 1 ? 0 : i / (sampleCount - 1);
      const t = from + (to - from) * ratio;
      await seekVideo(video, t);

      sampleCtx.drawImage(video, 0, 0, sampleCanvas.width, sampleCanvas.height);
      const img = sampleCtx.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height);
      const gray = grayscaleFromImageData(img);
      samples.push({ index: i, time: t, gray });

      if (i % 8 === 0 || i === sampleCount - 1) {
        const p = Math.round(((i + 1) / sampleCount) * 45);
        onProgress(`Analyzing timeline... ${p}%`);
      }
    }

    const selectedIndices = this._pickIndices(samples, numFrames, maxFrames, method);

    const outputCanvas = document.createElement('canvas');
    const maxSize = 1024;
    const srcW = video.videoWidth || 1;
    const srcH = video.videoHeight || 1;

    const cropX = clamp(Math.floor(crop?.x ?? 0), 0, Math.max(0, srcW - 1));
    const cropY = clamp(Math.floor(crop?.y ?? 0), 0, Math.max(0, srcH - 1));
    const cropW = clamp(Math.floor(crop?.w ?? srcW), 1, srcW - cropX);
    const cropH = clamp(Math.floor(crop?.h ?? srcH), 1, srcH - cropY);

    const scale = Math.min(1, maxSize / Math.max(cropW, cropH));
    outputCanvas.width = Math.max(1, Math.round(cropW * scale));
    outputCanvas.height = Math.max(1, Math.round(cropH * scale));
    const outputCtx = outputCanvas.getContext('2d');
    if (!outputCtx) throw new Error('Unable to initialize output canvas.');

    const fpsGuess = Math.max(1, Math.round((samples.length - 1) / (to - from)));
    const framesData = [];

    onProgress('Encoding selected frames...');
    for (let i = 0; i < selectedIndices.length; i += 1) {
      const sample = samples[selectedIndices[i]];
      await seekVideo(video, sample.time);

      outputCtx.drawImage(
        video,
        cropX,
        cropY,
        cropW,
        cropH,
        0,
        0,
        outputCanvas.width,
        outputCanvas.height
      );

      const rawBlob = await blobFromCanvas(outputCanvas, 'image/png', 1);
      const blob = imageType === 'image/png'
        ? rawBlob
        : await blobFromCanvas(outputCanvas, imageType, quality);
      const image = await dataUrlFromBlob(blob);

      const ext = imageType === 'image/png' ? 'png' : 'jpg';
      const filename = `frame_${formatTimestamp(sample.time)}.${ext}`;

      framesData.push({
        frame_number: Math.round(sample.time * fpsGuess),
        timestamp: sample.time,
        image,
        blob,
        rawBlob,
        imageType,
        quality,
        filename,
      });

      const p = 45 + Math.round(((i + 1) / selectedIndices.length) * 55);
      onProgress(`Encoding selected frames... ${p}%`);
    }

    onProgress(`Done. ${framesData.length} frames extracted.`);
    return framesData;
  }

  _pickIndices(samples, numFrames, maxFrames, method) {
    const total = samples.length;
    if (!total) return [];

    const scene = this._detectSceneChanges(samples);
    const motion = this._detectMotionFrames(samples);
    const even = this._extractEvenIndices(total, numFrames, maxFrames);

    let selected;
    if (method === 'scene') {
      selected = new Set(scene);
    } else if (method === 'motion') {
      selected = new Set(motion);
    } else if (method === 'even') {
      selected = new Set(even);
    } else {
      selected = new Set([...scene, ...motion]);
    }

    if (selected.size < numFrames) {
      for (const idx of even) {
        selected.add(idx);
      }
    }

    return [...selected].sort((a, b) => a - b).slice(0, Math.max(1, maxFrames));
  }

  _extractEvenIndices(total, numFrames, maxFrames) {
    const target = Math.max(1, Math.min(maxFrames, numFrames));
    if (total <= target) return Array.from({ length: total }, (_, i) => i);

    const out = [];
    const step = (total - 1) / (target - 1);
    for (let i = 0; i < target; i += 1) {
      out.push(Math.round(i * step));
    }
    return [...new Set(out)];
  }

  _detectSceneChanges(samples) {
    const indices = [0];

    for (let i = 1; i < samples.length; i += 1) {
      const stats = diffStats(samples[i - 1].gray, samples[i].gray);
      if (stats.mean > this.sceneThreshold) {
        indices.push(i);
      }
    }

    return indices;
  }

  _detectMotionFrames(samples) {
    const indices = [];

    for (let i = 1; i < samples.length; i += 1) {
      const stats = diffStats(samples[i - 1].gray, samples[i].gray);
      if (stats.std > this.motionThreshold) {
        indices.push(i);
      }
    }

    return indices;
  }
}

export async function reencodeFrameBlob(rawBlob, imageType = 'image/jpeg', quality = 0.85) {
  const image = await loadImageFromBlob(rawBlob);
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to initialize canvas for re-encoding.');
  ctx.drawImage(image, 0, 0);

  if (imageType === 'image/png') {
    return blobFromCanvas(canvas, 'image/png', 1);
  }

  const clampedQuality = clamp(quality, 0.1, 1);
  return blobFromCanvas(canvas, 'image/jpeg', clampedQuality);
}

export async function downloadFramesAsZip(frames, zipName = 'frames.zip') {
  if (!frames?.length) {
    throw new Error('No frames available to download.');
  }

  const { default: JSZip } = await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');
  const zip = new JSZip();

  for (const frame of frames) {
    zip.file(frame.filename, frame.blob);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = zipName;
  a.click();
  URL.revokeObjectURL(url);
}
