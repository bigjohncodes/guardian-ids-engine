import { useState, useEffect, useCallback, useRef } from 'react';
import { GuardianIdsError, createError } from '../types/errors';

export interface CameraConstraints {
  width?: number;
  height?: number;
  facingMode?: 'user' | 'environment';
  mock?: boolean;
}

export const useCamera = () => {
  const [error, setError] = useState<GuardianIdsError | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isMirrored, setIsMirrored] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsReady(false);
  }, []);

  const startCamera = useCallback(async (constraints?: CameraConstraints) => {
    stopCamera();
    setIsLoading(true);
    setError(null);
    setIsReady(false);
    const facing = constraints?.facingMode || 'user';
    setIsMirrored(facing === 'user');

    try {
      const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: constraints?.width || (isMobile ? 720 : 1280) },
          height: { ideal: constraints?.height || (isMobile ? 1280 : 720) },
          facingMode: facing,
        },
        audio: false,
      });

      streamRef.current = newStream;

      // Attach to video element — retry until ref is available
      const attach = () => {
        if (videoRef.current && streamRef.current === newStream) {
          videoRef.current.srcObject = newStream;
          videoRef.current.onloadeddata = () => setIsReady(true);
        } else if (streamRef.current === newStream) {
          setTimeout(attach, 50);
        }
      };
      attach();
    } catch (err: any) {
      let code: any = 'SERVER_ERROR';
      let retryable = true;
      if (err.name === 'NotAllowedError') {
        code = 'CAMERA_PERMISSION_DENIED';
        retryable = false;
      } else if (err.name === 'NotFoundError') {
        code = 'CAMERA_NOT_FOUND';
        retryable = false;
      }
      setError(createError(code, err.message || 'Could not access camera', retryable, err));
    } finally {
      setIsLoading(false);
    }
  }, [stopCamera]);

  const captureFrame = useCallback((): Promise<Blob | null> => {
    return new Promise((resolve) => {
      if (!videoRef.current || videoRef.current.readyState < 2) return resolve(null);
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        if (isMirrored) {
          ctx.translate(canvas.width, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(video, 0, 0);
        canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.92);
      } else {
        resolve(null);
      }
    });
  }, [isMirrored]);

  // Always stop camera on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  return { videoRef, error, isLoading, isReady, isMirrored, startCamera, stopCamera, captureFrame };
};
