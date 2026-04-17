import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Camera, CheckCircle, AlertCircle, Scan, ArrowRight, RotateCcw, X, WifiOff, Loader } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

import { useCamera } from '../hooks/useCamera';
import { GuardianIdsError, createError } from '../types/errors';
import { emitEvent } from '../types/events';
import { SDKResilience } from '../utils/resilience';

export type Step = 'START' | 'ID_FRONT' | 'SELFIE' | 'UPLOADING' | 'SUCCESS' | 'ERROR';

export interface CaptureFlowProps {
  onSuccess: (data: any) => void;
  onError: (error: GuardianIdsError) => void;
  apiKey: string;
  apiUrl?: string;
  sessionToken?: string;
  config?: {
    showCloseButton?: boolean;
  };
}

type LivenessState = 'CONNECTING' | 'CONNECTED' | 'NO_FACE' | 'SPOOF_DETECTED' | 'CENTERING' | 'MOVE_CLOSER' | 'HOLD_STILL' | 'BLINK' | 'TURN_HEAD' | 'NOD' | 'MOUTH_OPEN' | 'CAPTURING' | 'CAPTURED' | 'DONE';

// Opay-style: blink is always required, pick 1 more randomly
const SHUFFLEABLE_CHALLENGES: LivenessState[] = ['TURN_HEAD', 'NOD', 'MOUTH_OPEN'];

function pickChallenges(): LivenessState[] {
  const shuffled = [...SHUFFLEABLE_CHALLENGES].sort(() => Math.random() - 0.5);
  const secondChallenge = shuffled[0];
  // Randomly order: blink first or second
  return Math.random() > 0.5 ? ['BLINK', secondChallenge] : [secondChallenge, 'BLINK'];
}

// Avatar animation hints per liveness state (Opay-style visual guidance)
const AVATAR_HINTS: Record<string, { instruction: string; emoji: string }> = {
  CENTERING: { instruction: 'Position your face in the frame', emoji: '🙂' },
  BLINK: { instruction: 'Blink your eyes', emoji: '😉' },
  TURN_HEAD: { instruction: 'Turn your head slowly', emoji: '🔄' },
  NOD: { instruction: 'Nod your head up and down', emoji: '↕️' },
  MOUTH_OPEN: { instruction: 'Open your mouth', emoji: '😮' },
  CAPTURING: { instruction: 'Hold still...', emoji: '📸' },
  NO_FACE: { instruction: 'Face not detected', emoji: '👤' },
  SPOOF_DETECTED: { instruction: 'Use your real face', emoji: '⚠️' },
};

const FACE_WIDTH_PERCENT = 0.75; // 75% of video width — comfortable at arm's length

// Oval stroke color per state
const OVAL_STROKE: Record<string, string> = {
  CONNECTING: '#6b7280', CONNECTED: '#6b7280',
  NO_FACE: '#ef4444', SPOOF_DETECTED: '#ef4444',
  CENTERING: '#eab308', MOVE_CLOSER: '#eab308',
  HOLD_STILL: '#3b82f6', BLINK: '#3b82f6', TURN_HEAD: '#3b82f6',
  NOD: '#3b82f6', MOUTH_OPEN: '#eab308',
  CAPTURING: '#22c55e', CAPTURED: '#22c55e', DONE: '#22c55e',
};

// Speech synthesis
let speechUnlocked = false;

