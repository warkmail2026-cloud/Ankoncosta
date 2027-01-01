# NEXUS CHAT PRO (NEXUS CHAT PRO) — Project Continuity & Recovery Guide

## 1. Project Identity & Stack
- **Application**: NEXUS CHAT PRO (NEXUS CHAT PRO), version `2.27.0`
- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Motion, `vite-plugin-pwa`
- **Backend (Local / Cloud Run)**: Node.js + Express (`server.ts`, `serverApi.ts`) serving Vite middleware in dev and `dist/` in production on port `3000`
- **Serverless Production (Netlify)**: `netlify/functions/api.ts` wrapping the shared Express app via `serverless-http` (`included_files = ["firebase-applet-config.json"]`)
- **Mobile Runtime**: Capacitor Android wrapper configured to point to the hosted HTTPS backend (`VITE_API_BASE_URL`)

## 2. Firebase & Auth Configuration
- **Firebase Project ID**: `gen-lang-client-0877564950`
- **Firestore Database ID**: `ai-studio-chatwithfriend-5325aedb-9320-4480-a5c2-f7d39db915ae` (named enterprise database; client and server MUST always pass this database ID explicitly)
- **Auth Domain**: `gen-lang-client-0877564950.firebaseapp.com`
- **Storage Bucket**: `gen-lang-client-0877564950.firebasestorage.app`
- **Super Admin Accounts**: `warkmail2026@gmail.com`, `ankoncosta65@gmail.com` (role grants and delegated moderators are validated in `firestore.rules` and `admins` / `admin_email_grants` collections)

## 3. Core Architecture & Modules
- **App Shell & Real-Time Sync (`src/App.tsx`)**:
  - Auth persistence and profile hydration with offline fallback cache guard (`getCachedUserProfileLocally`) so existing verified users are not falsely sent back to Profile Setup.
  - Stabilized primitive-dependency listeners for typing indicators and messages, queue deduplication across `id`, stripped `msg_` prefix, and `clientMsgId`, and UID-pair fallback (`resolveChatSendTarget`) for newly created conversations.
  - Resilient chunk-loading via `lazyWithRetry()` + `ErrorBoundary` chunk recovery.
- **OTA App Update Pipeline (`src/services/appUpdateService.ts`, `src/main.tsx`, `netlify.toml`)**:
  - Compares both semantic version (`compareSemver`) and `buildId` (`APP_BUILD_ID`) against `/version.json`, `/api/version`, and Firestore `app_config/system` (`systemConfig`).
  - Uses pending-apply confirmation (`cwf_pending_apply_v1`) finalized only after the new bundle boots.
  - Coordinates `SKIP_WAITING` + `controllerchange` cleanly before purging app-shell caches, preserving `firebase-messaging-sw.js`, and reloading cleanly.
  - Update modals/overlays (`UpdateNotificationBanner`, `ForceUpdateOverlay`, `UserUpdateHistoryModal`, `MaintenanceOverlay`) are statically imported so version upgrades cannot fail on stale lazy chunks.
- **WebAuthn Passkeys (`serverWebauthn.ts`, `src/services/securityCenterService.ts`, `src/components/PhoneLoginView.tsx`)**:
  - Server-generated challenges with strict RP ID / Origin verification, Ed25519 + ECDSA P-256 + RSA COSE signature verification, and both authenticated (`/api/webauthn/challenge`, `/api/webauthn/assert/verify`) and unauthenticated email/login (`/api/webauthn/public-challenge`, `/api/webauthn/public-assert/verify`) ceremonies.
- **AI Endpoints & Threads (`serverApi.ts`, `src/components/MetaAiThreadView.tsx`, `src/components/SupportAiThreadView.tsx`)**:
  - Server-side `@google/genai` integration with Firebase ID token verification on authenticated AI routes, streaming replies, voice-to-text request checks, Support AI retry on failure, and non-blocking stop/preserve controls on Meta AI streaming replies.
- **Push Notifications (`serverPush.ts`, `src/services/notificationService.ts`, `public/firebase-messaging-sw.js`)**:
  - Web Push VAPID + FCM support with Firestore backing (`user_push_tokens/{uid}/devices/{deviceId}`) and cold-start hydration.
- **Android APK Distribution (`serverApk.ts`, `src/services/apkInstallService.ts`, `src/components/ApkInstallModal.tsx`)**:
  - Streaming download (`HEAD`/`GET /api/apk/download`) supporting HTTP `Range` (`206`/`416`), `ETag`, `X-APK-SHA256`, real-time progress + abortable stream, and client WebCrypto SHA-256 verification.
- **Expansion Hub & Friendship Studio (`src/components/expansion/`, `src/components/FriendshipHubView.tsx`, `src/services/expansionService.ts`)**:
  - 25 expansion tools + shared friendship spaces backed by Firestore (`expansion_*` and `friendships/{pairId}/*` rules in `firestore.rules`).

## 4. Environment Variables (Configure in AI Studio Secrets / Netlify Env — Never Commit Secrets)
- `GEMINI_API_KEY`: Server-side Gemini API key (required for AI features).
- `APP_URL`: Deployed public origin URL.
- `VITE_API_BASE_URL`: Public HTTPS backend base URL (used by standalone APK / split-origin builds).
- `ALLOWED_ORIGINS`: Optional comma-separated allowlist for additional web/WebView origins.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`: Optional server Web Push VAPID credentials.
- `VITE_FIREBASE_VAPID_KEY`: Optional Firebase Cloud Messaging web push certificate public key.
- `AI_MASTER_KEY`: Optional 32+ character server encryption secret for admin-managed AI provider keys.
- `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`: Optional Spotify integration credentials.
- `FIREBASE_PROJECT_ID`: Optional override when deploying outside AI Studio (`firebase-applet-config.json` is auto-read by default).

## 5. Build, Lint, Rules & Deployment Commands
- **Install dependencies**: `npm install`
- **Type check (`tsc --noEmit`)**: `npm run lint`
- **Production frontend + PWA build**: `npm run build`
- **Start local/Node production server**: `npm run dev` (dev) or `npm run start` (`node server.ts`, listens on port `3000`)
- **Lint Firestore Security Rules**: `npx eslint firestore.rules`
- **Verify Netlify API function bundle**:
  `npx esbuild netlify/functions/api.ts --bundle --platform=node --format=esm --outfile=/tmp/netlify-api-check.mjs`
- **Create clean source backup**: `./scripts/export-project-backup.sh`
