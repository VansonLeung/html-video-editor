import { $, clamp } from './utils.js';

const MIN_CROP_SIZE = 2;
let draggingCrop = null;

export function initCrop(preview) {
  const cropX = $('cropX');
  const cropY = $('cropY');
  const cropW = $('cropW');
  const cropH = $('cropH');
  const cropOverlay = $('cropOverlay');
  const cropBox = $('cropBox');
  const previewWrap = $('previewWrap');

  function getVideoSize() {
    return {
      width: preview.videoWidth || 0,
      height: preview.videoHeight || 0,
    };
  }

  function normalizeCropFromInputs() {
    const { width: srcW, height: srcH } = getVideoSize();
    if (!srcW || !srcH) return;

    let x = Math.floor(Number(cropX.value) || 0);
    let y = Math.floor(Number(cropY.value) || 0);
    let w = Math.floor(Number(cropW.value) || srcW);
    let h = Math.floor(Number(cropH.value) || srcH);

    x = clamp(x, 0, Math.max(0, srcW - 1));
    y = clamp(y, 0, Math.max(0, srcH - 1));
    w = clamp(w, MIN_CROP_SIZE, srcW - x);
    h = clamp(h, MIN_CROP_SIZE, srcH - y);

    cropX.value = String(x);
    cropY.value = String(y);
    cropW.value = String(w);
    cropH.value = String(h);
  }

  function renderCropOverlay() {
    const { width: srcW, height: srcH } = getVideoSize();
    const displayW = preview.clientWidth || 0;
    const displayH = preview.clientHeight || 0;

    if (!srcW || !srcH || !displayW || !displayH) {
      cropOverlay.hidden = true;
      return;
    }

    normalizeCropFromInputs();
    cropOverlay.hidden = false;

    const x = Number(cropX.value);
    const y = Number(cropY.value);
    const w = Number(cropW.value);
    const h = Number(cropH.value);

    const scaleX = displayW / srcW;
    const scaleY = displayH / srcH;

    cropBox.style.left = `${Math.round(x * scaleX)}px`;
    cropBox.style.top = `${Math.round(y * scaleY)}px`;
    cropBox.style.width = `${Math.round(w * scaleX)}px`;
    cropBox.style.height = `${Math.round(h * scaleY)}px`;
  }

  function updateCropFromDisplayRect(next) {
    const { width: srcW, height: srcH } = getVideoSize();
    const displayW = preview.clientWidth || 1;
    const displayH = preview.clientHeight || 1;
    const scaleX = srcW / displayW;
    const scaleY = srcH / displayH;

    let x = Math.round(next.x * scaleX);
    let y = Math.round(next.y * scaleY);
    let w = Math.round(next.w * scaleX);
    let h = Math.round(next.h * scaleY);

    x = clamp(x, 0, Math.max(0, srcW - 1));
    y = clamp(y, 0, Math.max(0, srcH - 1));
    w = clamp(w, MIN_CROP_SIZE, srcW - x);
    h = clamp(h, MIN_CROP_SIZE, srcH - y);

    cropX.value = String(x);
    cropY.value = String(y);
    cropW.value = String(w);
    cropH.value = String(h);
    renderCropOverlay();
  }

  function beginCropDrag(e) {
    if (!preview.videoWidth || !preview.videoHeight) return;

    const displayW = preview.clientWidth;
    const displayH = preview.clientHeight;
    const scaleX = displayW / preview.videoWidth;
    const scaleY = displayH / preview.videoHeight;

    const handle = e.target.dataset.handle || null;
    const current = {
      x: Number(cropX.value) * scaleX,
      y: Number(cropY.value) * scaleY,
      w: Number(cropW.value) * scaleX,
      h: Number(cropH.value) * scaleY,
    };

    draggingCrop = {
      pointerId: e.pointerId,
      mode: handle ? `resize-${handle}` : 'move',
      startX: e.clientX,
      startY: e.clientY,
      initial: current,
      bounds: { w: displayW, h: displayH },
    };

    cropBox.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  function onCropDragMove(e) {
    if (!draggingCrop || e.pointerId !== draggingCrop.pointerId) return;

    const dx = e.clientX - draggingCrop.startX;
    const dy = e.clientY - draggingCrop.startY;
    const minSize = 8;

    let { x, y, w, h } = draggingCrop.initial;

    switch (draggingCrop.mode) {
      case 'move': x += dx; y += dy; break;
      case 'resize-nw': x += dx; y += dy; w -= dx; h -= dy; break;
      case 'resize-ne': y += dy; w += dx; h -= dy; break;
      case 'resize-sw': x += dx; w -= dx; h += dy; break;
      case 'resize-se': w += dx; h += dy; break;
    }

    w = Math.max(minSize, w);
    h = Math.max(minSize, h);

    x = clamp(x, 0, draggingCrop.bounds.w - w);
    y = clamp(y, 0, draggingCrop.bounds.h - h);

    if (x + w > draggingCrop.bounds.w) w = draggingCrop.bounds.w - x;
    if (y + h > draggingCrop.bounds.h) h = draggingCrop.bounds.h - y;

    updateCropFromDisplayRect({ x, y, w, h });
  }

  function endCropDrag(e) {
    if (!draggingCrop || e.pointerId !== draggingCrop.pointerId) return;
    cropBox.releasePointerCapture(e.pointerId);
    draggingCrop = null;
  }

  for (const input of [cropX, cropY, cropW, cropH]) {
    input.addEventListener('input', () => {
      normalizeCropFromInputs();
      renderCropOverlay();
    });
  }

  cropBox.addEventListener('pointerdown', beginCropDrag);
  cropBox.addEventListener('pointermove', onCropDragMove);
  cropBox.addEventListener('pointerup', endCropDrag);
  cropBox.addEventListener('pointercancel', endCropDrag);

  previewWrap.addEventListener('mouseleave', () => {
    if (draggingCrop) draggingCrop = null;
  });

  window.addEventListener('resize', renderCropOverlay);
  preview.addEventListener('loadeddata', renderCropOverlay);

  return {
    renderCropOverlay,
    resetCrop: () => {
      const { width, height } = getVideoSize();
      cropX.value = '0';
      cropY.value = '0';
      cropW.value = String(width);
      cropH.value = String(height);
      renderCropOverlay();
    },
    getCrop: () => {
      const { width: srcW, height: srcH } = getVideoSize();
      return {
        x: Number(cropX.value),
        y: Number(cropY.value),
        w: Number(cropW.value),
        h: Number(cropH.value),
        srcW,
        srcH
      };
    }
  };
}
