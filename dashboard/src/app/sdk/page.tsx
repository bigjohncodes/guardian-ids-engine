'use client';

import React, { useState } from 'react';
import { Play, RotateCcw, CheckCircle2, XCircle, FileText, Image, ArrowLeft } from 'lucide-react';
import { CaptureFlow, DocumentFlow, PhotoMatchFlow } from '@guardianids/react-sdk';

type Result = { status: 'success'; data: unknown } | { status: 'error'; message: string } | null;
type FlowType = 'none' | 'document' | 'photo' | 'legacy';

export default function SdkPlaygroundPage() {
  const [flowType, setFlowType] = useState<FlowType>('none');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Result>(null);

  const handleSuccess = (data: unknown) => {
    setResult({ status: 'success', data });
    setRunning(false);
  };

  const handleError = (err: { message: string }) => {
    setResult({ status: 'error', message: err.message });
    setRunning(false);
  };

  const handleBack = () => {
    setFlowType('none');
    setRunning(false);
    setResult(null);
  };

  const startFlow = (type: FlowType) => {
    setFlowType(type);
    setRunning(true);
    setResult(null);
  };

  return (
    <div className="space-y-8 max-w-3xl">
      <header>
        <h1 className="text-3xl font-bold">SDK Playground</h1>
        <p className="text-gray-400 mt-1">Test verification flows in sandbox mode.</p>
      </header>

      {/* Flow selection */}
      {flowType === 'none' && !result && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Document Verification */}
          <button
            onClick={() => startFlow('document')}
            className="bg-gray-900 border border-gray-800 rounded-2xl p-6 flex flex-col items-center gap-4 text-center hover:border-blue-500/50 transition-all group"
          >
            <div className="w-14 h-14 bg-blue-600/20 rounded-2xl flex items-center justify-center group-hover:bg-blue-600/30 transition-all">
              <FileText size={28} className="text-blue-500" />
            </div>
            <div>
              <h2 className="text-lg font-bold mb-1">Document Verification</h2>
              <p className="text-xs text-gray-400">Scan an ID card, extract info via OCR, then verify your face matches the ID photo.</p>
            </div>
            <span className="text-xs text-blue-400 font-semibold">Flow A</span>
          </button>

          {/* Photo Match */}
          <button
            onClick={() => startFlow('photo')}
            className="bg-gray-900 border border-gray-800 rounded-2xl p-6 flex flex-col items-center gap-4 text-center hover:border-blue-500/50 transition-all group"
          >
            <div className="w-14 h-14 bg-purple-600/20 rounded-2xl flex items-center justify-center group-hover:bg-purple-600/30 transition-all">
              <Image size={28} className="text-purple-500" />
            </div>
            <div>
              <h2 className="text-lg font-bold mb-1">Photo Match</h2>
              <p className="text-xs text-gray-400">Upload a reference photo, then take a live selfie to verify the faces match.</p>
            </div>
            <span className="text-xs text-purple-400 font-semibold">Flow B</span>
          </button>
        </div>
      )}

      {/* Running flow */}
      {running && (
        <div className="space-y-4">
          {flowType !== 'none' && (
            <button
              onClick={handleBack}
              className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-300 transition-all mb-2"
            >
              <ArrowLeft size={14} /> Back to flow selection
            </button>
          )}

          {flowType === 'document' && (
            <DocumentFlow
              apiKey="dev_guardian_key"
              apiUrl="http://localhost:8000"
              onSuccess={handleSuccess}
              onError={handleError}
              config={{ showCloseButton: true }}
            />
          )}

          {flowType === 'photo' && (
            <PhotoMatchFlow
              apiKey="dev_guardian_key"
              apiUrl="http://localhost:8000"
              onSuccess={handleSuccess}
              onError={handleError}
              config={{ showCloseButton: true }}
            />
          )}

          {flowType === 'legacy' && (
            <CaptureFlow
              apiKey="dev_guardian_key"
              apiUrl="http://localhost:8000"
              sessionToken="test_session_001"
              onSuccess={handleSuccess}
              onError={handleError}
              config={{ showCloseButton: true }}
            />
          )}
        </div>
      )}

      {/* Result display */}
      {result && (
        <div className={`border rounded-2xl p-6 ${result.status === 'success' ? 'bg-green-500/10 border-green-500/20' : 'bg-red-500/10 border-red-500/20'}`}>
          <div className="flex items-center gap-3 mb-4">
            {result.status === 'success'
              ? <CheckCircle2 size={20} className="text-green-500" />
              : <XCircle size={20} className="text-red-500" />
            }
            <h3 className={`font-bold ${result.status === 'success' ? 'text-green-400' : 'text-red-400'}`}>
              {result.status === 'success' ? 'Verification Successful' : 'Verification Failed'}
            </h3>
          </div>
          <pre className="text-xs text-gray-400 bg-gray-950 rounded-xl p-4 overflow-x-auto">
            {JSON.stringify(result.status === 'success' ? result.data : { message: result.message }, null, 2)}
          </pre>
          <button
            onClick={handleBack}
            className="mt-4 flex items-center gap-2 text-sm text-gray-500 hover:text-gray-300 transition-all"
          >
            <RotateCcw size={14} /> Run again
          </button>
        </div>
      )}
    </div>
  );
}
