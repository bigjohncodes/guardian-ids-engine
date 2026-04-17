import React from 'react';
import { BadgeCheck, AlertCircle, TrendingUp, DollarSign, RefreshCcw } from 'lucide-react';

export default function ReconcilePage() {
  return (
    <div className="space-y-8 max-w-6xl">
      <header className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold">Financial Reconciliation</h1>
          <p className="text-gray-400">Ledger vs. Processor settlement auditing (NGN/USD).</p>
        </div>
        <button className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all">
          <RefreshCcw size={18} /> Run Manual Sync
        </button>
      </header>

      {/* Stats Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <ReconStat title="Total Settled" value="₦4,842,500.00" icon={<BadgeCheck className="text-green-500" />} status="MATCHED" />
        <ReconStat title="Unmatched Drift" value="₦142.50" icon={<TrendingUp className="text-yellow-500" />} status="WITHIN_TOLERANCE" />
        <ReconStat title="Discrepancies" value="0.00" icon={<AlertCircle className="text-gray-600" />} status="CLEAN" />
      </div>

      {/* Daily Ledger Logs */}
      <section className="bg-gray-900 border border-gray-800 rounded-3xl overflow-hidden">
        <div className="p-6 border-b border-gray-800 flex justify-between items-center bg-gray-950/50">
           <h3 className="font-semibold">Daily Sync History</h3>
           <span className="text-xs bg-gray-800 px-3 py-1 rounded-full text-gray-500 font-bold uppercase tracking-widest">Last 30 Days</span>
        </div>
        <div className="divide-y divide-gray-800">
          <ReconRow date="Today, 28 Mar" internal="₦142,500.00" processor="₦142,500.00" diff="₦0.00" status="SUCCESS" />
          <ReconRow date="27 Mar" internal="₦842,000.00" processor="₦842,000.50" diff="+₦0.50" status="SUCCESS" />
          <ReconRow date="26 Mar" internal="₦712,000.00" processor="₦712,000.00" diff="₦0.00" status="SUCCESS" />
          <ReconRow date="25 Mar" internal="₦542,000.00" processor="₦541,000.00" diff="-₦1,000.00" status="ANOMALY" />
        </div>
      </section>
    </div>
  );
}

function ReconStat({ title, value, icon, status }: { title: string, value: string, icon: React.ReactNode, status: string }) {
  return (
    <div className="bg-gray-900 border border-gray-800 p-6 rounded-2xl">
      <div className="flex justify-between items-center mb-4">
        <div className="p-2 bg-gray-950 rounded-lg">{icon}</div>
        <span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">{status}</span>
      </div>
      <p className="text-xs text-gray-500 mb-1">{title}</p>
      <p className="text-2xl font-bold">{value}</p>
    </div>
  );
}

function ReconRow({ date, internal, processor, diff, status }: { date: string, internal: string, processor: string, diff: string, status: 'SUCCESS' | 'ANOMALY' }) {
  return (
    <div className="p-6 flex flex-col md:flex-row md:items-center justify-between hover:bg-white/[0.02] transition-all cursor-default group">
      <div className="flex items-center gap-4 mb-4 md:mb-0">
        <div className={`w-2 h-2 rounded-full ${status === 'SUCCESS' ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.3)]' : 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.3)]'}`} />
        <span className="font-semibold text-gray-200">{date}</span>
      </div>
      
      <div className="grid grid-cols-3 gap-12 text-right items-center">
        <div>
           <p className="text-[10px] text-gray-600 font-bold uppercase tracking-widest mb-1">Ledger</p>
           <p className="text-sm font-mono">{internal}</p>
        </div>
        <div>
           <p className="text-[10px] text-gray-600 font-bold uppercase tracking-widest mb-1">Processor</p>
           <p className="text-sm font-mono">{processor}</p>
        </div>
        <div>
           <p className={`text-[10px] font-bold uppercase tracking-widest mb-1 ${status === 'SUCCESS' ? 'text-gray-600' : 'text-red-500'}`}>Diff</p>
           <p className={`text-sm font-mono ${status === 'SUCCESS' ? 'text-gray-400' : 'text-red-500'}`}>{diff}</p>
        </div>
      </div>
    </div>
  );
}
