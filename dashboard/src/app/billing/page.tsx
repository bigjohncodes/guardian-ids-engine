import React from 'react';
import { CreditCard, History, Zap, CheckCircle2, MoreHorizontal } from 'lucide-react';

export default function BillingPage() {
  return (
    <div className="space-y-8 max-w-5xl">
      <header>
        <h1 className="text-3xl font-bold">Billing & Usage</h1>
        <p className="text-gray-400">Manage your subscription and automated payments.</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left: Usage & Card */}
        <div className="lg:col-span-2 space-y-6">
          {/* Current Usage Card */}
          <div className="bg-blue-600 rounded-3xl p-8 text-white shadow-xl shadow-blue-600/20 relative overflow-hidden">
             {/* Decorative element */}
            <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full -mr-20 -mt-20 blur-3xl" />
            
            <div className="flex justify-between items-start mb-10">
              <span className="bg-white/20 backdrop-blur-md px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest">Active Balance</span>
              <Zap size={24} className="text-white/80" />
            </div>
            
            <p className="text-4xl font-bold mb-1">$142.50</p>
            <p className="text-white/60 text-sm font-medium">Month-to-date usage (285 Successful Verifictions)</p>
            
            <div className="mt-10 h-1.5 bg-white/20 rounded-full">
              <div className="h-full bg-white w-2/3 rounded-full" />
            </div>
            <p className="mt-3 text-[10px] font-bold text-white/40 uppercase tracking-widest">Threshold: $200.00 until Auto-Debit</p>
          </div>

          {/* Payment Method */}
          <section className="bg-gray-900 border border-gray-800 rounded-2xl p-6">
            <h3 className="text-lg font-semibold mb-6 flex items-center gap-2">
              <CreditCard size={20} className="text-blue-500" /> Payment Method
            </h3>
            <div className="flex items-center justify-between p-4 bg-gray-950 rounded-xl border border-gray-800">
              <div className="flex items-center gap-4">
                <div className="w-12 h-8 bg-gray-800 rounded-md flex items-center justify-center font-bold text-[10px] italic">VISA</div>
                <div>
                  <p className="font-semibold">Visa ending in 4242</p>
                  <p className="text-xs text-gray-500 uppercase font-bold tracking-widest">Expires 12/26</p>
                </div>
              </div>
              <button className="text-sm font-bold text-blue-500 hover:text-blue-400">Edit</button>
            </div>
          </section>
        </div>

        {/* Right: Plan Summary */}
        <aside className="space-y-6">
          <section className="bg-gray-900 border border-gray-800 rounded-2xl p-6">
            <h3 className="text-lg font-semibold mb-6">Plan Summary</h3>
            <div className="space-y-4">
              <PriceItem label="Platform Fee" price="$10.00 / mo" />
              <PriceItem label="Success Match" price="$0.50 ea" />
              <PriceItem label="Failure Match (4+)" price="$0.05 ea" />
              <div className="pt-4 mt-4 border-t border-gray-800 flex justify-between items-center text-blue-500">
                <span className="text-sm font-bold uppercase tracking-widest">Billing Cycle</span>
                <span className="text-xs font-bold">Every 30th</span>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function PriceItem({ label, price }: { label: string, price: string }) {
  return (
    <div className="flex justify-between items-center text-sm">
      <span className="text-gray-400">{label}</span>
      <span className="font-semibold">{price}</span>
    </div>
  );
}
