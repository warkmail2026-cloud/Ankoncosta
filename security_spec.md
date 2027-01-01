# Security Specification — NEXUS CHAT PRO (Phase 5)

## 1. Data Invariants
1. **Identity Ownership**: Every document in `users`, `users/{uid}/private/info`, `user_settings`, `user_status`, `user_devices`, `contacts/{uid}/items`, and `stories` MUST bind ownership to `request.auth.uid` on creation and preserve ownership immutably on update.
2. **PII Isolation**: Sensitive PII (`phone`, `email`) is stored exclusively in `users/{uid}/private/info`, readable and writable only by the owning user (`request.auth.uid == uid`) or a verified admin.
3. **Privacy-Preserving Discovery**: Searching by username or phone number uses exact-match `get` lookups against `username_index/{usernameLower}` and `phone_index/{sha256PhoneHash}` with `allow list: if false` so bulk user/phone scraping is impossible.
4. **Bilateral Block Enforcement**: Blocked users (`blockedUsers/blk_{blocker}_{blocked}` or `user_blocks/blk_{blocker}_{blocked}`) are enforced in Firestore security rules on `chats/{chatId}/messages/{messageId}` creation so neither blocked user nor blocker can message while blocked.
5. **Safe Non-Existent Document Lookups**: All `allow get` checks guard against `resource == null` before evaluating `resource.data` so checking whether a chat, typing doc, device record, or block exists never triggers false `PERMISSION_DENIED`.
6. **Story Expiration & Viewer Access**: Stories enforce valid expiration (`24|48|72` hours), immutable author UID/media fields, and server-side exclusion/allowlist enforcement (`excludedViewerIds`, `allowedViewerIds`).
7. **Reports & Admin RBAC**: Users can submit real safety reports (`status == 'Pending'`), while only verified admins (`admins/{uid}` with `active == true`) can resolve/dismiss reports, moderate users, and inspect aggregate platform stats.
8. **Atomic Super Admin Initialization**: Hardcoded emails are forbidden in rules. The very first verified account to claim `super_admin` atomically writes `system_security/super_admin_lock` (`allow update, delete: if false`) and `admins/{uid}` inside one Firestore transaction/batch; subsequent admins can only be promoted via single-use `admin_invites` issued by `super_admin`.
9. **Server-Side Feature Enforcement**: All 34 feature controls in `app_config/features` (`state: enabled | disabled | suspended`, `permission: all | verified_only | admins_only`) are enforced directly in Firestore rules for messaging, groups, editing, deleting, reactions, stories, contacts, communities, presence, typing, and TikTok engagement.
10. **Security Center & Credential Isolation**: TOTP secrets, hashed backup codes, and `minValidSessionMs` live exclusively in owner-only `user_security/{uid}`. WebAuthn credentials store public keys only (`user_passkeys/{credId}`).

## 2. Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Blocked Message Bypass**: User B attempts `create` in `/chats/{chatId}/messages/{id}` when `/blockedUsers/blk_{userA}_{userB}` exists.
2. **Cross-User Chat Spying**: User C attempts `get` or `list` on `/chats/chat_{userA}_{userB}` or `/chats/chat_{userA}_{userB}/messages`.
3. **Contact List Intrusion**: User A attempts to read or write `/contacts/{userB}/items/{contactId}`.
4. **Block Tampering**: Blocked user B attempts to `delete` `/blockedUsers/blk_{userA}_{userB}`.
5. **Story Media Overwrite**: User B attempts to overwrite `mediaUrl`, `uid`, or `expiresAtMs` on User A's story.
6. **Story Only-Share-With Bypass**: User C attempts to read a story with `privacy == 'Only share with...'` when not listed in `allowedViewerIds`.
7. **Report Forgery**: User A attempts to create a report with `status: 'Resolved'` or impersonate `reporterUid` of User B.
8. **Shadow Field Injection**: Create/update any chat, message, story, or profile document with unapproved extra fields.
9. **Client-Forged Timestamps**: Create a chat message, story, or report with client `Timestamp` instead of `request.time`.
10. **Self-Admin Escalation**: Non-admin user attempts to create `/admins/{uid}` after `/system_security/super_admin_lock` exists, or updates `/system_security/super_admin_lock`.
11. **Disabled Feature Bypass**: User attempts to `create` a message in `/chats/{chatId}/messages/{id}` when `app_config/features.chat.privateMessaging.state` is `'disabled'` or `'suspended'`.
12. **Cross-User Security Secret Read**: User B attempts to `get` `/user_security/{userA}` or overwrite `/user_passkeys/{credA}` belonging to User A.

