

# GuardianIds: Financial-Grade Identity Infrastructure

GuardianIds is a self-hosted, "Headless" Identity-as-a-Service (IDaaS) engine. It provides high-accuracy facial matching, document forensics, and automated financial reconciliation without ever storing your users' sensitive biometric data on its own servers.

## 🚀 Key Features

*   **Financial Integrity (Dual-Reconciliation):** Daily automated sync between internal ledgers and Paystack settlements. Catch ₦1 discrepancies in real-time.
*   **100% Data Sovereignty (BYOS):** Results are streamed directly to *your* S3/DigitalOcean bucket. GuardianIds only stores metadata and SHA256 hashes.
*   **Deep Forensics:** Error Level Analysis (ELA) to detect tampered IDs.
*   **Enterprise SDK:** A tree-shakable React SDK (@guardianids/react-sdk) with mobile hardware auto-correction and "Failure Contract" error handling.
*   **Hybrid Headless Audit:** Stream audit logs directly from your bucket via signed URLs while verifying integrity with recorded fingerprints.

## 🛠 Tech Stack

*   **Backend:** FastAPI (Python 3.12), ONNX Runtime (CPU-optimized)
*   **AI Layer:** InsightFace (Matching), PaddleOCR (Documentation)
*   **Frontend:** Next.js 14 (App Router), Tailwind CSS, Framer Motion
*   **Billing:** Paystack integration with reconciliation auditing.

## 📦 SDK Quick Start
```javascript
import { CaptureFlow } from '@guardianids/react-sdk';

function App() {
  return (
    <CaptureFlow 
       apiKey="pk_live_..."
       sessionToken="sess_..."
       config={{ showCloseButton: true, lockOrientation: 'portrait' }}
       onSuccess={(res) => console.log("Success with hash:", res.fingerprint)}
       onError={(err) => console.error(`Error ${err.code}: ${err.message}`)}
    />
  );
}
```

## 🔐 Compliance
GuardianIds is **NDPR/GDPR Compliant**. No PII is persisted on our infrastructure. Audit logs are written directly to your private bucket, with digital fingerprints stored internally only for integrity checks.

---
Built with 🛡️ by GuardianIds Engine.
