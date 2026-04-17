/**
 * Client-side card detection: checks if an ID card fills the overlay area.
 * Uses edge contrast analysis along the overlay border to detect a card-like rectangle.
 */

export interface CardDetectResult {
  fits: boolean;
  coverage: number; // 0-1, percentage of overlay border with contrast edges
}

export function detectCardInFrame(
  video: HTMLVideoElement,
  overlayRect: { x: number; y: number; width: number; height: number },
  canvas?: HTMLCanvasElement,
): CardDetectResult {
  const offscreen = canvas || document.createElement('canvas');
  offscreen.width = video.videoWidth;
  offscreen.height = video.videoHeight;
  const ctx = offscreen.getContext('2d', { willReadFrequently: true });
  if (!ctx || video.readyState < 2) return { fits: false, coverage: 0 };

  ctx.drawImage(video, 0, 0);

  // Scale overlay rect from display coords to video coords
  const scaleX = video.videoWidth / video.clientWidth;
  const scaleY = video.videoHeight / video.clientHeight;
  const rx = Math.round(overlayRect.x * scaleX);
  const ry = Math.round(overlayRect.y * scaleY);
  const rw = Math.round(overlayRect.width * scaleX);
  const rh = Math.round(overlayRect.height * scaleY);

  // Sample pixels along 4 edges of the overlay rectangle
  const SAMPLES_PER_EDGE = 20;
  const CONTRAST_THRESHOLD = 30; // min brightness difference to count as an edge
  let edgeSamples = 0;
  let contrastHits = 0;

  const getGray = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(x, video.videoWidth - 1));
    const cy = Math.max(0, Math.min(y, video.videoHeight - 1));
    const d = ctx.getImageData(cx, cy, 1, 1).data;
    return 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2];
  };

  const checkEdge = (x: number, y: number, dx: number, dy: number) => {
    // Compare brightness just inside vs just outside the overlay border
    const offset = 8;
    const inside = getGray(x + dx * offset, y + dy * offset);
    const outside = getGray(x - dx * offset, y - dy * offset);
    edgeSamples++;
    if (Math.abs(inside - outside) > CONTRAST_THRESHOLD) contrastHits++;
  };

  // Top edge
  for (let i = 0; i < SAMPLES_PER_EDGE; i++) {
    const x = rx + (rw * i) / SAMPLES_PER_EDGE;
    checkEdge(x, ry, 0, 1); // normal points inward (down)
  }
  // Bottom edge
  for (let i = 0; i < SAMPLES_PER_EDGE; i++) {
    const x = rx + (rw * i) / SAMPLES_PER_EDGE;
    checkEdge(x, ry + rh, 0, -1);
  }
  // Left edge
  for (let i = 0; i < SAMPLES_PER_EDGE; i++) {
    const y = ry + (rh * i) / SAMPLES_PER_EDGE;
    checkEdge(rx, y, 1, 0);
  }
  // Right edge
  for (let i = 0; i < SAMPLES_PER_EDGE; i++) {
    const y = ry + (rh * i) / SAMPLES_PER_EDGE;
    checkEdge(rx + rw, y, -1, 0);
  }

  const coverage = edgeSamples > 0 ? contrastHits / edgeSamples : 0;
  return { fits: coverage > 0.55, coverage };
}
