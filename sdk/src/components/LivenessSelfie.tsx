import React, { useState, useEffect, useRef, useCallback } from 'react';
import { CheckCircle, Loader, X, WifiOff } from 'lucide-react';
import { motion } from 'framer-motion';

import { useCamera } from '../hooks/useCamera';

export type LivenessState = 'CONNECTING' | 'CONNECTED' | 'NO_FACE' | 'SPOOF_DETECTED' | 'CENTERING' | 'MOVE_CLOSER' | 'HOLD_STILL' | 'FLASH_BASELINE' | 'FLASH_RED' | 'FLASH_GREEN' | 'FLASH_BLUE' | 'BLINK' | 'TURN_HEAD' | 'NOD' | 'MOUTH_OPEN' | 'CAPTURING' | 'CAPTURED' | 'DONE';

const SHUFFLEABLE_CHALLENGES: LivenessState[] = ['TURN_HEAD', 'NOD', 'MOUTH_OPEN'];

function pickChallenges(): LivenessState[] {
  const shuffled = [...SHUFFLEABLE_CHALLENGES].sort(() => Math.random() - 0.5);
  const secondChallenge = shuffled[0];
  return Math.random() > 0.5 ? ['BLINK', secondChallenge] : [secondChallenge, 'BLINK'];
}

const AVATAR_HINTS: Record<string, { instruction: string; emoji: string }> = {
  CENTERING: { instruction: 'Position your face in the frame', emoji: '🙂' },
  BLINK: { instruction: 'Blink your eyes', emoji: '😉' },
  TURN_HEAD: { instruction: 'Turn your head slowly', emoji: '🔄' },
  NOD: { instruction: 'Nod your head up and down', emoji: '↕️' },
  MOUTH_OPEN: { instruction: 'Open your mouth', emoji: '😮' },
  FLASH_BASELINE: { instruction: 'Hold still...', emoji: '📸' },
  FLASH_RED: { instruction: 'Hold still...', emoji: '📸' },
  FLASH_GREEN: { instruction: 'Hold still...', emoji: '📸' },
  FLASH_BLUE: { instruction: 'Hold still...', emoji: '📸' },
  CAPTURING: { instruction: 'Hold still...', emoji: '📸' },
  NO_FACE: { instruction: 'Face not detected', emoji: '👤' },
  SPOOF_DETECTED: { instruction: 'Use your real face', emoji: '⚠️' },
};

const FACE_WIDTH_PERCENT = 0.75;

const OVAL_STROKE: Record<string, string> = {
  CONNECTING: '#6b7280', CONNECTED: '#6b7280',
  NO_FACE: '#ef4444', SPOOF_DETECTED: '#ef4444',
  CENTERING: '#eab308', MOVE_CLOSER: '#eab308',
  HOLD_STILL: '#3b82f6', FLASH_BASELINE: '#3b82f6', FLASH_RED: '#3b82f6', FLASH_GREEN: '#3b82f6', FLASH_BLUE: '#3b82f6',
  BLINK: '#3b82f6', TURN_HEAD: '#3b82f6',
  NOD: '#3b82f6', MOUTH_OPEN: '#eab308',
  CAPTURING: '#22c55e', CAPTURED: '#22c55e', DONE: '#22c55e',
};