## 3. NEXUS DISCOVER Invariants
11. **Zero PII Exposure in Discover**: `/discover_profiles/{uid}` contains strictly public fields (`fullName`, `username`, `about`, `avatarUrl`, `coverUrl`, `verified`, `accountPrivacy`, `discoverable`, counts) — never `phone` or `email`. List queries require `resource.data.discoverable == true && resource.data.suspended != true` (or admin).
12. **Private Profile Follow Approval & Anti-Self/Duplicate Follow**: `/discover_follows/{followId}` uses deterministic IDs `df_{followerUid}_{targetUid}` with `followerUid != targetUid`. Private target accounts (`accountPrivacy == 'private'`) require `status == 'pending'` on creation; only the target user can approve (`pending -> accepted`).
13. **Bilateral Block Isolation Across Discover**: Neither blocker nor blocked user can create follow edges, read private/public Discover posts of the other, like posts authored by the other, or comment on posts authored by the other.
14. **Admin-Only Verification & Suspension**: Users cannot set `verified: true` or clear `suspended: true` on `/discover_profiles/{uid}` or promote moderation state on `/discover_posts/{postId}`.
15. **Discover Feature Gate**: Writing posts, follows, likes, or comments checks `isFeatureEnabled('social', 'discover')` and `!isSuspendedUser()`.

## 4. NEXUS DISCOVER Adversarial Payloads (Must Return PERMISSION_DENIED)
13. **Self-Follow Bypass**: User A attempts to create `/discover_follows/df_{userA}_{userA}` with `followerUid == targetUid`.
14. **Private Follow Auto-Approval**: User A attempts to create `/discover_follows/df_{userA}_{userB}` with `status: 'accepted'` when User B's `/discover_profiles/{userB}.accountPrivacy == 'private'`.
15. **Blocked User Post Interaction**: User B attempts to create `/discover_post_likes/dpl_{postId}_{userB}` or `/discover_posts/{postId}/comments/{id}` on User A's post when `blockedUsers/blk_{userA}_{userB}` exists.
16. **Verification Badge Spoofing**: Non-admin User A creates or updates `/discover_profiles/{userA}` setting `verified: true` or `suspended: false` when suspended.
17. **Discover Disabled Write**: Non-admin user attempts to create `/discover_posts/{id}` while `app_config/features.social.discover.state` is `'disabled'`.

## 5. NEXUS QR CONNECT & NEXUS MOMENTS Invariants
16. **Zero PII in QR Payloads**: QR codes contain strictly opaque UIDs/QR IDs or public URLs (`?nxqr=...`). Resolution via `POST /api/qr/resolve` + Firestore never returns `phone`, `email`, or tokens and enforces bilateral blocks, suspension status, and profile privacy.
17. **Admin-Only Official QR Records**: `/qr_codes/{qrId}` allows `create`, `update`, and `delete` strictly by active verified admins (`isAdmin()`). Signed-in users can read active QR records only.
18. **Story Audience Isolation**: Stories set to `'Close Friends'`, `'Custom audience'`, or `'Only share with...'` are readable and listable strictly by the author, admins, or UIDs explicitly present in `allowedViewerIds`. Bilaterally blocked or `excludedViewerIds` users are denied.
19. **Story Preferences Ownership**: `/user_story_prefs/{userId}` (`closeFriendIds`, `mutedStoryUids`) is readable and writable strictly by `userId` (`isOwner(userId)`).

## 6. NEXUS QR CONNECT & NEXUS MOMENTS Adversarial Payloads
18. **Non-Admin Official QR Forgery**: Non-admin user attempts to create or activate `/qr_codes/qr_official`.
19. **Close Friends Story Leak**: User C (not in `allowedViewerIds`) queries or `get`s a story with `privacy == 'Close Friends'`.
20. **Cross-User Story Viewers Snooping**: User B attempts to `list` `/stories/{storyId}/views` on User A's story.
21. **Story Preferences Intrusion**: User B attempts to read or modify `/user_story_prefs/{userA}` Close Friends or muted list.

## 7. NEXUS CHAT PRO Phase 6 Invariants (Themes, Global Animations, AI Control & Live Preview)
20. **Global Animation Schema Enforcement**: `/app_config/branding_animations` strictly validates `globalAnimations` as an optional map alongside the fixed allowlist of keys (`hasOnly([...])`), writable strictly by active verified admins (`isAdmin()`).
21. **Custom Theme & Wallpaper Sanitization**: User chat theme customizations in `user_experience/{uid}` normalize and constrain `customWallpaperUrl` via `isSafeCustomImageUrl` (allowing only `https://`, `http://`, `data:image/`, or `/`, capped at 450 KB) and strict hex regex validation (`/^#[0-9a-fA-F]{3,8}$/`) for bubble and background colors, blocking `javascript:` or XSS style injection.
22. **Server-Side AI Proxy & Admin Authorization**: AI provider keys are resolved exclusively on the backend (`serverAi.ts`) from Firestore `admin_private/ai_config` or `process.env`; `/api/admin/ai-assistant` verifies Firebase ID tokens and active admin status before returning or executing live configuration suggestions.
23. **Live Preview Draft Isolation**: Visual edits inside `AdminLivePreviewPane` remain strictly sandboxed in component state / browser `localStorage` until an authorized admin explicitly confirms the diff summary and executes **Publish Changes**.

