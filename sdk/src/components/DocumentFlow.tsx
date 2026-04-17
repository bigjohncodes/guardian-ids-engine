import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Camera, CheckCircle, AlertCircle, Scan, ArrowRight, RotateCcw, Loader, FileText, User, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

import { useCamera } from '../hooks/useCamera';
import { GuardianIdsError, createError } from '../types/errors';
import { emitEvent } from '../types/events';
import { LivenessSelfie, unlockSpeech } from './LivenessSelfie';
import { type FaceBbox } from '../utils/faceDetector';

export type DocumentStep = 'START' | 'ID_CAPTURE' | 'OCR_RESULT' | 'SELFIE' | 'FACE_MATCH' | 'SUCCESS' | 'NO_MATCH' | 'ERROR';

export interface DocumentFlowProps {
  onSuccess: (data: any) => void;
  onError: (error: GuardianIdsError) => void;
  apiKey: string;
  apiUrl?: string;
  config?: { showCloseButton?: boolean };
}

type ScanStatus = 'initializing' | 'scanning' | 'face_found' | 'processing' | 'done';

export const DocumentFlow: React.FC<DocumentFlowProps> = ({
  onSuccess, onError, apiKey, apiUrl = 'http://localhost:8000', config,
}) => {
  const [step, setStep] = useState<DocumentStep>('START');
  const [idImage, setIdImage] = useState<Blob | null>(null);
  const [ocrResult, setOcrResult] = useState<any>(null);
  const [idFacePreview, setIdFacePreview] = useState<string | null>(null);
  const [selfieBlob, setSelfieBlob] = useState<Blob | null>(null);
  const [matchResult, setMatchResult] = useState<any>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [sessionId, setSessionId] = useState('');

  // Scanning state
  const [scanStatus, setScanStatus] = useState<ScanStatus>('initializing');
  const [faceBbox, setFaceBbox] = useState<FaceBbox | null>(null);
  const [scanInstruction, setScanInstruction] = useState('Initializing...');

  const { videoRef, startCamera, stopCamera, captureFrame, error: cameraError, isLoading: cameraLoading, isReady } = useCamera();
  const wsRef = useRef<WebSocket | null>(null);
  const streamingRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);
  const scanDoneRef = useRef(false);

  const showCamera = step === 'ID_CAPTURE';

  // Camera lifecycle
  useEffect(() => {
    if (step === 'ID_CAPTURE') startCamera({ facingMode: 'environment' });
    else stopCamera();
  }, [step, startCamera, stopCamera]);

  useEffect(() => {
    if (cameraError) { setErrorMessage(cameraError.message); setStep('ERROR'); onError(cameraError); }
  }, [cameraError, onError]);

  // ── BlazeFace real-time face detection + canvas overlay ──
  const drawOverlay = useCallback(async () => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video || step !== 'ID_CAPTURE' || video.readyState < 2) {
      rafRef.current = requestAnimationFrame(drawOverlay);
      return;
    }

    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.ceil(rect.width * window.devicePixelRatio);
    canvas.height = Math.ceil(rect.height * window.devicePixelRatio);
    const ctx = canvas.getContext('2d');
    if (!ctx) { rafRef.current = requestAnimationFrame(drawOverlay); return; }

    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
    const w = rect.width;
    const h = rect.height;

    // Card frame guide
    const cardW = w * 0.88;
    const cardH = cardW / 1.586;
    const cardX = (w - cardW) / 2;
    const cardY = (h - cardH) / 2;

    // Dark overlay with card cutout
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 16);
    ctx.clip();
    ctx.clearRect(0, 0, w, h);
    ctx.restore();

    // Card border
    const borderColor = scanStatus === 'done' ? '#22c55e'
      : scanStatus === 'face_found' || scanStatus === 'processing' ? '#3b82f6'
      : 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 16);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Draw server-provided face bbox when detected
    if (faceBbox && (scanStatus === 'face_found' || scanStatus === 'processing' || scanStatus === 'done')) {
      const bx = faceBbox.x * w;
      const by = faceBbox.y * h;
      const bw = faceBbox.width * w;
      const bh = faceBbox.height * h;

      // Green bounding box on detected face
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(bx, by, bw, bh);
      ctx.setLineDash([]);

      // Corner markers
      const corner = 12;
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(bx, by + corner); ctx.lineTo(bx, by); ctx.lineTo(bx + corner, by);
      ctx.moveTo(bx + bw - corner, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + corner);
      ctx.moveTo(bx + bw, by + bh - corner); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw - corner, by + bh);
      ctx.moveTo(bx + corner, by + bh); ctx.lineTo(bx, by + bh); ctx.lineTo(bx, by + bh - corner);
      ctx.stroke();
    }

    // ID face preview thumbnail (when done)
    if (scanStatus === 'done' && idFacePreview) {
      const thumbSize = 56;
      const thumbX = w - thumbSize - 16;
      const thumbY = 16;
      ctx.save();
      ctx.beginPath();
      ctx.arc(thumbX + thumbSize / 2, thumbY + thumbSize / 2, thumbSize / 2, 0, Math.PI * 2);
      ctx.clip();
      // Draw a green circle background
      ctx.fillStyle = '#22c55e';
      ctx.fill();
      ctx.restore();
      // Border
      ctx.beginPath();
      ctx.arc(thumbX + thumbSize / 2, thumbY + thumbSize / 2, thumbSize / 2 + 2, 0, Math.PI * 2);
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    rafRef.current = requestAnimationFrame(drawOverlay);
  }, [step, scanStatus, idFacePreview, videoRef]);

  useEffect(() => {
    if (step === 'ID_CAPTURE') {
      rafRef.current = requestAnimationFrame(drawOverlay);
      return () => cancelAnimationFrame(rafRef.current);
    }
  }, [step, drawOverlay]);

  // ── WebSocket streaming to /ws/id-scan ──
  useEffect(() => {
    if (step !== 'ID_CAPTURE' || !isReady) return;

    let cancelled = false;
    scanDoneRef.current = false;
    setScanStatus('scanning');
    setScanInstruction('Point camera at your ID card');

    const wsUrl = apiUrl.replace(/^http/, 'ws') + `/ws/id-scan?api_key=${encodeURIComponent(apiKey)}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      if (cancelled) return;
      streamingRef.current = true;
      startIdStreaming(ws);
    };

    ws.onmessage = (event) => {
      if (cancelled) return;
      try {
        const msg = JSON.parse(event.data);
        if (msg.state === 'SCANNING') {
          if (scanStatus !== 'face_found') {
            setScanStatus('scanning');
            setScanInstruction(msg.instruction || 'Point camera at your ID card');
          }
        } else if (msg.state === 'FACE_FOUND') {
          setScanStatus('processing');
          setScanInstruction(msg.instruction || 'Face detected — scanning document...');
          if (msg.face_bbox) setFaceBbox(msg.face_bbox);
        } else if (msg.state === 'DONE') {
          scanDoneRef.current = true;
          streamingRef.current = false;
          setScanStatus('done');
          setScanInstruction('ID Scanned!');

          // Store results
          setSessionId(msg.session_id || '');
          setOcrResult(msg.ocr || null);
          setIdFacePreview(msg.id_face || null);

          // Capture the current frame as the ID image blob for face-match
          captureFrame().then((blob) => {
            setIdImage(blob || new Blob([], { type: 'image/jpeg' }));
          });

          emitEvent({ type: 'OCR_COMPLETE', sessionId: msg.session_id, timestamp: new Date().toISOString(), payload: msg });

          // Auto-transition to SELFIE after 1.5s
          setTimeout(() => {
            if (!cancelled) {
              unlockSpeech();
              setStep('SELFIE');
            }
          }, 1500);
        }
      } catch {}
    };

    ws.onerror = () => {
      if (!cancelled) setScanInstruction('Connection error — retrying...');
    };
    ws.onclose = () => { streamingRef.current = false; };

    return () => {
      cancelled = true;
      streamingRef.current = false;
      ws.close();
      wsRef.current = null;
    };
  }, [step, isReady, apiUrl, apiKey]);

  const startIdStreaming = (ws: WebSocket) => {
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
      // Stream at ~3fps for server scanning
      setTimeout(() => requestAnimationFrame(send), 300);
    };
    requestAnimationFrame(send);
  };

  const handleLivenessComplete = async (selfie: Blob, wsSessionId: string) => {
    setSelfieBlob(selfie);
    setStep('FACE_MATCH');
    await processFaceMatch(selfie, wsSessionId);
  };

  const processFaceMatch = async (selfie: Blob, wsSessionId?: string) => {
    try {
      const formData = new FormData();
      formData.append('reference_face', idImage!, 'id_card.jpg');
      formData.append('selfie', selfie, 'selfie.jpg');
      if (sessionId) formData.append('session_id', sessionId);
      const res = await fetch(`${apiUrl}/face-match`, {
        method: 'POST',
        headers: { 'X-API-Key': apiKey },
        body: formData,
      });
      if (!res.ok) throw new Error(`Face match failed: ${res.statusText}`);
      const data = await res.json();
      setMatchResult(data);
      emitEvent({ type: 'FACE_MATCH_COMPLETE', sessionId: data.session_id, timestamp: new Date().toISOString(), payload: data });
      if (data.is_match) {
        setStep('SUCCESS');
        onSuccess({ ...data, ocr: ocrResult, id_face: idFacePreview });
      } else {
        setMatchResult(data);
        setStep('NO_MATCH');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Face match failed');
      setStep('ERROR');
    }
  };

  const handleRetry = () => {
    stopCamera();
    streamingRef.current = false;
    wsRef.current?.close(); wsRef.current = null;
    scanDoneRef.current = false;
    setIdImage(null); setOcrResult(null); setIdFacePreview(null);
    setSelfieBlob(null); setMatchResult(null); setErrorMessage('');
    setScanStatus('initializing'); setFaceBbox(null);
    setStep('START');
  };

  const handleClose = () => {
    stopCamera();
    streamingRef.current = false;
    wsRef.current?.close(); wsRef.current = null;
    scanDoneRef.current = false;
    setScanStatus('initializing'); setFaceBbox(null);
    setStep('START');
  };

  // Cleanup
  useEffect(() => {
    return () => {
      streamingRef.current = false;
      wsRef.current?.close();
      cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // ── Render ──
  return (
    <div className="guardian-ids-sdk" style={{
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      position: showCamera ? 'fixed' : 'relative',
      inset: showCamera ? 0 : 'auto',
      zIndex: showCamera ? 9999 : 'auto',
      width: '100%', maxWidth: showCamera ? 'none' : '480px',
      margin: '0 auto', background: showCamera ? 'rgba(0,0,0,0.7)' : '#030712',
      color: '#fff', display: 'flex', flexDirection: 'column',
      alignItems: showCamera ? 'center' : 'stretch',
      justifyContent: showCamera ? 'center' : 'flex-start',
      height: showCamera ? '100%' : 'auto', overflow: 'hidden',
    }}>

      {/* Camera view for ID scanning */}
      {showCamera && (
        <div style={{
          position: 'relative', background: '#000', overflow: 'hidden',
          width: '100%', maxWidth: 480, borderRadius: 20,
          aspectRatio: '4/3', maxHeight: '80vh',
        }}>
          {/* Close button */}
          <button onClick={handleClose} style={{ position: 'absolute', top: 12, right: 12, zIndex: 100, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '50%', width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#fff' }}>
            <X size={18} />
          </button>

          <video ref={videoRef} autoPlay playsInline muted
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />

          {/* Canvas overlay — card frame + face bbox + feedback */}
          <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 5 }} />

          {/* ID face preview thumbnail when scanned */}
          {scanStatus === 'done' && idFacePreview && (
            <motion.div initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
              style={{ position: 'absolute', top: 12, right: 56, zIndex: 10 }}>
              <img src={idFacePreview} alt="ID Face" style={{ width: 52, height: 52, borderRadius: '50%', objectFit: 'cover', border: '3px solid #22c55e' }} />
            </motion.div>
          )}

          {/* Bottom feedback area */}
          <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 10, padding: '16px 16px 24px', background: 'linear-gradient(transparent, rgba(0,0,0,0.8))', textAlign: 'center' }}>
            {/* Scan status indicator */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 8 }}>
              {scanStatus === 'done' ? (
                <CheckCircle size={18} style={{ color: '#22c55e' }} />
              ) : scanStatus === 'processing' || scanStatus === 'face_found' ? (
                <Loader size={18} className="animate-spin" style={{ color: '#3b82f6' }} />
              ) : (
                <Scan size={18} style={{ color: '#9ca3af', animation: 'pulse 2s infinite' }} />
              )}
              <motion.p key={scanInstruction} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
                style={{
                  fontSize: 15, fontWeight: 700, margin: 0,
                  color: scanStatus === 'done' ? '#4ade80'
                    : scanStatus === 'face_found' || scanStatus === 'processing' ? '#60a5fa'
                    : '#d1d5db',
                }}>
                {scanInstruction}
              </motion.p>
            </div>

            {/* Progress dots */}
            <div style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
              {['scanning', 'face_found', 'processing', 'done'].map((s, i) => (
                <div key={s} style={{
                  width: 8, height: 8, borderRadius: '50%',
                  background: ['scanning', 'face_found', 'processing', 'done'].indexOf(scanStatus) >= i ? '#3b82f6' : '#374151',
                  transition: 'background 0.3s',
                }} />
              ))}
            </div>
          </div>

          {/* Loading overlay */}
          {(cameraLoading || scanStatus === 'initializing') && (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.8)', zIndex: 20, flexDirection: 'column', gap: 12 }}>
              <Loader size={36} className="animate-spin" style={{ color: '#3b82f6' }} />
              <p style={{ fontSize: 14, color: '#9ca3af' }}>Starting camera...</p>
            </div>
          )}
        </div>
      )}

      {/* Liveness selfie (fullscreen overlay) */}
      {step === 'SELFIE' && (
        <LivenessSelfie
          apiUrl={apiUrl}
          apiKey={apiKey}
          onComplete={handleLivenessComplete}
          onError={(msg) => { setErrorMessage(msg); setStep('ERROR'); }}
          onClose={handleClose}
          showCloseButton
        />
      )}

      <AnimatePresence mode="wait">
        {/* START */}
        {step === 'START' && (
          <motion.div key="start" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ textAlign: 'center', padding: '48px 24px' }}>
            <div style={{ width: 72, height: 72, background: 'rgba(37,99,235,0.15)', borderRadius: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <FileText size={36} style={{ color: '#3b82f6' }} />
            </div>
            <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 8px' }}>Document Verification</h1>
            <p style={{ fontSize: 14, color: '#9ca3af', margin: '0 0 32px' }}>Scan your ID card and verify your identity.</p>
            <div style={{ textAlign: 'left', background: '#111827', borderRadius: 12, padding: 16, marginBottom: 32 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, color: '#d1d5db', marginBottom: 12 }}>
                <Camera size={16} style={{ color: '#3b82f6', flexShrink: 0 }} /> Point camera at your ID card
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, color: '#d1d5db', marginBottom: 12 }}>
                <Scan size={16} style={{ color: '#3b82f6', flexShrink: 0 }} /> Auto-scans face and information
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, color: '#d1d5db' }}>
                <User size={16} style={{ color: '#3b82f6', flexShrink: 0 }} /> Verify your face with a selfie
              </div>
            </div>
            <button onClick={() => { unlockSpeech(); setStep('ID_CAPTURE'); }}
              style={{ width: '100%', padding: '14px 0', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 700, fontSize: 16, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              Start Verification <ArrowRight size={18} />
            </button>
          </motion.div>
        )}

        {/* OCR RESULT (fallback — only shown if user closes liveness and wants to review) */}
        {step === 'OCR_RESULT' && (
          <motion.div key="ocr-result" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ padding: '32px 24px' }}>
            <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 20px', textAlign: 'center' }}>Document Scanned</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 24 }}>
              {idFacePreview ? (
                <img src={idFacePreview} alt="ID Face" style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover', border: '2px solid #3b82f6' }} />
              ) : (
                <div style={{ width: 64, height: 64, borderRadius: '50%', background: '#1f2937', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid #374151' }}>
                  <User size={28} style={{ color: '#6b7280' }} />
                </div>
              )}
              <div>
                <p style={{ fontSize: 14, fontWeight: 600, margin: 0, color: idFacePreview ? '#4ade80' : '#f87171' }}>
                  {idFacePreview ? 'Face detected on ID' : 'No face detected on ID'}
                </p>
                <p style={{ fontSize: 12, color: '#9ca3af', margin: '2px 0 0' }}>
                  {idFacePreview ? 'This will be compared with your selfie' : 'Try rescanning with better lighting'}
                </p>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <button onClick={() => setStep('ID_CAPTURE')}
                style={{ flex: 1, padding: '12px 0', background: '#1f2937', color: '#d1d5db', border: '1px solid #374151', borderRadius: 12, fontWeight: 600, fontSize: 14, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                <RotateCcw size={16} /> Rescan
              </button>
              <button onClick={() => { unlockSpeech(); setStep('SELFIE'); }} disabled={!idFacePreview}
                style={{ flex: 2, padding: '12px 0', background: idFacePreview ? '#2563eb' : '#374151', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 700, fontSize: 14, cursor: idFacePreview ? 'pointer' : 'not-allowed', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                Continue <ArrowRight size={16} />
              </button>
            </div>
          </motion.div>
        )}

        {/* FACE MATCH (loading) */}
        {step === 'FACE_MATCH' && (
          <motion.div key="face-match" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ textAlign: 'center', padding: '64px 24px' }}>
            <Loader size={48} className="animate-spin" style={{ color: '#3b82f6', margin: '0 auto 24px', display: 'block' }} />
            <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 8px' }}>Comparing faces</h2>
            <p style={{ fontSize: 14, color: '#9ca3af' }}>Matching your selfie to the ID card photo...</p>
          </motion.div>
        )}

        {/* SUCCESS */}
        {step === 'SUCCESS' && (
          <motion.div key="success" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
            style={{ textAlign: 'center', padding: '56px 24px' }}>
            <div style={{ width: 72, height: 72, background: 'rgba(34,197,94,0.15)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <CheckCircle size={36} style={{ color: '#22c55e' }} />
            </div>
            <h2 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 8px' }}>Verification Complete</h2>
            <p style={{ fontSize: 14, color: '#9ca3af', margin: '0 0 8px' }}>Your identity has been verified successfully.</p>
            {matchResult?.score != null && (
              <p style={{ fontSize: 16, fontWeight: 700, color: '#4ade80' }}>
                Match Score: {Math.round(matchResult.score * 100)}%
              </p>
            )}
          </motion.div>
        )}

        {/* NO MATCH */}
        {step === 'NO_MATCH' && (
          <motion.div key="no-match" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ textAlign: 'center', padding: '56px 24px' }}>
            <div style={{ width: 72, height: 72, background: 'rgba(234,179,8,0.15)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <AlertCircle size={36} style={{ color: '#eab308' }} />
            </div>
            <h2 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 8px' }}>Faces Don't Match</h2>
            <p style={{ fontSize: 14, color: '#9ca3af', margin: '0 0 8px' }}>Your selfie does not match the ID card photo.</p>
            {matchResult?.score != null && (
              <p style={{ fontSize: 16, fontWeight: 700, color: '#eab308', margin: '0 0 24px' }}>
                Similarity: {Math.round(matchResult.score * 100)}%
              </p>
            )}
            <div style={{ display: 'flex', gap: 12 }}>
              <button onClick={() => setStep('ID_CAPTURE')}
                style={{ flex: 1, padding: '12px 0', background: '#1f2937', color: '#d1d5db', border: '1px solid #374151', borderRadius: 12, fontWeight: 600, fontSize: 14, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                <RotateCcw size={16} /> Rescan ID
              </button>
              <button onClick={() => setStep('SELFIE')}
                style={{ flex: 1, padding: '12px 0', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 700, fontSize: 14, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                Retake Selfie
              </button>
            </div>
          </motion.div>
        )}

        {/* ERROR */}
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
