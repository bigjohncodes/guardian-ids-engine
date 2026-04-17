/**
 * Client-side document face detection with rectangle + face validation.
 *
 * Detection pipeline:
 * 1. OpenCV.js: Detect card-shaped rectangle (Canny → contours → 4-corner polygon)
 * 2. BlazeFace: Detect face WITHIN the detected card rectangle
 * 3. Server: OCR text confirmation (authoritative)
 *
 * This can't be spoofed by bending or standing near text because
 * a physical card's rectangular geometry is unforgeable.
 *
 * Loads OpenCV.js + BlazeFace from CDN — zero bundle impact.
 */

export interface FaceBbox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CardRect {
  corners: { x: number; y: number }[];  // 4 corner points (relative 0-1)
  x: number; y: number; width: number; height: number;  // bounding box (relative 0-1)
}

export interface FaceDetectResult {
  detected: boolean;
  isDocumentFace: boolean;
  bbox: FaceBbox | null;
  cardRect: CardRect | null;
  confidence: number;
  reason?: string;
}

let blazefaceModel: any = null;
let cvReady = false;
let loading = false;
let loadFailed = false;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

export async function loadFaceDetector(): Promise<void> {
  if ((blazefaceModel && cvReady) || loading || loadFailed) return;
  if (typeof window === 'undefined') return;
  loading = true;
  try {
    // Load TF.js + BlazeFace
    await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-core@4.20.0/dist/tf-core.min.js');
    await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-backend-webgl@4.20.0/dist/tf-backend-webgl.min.js');
    await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow-models/blazeface@0.1.0/dist/blazeface.js');

    const tf = (window as any).tf;
    const blazeface = (window as any).blazeface;
    if (tf && blazeface) {
      await tf.setBackend('webgl');
      await tf.ready();
      blazefaceModel = await blazeface.load();
      console.log('[FaceDetector] BlazeFace loaded');
    }

    // Load OpenCV.js for rectangle detection
    await new Promise<void>((resolve) => {
      const existingCv = (window as any).cv;
      if (existingCv && existingCv.Mat) { cvReady = true; resolve(); return; }

      // OpenCV.js sets window.cv when ready via Module.onRuntimeInitialized
      (window as any).Module = {
        onRuntimeInitialized: () => { cvReady = true; console.log('[FaceDetector] OpenCV.js loaded'); resolve(); },
      };
      loadScript('https://docs.opencv.org/4.5.1/opencv.js').catch(() => {
        console.warn('[FaceDetector] OpenCV.js failed to load');
        resolve(); // Continue without it
      });
      // Timeout after 15s
      setTimeout(() => { if (!cvReady) resolve(); }, 15000);
    });
  } catch (err) {
    console.warn('[FaceDetector] Load failed:', err);
    loadFailed = true;
  } finally {
    loading = false;
  }
}

/**
 * Detect a card-shaped rectangle in the video frame using OpenCV.js.
 * Returns the 4 corners if a valid card is found, null otherwise.
 */
