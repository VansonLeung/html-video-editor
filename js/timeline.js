import { $, clamp } from './utils.js';

const MIN_TRIM_GAP = 0.05;

export function initTimeline(preview) {
  const trimStart = $('trimStart');
  const trimEnd = $('trimEnd');
  const trimStartRange = $('trimStartRange');
  const trimEndRange = $('trimEndRange');
  const trimHighlight = $('trimHighlight');
  const playhead = $('playhead');

  function syncTrimRangeLimits(duration) {
    const max = Math.max(0, duration);
    trimStartRange.max = String(max);
    trimEndRange.max = String(max);
  }

  function updateHighlight() {
    const duration = Number(preview.duration) || 1;
    const start = Number(trimStart.value) || 0;
    const end = Number(trimEnd.value) || duration;
    
    const startPct = (start / duration) * 100;
    const endPct = (end / duration) * 100;
    
    trimHighlight.style.left = `${startPct}%`;
    trimHighlight.style.width = `${endPct - startPct}%`;
  }

  function normalizeTrimFromInputs(source = 'number') {
    const duration = Number(preview.duration) || 0;
    const max = Math.max(0, duration);

    let start = Number(trimStart.value) || 0;
    let end = Number(trimEnd.value) || max;

    start = clamp(start, 0, max);
    end = clamp(end, 0, max);

    if (end - start < MIN_TRIM_GAP) {
      if (source === 'start') {
        end = clamp(start + MIN_TRIM_GAP, MIN_TRIM_GAP, max);
        start = clamp(end - MIN_TRIM_GAP, 0, max - MIN_TRIM_GAP);
      } else {
        start = clamp(end - MIN_TRIM_GAP, 0, max - MIN_TRIM_GAP);
        end = clamp(start + MIN_TRIM_GAP, MIN_TRIM_GAP, max);
      }
    }

    trimStart.value = start.toFixed(2);
    trimEnd.value = end.toFixed(2);

    trimStartRange.value = String(start);
    trimEndRange.value = String(end);
    
    updateHighlight();
    
    if (source === 'start') preview.currentTime = start;
    else if (source === 'end') preview.currentTime = end;
  }

  function normalizeTrimFromRanges(source = 'start') {
    const duration = Number(preview.duration) || 0;
    const max = Math.max(0, duration);

    let start = Number(trimStartRange.value) || 0;
    let end = Number(trimEndRange.value) || max;

    start = clamp(start, 0, max);
    end = clamp(end, 0, max);

    if (end - start < MIN_TRIM_GAP) {
      if (source === 'start') {
        start = Math.max(0, end - MIN_TRIM_GAP);
      } else {
        end = Math.min(max, start + MIN_TRIM_GAP);
      }
    }

    trimStartRange.value = String(start);
    trimEndRange.value = String(end);

    trimStart.value = start.toFixed(2);
    trimEnd.value = end.toFixed(2);
    
    updateHighlight();
    
    if (source === 'start') preview.currentTime = start;
    else if (source === 'end') preview.currentTime = end;
  }

  trimStart.addEventListener('input', () => normalizeTrimFromInputs('start'));
  trimEnd.addEventListener('input', () => normalizeTrimFromInputs('end'));
  trimStartRange.addEventListener('input', () => normalizeTrimFromRanges('start'));
  trimEndRange.addEventListener('input', () => normalizeTrimFromRanges('end'));

  function updatePlayhead() {
    const duration = Number(preview.duration) || 1;
    const current = Number(preview.currentTime) || 0;
    const pct = (current / duration) * 100;
    playhead.style.left = `${pct}%`;
  }

  preview.addEventListener('timeupdate', updatePlayhead);

  return {
    resetTrim: (duration) => {
      syncTrimRangeLimits(duration);
      trimStart.value = '0';
      trimEnd.value = duration.toFixed(2);
      trimStartRange.value = '0';
      trimEndRange.value = String(duration);
      updateHighlight();
      updatePlayhead();
    },
    getTrim: () => {
      const duration = Number(preview.duration) || 0;
      return {
        start: Number(trimStart.value) || 0,
        end: Number(trimEnd.value) || duration
      };
    }
  };
}