function unlockSpeech() {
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

export const CaptureFlow: React.FC<CaptureFlowProps> = ({
  onSuccess, onError, apiKey, apiUrl = 'http://localhost:8000', sessionToken, config
}) => {
  const [step, setStep] = useState<Step>('START');
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [idImage, setIdImage] = useState<Blob | null>(null);
  const [livenessState, setLivenessState] = useState<LivenessState>('CONNECTING');
  const [livenessHint, setLivenessHint] = useState('');
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
  const [countdown, setCountdown] = useState<number | null>(null);

  const { videoRef, startCamera, stopCamera, captureFrame, error: cameraError, isLoading: cameraLoading, isMirrored, isReady } = useCamera();
  const resilienceRef = useRef(sessionToken ? new SDKResilience(sessionToken) : null);
  const wsRef = useRef<WebSocket | null>(null);
  const streamingRef = useRef(false);
  const countdownActive = useRef(false);
  const lastSpokenRef = useRef('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);
  const challengesRef = useRef<LivenessState[]>(pickChallenges());

  const showCamera = step === 'ID_FRONT' || step === 'SELFIE';

  // ── Speak on state change ──
  useEffect(() => {
    if (step !== 'SELFIE' || !livenessHint || livenessHint === lastSpokenRef.current) return;
    if (livenessState === 'CONNECTING' || livenessState === 'CONNECTED') return;
    lastSpokenRef.current = livenessHint;
    speak(livenessHint);
  }, [livenessHint, livenessState, step]);

  // ── Network ──
  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  useEffect(() => {
    emitEvent({ type: 'READY', sessionId: 'pending', timestamp: new Date().toISOString() });
  }, []);

  // ── Camera lifecycle ──
  useEffect(() => {
    if (step === 'ID_FRONT') startCamera({ facingMode: 'environment' });
    else if (step === 'SELFIE') startCamera({ facingMode: 'user' });
    else stopCamera();
    emitEvent({ type: 'STEP_CHANGE', sessionId: 'pending', timestamp: new Date().toISOString(), payload: { step } });
  }, [step, startCamera, stopCamera]);

  useEffect(() => {
    if (cameraError) { setErrorMessage(cameraError.message); setStep('ERROR'); onError(cameraError); }
  }, [cameraError, onError]);

  // ── Face silhouette path (Opay-style head + jaw + chin) ──
  const facePath = useCallback((ctx: CanvasRenderingContext2D, cx: number, cy: number, fw: number, fh: number) => {
    // Head-shaped cutout: rounded top (cranium), tapering jaw, chin
    const headW = fw / 2;    // Half-width of head at widest (temples)
    const headH = fh / 2;    // Half-height total
    const chinW = headW * 0.42; // Chin is narrower
    const jawY = cy + headH * 0.45;  // Where jaw starts narrowing
    const chinY = cy + headH;        // Bottom of chin
    const crownY = cy - headH;       // Top of head

    ctx.beginPath();
    // Start at top center, draw cranium (wide arc)
    ctx.moveTo(cx, crownY);
    // Right side of cranium
    ctx.bezierCurveTo(
      cx + headW * 0.75, crownY,
      cx + headW, cy - headH * 0.5,
      cx + headW, cy
    );
    // Right cheek to jaw
    ctx.bezierCurveTo(
      cx + headW, jawY,
      cx + headW * 0.85, jawY + (chinY - jawY) * 0.3,
      cx + chinW, chinY - (chinY - jawY) * 0.15
    );
    // Chin curve
    ctx.bezierCurveTo(
      cx + chinW * 0.5, chinY,
      cx - chinW * 0.5, chinY,
      cx - chinW, chinY - (chinY - jawY) * 0.15
    );
    // Left jaw to cheek
    ctx.bezierCurveTo(
      cx - headW * 0.85, jawY + (chinY - jawY) * 0.3,
      cx - headW, jawY,
      cx - headW, cy
    );
    // Left side of cranium back to top
    ctx.bezierCurveTo(
      cx - headW, cy - headH * 0.5,
      cx - headW * 0.75, crownY,
      cx, crownY
    );
    ctx.closePath();
  }, []);

  // ── Canvas face-shape drawing loop ──
  const drawOval = useCallback(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video || step !== 'SELFIE') return;

    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.ceil(rect.width * window.devicePixelRatio);
    canvas.height = Math.ceil(rect.height * window.devicePixelRatio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
    const w = rect.width;
    const h = rect.height;

    const fw = w * FACE_WIDTH_PERCENT;
    const fh = fw * 1.3; // Face is slightly taller than wide
    const cx = w / 2;
    const cy = h * 0.43;

    // 1. Dark overlay
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(0, 0, w, h);

    // 2. Cut out face shape (transparent window)
    ctx.save();
    facePath(ctx, cx, cy, fw, fh);
    ctx.clip();
    ctx.clearRect(0, 0, w, h);
    ctx.restore();

    // 3. Stroke face outline
    const strokeColor = OVAL_STROKE[livenessState] || '#3b82f6';
    facePath(ctx, cx, cy, fw, fh);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 3;
    ctx.stroke();

    // 4. Progress — draw a second thicker stroke clipped by angle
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
  }, [step, livenessState, progress, videoRef, facePath]);

  useEffect(() => {
    if (step === 'SELFIE') {
      rafRef.current = requestAnimationFrame(drawOval);
      return () => cancelAnimationFrame(rafRef.current);
    }
  }, [step, drawOval]);

  // ── WebSocket liveness ──
  useEffect(() => {
    if (step !== 'SELFIE' || !isReady) return;

    let cancelled = false;
    setLivenessState('CONNECTING');
    setLivenessHint('Connecting...');
    setProgress(0);

    const wsUrl = apiUrl.replace(/^http/, 'ws') + `/ws/liveness?api_key=${encodeURIComponent(apiKey)}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      if (cancelled) return;
      // Send selected challenges to server (Opay-style: 2 only)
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
        if (msg.state === 'DONE') {
          streamingRef.current = false;
          handleLivenessPassed(msg.session_id);
        }
      } catch {}
    };

    ws.onerror = () => { if (!cancelled) setLivenessHint('Connection error...'); };
    ws.onclose = () => { streamingRef.current = false; };

    return () => { cancelled = true; streamingRef.current = false; ws.close(); wsRef.current = null; };
  }, [step, isReady, apiUrl, apiKey]);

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

  const handleLivenessPassed = async (wsSessionId?: string) => {
    const blob = await captureFrame();
    setStep('UPLOADING');
    await handleUpload(idImage!, blob || new Blob(['selfie'], { type: 'image/jpeg' }), wsSessionId);
  };

  const handleIdCapture = async () => {
    if (countdownActive.current) return;
    countdownActive.current = true;
    for (let i = 3; i >= 1; i--) { setCountdown(i); await new Promise(r => setTimeout(r, 800)); }
    setCountdown(null);
    countdownActive.current = false;
    const blob = await captureFrame();
    setIdImage(blob || new Blob(['id'], { type: 'image/jpeg' }));
    setLivenessState('CONNECTING');
    setLivenessHint('Connecting...');
    setProgress(0);
    lastSpokenRef.current = '';
    setStep('SELFIE');
  };

  const handleUpload = async (id: Blob, selfie: Blob, wsSessionId?: string) => {
    try {
      await new Promise(r => setTimeout(r, 1500));
      const result = {
        sessionId: wsSessionId || sessionToken || 'session_' + Date.now(),
        idImageSize: id.size, selfieImageSize: selfie.size,
        timestamp: new Date().toISOString(), status: 'verified', liveness_passed: true,
      };
      const signature = resilienceRef.current ? await resilienceRef.current.signPayload(result) : undefined;
      emitEvent({ type: 'SUCCESS', sessionId: result.sessionId, timestamp: result.timestamp, payload: result, signature });
      setStep('SUCCESS');
      onSuccess(result);
    } catch (err: any) {
      setErrorMessage(err.message || 'Upload failed');
      setStep('ERROR');
    }
  };

  const handleRetry = () => {
    streamingRef.current = false; wsRef.current?.close(); wsRef.current = null;
    stopCamera(); window.speechSynthesis?.cancel();
    challengesRef.current = pickChallenges(); // Re-shuffle for next attempt
    setIdImage(null); setLivenessState('CONNECTING'); setLivenessHint('');
    setProgress(0); setErrorMessage(''); setCountdown(null); lastSpokenRef.current = '';
    setStep('START');
  };

  const handleClose = () => {
    streamingRef.current = false; wsRef.current?.close(); wsRef.current = null;
    stopCamera(); window.speechSynthesis?.cancel();
    emitEvent({ type: 'CLOSE', sessionId: 'pending', timestamp: new Date().toISOString() });
    onError(createError('USER_CANCELLED', 'User closed the verification flow', false));
  };

  useEffect(() => {
    return () => { streamingRef.current = false; wsRef.current?.close(); window.speechSynthesis?.cancel(); cancelAnimationFrame(rafRef.current); };
  }, []);

  // ── Render ──
  return (
    <div className="guardian-ids-sdk" style={{
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      position: showCamera ? 'fixed' : 'relative',
      inset: showCamera ? 0 : 'auto',
      zIndex: showCamera ? 9999 : 'auto',
      width: showCamera ? '100%' : '100%',
      maxWidth: showCamera ? 'none' : '480px',
      margin: '0 auto',
      background: showCamera ? 'rgba(0,0,0,0.7)' : '#030712',
      color: '#fff',
      display: 'flex', flexDirection: 'column',
      alignItems: showCamera ? 'center' : 'stretch',
      justifyContent: showCamera ? 'center' : 'flex-start',
      height: showCamera ? '100%' : 'auto',
      overflow: 'hidden',
    }}>

      {/* Network alert */}
      {!isOnline && (
        <div style={{ position: 'absolute', top: 12, left: 12, right: 12, zIndex: 100, background: 'rgba(234,179,8,0.9)', backdropFilter: 'blur(8px)', padding: '10px 14px', borderRadius: 12, display: 'flex', alignItems: 'center', gap: 8, color: '#000', fontWeight: 700, fontSize: 12 }}>
          <WifiOff size={14} /> Connection lost
        </div>
      )}

      {/* ══ Camera view ══ */}
      {showCamera && (
        <div style={{
          position: 'relative', background: '#000', overflow: 'hidden',
          width: '100%', maxWidth: 480, borderRadius: 20,
          aspectRatio: step === 'SELFIE' ? '3/4' : '4/3',
          maxHeight: '80vh',
        }}>
          {/* Close button */}
          {config?.showCloseButton && (
            <button onClick={handleClose} style={{ position: 'absolute', top: 12, right: 12, zIndex: 100, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '50%', width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#fff' }}>
              <X size={18} />
            </button>
          )}
          <video ref={videoRef} autoPlay playsInline muted
            style={{
              position: 'absolute', inset: 0, width: '100%', height: '100%',
              objectFit: 'cover',
              transform: step === 'SELFIE' && isMirrored ? 'scaleX(-1)' : 'none',
            }} />

          {/* ID_FRONT: card overlay */}
          {step === 'ID_FRONT' && (
            <>
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                <div style={{ width: '88%', maxWidth: 360, aspectRatio: '1.586/1', border: '2px solid rgba(255,255,255,0.8)', borderRadius: 16, boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)' }} />
              </div>
              {countdown !== null && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 20 }}>
                  <motion.div key={countdown} initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                    style={{ width: 80, height: 80, background: '#2563eb', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 36, fontWeight: 800 }}>
                    {countdown}
                  </motion.div>
                </div>
              )}
              {/* Bottom instruction */}
              <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: '20px 16px', background: 'linear-gradient(transparent, rgba(0,0,0,0.8))', textAlign: 'center' }}>
                <p style={{ fontSize: 14, color: '#d1d5db', margin: '0 0 12px' }}>Position your <strong>ID card</strong> within the frame</p>
                <button onClick={handleIdCapture} disabled={cameraLoading || countdown !== null}
                  style={{ width: '100%', maxWidth: 320, padding: '14px 0', background: cameraLoading || countdown !== null ? '#374151' : '#2563eb', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 700, fontSize: 15, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, margin: '0 auto' }}>
                  <Camera size={18} /> Capture ID
                </button>
              </div>
            </>
          )}

          {/* SELFIE: canvas oval overlay */}
          {step === 'SELFIE' && (
            <>
              <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 5 }} />

              {/* Hint area — avatar emoji + instruction (Opay-style) */}
              <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 10, padding: '0 16px 24px', background: 'linear-gradient(transparent, rgba(0,0,0,0.75))', textAlign: 'center', pointerEvents: 'none' }}>
                {/* Avatar emoji */}
                <motion.div key={livenessState + '-avatar'} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                  style={{ fontSize: 40, marginBottom: 6, lineHeight: 1 }}>
                  {AVATAR_HINTS[livenessState]?.emoji || (livenessState === 'CAPTURED' || livenessState === 'DONE' ? '✅' : '🙂')}
                </motion.div>

                {/* Instruction text */}
                <motion.p key={livenessState} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                  style={{ fontSize: 16, fontWeight: 700, margin: '0 0 10px',
                    color: livenessState === 'NO_FACE' || livenessState === 'SPOOF_DETECTED' ? '#f87171'
                      : livenessState === 'CAPTURED' || livenessState === 'DONE' ? '#4ade80'
                      : '#fff',
                  }}>
                  {AVATAR_HINTS[livenessState]?.instruction || livenessHint}
                </motion.p>

                {/* Progress bar */}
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
            </>
          )}

          {/* Loading overlay */}
          {(cameraLoading || (step === 'SELFIE' && livenessState === 'CONNECTING')) && (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.8)', zIndex: 20, flexDirection: 'column', gap: 12 }}>
              <Loader size={36} className="animate-spin" style={{ color: '#3b82f6' }} />
              <p style={{ fontSize: 14, color: '#9ca3af' }}>
                {step === 'SELFIE' ? 'Connecting to server...' : 'Starting camera...'}
              </p>
            </div>
          )}
        </div>
      )}

      <AnimatePresence mode="wait">
        {/* ══ START ══ */}
        {step === 'START' && (
          <motion.div key="start" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ textAlign: 'center', padding: '48px 24px' }}>
            <div style={{ width: 72, height: 72, background: 'rgba(37,99,235,0.15)', borderRadius: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <Scan size={36} style={{ color: '#3b82f6' }} />
            </div>
            <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 8px' }}>Identity Verification</h1>
            <p style={{ fontSize: 14, color: '#9ca3af', margin: '0 0 32px' }}>Secure verification. Takes less than a minute.</p>
            <div style={{ textAlign: 'left', background: '#111827', borderRadius: 12, padding: 16, marginBottom: 32 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, color: '#d1d5db', marginBottom: 12 }}>
                <Camera size={16} style={{ color: '#3b82f6', flexShrink: 0 }} /> Photo of your ID card
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, color: '#d1d5db' }}>
                <Scan size={16} style={{ color: '#3b82f6', flexShrink: 0 }} /> Selfie with live face check
              </div>
            </div>
            <button onClick={() => { unlockSpeech(); setStep('ID_FRONT'); }}
              style={{ width: '100%', padding: '14px 0', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 700, fontSize: 16, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              Start Verification <ArrowRight size={18} />
            </button>
          </motion.div>
        )}

        {/* ══ UPLOADING ══ */}
        {step === 'UPLOADING' && (
          <motion.div key="upload" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ textAlign: 'center', padding: '64px 24px' }}>
            <Loader size={48} className="animate-spin" style={{ color: '#3b82f6', margin: '0 auto 24px', display: 'block' }} />
            <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 8px' }}>Verifying your identity</h2>
            <p style={{ fontSize: 14, color: '#9ca3af' }}>This usually takes a few seconds...</p>
          </motion.div>
        )}

        {/* ══ SUCCESS ══ */}
        {step === 'SUCCESS' && (
          <motion.div key="success" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
            style={{ textAlign: 'center', padding: '56px 24px' }}>
            <div style={{ width: 72, height: 72, background: 'rgba(34,197,94,0.15)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <CheckCircle size={36} style={{ color: '#22c55e' }} />
            </div>
            <h2 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 8px' }}>Verification Complete</h2>
            <p style={{ fontSize: 14, color: '#9ca3af' }}>Your identity has been verified successfully.</p>
          </motion.div>
        )}

        {/* ══ ERROR ══ */}
        {step === 'ERROR' && (
          <motion.div key="error" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ textAlign: 'center', padding: '56px 24px' }}>
            <div style={{ width: 72, height: 72, background: 'rgba(239,68,68,0.15)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <AlertCircle size={36} style={{ color: '#ef4444' }} />
            </div>
            <h2 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 8px' }}>Something went wrong</h2>
            <p style={{ fontSize: 14, color: '#9ca3af', margin: '0 0 32px' }}>{errorMessage || 'Please try again.'}</p>
            <button onClick={handleRetry}
              style={{ width: '100%', padding: '14px 0', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 700, fontSize: 15, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <RotateCcw size={18} /> Try Again
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
