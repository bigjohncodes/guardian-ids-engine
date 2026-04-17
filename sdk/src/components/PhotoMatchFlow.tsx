import React, { useState, useRef } from 'react';
import { CheckCircle, AlertCircle, ArrowRight, RotateCcw, Loader, Upload, User, Image as ImageIcon } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

import { GuardianIdsError, createError } from '../types/errors';
import { emitEvent } from '../types/events';
import { LivenessSelfie, unlockSpeech } from './LivenessSelfie';

export type PhotoMatchStep = 'START' | 'PHOTO_UPLOAD' | 'SELFIE' | 'FACE_MATCH' | 'SUCCESS' | 'NO_MATCH' | 'ERROR';

export interface PhotoMatchFlowProps {
  onSuccess: (data: any) => void;
  onError: (error: GuardianIdsError) => void;
  apiKey: string;
  apiUrl?: string;
  config?: { showCloseButton?: boolean };
}

export const PhotoMatchFlow: React.FC<PhotoMatchFlowProps> = ({
  onSuccess, onError, apiKey, apiUrl = 'http://localhost:8000', config,
}) => {
  const [step, setStep] = useState<PhotoMatchStep>('START');
  const [uploadedImage, setUploadedImage] = useState<Blob | null>(null);
  const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);
  const [selfieBlob, setSelfieBlob] = useState<Blob | null>(null);
  const [matchResult, setMatchResult] = useState<any>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadedImage(file);
    const reader = new FileReader();
    reader.onload = () => setUploadedPreview(reader.result as string);
    reader.readAsDataURL(file);
  };

  const handleLivenessComplete = async (selfie: Blob, wsSessionId: string) => {
    setSelfieBlob(selfie);
    setStep('FACE_MATCH');
    await processFaceMatch(selfie);
  };

  const processFaceMatch = async (selfie: Blob) => {
    try {
      const formData = new FormData();
      formData.append('reference_face', uploadedImage!, 'reference.jpg');
      formData.append('selfie', selfie, 'selfie.jpg');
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
        onSuccess(data);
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
    setUploadedImage(null); setUploadedPreview(null);
    setSelfieBlob(null); setMatchResult(null); setErrorMessage('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    setStep('START');
  };

  return (
    <div className="guardian-ids-sdk" style={{
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      position: 'relative', width: '100%', maxWidth: '480px', margin: '0 auto',
      background: '#030712', color: '#fff', display: 'flex', flexDirection: 'column',
      overflow: 'hidden',
    }}>

      {/* Hidden file input */}
      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileSelect}
        style={{ display: 'none' }} />

      {/* Liveness selfie (fullscreen overlay) */}
      {step === 'SELFIE' && (
        <LivenessSelfie
          apiUrl={apiUrl}
          apiKey={apiKey}
          onComplete={handleLivenessComplete}
          onError={(msg) => { setErrorMessage(msg); setStep('ERROR'); }}
          onClose={() => { setStep('PHOTO_UPLOAD'); }}
          showCloseButton={config?.showCloseButton}
        />
      )}

      <AnimatePresence mode="wait">
        {/* START */}
        {step === 'START' && (
          <motion.div key="start" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ textAlign: 'center', padding: '48px 24px' }}>
            <div style={{ width: 72, height: 72, background: 'rgba(37,99,235,0.15)', borderRadius: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <ImageIcon size={36} style={{ color: '#3b82f6' }} />
            </div>
            <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 8px' }}>Photo Match</h1>
            <p style={{ fontSize: 14, color: '#9ca3af', margin: '0 0 32px' }}>Upload a photo and verify it matches your face.</p>
            <div style={{ textAlign: 'left', background: '#111827', borderRadius: 12, padding: 16, marginBottom: 32 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, color: '#d1d5db', marginBottom: 12 }}>
                <Upload size={16} style={{ color: '#3b82f6', flexShrink: 0 }} /> Upload a reference photo
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, color: '#d1d5db' }}>
                <User size={16} style={{ color: '#3b82f6', flexShrink: 0 }} /> Take a live selfie to verify
              </div>
            </div>
            <button onClick={() => { unlockSpeech(); setStep('PHOTO_UPLOAD'); }}
              style={{ width: '100%', padding: '14px 0', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 700, fontSize: 16, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              Get Started <ArrowRight size={18} />
            </button>
          </motion.div>
        )}

        {/* PHOTO UPLOAD */}
        {step === 'PHOTO_UPLOAD' && (
          <motion.div key="photo-upload" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ padding: '32px 24px' }}>
            <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 8px', textAlign: 'center' }}>Upload Reference Photo</h2>
            <p style={{ fontSize: 14, color: '#9ca3af', margin: '0 0 24px', textAlign: 'center' }}>
              Upload a clear photo with a visible face
            </p>

            {/* Upload area */}
            {!uploadedPreview ? (
              <button onClick={() => fileInputRef.current?.click()}
                style={{
                  width: '100%', padding: '48px 24px', background: '#111827',
                  border: '2px dashed #374151', borderRadius: 16, cursor: 'pointer',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12,
                  color: '#9ca3af', marginBottom: 24,
                }}>
                <Upload size={40} style={{ color: '#3b82f6' }} />
                <span style={{ fontSize: 15, fontWeight: 600, color: '#d1d5db' }}>Tap to upload a photo</span>
                <span style={{ fontSize: 12 }}>JPG, PNG supported</span>
              </button>
            ) : (
              <div style={{ marginBottom: 24, textAlign: 'center' }}>
                <img src={uploadedPreview} alt="Uploaded" style={{
                  maxWidth: '100%', maxHeight: 240, borderRadius: 12,
                  border: '2px solid #3b82f6', objectFit: 'contain',
                }} />
                <button onClick={() => { setUploadedImage(null); setUploadedPreview(null); if (fileInputRef.current) fileInputRef.current.value = ''; }}
                  style={{ marginTop: 12, background: 'none', border: 'none', color: '#9ca3af', fontSize: 13, cursor: 'pointer', textDecoration: 'underline' }}>
                  Change photo
                </button>
              </div>
            )}

            {/* Continue button */}
            <button onClick={() => { unlockSpeech(); setStep('SELFIE'); }} disabled={!uploadedImage}
              style={{
                width: '100%', padding: '14px 0',
                background: uploadedImage ? '#2563eb' : '#374151',
                color: '#fff', border: 'none', borderRadius: 12, fontWeight: 700,
                fontSize: 15, cursor: uploadedImage ? 'pointer' : 'not-allowed',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              }}>
              Continue to Face Verification <ArrowRight size={16} />
            </button>
          </motion.div>
        )}

        {/* FACE MATCH (loading) */}
        {step === 'FACE_MATCH' && (
          <motion.div key="face-match" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            style={{ textAlign: 'center', padding: '64px 24px' }}>
            <Loader size={48} className="animate-spin" style={{ color: '#3b82f6', margin: '0 auto 24px', display: 'block' }} />
            <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 8px' }}>Comparing faces</h2>
            <p style={{ fontSize: 14, color: '#9ca3af' }}>Matching your selfie to the uploaded photo...</p>
          </motion.div>
        )}

        {/* SUCCESS */}
        {step === 'SUCCESS' && (
          <motion.div key="success" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
            style={{ textAlign: 'center', padding: '56px 24px' }}>
            <div style={{ width: 72, height: 72, background: 'rgba(34,197,94,0.15)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <CheckCircle size={36} style={{ color: '#22c55e' }} />
            </div>
            <h2 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 8px' }}>Faces Match!</h2>
            <p style={{ fontSize: 14, color: '#9ca3af', margin: '0 0 8px' }}>The uploaded photo matches your live selfie.</p>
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
            <p style={{ fontSize: 14, color: '#9ca3af', margin: '0 0 8px' }}>The uploaded photo does not match your live selfie.</p>
            {matchResult?.score != null && (
              <p style={{ fontSize: 16, fontWeight: 700, color: '#eab308', margin: '0 0 24px' }}>
                Similarity: {Math.round(matchResult.score * 100)}%
              </p>
            )}
            <div style={{ display: 'flex', gap: 12 }}>
              <button onClick={() => setStep('PHOTO_UPLOAD')}
                style={{ flex: 1, padding: '12px 0', background: '#1f2937', color: '#d1d5db', border: '1px solid #374151', borderRadius: 12, fontWeight: 600, fontSize: 14, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                <RotateCcw size={16} /> Change Photo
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