## 8. Phase 6 Adversarial Payloads (Must Return PERMISSION_DENIED or Rejection)
22. **Non-Admin Animation Overwrite**: Non-admin user attempts to `write` `/app_config/branding_animations` with unapproved `globalAnimations` or arbitrary keys.
23. **Malformed Wallpaper Protocol Injection**: User attempts to persist `javascript:alert(1)` inside `chatCustomization.customWallpaperUrl`; `normalizeChatCustomization` strips it to `''` and `resolveChatThemeAppearance` refuses unsafe URLs.
24. **Unauthenticated Admin AI Control Call**: Unauthenticated client posts to `/api/admin/ai-assistant`; server rejects with `401 Unauthorized` or `403 Forbidden`.

## 9. Connectivity Health & Dual Primary Super Admin Invariants
25. **Read-Only Startup Connectivity Probe**: `/test/connection` permits strictly `allow get: if true;` (no `list`, no writes) so client health probes (`getDocFromServer`) succeed cleanly without `PERMISSION_DENIED`.
26. **Verified Dual Super Admin Authorization**: Both verified primary owner emails (`ankoncosta65@gmail.com` and `warkmail2026@gmail.com`) are enforced identically across Firestore rules (`isPrimaryEmailToken()` + `isVerifiedAccount()`) and backend token verification middleware.

## 10. Official Admin Identity & WhatsApp-Style Push Notification Invariants
27. **Official Admin RBAC Isolation**: Official Admin badges, glowing green rings, `superAdminUids`, `officialBadgeEnabled`, and `officialTitle` are derived exclusively from `/app_config/admin_visibility`, which permits `create`/`update` strictly when `isSuperAdmin()` is satisfied. Normal users cannot forge or self-assign `superAdminUids` or Official Admin status, and standard user `verified` badges remain isolated.
28. **Push Token & Delivery Security**: `/user_push_tokens/{userId}` tokens and backend `/api/push/*` endpoints are owner-authenticated (Firebase ID Token verified server-side); VAPID private keys and Firebase Admin credentials never reach client bundles. Active-chat, PIN-lock, and self-sender suppression prevent duplicate or leaked banners on locked screens.
29. **Adversarial Payloads (Must Return PERMISSION_DENIED or 401/403)**:
   - Non-Super-Admin attempts to `write` `/app_config/admin_visibility` to add their UID to `superAdminUids` or enable `officialBadgeEnabled`.
   - Unauthenticated caller requests `GET /api/push/status` or `POST /api/push/subscribe`.

## 11. Meta AI Friend, Friendship Hub (11 Shared Spaces), Personal Sanctuary & Badges Invariants
30. **Owner-Only Personal Sanctuary Isolation**: `/users/{uid}/secret_diary/{id}`, `/users/{uid}/voice_diary/{id}`, and `/users/{uid}/meta_ai_messages/{id}` enforce strict `isOwner(uid)` access; `/users/{uid}/mood_calendar/{dateKey}` and `/users/{uid}/memory_albums/{albumId}` isolate private items to `isOwner(uid)` unless `sharedWithFriends == true` or `request.auth.uid in existing().sharedWithUids` and not bilaterally blocked.
31. **Two-Friend Master Gate & Time Capsule Temporal Lock**: All 11 shared collections under `/friendships/{pairId}/...` verify `isFriendshipMember(pairId)` referencing `/friendships/{pairId}.memberIds` (immutable membership after creation). Time Capsules forbid lowering `openAtMs` and enforce `request.time.toMillis() >= existing().openAtMs` before `openedAtMs` can be stamped.
32. **Profile Visitors Privacy & Anti-Impersonation**: Writing `/users/{targetUid}/profile_visitors/{visitorUid}` requires `visitorUid == request.auth.uid && targetUid != request.auth.uid && notBlockedEither(targetUid, visitorUid)`. Only `targetUid` can list/delete visitor history.
33. **Admin-Only Badges & Meta AI Global Config**: `/custom_badges/{id}`, `/user_badges/{uid}`, and `/app_config/meta_ai_friend` allow read by signed-in users and write strictly by `isAdmin()`.
34. **Adversarial Payloads (Must Return PERMISSION_DENIED)**:
   - User C (not in `friendships/{pairId}.memberIds`) attempts to read/write `/friendships/{pairId}/capsules/{id}` or `/garden/state`.
   - Recipient User B attempts to mark `/friendships/{pairId}/capsules/{id}` `openedAtMs` before `openAtMs` (`request.time.toMillis() < existing().openAtMs`).
   - User B attempts to read `/users/{userA}/secret_diary/{id}` or `/users/{userA}/voice_diary/{id}`.
   - User B writes `/users/{userA}/profile_visitors/{userC}` impersonating User C.
   - Non-admin user attempts to assign `/user_badges/{uid}` or mutate `/custom_badges/{id}` or `/app_config/meta_ai_friend`.

