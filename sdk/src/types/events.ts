export type SDKEvent =
  | { type: 'READY'; sessionId: string; timestamp: string }
  | { type: 'STEP_CHANGE'; sessionId: string; timestamp: string; payload: { step: string } }
  | { type: 'SUCCESS'; sessionId: string; timestamp: string; payload: any; signature?: string }
  | { type: 'OCR_COMPLETE'; sessionId: string; timestamp: string; payload: any }
  | { type: 'FACE_MATCH_COMPLETE'; sessionId: string; timestamp: string; payload: any }
  | { type: 'CLOSE'; sessionId: string; timestamp: string };

export const emitEvent = (event: SDKEvent) => {
  if (typeof window !== 'undefined' && window.parent) {
    window.parent.postMessage(JSON.stringify(event), '*');
  }
};
