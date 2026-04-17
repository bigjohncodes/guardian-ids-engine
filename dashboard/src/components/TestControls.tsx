import React from 'react';
import { AlertTriangle, Zap, CheckCircle2 } from 'lucide-react';

export const TestCreditBar = ({ credits }: { credits: number }) => {
  const percentage = (credits / 50) * 100;
  const isLow = credits <= 10;
  
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 mb-8">
      <div className="flex justify-between items-center mb-4">
        <div className="flex items-center gap-3">
          <Zap size={18} className={isLow ? "text-yellow-500" : "text-blue-500"} />
          <h4 className="font-semibold text-gray-200">Test Credits Remaining</h4>
        </div>
        <span className={`text-sm font-bold ${isLow ? "text-yellow-500" : "text-gray-400"}`}>
          {credits} / 50
        </span>
      </div>
      
      <div className="h-2.5 bg-gray-950 rounded-full overflow-hidden border border-gray-800">
        <div 
          className={`h-full transition-all duration-500 ${isLow ? "bg-yellow-500" : "bg-blue-600"}`}
          style={{ width: `${percentage}%` }}
        />
      </div>

      {isLow && (
        <div className="mt-4 flex items-center gap-2 text-xs text-yellow-500 font-medium">
          <AlertTriangle size={14} />
          <span>Almost out of test credits. Switch to Live to prevent lockout.</span>
        </div>
      )}
    </div>
  );
};

export const LiveSwitchModal = ({ isOpen, onConfirm, onCancel }: { isOpen: boolean, onConfirm: () => void, onCancel: () => void }) => {
  const [checked, setChecked] = React.useState(false);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="bg-gray-900 border border-gray-800 rounded-3xl p-8 max-w-md w-full shadow-2xl">
        <div className="bg-blue-600/20 w-16 h-16 rounded-2xl flex items-center justify-center mb-6">
          <Zap size={32} className="text-blue-500" />
        </div>
        
        <h2 className="text-2xl font-bold mb-4">Activate Production Mode?</h2>
        <p className="text-gray-400 text-sm leading-relaxed mb-6">
          This will consume your remaining test credits and permanently lock your project to <strong>Live Mode</strong>. You will be billed for all future successful verifications.
        </p>

        <label className="flex items-start gap-3 p-4 bg-gray-950 rounded-xl border border-gray-800 cursor-pointer mb-8 group">
          <input 
            type="checkbox" 
            className="mt-1 w-4 h-4 rounded border-gray-800 bg-gray-900 text-blue-600 focus:ring-blue-500"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
          />
          <span className="text-xs text-gray-500 group-hover:text-gray-300 transition-colors">
            I understand that I cannot switch back to Test Mode and I agree to the success-led billing terms.
          </span>
        </label>

        <div className="flex gap-4">
          <button 
            onClick={onCancel}
            className="flex-1 px-6 py-3 rounded-xl border border-gray-800 text-gray-400 font-bold hover:bg-gray-800 transition-all"
          >
            Cancel
          </button>
          <button 
            disabled={!checked}
            onClick={onConfirm}
            className={`flex-1 px-6 py-3 rounded-xl font-bold transition-all ${checked ? 'bg-blue-600 text-white hover:bg-blue-700' : 'bg-gray-800 text-gray-600 cursor-not-allowed'}`}
          >
            Activate Live
          </button>
        </div>
      </div>
    </div>
  );
};
