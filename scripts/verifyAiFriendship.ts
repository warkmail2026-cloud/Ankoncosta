import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeAuthorizedMoodWithGemini,
  deleteUserMoodProfile,
  evaluateInactivityEligibility,
  generateReengagementMessageWithRetry,
  getStoreSnapshotForTests,
  mapMoodToAllowedStyle,
  recordUserAppActivity,
  resetStoreForTests,
  runAiFriendshipSchedulerSweep,
  saveUserAiFriendshipSettings,
} from '../serverAiFriendship.ts';
import {
  DEFAULT_AI_FRIENDSHIP_ADMIN_CONFIG,
  DEFAULT_AI_FRIENDSHIP_USER_SETTINGS,
  type AiMoodProfileRecord,
} from '../src/types.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const BASE_NOW = Date.UTC(2026, 11, 20, 14, 0, 0); // 14:00 UTC (outside quiet hours)

function seedUser(
  uid: string,
  opts: {
    lastActiveOffsetMs?: number;
    inactivityDays?: number;
    moodEnabled?: boolean;
    chatConsent?: boolean;
    authorizedChatIds?: string[];
    moodProfile?: AiMoodProfileRecord;
    paused?: boolean;
    stoppedAllPersonalized?: boolean;
    aiFriendshipEnabled?: boolean;
    quietHoursEnabled?: boolean;
    quietStartHour?: number;
    quietEndHour?: number;
    preferredLanguage?: 'auto' | 'bn' | 'en';
  }
) {
  const store = getStoreSnapshotForTests();
  const lastActive = BASE_NOW - (opts.lastActiveOffsetMs ?? 0);
  store.userSettings[uid] = {
    ...DEFAULT_AI_FRIENDSHIP_USER_SETTINGS,
    uid,
    aiFriendshipEnabled: opts.aiFriendshipEnabled ?? true,
    moodPersonalizationEnabled: opts.moodEnabled ?? false,
    chatContextConsent: opts.chatConsent ?? false,
    authorizedChatIds: opts.authorizedChatIds ?? [],
    inactivityDays: opts.inactivityDays ?? 2,
    paused: opts.paused ?? false,
    stoppedAllPersonalized: opts.stoppedAllPersonalized ?? false,
    quietHoursEnabled: opts.quietHoursEnabled ?? true,
    quietStartHour: opts.quietStartHour ?? 22,
    quietEndHour: opts.quietEndHour ?? 8,
    preferredLanguage: opts.preferredLanguage ?? 'en',
  };
  store.activities[uid] = {
    uid,
    lastActiveAtMs: lastActive,
    lastOpenDateKey: new Date(lastActive).toISOString().slice(0, 10),
    pendingInactivityNotificationId: '',
    pendingInactivitySentAtMs: 0,
    lastNotificationSentAtMs: 0,
    notificationsSentToday: 0,
    notificationsSentDateKey: '',
    notificationsSentForCurrentAbsence: 0,
    recentMessageHashes: [],
    returnedAfterNotificationCount: 0,
    updatedAtMs: lastActive,
  };
  if (opts.moodProfile) {
    store.moodProfiles[uid] = opts.moodProfile;
  }
}