function detectCardRectangle(video: HTMLVideoElement): CardRect | null {
  const cv = (window as any).cv;
  if (!cv || !cv.Mat) return null;

  const vw = video.videoWidth;
  const vh = video.videoHeight;

  // Draw video to temporary canvas
  const canvas = document.createElement('canvas');
  canvas.width = vw;
  canvas.height = vh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0);

  let src: any = null;
  let gray: any = null;
  let blurred: any = null;
  let edges: any = null;
  let contours: any = null;
  let hierarchy: any = null;

  try {
    src = cv.imread(canvas);
    gray = new cv.Mat();
    blurred = new cv.Mat();
    edges = new cv.Mat();

    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
    cv.Canny(blurred, edges, 50, 150);

    // Dilate edges to close gaps
    const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3));
    cv.dilate(edges, edges, kernel);
    kernel.delete();

    contours = new cv.MatVector();
    hierarchy = new cv.Mat();
    cv.findContours(edges, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

    let bestCard: CardRect | null = null;
    let bestArea = 0;

    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      const perimeter = cv.arcLength(contour, true);
      const approx = new cv.Mat();
      cv.approxPolyDP(contour, approx, 0.02 * perimeter, true);

      if (approx.rows === 4) {
        const area = cv.contourArea(approx);
        const frameArea = vw * vh;
        const areaRatio = area / frameArea;

        // Card must be 10-80% of frame
        if (areaRatio > 0.10 && areaRatio < 0.80) {
          // Get 4 corner points
          const corners: { x: number; y: number }[] = [];
          for (let j = 0; j < 4; j++) {
            corners.push({
              x: approx.intAt(j, 0) / vw,
              y: approx.intAt(j, 1) / vh,
            });
          }

          // Validate aspect ratio (ID cards are ~1.586:1, accept 1.2 to 2.0)
          const xs = corners.map(c => c.x);
          const ys = corners.map(c => c.y);
          const rectW = Math.max(...xs) - Math.min(...xs);
          const rectH = Math.max(...ys) - Math.min(...ys);
          const aspect = Math.max(rectW, rectH) / Math.max(Math.min(rectW, rectH), 0.01);

          if (aspect >= 1.2 && aspect <= 2.0 && area > bestArea) {
            bestArea = area;
            bestCard = {
              corners,
              x: Math.min(...xs),
              y: Math.min(...ys),
              width: rectW,
              height: rectH,
            };
          }
        }
      }
      approx.delete();
    }

    return bestCard;
  } catch {
    return null;
  } finally {
    src?.delete();
    gray?.delete();
    blurred?.delete();
    edges?.delete();
    contours?.delete();
    hierarchy?.delete();
  }
}

/**
 * Full document face detection:
 * 1. Detect card rectangle (OpenCV.js)
 * 2. Detect face within card (BlazeFace)
 * 3. Both must be present = document face
 */
export async function detectDocumentFace(
  video: HTMLVideoElement,
): Promise<FaceDetectResult> {
  const noFace: FaceDetectResult = { detected: false, isDocumentFace: false, bbox: null, cardRect: null, confidence: 0 };

  if (video.readyState < 2) return noFace;

  // Step 1: Detect card rectangle
  const cardRect = cvReady ? detectCardRectangle(video) : null;

  // Step 2: Detect face
  if (!blazefaceModel) return { ...noFace, cardRect };

  try {
    const predictions = await blazefaceModel.estimateFaces(video, false);
    if (predictions.length === 0) return { ...noFace, cardRect };

    const face = predictions[0];
    const start = face.topLeft as [number, number];
    const end = face.bottomRight as [number, number];
    const confidence = face.probability?.[0] ?? 0;
    if (confidence < 0.7) return { ...noFace, cardRect };

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const bbox: FaceBbox = {
      x: start[0] / vw,
      y: start[1] / vh,
      width: (end[0] - start[0]) / vw,
      height: (end[1] - start[1]) / vh,
    };

    // Size filter — face too large = live face
    if (bbox.width > 0.35) {
      return { detected: true, isDocumentFace: false, bbox, cardRect, confidence: Number(confidence), reason: 'face_too_large' };
    }

    // No card rectangle detected — can't confirm it's a document
    if (!cardRect) {
      return { detected: true, isDocumentFace: false, bbox, cardRect: null, confidence: Number(confidence), reason: 'no_card_detected' };
    }

    // Face must be INSIDE the card rectangle
    const faceCx = bbox.x + bbox.width / 2;
    const faceCy = bbox.y + bbox.height / 2;
    const inCard = (
      faceCx >= cardRect.x && faceCx <= cardRect.x + cardRect.width &&
      faceCy >= cardRect.y && faceCy <= cardRect.y + cardRect.height
    );
    if (!inCard) {
      return { detected: true, isDocumentFace: false, bbox, cardRect, confidence: Number(confidence), reason: 'face_outside_card' };
    }

    // Card rectangle + face inside card = document face
    return { detected: true, isDocumentFace: true, bbox, cardRect, confidence: Number(confidence), reason: 'document_face' };
  } catch {
    return { ...noFace, cardRect };
  }
}

export function isFaceDetectorReady(): boolean {
  return blazefaceModel !== null || cvReady;
}