export let speechUnlocked = false;
export function unlockSpeech() {
  if (speechUnlocked || typeof window === 'undefined' || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance('.');
  u.volume = 0.01; u.rate = 10;
  window.speechSynthesis.speak(u);
  speechUnlocked = true;
}

function speak(text: string) {
  if (typeof window === 'undefined' || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  setTimeout(() => {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.95; u.volume = 1;
    const voices = window.speechSynthesis.getVoices();
    const en = voices.find(v => v.lang.startsWith('en') && v.localService);
    if (en) u.voice = en;
    window.speechSynthesis.speak(u);
  }, 80);
}

export interface LivenessSelfieProps {
  apiUrl: string;
  apiKey: string;
  onComplete: (selfieBlob: Blob, sessionId: string) => void;
  onError: (message: string) => void;
  onClose?: () => void;
  showCloseButton?: boolean;
}

export const LivenessSelfie: React.FC<LivenessSelfieProps> = ({
  apiUrl, apiKey, onComplete, onError, onClose, showCloseButton,
}) => {
  const [livenessState, setLivenessState] = useState<LivenessState>('CONNECTING');
  const [livenessHint, setLivenessHint] = useState('Connecting...');
  const [progress, setProgress] = useState(0);

  const { videoRef, startCamera, stopCamera, captureFrame, error: cameraError, isLoading: cameraLoading, isMirrored, isReady } = useCamera();
  const wsRef = useRef<WebSocket | null>(null);
  const streamingRef = useRef(false);
  const lastSpokenRef = useRef('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);
  const challengesRef = useRef<LivenessState[]>(pickChallenges());
  const shakingRef = useRef(false);
  const shakeCountRef = useRef(0);
  const [flashColor, setFlashColor] = useState<string | null>(null);

  // Unlock speech on mount
  useEffect(() => { unlockSpeech(); }, []);

  // Device Motion API — detect shaking
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handler = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity;
      if (!a || a.x == null || a.y == null || a.z == null) return;
      // Magnitude minus gravity (~9.8). Shaking produces values > 3.0
      const mag = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z) - 9.8;
      if (mag > 3.0) {
        shakeCountRef.current++;
        if (shakeCountRef.current >= 3) {
          shakingRef.current = true;
          setLivenessHint('Hold your device steady');
        }
      } else {
        shakeCountRef.current = Math.max(0, shakeCountRef.current - 1);
        if (shakeCountRef.current === 0) shakingRef.current = false;
      }
    };
    window.addEventListener('devicemotion', handler);
    return () => window.removeEventListener('devicemotion', handler);
  }, []);

  // Speak on state change — with cooldown to prevent garbled overlapping audio
  const lastSpokeTimeRef = useRef(0);
  useEffect(() => {
    if (!livenessHint || livenessHint === lastSpokenRef.current) return;
    if (livenessState === 'CONNECTING' || livenessState === 'CONNECTED') return;
    // Don't speak transient warnings (device motion) — just show on screen
    if (livenessHint === 'Hold your device steady') return;
    // Cooldown: don't speak again within 2 seconds
    const now = Date.now();
    if (now - lastSpokeTimeRef.current < 2000) return;
    // Don't interrupt ongoing speech
    if (window.speechSynthesis?.speaking) return;
    lastSpokenRef.current = livenessHint;
    lastSpokeTimeRef.current = now;
    speak(livenessHint);
  }, [livenessHint, livenessState]);

  // Camera lifecycle
  useEffect(() => {
    startCamera({ facingMode: 'user' });
    return () => { stopCamera(); };
  }, [startCamera, stopCamera]);

  useEffect(() => {
    if (cameraError) onError(cameraError.message);
  }, [cameraError, onError]);

  // Face silhouette path
  const facePath = useCallback((ctx: CanvasRenderingContext2D, cx: number, cy: number, fw: number, fh: number) => {
    const headW = fw / 2;
    const headH = fh / 2;
    const chinW = headW * 0.42;
    const jawY = cy + headH * 0.45;
    const chinY = cy + headH;
    const crownY = cy - headH;
    ctx.beginPath();
    ctx.moveTo(cx, crownY);
    ctx.bezierCurveTo(cx + headW * 0.75, crownY, cx + headW, cy - headH * 0.5, cx + headW, cy);
    ctx.bezierCurveTo(cx + headW, jawY, cx + headW * 0.85, jawY + (chinY - jawY) * 0.3, cx + chinW, chinY - (chinY - jawY) * 0.15);
    ctx.bezierCurveTo(cx + chinW * 0.5, chinY, cx - chinW * 0.5, chinY, cx - chinW, chinY - (chinY - jawY) * 0.15);
    ctx.bezierCurveTo(cx - headW * 0.85, jawY + (chinY - jawY) * 0.3, cx - headW, jawY, cx - headW, cy);
    ctx.bezierCurveTo(cx - headW, cy - headH * 0.5, cx - headW * 0.75, crownY, cx, crownY);
    ctx.closePath();
  }, []);

  // Canvas drawing loop
  const drawOval = useCallback(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.ceil(rect.width * window.devicePixelRatio);
    canvas.height = Math.ceil(rect.height * window.devicePixelRatio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
    const w = rect.width;
    const h = rect.height;
    const fw = w * FACE_WIDTH_PERCENT;
    const fh = fw * 1.3;
    const cx = w / 2;
    const cy = h * 0.43;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    facePath(ctx, cx, cy, fw, fh);
    ctx.clip();
    ctx.clearRect(0, 0, w, h);
    ctx.restore();

    const strokeColor = OVAL_STROKE[livenessState] || '#3b82f6';
    facePath(ctx, cx, cy, fw, fh);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 3;
    ctx.stroke();

    if (progress > 0) {
      ctx.save();
      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + (2 * Math.PI * Math.min(progress, 100) / 100);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, Math.max(fw, fh), startAngle, endAngle);
      ctx.closePath();
      ctx.clip();
      facePath(ctx, cx, cy, fw, fh);
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }
    rafRef.current = requestAnimationFrame(drawOval);
  }, [livenessState, progress, videoRef, facePath]);

  useEffect(() => {
    rafRef.current = requestAnimationFrame(drawOval);
    return () => cancelAnimationFrame(rafRef.current);
  }, [drawOval]);

  // WebSocket liveness
  useEffect(() => {
    if (!isReady) return;
    let cancelled = false;
    setLivenessState('CONNECTING');
    setLivenessHint('Connecting...');
    setProgress(0);

    const wsUrl = apiUrl.replace(/^http/, 'ws') + `/ws/liveness?api_key=${encodeURIComponent(apiKey)}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      if (cancelled) return;
      ws.send(JSON.stringify({ type: 'SET_CHALLENGES', challenges: challengesRef.current }));
      streamingRef.current = true;
      startStreaming(ws);
    };

    ws.onmessage = (event) => {
      if (cancelled) return;
      try {
        const msg = JSON.parse(event.data);
        if (msg.state === 'CONNECTED') {
          setLivenessState('CENTERING');
          setLivenessHint('Position your face in the frame');
          return;
        }
        setLivenessState(msg.state as LivenessState);
        if (msg.instruction) setLivenessHint(msg.instruction);
        if (typeof msg.progress === 'number') setProgress(msg.progress);
        // Flash color overlay — server sends color during FLASH stages
        setFlashColor(msg.flash_color || null);
        if (msg.state === 'DONE') {
          streamingRef.current = false;
          handleLivenessDone(msg.session_id);
        }
      } catch {}
    };

    ws.onerror = () => { if (!cancelled) setLivenessHint('Connection error...'); };
    ws.onclose = () => { streamingRef.current = false; };

    return () => { cancelled = true; streamingRef.current = false; ws.close(); wsRef.current = null; };
  }, [isReady, apiUrl, apiKey]);

  const startStreaming = (ws: WebSocket) => {
    const canvas = document.createElement('canvas');
    const send = () => {
      if (!streamingRef.current || ws.readyState !== WebSocket.OPEN) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        canvas.width = 640; canvas.height = 480;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, 640, 480);
          canvas.toBlob((blob) => {
            if (blob && streamingRef.current && ws.readyState === WebSocket.OPEN) {
              blob.arrayBuffer().then(buf => {
                if (streamingRef.current && ws.readyState === WebSocket.OPEN) ws.send(buf);
              });
            }
          }, 'image/jpeg', 0.8);
        }
      }
      setTimeout(() => requestAnimationFrame(send), 200);
    };
    requestAnimationFrame(send);
  };

  const handleLivenessDone = async (wsSessionId: string) => {
    const blob = await captureFrame();
    stopCamera();
    streamingRef.current = false;
    wsRef.current?.close();
    wsRef.current = null;
    cancelAnimationFrame(rafRef.current);
    if (blob) {
      onComplete(blob, wsSessionId);
    } else {
      onError('Failed to capture selfie frame');
    }
  };

  // Cleanup — stop camera, WebSocket, speech, animation on unmount
  useEffect(() => {
    return () => {
      streamingRef.current = false;
      stopCamera();
      wsRef.current?.close();
      wsRef.current = null;
      window.speechSynthesis?.cancel();
      cancelAnimationFrame(rafRef.current);
    };
  }, [stopCamera]);

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      background: flashColor ? flashColor : 'rgba(0,0,0,0.7)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      color: '#fff',
      transition: 'background 0.15s ease',
    }}>
      <div style={{
        position: 'relative', background: '#000', overflow: 'hidden',
        width: '100%', maxWidth: 480, borderRadius: 20,
        aspectRatio: '3/4', maxHeight: '80vh',
      }}>
        {showCloseButton && onClose && (
          <button onClick={onClose} style={{ position: 'absolute', top: 12, right: 12, zIndex: 100, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '50%', width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#fff' }}>
            <X size={18} />
          </button>
        )}

        <video ref={videoRef} autoPlay playsInline muted
          style={{
            position: 'absolute', inset: 0, width: '100%', height: '100%',
            objectFit: 'cover',
            transform: isMirrored ? 'scaleX(-1)' : 'none',
          }} />

        <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 5 }} />

        {/* Hint area */}
        <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 10, padding: '0 16px 24px', background: 'linear-gradient(transparent, rgba(0,0,0,0.75))', textAlign: 'center', pointerEvents: 'none' }}>
          <motion.div key={livenessState + '-avatar'} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
            style={{ fontSize: 40, marginBottom: 6, lineHeight: 1 }}>
            {AVATAR_HINTS[livenessState]?.emoji || (livenessState === 'CAPTURED' || livenessState === 'DONE' ? '✅' : '🙂')}
          </motion.div>

          <motion.p key={livenessState} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
            style={{ fontSize: 16, fontWeight: 700, margin: '0 0 10px',
              color: livenessState === 'NO_FACE' || livenessState === 'SPOOF_DETECTED' ? '#f87171'
                : livenessState === 'CAPTURED' || livenessState === 'DONE' ? '#4ade80'
                : '#fff',
            }}>
            {AVATAR_HINTS[livenessState]?.instruction || livenessHint}
          </motion.p>

          <div style={{ width: 'min(70%, 220px)', height: 10, borderRadius: 5, background: 'rgba(255,255,255,0.2)', overflow: 'hidden', margin: '0 auto' }}>
            <div style={{
              height: '100%', borderRadius: 5,
              background: progress >= 100 ? '#22c55e' : '#3b82f6',
              width: `${progress}%`,
              transition: 'width 0.4s ease, background 0.3s ease',
            }} />
          </div>

          {(livenessState === 'CAPTURED' || livenessState === 'DONE') && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, color: '#4ade80', fontSize: 14, fontWeight: 700, marginTop: 10 }}>
              <CheckCircle size={16} /> Liveness verified
            </div>
          )}
        </div>

        {/* Loading overlay */}
        {(cameraLoading || livenessState === 'CONNECTING') && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.8)', zIndex: 20, flexDirection: 'column', gap: 12 }}>
            <Loader size={36} className="animate-spin" style={{ color: '#3b82f6' }} />
            <p style={{ fontSize: 14, color: '#9ca3af' }}>Connecting to server...</p>
          </div>
        )}
      </div>
    </div>
  );
};
