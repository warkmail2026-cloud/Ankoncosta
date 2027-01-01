# NEXUS CHAT — Backup & Disaster Recovery Procedure

> **Status note**: Automated scheduled Cloud Firestore backups require configuration in the Google Cloud Console (Blaze billing plan + IAM role `roles/datastore.importExportAdmin`). They are **not** automatically enabled by application code alone.

## 1. What Data Needs Protection
1. **Cloud Firestore** (`ai-studio-chatwithfriend-5325aedb-9320-4480-a5c2-f7d39db915ae`)
   - User profiles, chats, messages, posts, reels metadata, moderation, admin configuration, `security_audit_logs`, `ai_permission_requests`.
2. **Firebase Storage**
   - Profile avatars/covers, chat media, stories, posts, and reels video/image objects.
3. **Firebase Realtime Database**
   - Presence, active calls, typing state, game rooms/leaderboards.
4. **External Hybrid Media Buckets (if configured)**
   - Cloudflare R2 and/or Supabase Storage objects.
5. **Configuration & Secrets**
   - `.env` variables, VAPID keys, OAuth client credentials, `WEBAUTHN_CHALLENGE_SECRET`, `SESSION_SECRET`. **Never store secrets in git or Firestore documents.**

## 2. Enable Scheduled Firestore Backups (Google Cloud Console)
1. Open Google Cloud Console for project **`gen-lang-client-0877564950`**.
2. Go to **Firestore → Databases → `ai-studio-chatwithfriend-5325aedb-9320-4480-a5c2-f7d39db915ae` → Backups**.
3. Create a **Daily** backup schedule (suggested retention: 7–30 days) and optionally a **Weekly** schedule (retention: 12 weeks).
4. Restrict backup bucket IAM access strictly to the primary project owner account (`roles/storage.admin` limited to owner).
5. Enable **Point-in-Time Recovery (PITR)** if supported on the database tier for 7-day fine-grained recovery.

## 3. Manual Export / On-Demand Backup (CLI)
```bash
# Export Firestore database to a private GCS bucket
gcloud firestore export gs://<YOUR-PRIVATE-BACKUP-BUCKET>/firestore-$(date +%Y%m%d) \
  --project=gen-lang-client-0877564950 \
  --database=ai-studio-chatwithfriend-5325aedb-9320-4480-a5c2-f7d39db915ae

# Copy Firebase Storage objects to a versioned backup bucket
gsutil -m rsync -r gs://<YOUR-FIREBASE-STORAGE-BUCKET> gs://<YOUR-PRIVATE-BACKUP-BUCKET>/storage-$(date +%Y%m%d)
```

## 4. Recovery Steps (After Incident or Accidental Deletion)
1. **Contain First**: Open **Admin Dashboard → Security Center → Emergency Security Lockdown** and enable:
   - `Pause AI Integrations`
   - `Pause Server Uploads`
   - `Restrict Non-Essential APIs` (if abusive traffic is ongoing)
2. **Preserve Evidence**: Export or screenshot **Redacted Security Audit Log** and **Real-Time Threat Alerts** before restoring.
3. **Verify Integrity & Credentials**:
   - Rotate `GEMINI_API_KEY`, `SESSION_SECRET`, `WEBAUTHN_CHALLENGE_SECRET`, and any compromised third-party API secrets.
   - Review `admins/` and `admin_email_grants/` in Firestore Console to confirm only authorized accounts remain.
4. **Restore Firestore**:
   - Prefer restoring into a staging database first to verify data consistency:
     ```bash
     gcloud firestore import gs://<YOUR-PRIVATE-BACKUP-BUCKET>/firestore-<DATE> \
       --project=gen-lang-client-0877564950 \
       --database=<TARGET-DATABASE-ID>
     ```
5. **Re-deploy Security Rules**:
   - Re-verify `firestore.rules`, `storage.rules`, and `database.rules.json` after any recovery before turning off lockdown.
6. **Resume Service**:
   - Clear lockdown toggles in Admin Security Center and verify login, chat, media upload, and admin permissions.

## 5. Recommended Verification Cadence
- **Monthly**: Confirm latest scheduled Firestore backup exists and check Storage/RTDB rule deployment matches git.
- **Quarterly**: Run a test restore into a non-production database and verify document counts and media URLs.