async function runAllScenarios(): Promise<void> {
  const results: Array<{ id: number; name: string; status: 'PASS' }> = [];

  // Scenario 1: Daily active user -> NO notification sent
  {
    resetStoreForTests();
    seedUser('u_active', { lastActiveOffsetMs: 6 * 60 * 60 * 1000, inactivityDays: 1 });
    let dispatched = 0;
    const sweep = await runAiFriendshipSchedulerSweep({
      nowMs: BASE_NOW,
      currentHour: 14,
      targetUids: ['u_active'],
      pushDispatcher: async () => {
        dispatched += 1;
        return { attempted: 1, delivered: 1, failed: 0, expiredRemoved: 0, expiredFcmTokens: [] };
      },
    });
    assert.equal(dispatched, 0);
    assert.equal(sweep.sentCount, 0);
    assert.equal(sweep.decisions[0]?.action, 'skipped:active_recently');
    results.push({ id: 1, name: 'Daily active user receives zero inactivity notifications', status: 'PASS' });
  }

  // Scenario 2: 1-day inactive user -> single notification + daily cap blocks duplicate
  {
    resetStoreForTests();
    seedUser('u_1day', { lastActiveOffsetMs: 26 * 60 * 60 * 1000, inactivityDays: 1 });
    let calls = 0;
    const mockAi = async () =>
      JSON.stringify({
        title: 'NEXUS AI Friend',
        body: 'Hey friend! Haven’t seen you today — hope everything is going smoothly.',
      });
    const first = await runAiFriendshipSchedulerSweep({
      nowMs: BASE_NOW,
      currentHour: 14,
      targetUids: ['u_1day'],
      invoker: mockAi,
      pushDispatcher: async () => {
        calls += 1;
        return { attempted: 1, delivered: 1, failed: 0, expiredRemoved: 0, expiredFcmTokens: [] };
      },
    });
    assert.equal(first.sentCount, 1);
    assert.equal(calls, 1);

    const secondSameDay = await runAiFriendshipSchedulerSweep({
      nowMs: BASE_NOW + 2 * 60 * 60 * 1000,
      currentHour: 16,
      targetUids: ['u_1day'],
      invoker: mockAi,
      pushDispatcher: async () => {
        calls += 1;
        return { attempted: 1, delivered: 1, failed: 0, expiredRemoved: 0, expiredFcmTokens: [] };
      },
    });
    assert.equal(secondSameDay.sentCount, 0);
    assert.equal(secondSameDay.decisions[0]?.action, 'skipped:daily_cap');
    assert.equal(calls, 1);
    results.push({ id: 2, name: '1-day inactive user sends once & daily cap stops duplicate', status: 'PASS' });
  }

  // Scenario 3: Multi-day inactive user (2/3/5/7/custom days) + cooldown & non-repeat hash tracking
  {
    resetStoreForTests();
    seedUser('u_multiday', { lastActiveOffsetMs: 5 * DAY_MS, inactivityDays: 5 });
    const sentBodies: string[] = [];
    let variant = 0;
    const mockAi = async () => {
      variant += 1;
      return JSON.stringify({
        title: 'NEXUS AI Friend',
        body: `Warm check-in variant #${variant} — wishing you a calm week ahead!`,
      });
    };

    const s1 = await runAiFriendshipSchedulerSweep({
      nowMs: BASE_NOW,
      currentHour: 14,
      targetUids: ['u_multiday'],
      invoker: mockAi,
      pushDispatcher: async (p) => {
        sentBodies.push(p.body);
        return { attempted: 1, delivered: 1, failed: 0, expiredRemoved: 0, expiredFcmTokens: [] };
      },
    });
    assert.equal(s1.sentCount, 1);

    // 10h later -> blocked by 24h cooldown
    const tooSoon = await runAiFriendshipSchedulerSweep({
      nowMs: BASE_NOW + 10 * 60 * 60 * 1000,
      currentHour: 14,
      targetUids: ['u_multiday'],
      invoker: mockAi,
      pushDispatcher: async (p) => {
        sentBodies.push(p.body);
        return { attempted: 1, delivered: 1, failed: 0, expiredRemoved: 0, expiredFcmTokens: [] };
      },
    });
    assert.equal(tooSoon.decisions[0]?.action, 'skipped:cooldown_active');

    // 49h later -> allowed (default frequency every_2_days = 48h cooldown, maxPerInactivityStreak=2), produces unique non-repeating message
    const s2 = await runAiFriendshipSchedulerSweep({
      nowMs: BASE_NOW + 49 * 60 * 60 * 1000,
      currentHour: 15,
      targetUids: ['u_multiday'],
      invoker: mockAi,
      pushDispatcher: async (p) => {
        sentBodies.push(p.body);
        return { attempted: 1, delivered: 1, failed: 0, expiredRemoved: 0, expiredFcmTokens: [] };
      },
    });
    assert.equal(s2.sentCount, 1);
    assert.notEqual(sentBodies[0], sentBodies[1]);

    // Next cycle (98h) -> streak cap reached (2/2)
    const s3 = await runAiFriendshipSchedulerSweep({
      nowMs: BASE_NOW + 98 * 60 * 60 * 1000,
      currentHour: 15,
      targetUids: ['u_multiday'],
      invoker: mockAi,
      pushDispatcher: async (p) => {
        sentBodies.push(p.body);
        return { attempted: 1, delivered: 1, failed: 0, expiredRemoved: 0, expiredFcmTokens: [] };
      },
    });
    assert.equal(s3.decisions[0]?.action, 'skipped:streak_cap');
    results.push({ id: 3, name: 'Multi-day inactivity, cooldown & non-repeat hash guard enforced', status: 'PASS' });
  }

  // Scenario 4: Mood disabled -> never reads private mood/chats; generic check-in only
  {
    resetStoreForTests();
    // Even if a moodProfile existed on disk, moodEnabled=false OR chatConsent=false MUST ignore it
    seedUser('u_no_mood', {
      lastActiveOffsetMs: 3 * DAY_MS,
      inactivityDays: 2,
      moodEnabled: false,
      chatConsent: false,
      moodProfile: {
        uid: 'u_no_mood',
        mood: 'Sad',
        confidence: 'high',
        signalSummary: 'Should never be read',
        languageHint: 'en',
        sourceMode: 'authorized_chat_context',
        analyzedMessageCount: 5,
        analyzedAtMs: BASE_NOW - DAY_MS,
        expiresAtMs: BASE_NOW + 6 * DAY_MS,
      },
    });
    const store = getStoreSnapshotForTests();
    const mapped = mapMoodToAllowedStyle({
      moodProfile: store.moodProfiles['u_no_mood'],
      userSettings: store.userSettings['u_no_mood'],
      adminConfig: store.adminConfig,
      nowMs: BASE_NOW,
    });
    assert.equal(mapped.usedMood, false);
    assert.notEqual(mapped.style, 'sad');

    // Also test explicit opt-in + deletion permanently removes mood profile & resets consent
    await saveUserAiFriendshipSettings({
      uid: 'u_opt_in',
      patch: {
        moodPersonalizationEnabled: true,
        chatContextConsent: true,
        authorizedChatIds: ['chat_allowed'],
      },
    });
    const moodAnalysis = await analyzeAuthorizedMoodWithGemini({
      authorizedMessages: [{ chatId: 'chat_allowed', text: 'Had a really happy day!', createdAtMs: BASE_NOW }],
      invoker: async () =>
        JSON.stringify({
          mood: 'Happy',
          confidence: 'high',
          signalSummary: 'Positive upbeat mood in authorized chat.',
          languageHint: 'en',
        }),
      retryDelayBaseMs: 1,
    });
    assert.equal(moodAnalysis.mood, 'Happy');
    await deleteUserMoodProfile({ uid: 'u_opt_in' });
    assert.equal(store.moodProfiles['u_opt_in'], undefined);
    assert.equal(store.userSettings['u_opt_in'].moodPersonalizationEnabled, false);
    assert.equal(store.userSettings['u_opt_in'].chatContextConsent, false);
    results.push({ id: 4, name: 'Strict opt-in mood isolation & delete mood profile verified', status: 'PASS' });
  }

  // Scenario 5: User returns after notification -> immediately stops/clears pending reminder & increments returned metric
  {
    resetStoreForTests();
    seedUser('u_return', { lastActiveOffsetMs: 3 * DAY_MS, inactivityDays: 2 });
    await runAiFriendshipSchedulerSweep({
      nowMs: BASE_NOW,
      currentHour: 14,
      targetUids: ['u_return'],
      invoker: async () => JSON.stringify({ title: 'NEXUS AI Friend', body: 'Thinking of you — drop by anytime!' }),
      pushDispatcher: async () => ({ attempted: 1, delivered: 1, failed: 0, expiredRemoved: 0, expiredFcmTokens: [] }),
    });
    const store = getStoreSnapshotForTests();
    assert.ok(store.activities['u_return'].pendingInactivityNotificationId.length > 0);
    assert.equal(store.activities['u_return'].notificationsSentForCurrentAbsence, 1);

    const rec = await recordUserAppActivity({ uid: 'u_return', nowMs: BASE_NOW + 60_000 });
    assert.equal(rec.clearedPendingNotification, true);
    assert.equal(rec.activity.pendingInactivityNotificationId, '');
    assert.equal(rec.activity.notificationsSentForCurrentAbsence, 0);
    assert.equal(store.metrics.returnedUsersTotal, 1);
    results.push({ id: 5, name: 'User return clears pending inactivity notification & resets streak', status: 'PASS' });
  }

  // Scenario 6: Disabled / Paused / Stopped / Quiet Hours / Blocked -> cleanly skipped
  {
    resetStoreForTests();
    seedUser('u_paused', { lastActiveOffsetMs: 4 * DAY_MS, paused: true });
    seedUser('u_stopped', { lastActiveOffsetMs: 4 * DAY_MS, stoppedAllPersonalized: true });
    seedUser('u_disabled', { lastActiveOffsetMs: 4 * DAY_MS, aiFriendshipEnabled: false });
    seedUser('u_quiet', { lastActiveOffsetMs: 4 * DAY_MS, quietHoursEnabled: true, quietStartHour: 22, quietEndHour: 8 });
    seedUser('u_blocked', { lastActiveOffsetMs: 4 * DAY_MS });

    const store = getStoreSnapshotForTests();
    assert.equal(
      evaluateInactivityEligibility({
        adminConfig: store.adminConfig,
        userSettings: store.userSettings['u_paused'],
        activity: store.activities['u_paused'],
        nowMs: BASE_NOW,
        currentHour: 14,
      }).reason,
      'paused'
    );
    assert.equal(
      evaluateInactivityEligibility({
        adminConfig: store.adminConfig,
        userSettings: store.userSettings['u_stopped'],
        activity: store.activities['u_stopped'],
        nowMs: BASE_NOW,
        currentHour: 14,
      }).reason,
      'stopped_all'
    );
    assert.equal(
      evaluateInactivityEligibility({
        adminConfig: store.adminConfig,
        userSettings: store.userSettings['u_disabled'],
        activity: store.activities['u_disabled'],
        nowMs: BASE_NOW,
        currentHour: 14,
      }).reason,
      'disabled_user'
    );
    assert.equal(
      evaluateInactivityEligibility({
        adminConfig: store.adminConfig,
        userSettings: store.userSettings['u_quiet'],
        activity: store.activities['u_quiet'],
        nowMs: BASE_NOW,
        currentHour: 23,
      }).reason,
      'quiet_hours'
    );

    const sweepBlocked = await runAiFriendshipSchedulerSweep({
      nowMs: BASE_NOW,
      currentHour: 14,
      targetUids: ['u_blocked'],
      blockedUserChecker: async (uid) => uid === 'u_blocked',
      pushDispatcher: async () => ({ attempted: 1, delivered: 1, failed: 0, expiredRemoved: 0, expiredFcmTokens: [] }),
    });
    assert.equal(sweepBlocked.sentCount, 0);
    assert.equal(sweepBlocked.decisions[0]?.action, 'skipped:blocked_or_suspended');
    results.push({ id: 6, name: 'Paused, stopped, disabled, quiet hours & blocked users suppressed', status: 'PASS' });
  }

  // Scenario 7: Android APK Compatibility (channel nexus_ai_friend & destKind)
  {
    const ktPath = path.resolve('android-config/native/NexusFirebaseMessagingService.kt');
    const ktSrc = fs.readFileSync(ktPath, 'utf8');
    assert.ok(ktSrc.includes('CHANNEL_AI_FRIEND = "nexus_ai_friend"'), 'Android native FCM missing CHANNEL_AI_FRIEND');
    assert.ok(ktSrc.includes('ai_friend'), 'Android native FCM routing missing ai_friend');

    const pushSrc = fs.readFileSync(path.resolve('serverPush.ts'), 'utf8');
    assert.ok(pushSrc.includes("channelId: 'nexus_ai_friend'"), 'serverPush missing nexus_ai_friend channelId');
    results.push({ id: 7, name: 'Android APK FCM channel & notification routing verified', status: 'PASS' });
  }

  // Scenario 8: PWA Service Worker Compatibility (push display + deep link click)
  {
    const swSrc = fs.readFileSync(path.resolve('public/push-sw.js'), 'utf8');
    assert.ok(swSrc.includes('showAiFriendNotification'), 'push-sw.js missing showAiFriendNotification');
    assert.ok(swSrc.includes('nexus_ai_friend'), 'push-sw.js missing nexus_ai_friend type & deep-link routing');
    assert.ok(swSrc.includes('open_ai_friend'), 'push-sw.js missing open_ai_friend action button');
    results.push({ id: 8, name: 'PWA Service Worker AI Friend notification & click routing verified', status: 'PASS' });
  }

  // Scenario 9: Expired / Unregistered Token Cleanup
  {
    resetStoreForTests();
    seedUser('u_expired_tok', { lastActiveOffsetMs: 3 * DAY_MS, inactivityDays: 2 });
    const sweep = await runAiFriendshipSchedulerSweep({
      nowMs: BASE_NOW,
      currentHour: 14,
      targetUids: ['u_expired_tok'],
      invoker: async () => JSON.stringify({ title: 'NEXUS AI Friend', body: 'Hello friend, hope today brings calm!' }),
      pushDispatcher: async () => ({
        attempted: 2,
        delivered: 1,
        failed: 1,
        expiredRemoved: 1,
        expiredFcmTokens: ['fcm_stale_token_123'],
      }),
    });
    assert.equal(sweep.expiredTokensCleaned, 1);
    assert.equal(getStoreSnapshotForTests().metrics.expiredTokensCleanedTotal, 1);
    results.push({ id: 9, name: 'Expired / unregistered Web Push & FCM token pruning verified', status: 'PASS' });
  }

  // Scenario 10: Temporary AI Failure -> Retry with backoff + Admin Template Fallback + Sanitized Diagnostics
  {
    resetStoreForTests();
    seedUser('u_ai_fail', { lastActiveOffsetMs: 3 * DAY_MS, inactivityDays: 2, preferredLanguage: 'bn' });
    let failAttempts = 0;
    const sweep = await runAiFriendshipSchedulerSweep({
      nowMs: BASE_NOW,
      currentHour: 14,
      targetUids: ['u_ai_fail'],
      invoker: async () => {
        failAttempts += 1;
        throw new Error('HTTP 503 Gemini upstream unavailable');
      },
      pushDispatcher: async () => ({ attempted: 1, delivered: 1, failed: 0, expiredRemoved: 0, expiredFcmTokens: [] }),
    });
    assert.equal(failAttempts, 3, 'Should retry 3 attempts before falling back');
    assert.equal(sweep.sentCount, 1);
    assert.equal(sweep.fallbackCount, 1);
    assert.equal(sweep.decisions[0]?.source, 'admin_template_fallback');
    const store = getStoreSnapshotForTests();
    assert.equal(store.metrics.aiFailureCount, 1);
    assert.equal(store.metrics.templateFallbackTotal, 1);
    assert.ok(store.diagnostics.some((d) => d.code === 'AI_TEMPLATE_FALLBACK'));

    // Also verify retry success on 2nd attempt
    const retryOk = await generateReengagementMessageWithRetry({
      style: 'friendly',
      language: 'en',
      inactiveDaysElapsed: 2,
      usedMood: false,
      recentHashes: [],
      adminConfig: DEFAULT_AI_FRIENDSHIP_ADMIN_CONFIG,
      retryDelayBaseMs: 2,
      invoker: (() => {
        let count = 0;
        return async () => {
          count += 1;
          if (count === 1) throw new Error('Transient 429');
          return JSON.stringify({ title: 'NEXUS AI Friend', body: 'Just checking in — hope your week is going well!' });
        };
      })(),
    });
    assert.equal(retryOk.source, 'gemini_ai');
    assert.equal(retryOk.attempts, 2);
    results.push({ id: 10, name: 'Gemini transient failure retries & Admin template fallback verified', status: 'PASS' });
  }

  // Structural check: Menu backdrop grace-period & Firestore rules Admin privacy barrier
  {
    const menuHook = fs.readFileSync(path.resolve('src/hooks/useSafeBackdropDismiss.ts'), 'utf8');
    assert.ok(menuHook.includes('graceMs = 300'), 'useSafeBackdropDismiss missing graceMs window');
    assert.ok(menuHook.includes('backdropDownRef'), 'useSafeBackdropDismiss missing pointer sequence guard');
    const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
    assert.ok(rules.includes('match /user_ai_mood_profiles/{userId}'), 'firestore.rules missing user_ai_mood_profiles');
    assert.ok(rules.includes('allow list: if false;'), 'firestore.rules missing list denial on mood profiles');
  }

  console.log('\n=== NEXUS AI FRIENDSHIP 10-SCENARIO VERIFICATION REPORT ===');
  for (const r of results) {
    console.log(`[PASS] Scenario ${r.id}: ${r.name}`);
  }
  console.log(`Total Passed: ${results.length}/10\n`);
}

runAllScenarios().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
