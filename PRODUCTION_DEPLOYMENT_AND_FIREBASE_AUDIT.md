# NEXUS CHAT PRO — Production Deployment & Firebase Audit Guide

## 1. Key Fixes & Verification Summary
- **AI Model Repair**: Updated `serverAi360.ts` (Chat Summary & AI 360 Admin Assistant) from deprecated `gemini-2.5-flash` (which returns HTTP 404) to `DEFAULT_GEMINI_MODEL` (`gemini-3.5-flash-lite`) with bounded timeouts (`withAi360Timeout`) and `User-Agent` headers. No remaining `gemini-1.*` or `gemini-2.*` references exist in the repo.
- **AI Doctor Diagnostics**: Prioritizes fast `gemini-3.5-flash-lite` with `generateContent` fallback, deterministic live-audit fallback on timeout/error, 45s client timeout, and All / Problem / Good filtering tabs.
- **Netlify Function Packaging**: Verified `netlify/functions/api.ts` bundles cleanly via `esbuild`, and added `firestore.rules`, `storage.rules`, and `firestore.indexes.json` to `included_files` in `netlify.toml` so AI Doctor finds security rules in production.
- **Serverless Persistence Audit**:
  - `serverBank.ts`, `serverBilling.ts`, `serverLegalSecurity.ts`, `serverPush.ts`, `serverWebauthn.ts`, and `serverAi.ts` all connect directly to the **Firestore REST API** (`firestore.googleapis.com/v1/...`), with local JSON caches via `serverDataDir.ts` (`os.tmpdir()/cwf-runtime` on serverless).
  - For reliable **cross-user atomic writes** on serverless hosts (Netlify, Vercel, Cloud Run), set `FIREBASE_SERVICE_ACCOUNT_JSON` (or `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`) in server environment secrets. Without it, writes execute strictly under the caller's Firebase ID token and `firestore.rules`.

---

## 2. Universal Deployment Configurations
| Platform | Config File | Backend API Strategy |
| --- | --- | --- |
| **Netlify (Full-stack)** | `netlify.toml` + `netlify/functions/api.ts` | Built-in serverless Express via `serverless-http`. Configure env vars in Netlify Site Settings → Environment Variables. |
| **Google Cloud Run (Full-stack)** | `Dockerfile` + `.dockerignore` | Runs Vite static `dist/` + Express API (`server.ts`) on `PORT=8080` in one container. Ideal for full streaming AI and long-running requests. |
| **Vercel (Frontend)** | `vercel.json` | Deploy SPA to Vercel and set `VITE_API_BASE_URL` to your Cloud Run or Netlify API origin (add the Vercel origin to `ALLOWED_ORIGINS` on the API server). |
| **Firebase Hosting (Frontend)** | `firebase.json` | Deploy `dist/` with `firebase deploy --only hosting`. Pair with Cloud Run/Netlify via `VITE_API_BASE_URL` or add a Hosting rewrite to Cloud Run. |
| **Cloudflare Pages (Frontend)** | Build `npm run build`, output `dist/` | Set `VITE_API_BASE_URL` to your Cloud Run or Netlify API origin and add the Pages domain to `ALLOWED_ORIGINS`. |

> **Important**: Never put `GEMINI_API_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON`, payment secret keys, or HMAC secrets into `VITE_*` variables.

---

## 3. Environment & External Credentials Checklist
See `.env.example` for the complete grouped list. Key production requirements:
- **Required for AI**: `GEMINI_API_KEY` (server-side only).
- **Recommended for serverless consistency**: `SESSION_SECRET`, `WEBAUTHN_CHALLENGE_SECRET`, `LEGAL_LOG_HMAC_SECRET`, `CHECKOUT_ENCRYPTION_SECRET`, `SPOTIFY_SESSION_SECRET`, `AI_MASTER_KEY`.
- **Required for split-origin / Android APK**: `APP_URL`, `PUBLIC_API_URL`, `VITE_API_BASE_URL`, `ALLOWED_ORIGINS`.
- **Optional external integrations** (only configure the ones you enable):
  - Spotify: `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`
  - Web Push: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `VITE_FIREBASE_VAPID_KEY`
  - Cloudflare R2 / Supabase Storage backup
  - Turnstile CAPTCHA: `TURNSTILE_SECRET_KEY`, `VITE_TURNSTILE_SITE_KEY`
  - Payment Gateways: Stripe, PayPal, SSLCommerz, bKash, Nagad, Rocket
  - Android Passkeys: `ANDROID_PACKAGE_NAME`, `ANDROID_SHA256_CERT_FINGERPRINT`

---

## 4. Firebase Console Manual Approval Checklist
I do not have direct access to your Firebase Console or IAM settings. Please verify/configure these manually (**never grant broad Owner access or delete existing data**):

### Essential (Required for Production)
1. **Authentication → Settings → Authorized Domains**: Add every production domain (Netlify, Vercel, Cloud Run, custom domain, Firebase Hosting).
2. **Authentication → Sign-in method**: Confirm Email/Password and Google providers are enabled.
3. **Firestore Database → Rules & Indexes**:
   - Local `firestore.rules` is already hardened and deployed via AI Studio RPC. Review rules in the console before broad public rollout.
   - Deploy composite indexes from `firestore.indexes.json` using `firebase deploy --only firestore:indexes` (or create prompted indexes directly from console error links).
4. **Firebase Storage → Rules**: Deploy `storage.rules` (`firebase deploy --only storage`) to enforce MIME, extension, ownership, and size limits.
5. **Realtime Database → Rules**: Deploy `database.rules.json` (`firebase deploy --only database`) if RTDB presence/calls/games are enabled on this project.

### Optional (Only if Enabled)
6. **Cloud Messaging → Web Push certificates**: Generate a VAPID key pair and set `VITE_FIREBASE_VAPID_KEY`.
7. **App Check**: Register web reCAPTCHA v3 / Enterprise if you want strict App Check enforcement (test in monitor mode before enforcing).
8. **IAM & Service Account (Least-Privilege)**: Only needed for cross-user serverless Bank/P2P/Billing/Legal REST writes. Create a dedicated service account with **Cloud Datastore User** (`roles/datastore.user`) only — never `roles/owner` or `roles/editor` — and store its JSON in `FIREBASE_SERVICE_ACCOUNT_JSON`.
9. **Cloud Functions (`functions/`)**: Requires Firebase Blaze plan; deploy only if you choose to run scheduled cleanup/presence triggers (`firebase deploy --only functions`).
