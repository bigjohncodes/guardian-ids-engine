import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "GuardianIds | Identity Infrastructure",
  description: "Self-hosted, Privacy-First IDaaS Management",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className={`${inter.className} bg-gray-950 text-gray-100 min-h-screen`}>
        <div className="flex h-screen border-t border-gray-800">
          {/* Sidebar */}
          <aside className="w-64 border-r border-gray-800 bg-gray-900/50 backdrop-blur-xl p-6 hidden md:block">
            <div className="flex items-center gap-2 mb-10">
              <div className="w-8 h-8 bg-blue-600 rounded-lg" />
              <span className="font-bold text-xl tracking-tight">GuardianIds</span>
            </div>
            
            <nav className="space-y-2">
              <a href="/dashboard" className="block px-4 py-2 rounded-lg bg-blue-600/10 text-blue-500 font-medium">Analytics</a>
              <a href="/keys" className="block px-4 py-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-all">API Keys</a>
              <a href="/config" className="block px-4 py-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-all">Configuration</a>
              <a href="/billing" className="block px-4 py-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-all">Billing</a>
              <a href="/sdk" className="block px-4 py-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-all">SDK Playground</a>
            </nav>
          </aside>

          {/* Main Content */}
          <main className="flex-1 overflow-y-auto p-8">
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
