import React from 'react';
import { Database, MessageSquare, Shield, Save } from 'lucide-react';

export default function ConfigPage() {
  return (
    <div className="space-y-8 max-w-4xl">
      <header>
        <h1 className="text-3xl font-bold">Infrastructure Configuration</h1>
        <p className="text-gray-400">Manage your BYOS storage and communication providers.</p>
      </header>

      <div className="space-y-6">
        {/* Storage Config (BYOS) */}
        <ConfigSection 
          title="Privacy-First Storage (BYOS)" 
          description="We stream data directly to these credentials. No local copies exist."
          icon={<Database className="text-blue-500" />}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <InputField label="Bucket Name" placeholder="e.g. guardian-ids-vault" />
            <InputField label="Region" placeholder="e.g. fra1 (Frankfurt)" />
            <InputField label="Access Key" placeholder="••••••••••••••••" type="password" />
            <InputField label="Secret Key" placeholder="••••••••••••••••" type="password" />
            <div className="md:col-span-2">
              <InputField label="Endpoint URL (Optional)" placeholder="https://fra1.digitaloceanspaces.com" />
            </div>
          </div>
        </ConfigSection>

        {/* SMS Fallback (Nigerian Providers) */}
        <ConfigSection 
          title="SMS Fallback (Termii / AT)" 
          description="Used for Nigerian OTP fallback when biometrics are tricky."
          icon={<MessageSquare className="text-green-500" />}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <InputField label="Termii API Key" placeholder="••••••••••••••••" type="password" />
            <InputField label="Termii Sender ID" placeholder="GuardianIds" />
            <InputField label="Africa's Talking Key (Optional)" placeholder="••••••••••••••••" type="password" />
            <InputField label="AT Username" placeholder="guardian_ids" />
          </div>
        </ConfigSection>

        {/* Save Button */}
        <div className="flex justify-end">
          <button className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-xl font-bold flex items-center gap-2 transition-all shadow-lg active:scale-95">
            <Save size={18} /> Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}

function ConfigSection({ title, description, icon, children }: { title: string, description: string, icon: React.ReactNode, children: React.ReactNode }) {
  return (
    <section className="bg-gray-900 border border-gray-800 rounded-2xl overflow-hidden">
      <div className="p-6 border-b border-gray-800 flex items-center gap-4">
        <div className="p-2 bg-gray-950 rounded-lg">{icon}</div>
        <div>
          <h3 className="text-lg font-semibold">{title}</h3>
          <p className="text-sm text-gray-500">{description}</p>
        </div>
      </div>
      <div className="p-6 bg-gray-900/50">{children}</div>
    </section>
  );
}

function InputField({ label, placeholder, type = "text" }: { label: string, placeholder: string, type?: string }) {
  return (
    <div className="space-y-1.5">
      <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider">{label}</label>
      <input 
        type={type} 
        placeholder={placeholder}
        className="w-full bg-gray-950 border border-gray-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-white placeholder-gray-700"
      />
    </div>
  );
}
