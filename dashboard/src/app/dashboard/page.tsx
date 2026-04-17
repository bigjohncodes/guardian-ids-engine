"use client";

import React, { useState } from 'react';
import { ShieldCheck, XCircle, Clock, Zap, AlertCircle } from 'lucide-react';
import { TestCreditBar, LiveSwitchModal } from '../../components/TestControls';

export default function DashboardPage() {
  const [isLive, setIsLive] = useState(false);
  const [testCredits, setTestCredits] = useState(42);
  const [showLiveModal, setShowLiveModal] = useState(false);

  const handleActivateLive = () => {
    setIsLive(true);
    setShowLiveModal(false);
    // In prod: API call to lock test mode and switch flag
  };

  return (
    <div className="space-y-8 max-w-6xl">
      <header className="flex justify-between items-start">
        <div>
          <h1 className="text-3xl font-bold">Analytics Overview</h1>
          <p className="text-gray-400">Real-time performance of your identity engine.</p>
        </div>
        
        {!isLive && (
          <button 
            onClick={() => setShowLiveModal(true)}
            className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl font-bold flex items-center gap-2 shadow-lg shadow-blue-600/20"
          >
            Activate Live Mode
          </button>
        )}
      </header>

      {/* Test Mode Credit Usage */}
      {!isLive && <TestCreditBar credits={testCredits} />}

      {/* Hero Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <StatCard title="Success Rate" value="94.2%" icon={<ShieldCheck className="text-green-500" />} trend="+2.4%" />
        <StatCard title="Total Verifications" value={isLive ? "12,842" : "8"} icon={<Zap className="text-blue-500" />} trend="+12%" />
        <StatCard title="Avg. Processing" value="1.2s" icon={<Clock className="text-yellow-500" />} trend="-0.1s" />
        <StatCard title="Rejections" value="742" icon={<XCircle className="text-red-500" />} trend="+4%" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <section className="bg-gray-900 border border-gray-800 rounded-2xl p-6">
          <h3 className="text-lg font-semibold mb-6">Failure Reasons</h3>
          <div className="space-y-4">
            <FailureBar label="Poor Lighting" percentage={65} color="bg-yellow-500" />
            <FailureBar label="OCR Mismatch" percentage={15} color="bg-blue-500" />
            <FailureBar label="Tamper Detected" percentage={12} color="bg-red-500" />
            <FailureBar label="Liveness Failed" percentage={8} color="bg-purple-500" />
          </div>
        </section>

        <section className="bg-gray-900 border border-gray-800 rounded-2xl p-6">
          <h3 className="text-lg font-semibold mb-6">Environment Status</h3>
          <div className="space-y-4">
            <StatusTile 
              title="BYOS Storage" 
              status="Connected" 
              detail="AWS S3 (Lagos)" 
              ok={true} 
            />
            <StatusTile 
              title="SMS Fallback" 
              status={isLive ? "Enabled" : "Gated"} 
              detail="Termii Gateway" 
              ok={isLive} 
            />
          </div>
        </section>
      </div>

      <LiveSwitchModal 
        isOpen={showLiveModal} 
        onConfirm={handleActivateLive} 
        onCancel={() => setShowLiveModal(false)} 
      />
    </div>
  );
}

function StatCard({ title, value, icon, trend }: { title: string, value: string, icon: React.ReactNode, trend: string }) {
  return (
    <div className="bg-gray-900 border border-gray-800 p-6 rounded-2xl shadow-sm">
      <div className="flex justify-between items-start mb-4">
        <div className="p-2 bg-gray-950 rounded-lg">{icon}</div>
        <span className="text-xs font-medium text-green-500 bg-green-500/10 px-2 py-0.5 rounded-full">{trend}</span>
      </div>
      <p className="text-sm text-gray-500 mb-1">{title}</p>
      <p className="text-2xl font-bold">{value}</p>
    </div>
  );
}

function FailureBar({ label, percentage, color }: { label: string, percentage: number, color: string }) {
  return (
    <div className="space-y-2">
      <div className="flex justify-between text-sm">
        <span className="text-gray-400">{label}</span>
        <span className="font-medium">{percentage}%</span>
      </div>
      <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
        <div className={`h-full ${color}`} style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
}

function StatusTile({ title, status, detail, ok }: { title: string, status: string, detail: string, ok: boolean }) {
  return (
    <div className="flex items-center justify-between p-4 bg-gray-950 rounded-xl border border-gray-800">
      <div>
        <h4 className="font-bold text-sm">{title}</h4>
        <p className="text-xs text-gray-500">{detail}</p>
      </div>
      <div className="flex items-center gap-2">
        <span className={`text-[10px] font-bold uppercase tracking-widest ${ok ? 'text-green-500' : 'text-gray-500'}`}>
          {status}
        </span>
        <div className={`w-2 h-2 rounded-full ${ok ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]' : 'bg-gray-800'}`} />
      </div>
    </div>
  );
}
