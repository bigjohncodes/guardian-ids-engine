import React from 'react';
import { Key, Power, Trash2, Plus, Info } from 'lucide-react';

export default function KeysPage() {
  return (
    <div className="space-y-8 max-w-5xl">
      <header className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold">API Access</h1>
          <p className="text-gray-400">Manage your production and sandbox keys.</p>
        </div>
        <button className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all">
          <Plus size={18} /> Create New Key
        </button>
      </header>

      {/* Test Mode Banner */}
      <div className="bg-blue-600/10 border border-blue-600/20 p-4 rounded-2xl flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="p-2 bg-blue-600/20 rounded-lg"><Info className="text-blue-500" /></div>
          <div>
            <h4 className="font-semibold text-blue-100">Test Mode Enabled</h4>
            <p className="text-sm text-blue-500/80 tracking-tight">All verifications using Test Keys are free and route to your sandbox storage.</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-sm font-bold text-blue-400 bg-blue-600/10 px-3 py-1.5 rounded-full uppercase tracking-widest">Active</div>
      </div>

      <div className="grid gap-6">
        <KeyRow name="Production Web" keyStr="pk_live_••••••••••••••••" status="Active" isLive={true} lastUsed="2 mins ago" />
        <KeyRow name="iOS SDK Sandbox" keyStr="pk_test_••••••••••••••••" status="Active" isLive={false} lastUsed="1 hour ago" />
        <KeyRow name="Android SDK" keyStr="pk_live_••••••••••••••••" status="Revoked" isLive={true} lastUsed="N/A" opacity="opacity-50" />
      </div>
    </div>
  );
}

function KeyRow({ name, keyStr, status, isLive, lastUsed, opacity = "" }: { name: string, keyStr: string, status: string, isLive: boolean, lastUsed: string, opacity?: string }) {
  return (
    <div className={`bg-gray-900 border border-gray-800 rounded-2xl p-6 flex items-center justify-between ${opacity}`}>
      <div className="flex items-center gap-6">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isLive ? 'bg-green-500/10' : 'bg-blue-500/10'}`}>
          <Key className={isLive ? 'text-green-500' : 'text-blue-500'} size={20} />
        </div>
        <div>
          <h3 className="font-semibold">{name}</h3>
          <div className="flex items-center gap-2 mt-1">
            <code className="text-xs bg-gray-950 px-2 py-0.5 rounded text-gray-500 font-mono">{keyStr}</code>
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase ${isLive ? 'bg-green-500/10 text-green-500' : 'bg-blue-500/10 text-blue-500'}`}>
              {isLive ? 'Live' : 'Test'}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-12">
        <div className="text-right">
          <p className="text-xs text-gray-500 font-medium uppercase tracking-wider">Last Used</p>
          <p className="text-sm font-semibold">{lastUsed}</p>
        </div>
        <div className="flex items-center gap-2">
            <button className="p-2.5 bg-gray-950 border border-gray-800 rounded-xl hover:text-red-500 transition-all"><Trash2 size={18} /></button>
            <button className="p-2.5 bg-gray-950 border border-gray-800 rounded-xl hover:text-blue-500 transition-all"><Power size={18} /></button>
        </div>
      </div>
    </div>
  );
}
