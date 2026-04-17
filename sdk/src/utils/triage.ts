import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";

export interface TriageResult {
  faceDetected: boolean;
  isCentered: boolean;
  isBlinkReady: boolean;
  isSmiling: boolean;
  isSharp: boolean;
  irisDistance: number;
}

const NO_FACE: TriageResult = {
  faceDetected: false,
  isCentered: false,
  isBlinkReady: false,
  isSmiling: false,
  isSharp: false,
  irisDistance: 0,
};

export class FaceTriage {
  private landmarker: FaceLandmarker | null = null;
  private _ready = false;

  get ready() { return this._ready; }

  async initialize() {
    try {
      const filesetResolver = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.13/wasm"
      );
      this.landmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
        baseOptions: {
          modelAssetPath: `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
          delegate: "GPU"
        },
        outputFaceBlendshapes: true,
        runningMode: "VIDEO",
        numFaces: 1
      });
      this._ready = true;
    } catch (err) {
      console.warn('FaceTriage: GPU delegate failed, falling back to CPU', err);
      const filesetResolver = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.13/wasm"
      );
      this.landmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
        baseOptions: {
          modelAssetPath: `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
          delegate: "CPU"
        },
        outputFaceBlendshapes: true,
        runningMode: "VIDEO",
        numFaces: 1
      });
      this._ready = true;
    }
  }

  analyzeFrame(video: HTMLVideoElement): TriageResult {
    if (!this.landmarker) return NO_FACE;

    const results = this.landmarker.detectForVideo(video, performance.now());

    if (results.faceLandmarks.length === 0) return NO_FACE;

    const landmarks = results.faceLandmarks[0];
    const blendshapes = results.faceBlendshapes?.[0]?.categories || [];

    // Centering
    const xCoords = landmarks.map(l => l.x);
    const yCoords = landmarks.map(l => l.y);
    const centerX = (Math.max(...xCoords) + Math.min(...xCoords)) / 2;
    const centerY = (Math.max(...yCoords) + Math.min(...yCoords)) / 2;
    const isCentered = centerX > 0.35 && centerX < 0.65 && centerY > 0.25 && centerY < 0.65;

    // Eyes open
    const eyeBlinkLeft = blendshapes.find(b => b.categoryName === 'eyeBlinkLeft')?.score || 0;
    const eyeBlinkRight = blendshapes.find(b => b.categoryName === 'eyeBlinkRight')?.score || 0;
    const isBlinkReady = eyeBlinkLeft < 0.4 && eyeBlinkRight < 0.4;

    // Smile detection
    const mouthSmileLeft = blendshapes.find(b => b.categoryName === 'mouthSmileLeft')?.score || 0;
    const mouthSmileRight = blendshapes.find(b => b.categoryName === 'mouthSmileRight')?.score || 0;
    const isSmiling = mouthSmileLeft > 0.4 && mouthSmileRight > 0.4;

    // Face size (approximation for distance)
    const faceWidth = Math.max(...xCoords) - Math.min(...xCoords);
    const irisDistance = faceWidth; // larger = closer

    return {
      faceDetected: true,
      isCentered,
      isBlinkReady,
      isSmiling,
      isSharp: true,
      irisDistance,
    };
  }

  destroy() {
    this.landmarker?.close();
    this.landmarker = null;
    this._ready = false;
  }
}
