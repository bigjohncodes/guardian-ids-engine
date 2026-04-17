import React from 'react';
import { ShieldCheck, FileText, Camera, Fingerprint, ExternalLink, ShieldAlert } from 'lucide-react';

export default async function AuditDetail({ params }: { params: Promise<{ session_id: string }> }) {
  const { session_id } = await params;

  return (
    <div className="space-y-8 max-w-5xl">
      <header className="flex justify-between items-start">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <a href="/dashboard" className="text-xs text-blue-500 hover:underline font-bold uppercase tracking-widest">Dashboard</a>
            <span className="text-gray-700">/</span>
            <span className="text-xs text-gray-400 font-bold uppercase tracking-widest">Audit Session</span>
          </div>
          <h1 className="text-3xl font-bold">Session: {session_id}</h1>
          <p className="text-gray-400">Forensic audit and data integrity report.</p>
        </div>
        
        <div className="flex items-center gap-3 bg-green-500/10 border border-green-500/20 px-4 py-2 rounded-xl">
          <ShieldCheck className="text-green-500" size={18} />
          <span className="text-xs font-bold text-green-500 uppercase tracking-widest">Hash Verified ✅</span>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left: Forensic Images (Direct from BYOS) */}
        <div className="lg:col-span-2 space-y-6">
          <section className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden">
            <div className="p-4 bg-gray-950 border-b border-gray-800 flex items-center justify-between">
              <h3 className="font-semibold flex items-center gap-2 text-sm">
                <Camera size={16} /> ID Card Evidence
              </h3>
              <a href="#" className="text-xs text-blue-500 flex items-center gap-1 font-bold">
                View Original <ExternalLink size={12} />
              </a>
            </div>
            <div className="aspect-video bg-black flex items-center justify-center relative p-8">
              {/* This would be the image from the Signed URL */}
               <div className="w-full h-full border border-gray-800 rounded-xl bg-gray-950 flex flex-col items-center justify-center text-gray-700">
                  <Camera size={48} className="mb-4 opacity-10" />
                  <p className="text-xs font-mono">IMAGE_STREAMED_FROM_BYOS_BUCKET</p>
               </div>
            </div>
          </section>

          {/* Forensic Data Table */}
          <section className="bg-gray-900 border border-gray-800 rounded-2xl p-6">
            <h3 className="font-semibold mb-6 flex items-center gap-2">
               <Fingerprint size={18} className="text-blue-500" /> Digital Fingerprint
            </h3>
            <div className="p-4 bg-gray-950 rounded-xl border border-gray-800 mb-6">
               <p className="text-[10px] text-gray-500 font-bold uppercase mb-2">SHA256 Payload Hash</p>
               <code className="text-xs text-blue-300 font-mono break-all leading-tight">
                  8f9b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b
               </code>
            </div>
            <p className="text-xs text-gray-500 leading-relaxed italic">
               *This fingerprint was recorded in our ledger during processing. The current BYOS payload matches this fingerprint exactly, ensuring no tampering has occurred in your bucket.
            </p>
          </section>
        </div>

        {/* Right: Extracted PII & Scores */}
        <aside className="space-y-6">
          <section className="bg-gray-900 border border-gray-800 rounded-2xl p-6">
            <h3 className="font-semibold mb-6 flex items-center gap-2">
               <FileText size={18} className="text-blue-500" /> Extracted Data
            </h3>
            <div className="space-y-4">
              <DataField label="Full Name" value="JOHN OLUMIDE DOE" />
              <DataField label="ID Number" value="NG-12345678-0" />
              <DataField label="Date of Birth" value="12 APR 1990" />
              <div className="pt-4 border-t border-gray-800">
                 <DataField label="Face Match Score" value="0.942" status="HIGH_TRUST" />
                 <DataField label="Forensics ELA" value="CLEAN" status="VALID" />
              </div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function DataField({ label, value, status }: { label: string, value: string, status?: string }) {
  return (
    <div className="flex justify-between items-start group">
      <div>
        <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">{label}</p>
        <p className="font-semibold text-sm">{value}</p>
      </div>
      {status && (
        <span className="text-[10px] bg-blue-500/10 text-blue-500 font-bold px-2 py-0.5 rounded-full ring-1 ring-blue-500/20">
          {status}
        </span>
      )}
    </div>
  );
}
