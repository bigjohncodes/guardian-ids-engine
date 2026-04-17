export type GuardianIdsErrorCode = 
  | 'CAMERA_PERMISSION_DENIED'
  | 'CAMERA_NOT_FOUND'
  | 'CAMERA_DISCONNECTED'
  | 'MEDIA_DEVICE_UNSUPPORTED'
  | 'NETWORK_TIMEOUT'
  | 'UPLOAD_FAILED'
  | 'SESSION_EXPIRED'
  | 'SERVER_ERROR'
  | 'LIVENESS_TIMEOUT'
  | 'USER_CANCELLED'
  | 'OCR_FAILED'
  | 'FACE_NOT_DETECTED'
  | 'FACE_MATCH_FAILED'
  | 'CARD_NOT_DETECTED';

export interface GuardianIdsError {
  code: GuardianIdsErrorCode;
  message: string;
  retryable: boolean;
  rawError?: any;
}

export const createError = (code: GuardianIdsErrorCode, message: string, retryable: boolean, rawError?: any): GuardianIdsError => ({
  code,
  message,
  retryable,
  rawError
});
