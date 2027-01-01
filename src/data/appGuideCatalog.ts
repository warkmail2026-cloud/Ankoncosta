import { AppGuideDefinition, AppGuideLanguage, MainTab, SettingsCategoryId } from '../types';

export const BUILTIN_APP_GUIDES: AppGuideDefinition[] = [
  {
    id: 'guide-passkeys',
    category: 'security',
    titleEn: 'Set Up Google Password Manager Passkey',
    titleBn: 'Google Password Manager পাসকি সেটআপ করুন',
    titleBanglish: 'Google Password Manager Passkey Setup',
    summaryEn:
      'Register a real WebAuthn passkey (fingerprint, face unlock, or device PIN) synced with Google Password Manager.',
    summaryBn:
      'Google Password Manager-এর সাথে ফিঙ্গারপ্রিন্ট, ফেস আনলক বা ডিভাইস পিন পাসকি যুক্ত করুন।',
    summaryBanglish:
      'Google Password Manager diye real fingerprint/face passkey set korun.',
    sensitiveWarningEn:
      'Adding or removing passkeys modifies your account sign-in credentials. Confirm your device screen lock before proceeding.',
    sensitiveWarningBn:
      'পাসকি যুক্ত বা মুছলে আপনার অ্যাকাউন্ট লগইন নিরাপত্তা পরিবর্তিত হবে। নিশ্চিত হলে এগিয়ে যান।',
    sensitiveWarningBanglish:
      'Passkey change korle apnar account login credentials update hobe. Sure hoye confirm korun.',
    steps: [
      {
        id: 'pk-1',
        titleEn: 'Open Settings',
        titleBn: 'সেটিংস খুলুন',
        titleBanglish: 'Settings Open Korun',
        instructionEn: 'Go to Settings from the top menu on Chats.',
        instructionBn: 'চ্যাটসের উপরের মেনু থেকে Settings খুলুন।',
        instructionBanglish: 'Chats er uporer menu theke Settings e jan.',
        actionLabelEn: 'Open Settings',
        actionLabelBn: 'সেটিংস খুলুন',
        actionLabelBanglish: 'Settings Kholo',
        routeTab: 'chats',
        openSettings: true,
        targetSelector: '[data-guide-target="settings-cat-security"]',
      },
      {
        id: 'pk-2',
        titleEn: 'Open Security Settings',
        titleBn: 'Security সেটিংস খুলুন',
        titleBanglish: 'Security Open Korun',
        instructionEn: 'Tap Security to view 2FA, biometric lock, and Passkeys.',
        instructionBn: '2FA, বায়োমেট্রিক লক এবং Passkeys দেখতে Security-তে ট্যাপ করুন।',
        instructionBanglish: 'Passkeys ar 2FA dekhar jonno Security te tap korun.',
        actionLabelEn: 'Open Security',
        actionLabelBn: 'Security খুলুন',
        actionLabelBanglish: 'Security Kholo',
        openSettings: true,
        settingsCategory: 'security',
        targetSelector: '[data-guide-target="settings-passkeys-section"]',
        isSensitive: true,
        requiresConfirmation: true,
      },
      {
        id: 'pk-3',
        titleEn: 'Create & Name Passkey',
        titleBn: 'পাসকি তৈরি করুন',
        titleBanglish: 'Add Passkey Button E Tap Korun',
        instructionEn:
          'Tap "Add Passkey" inside the Passkeys panel and confirm with fingerprint, face unlock, or device PIN.',
        instructionBn:
          'Passkeys অংশে "Add Passkey" ট্যাপ করে ফিঙ্গারপ্রিন্ট বা পিন দিয়ে সংরক্ষণ করুন।',
        instructionBanglish:
          'Passkeys section e "Add Passkey" chepe fingerprint/PIN diye save korun.',
        actionLabelEn: 'Focus Passkeys',
        actionLabelBn: 'Passkeys দেখুন',
        actionLabelBanglish: 'Passkeys Dekhun',
        openSettings: true,
        settingsCategory: 'security',
        targetSelector: '[data-guide-target="settings-passkeys-section"]',
        isSensitive: true,
        requiresConfirmation: true,
      },
    ],
  },
  {
    id: 'guide-privacy',
    category: 'privacy',
    titleEn: 'Control Online Status, Read Receipts & Blocking',
    titleBn: 'অনলাইন স্ট্যাটাস, ব্লু টিক ও ব্লক নিয়ন্ত্রণ',
    titleBanglish: 'Online Status, Read Receipts & Block Settings',
    summaryEn:
      'Configure who sees your Last Seen, Online badge, Blue Ticks, and manage blocked accounts.',
    summaryBn:
      'আপনার Last Seen, অনলাইন স্ট্যাটাস, Read Receipts ও ব্লক লিস্ট নিয়ন্ত্রণ করুন।',
    summaryBanglish: 'Ke apnar Online/Last Seen dekhbe ar block list manage korun.',
    steps: [
      {
        id: 'pr-1',
        titleEn: 'Open Privacy in Settings',
        titleBn: 'Settings থেকে Privacy খুলুন',
        titleBanglish: 'Settings Theke Privacy Kholo',
        instructionEn: 'Open Settings and choose the Privacy category.',
        instructionBn: 'Settings খুলে Privacy অপশন বেছে নিন।',
        instructionBanglish: 'Settings e giye Privacy option select korun.',
        actionLabelEn: 'Open Privacy',
        actionLabelBn: 'Privacy খুলুন',
        actionLabelBanglish: 'Privacy Kholo',
        openSettings: true,
        settingsCategory: 'privacy',
        targetSelector: '[data-guide-target="settings-cat-privacy"]',
      },
      {
        id: 'pr-2',
        titleEn: 'Adjust Visibility & Blocked Contacts',
        titleBn: 'ভিজিবিলিটি ও ব্লক লিস্ট সেট করুন',
        titleBanglish: 'Online Status ar Blocked Users Adjust Korun',
        instructionEn:
          'Toggle Read Receipts, set Last Seen & Online visibility, or tap Blocked Contacts to block/unblock users.',
        instructionBn:
          'Read Receipts অন/অফ করুন, Last Seen ঠিক করুন বা Blocked Contacts থেকে ব্লক/আনব্লক করুন।',
        instructionBanglish:
          'Read Receipts on/off korun, Last Seen set korun ba Blocked Contacts manage korun.',
        actionLabelEn: 'Review Privacy Panel',
        actionLabelBn: 'Privacy দেখুন',
        actionLabelBanglish: 'Privacy Dekho',
        openSettings: true,
        settingsCategory: 'privacy',
        targetSelector: '[data-guide-target="settings-detail-panel"]',
      },
    ],
  },
  {
    id: 'guide-chats-wallpaper',
    category: 'chats',
    titleEn: 'Customize Chat Wallpaper, Font & Backup',
    titleBn: 'চ্যাট ওয়ালপেপার, ফন্ট ও ব্যাকআপ সেটআপ',
    titleBanglish: 'Chat Wallpaper, Font Size & Backup Setup',
    summaryEn:
      'Change chat themes/wallpapers, message font size, and export or back up your chat history.',
    summaryBn: 'চ্যাট ওয়ালপেপার, লেখার সাইজ ও চ্যাট ব্যাকআপ পরিবর্তন করুন।',
    summaryBanglish: 'Chat wallpaper change korun ar chat backup nite parben.',
    steps: [
      {
        id: 'cw-1',
        titleEn: 'Open Chats Settings',
        titleBn: 'Chats সেটিংস খুলুন',
        titleBanglish: 'Settings > Chats Open Korun',
        instructionEn: 'Go to Settings → Chats to access Wallpaper, Font Size, and Backup.',
        instructionBn: 'Settings → Chats-এ গিয়ে ওয়ালপেপার, ফন্ট ও ব্যাকআপ খুলুন।',
        instructionBanglish: 'Settings → Chats e jan wallpaper, font ar backup er jonno.',
        actionLabelEn: 'Open Chats Settings',
        actionLabelBn: 'Chats সেটিংস',
        actionLabelBanglish: 'Chats Settings Kholo',
        openSettings: true,
        settingsCategory: 'chats',
        targetSelector: '[data-guide-target="settings-cat-chats"]',
      },
      {
        id: 'cw-2',
        titleEn: 'Pick Theme & Backup Options',
        titleBn: 'ওয়ালপেপার ও ব্যাকআপ বেছে নিন',
        titleBanglish: 'Wallpaper ar Backup Select Korun',
        instructionEn:
          'Choose Emerald, Slate, Obsidian or custom wallpaper, adjust font size, or run a chat backup.',
        instructionBn:
          'আপনার পছন্দের ওয়ালপেপার ও ফন্ট সাইজ সিলেক্ট করুন এবং প্রয়োজনে ব্যাকআপ তৈরি করুন।',
        instructionBanglish:
          'Emerald/Slate/Obsidian wallpaper select korun ebong backup run korun.',
        actionLabelEn: 'Focus Chats Options',
        actionLabelBn: 'Chats অপশন দেখুন',
        actionLabelBanglish: 'Chats Options Dekho',
        openSettings: true,
        settingsCategory: 'chats',
        targetSelector: '[data-guide-target="settings-detail-panel"]',
      },
    ],
  },
  {
    id: 'guide-notifications',
    category: 'notifications',
    titleEn: 'Notifications, Tones & Quiet Hours (DND)',
    titleBn: 'নোটিফিকেশন, সাউন্ড ও DND সেটিংস',
    titleBanglish: 'Notifications, Sound & DND Setup',
    summaryEn:
      'Configure message sounds, group tones, vibration, and Do Not Disturb quiet hours.',
    summaryBn: 'মেসেজ ও কল রিংটোন, ভাইব্রেশন এবং DND সময় নির্ধারণ করুন।',
    summaryBanglish: 'Message tone, ringtone ar DND quiet hours thik korun.',
    steps: [
      {
        id: 'nt-1',
        titleEn: 'Open Notifications Settings',
        titleBn: 'Notifications সেটিংস খুলুন',
        titleBanglish: 'Settings > Notifications Kholo',
        instructionEn: 'Open Settings → Notifications to manage push & sound alerts.',
        instructionBn: 'পুশ ও সাউন্ড সেটিংসের জন্য Settings → Notifications খুলুন।',
        instructionBanglish: 'Push & sound alert dekhar jonno Settings → Notifications open korun.',
        actionLabelEn: 'Open Notifications',
        actionLabelBn: 'Notifications খুলুন',
        actionLabelBanglish: 'Notifications Kholo',
        openSettings: true,
        settingsCategory: 'notifications',
        targetSelector: '[data-guide-target="settings-cat-notifications"]',
      },
    ],
  },
  {
    id: 'guide-plans',
    category: 'plans',
    titleEn: 'Upgrade Plan (Free / Paid / VIP) via bKash or Nagad',
    titleBn: 'bKash / Nagad দিয়ে Free, Paid বা VIP প্ল্যান আপগ্রেড',
    titleBanglish: 'bKash / Nagad Diye Paid ba VIP Plan Upgrade',
    summaryEn:
      'Compare Free, Paid & VIP quotas, pay manually via bKash or Nagad, and submit your TrxID.',
    summaryBn:
      'Free, Paid ও VIP সুবিধা দেখুন এবং bKash বা Nagad TrxID জমা দিয়ে আপগ্রেড অনুরোধ পাঠান।',
    summaryBanglish:
      'Free/Paid/VIP compare korun ar bKash/Nagad TrxID submit kore upgrade korun.',
    steps: [
      {
        id: 'pl-1',
        titleEn: 'Open Plans & Subscription',
        titleBn: 'Plans & Subscription খুলুন',
        titleBanglish: 'Plans & Subscription Open Korun',
        instructionEn:
          'Go to Settings → Plans & Subscription to view active plan status and quotas.',
        instructionBn:
          'আপনার বর্তমান প্ল্যান ও কোটা দেখতে Settings → Plans & Subscription খুলুন।',
        instructionBanglish:
          'Settings → Plans & Subscription e giye active plan o quota dekhun.',
        actionLabelEn: 'Open Plans',
        actionLabelBn: 'Plans খুলুন',
        actionLabelBanglish: 'Plans Kholo',
        openSettings: true,
        settingsCategory: 'subscription',
        targetSelector: '[data-guide-target="settings-cat-subscription"]',
      },
    ],
  },
  {
    id: 'guide-games',
    category: 'games',
    titleEn: 'Play 22 Built-in Games & Online Multiplayer',
    titleBn: '২২টি গেম ও অনলাইন মাল্টিপ্লেয়ার খেলুন',
    titleBanglish: '22-ta Game ar Online Multiplayer Khelun',
    summaryEn:
      'Launch Nexus Games Hub, invite friends with a Room Code, climb leaderboards, and join tournaments.',
    summaryBn:
      'গেমস হাব খুলুন, রুম কোড দিয়ে বন্ধুদের আমন্ত্রণ জানান ও লিডারবোর্ডে র‍্যাঙ্ক করুন।',
    summaryBanglish:
      'Games Hub open kore friend ke Room Code pathan ebong multiplayer khelun.',
    steps: [
      {
        id: 'gm-1',
        titleEn: 'Open Games Hub',
        titleBn: 'Games Hub খুলুন',
        titleBanglish: 'Games Hub Open Korun',
        instructionEn: 'Tap the Games Hub button in Chats header or launch directly below.',
        instructionBn: 'চ্যাটস হেডার থেকে Games বাটনে ট্যাপ করুন অথবা নিচ থেকে সরাসরি খুলুন।',
        instructionBanglish: 'Chats er upore Game icon e tap korun ba niche button chepe khulun.',
        actionLabelEn: 'Launch Games Hub',
        actionLabelBn: 'Games Hub খুলুন',
        actionLabelBanglish: 'Games Hub Kholo',
        routeTab: 'chats',
        openGamesHub: true,
        targetSelector: '[data-guide-target="games-launcher"]',
      },
    ],
  },
  {
    id: 'guide-ai-features',
    category: 'ai',
    titleEn: 'Use Meta AI, Support AI & Official Admin AI',
    titleBn: 'Meta AI, Support AI ও Admin AI ব্যবহার করুন',
    titleBanglish: 'Meta AI, Support AI ar Official Admin AI Use Korun',
    summaryEn:
      'Chat with Meta AI in bilingual English/Bangla, get app help from Nexus Support AI, or message Official Admin.',
    summaryBn:
      'Meta AI-তে বাংলা/ইংরেজিতে প্রশ্ন করুন, Support AI-তে সাহায্য নিন বা অফিশিয়াল অ্যাডমিনকে মেসেজ দিন।',
    summaryBanglish:
      'Meta AI te Bangla/English kotha bolun ba Support AI theke help nin.',
    steps: [
      {
        id: 'ai-1',
        titleEn: 'Find AI Threads on Chats Tab',
        titleBn: 'Chats ট্যাবে AI চ্যাট খুঁজুন',
        titleBanglish: 'Chats Tab e AI Row Khunjun',
        instructionEn:
          'On the Chats tab you will find Meta AI and Nexus AI Support pinned near the top. Answers complete automatically in the background even if you switch screens.',
        instructionBn:
          'Chats ট্যাবের উপরেই Meta AI এবং Nexus AI Support পাবেন। আপনি অন্য স্ক্রিনে গেলেও উত্তর ব্যাকগ্রাউন্ডে তৈরি হয়ে যাবে।',
        instructionBanglish:
          'Chats tab er upore Meta AI o Nexus Support AI ache. Screen change korleo reply ready hoye jabe.',
        actionLabelEn: 'Go to Chats',
        actionLabelBn: 'Chats-এ যান',
        actionLabelBanglish: 'Chats e Jan',
        routeTab: 'chats',
        targetSelector: '[data-guide-target="nav-chats"]',
      },
    ],
  },
];

export interface PlatformCapabilityNote {
  area: string;
  webPwa: string;
  androidApk: string;
}

export const PLATFORM_COMPARISON_NOTES: PlatformCapabilityNote[] = [
  {
    area: 'Passkeys (Google Password Manager)',
    webPwa: 'Uses WebAuthn (Chrome/Edge/Safari) with biometrics or PIN over HTTPS.',
    androidApk: 'Uses Android Credential Manager / system biometrics & Google Password Manager.',
  },
  {
    area: 'Offline Nearby Chat',
    webPwa: 'Uses Offline Message Queue (IndexedDB) + Web Bluetooth when supported by browser.',
    androidApk: 'Supports native Bluetooth, Wi-Fi Direct nearby discovery, and offline local sync.',
  },
  {
    area: 'Push Notifications & Calls',
    webPwa: 'Works via Service Worker Web Push (when permission granted & app installed as PWA).',
    androidApk: 'Full native notification channels, background sync, and ringtone handling.',
  },
];

export function exportGuideCatalogSummary(customGuides?: AppGuideDefinition[]): string {
  const list = customGuides && customGuides.length > 0 ? customGuides : BUILTIN_APP_GUIDES;
  const routeLines = [
    'Verified Bottom Navigation Tabs: chats, updates, discover, tiktok, communities, calls.',
    'Verified Settings Categories: subscription (Plans & Subscription), account, privacy, lists (Contacts & Blocked), chats (Wallpaper & Backup), appearance (Theme & Language), notifications, storage, security (Passkeys, 2FA, Sessions), help, about (App Info & PWA Install).',
    'Verified Special Launchers: NEXUS GAMES HUB (22 playable games + multiplayer rooms), NEXUS FREE CHAT (Offline Nearby Chat), Meta AI, NEXUS AI SUPPORT.',
    'Verified Languages Supported in App Guide: English (en), Bengali (bn), Banglish (banglish).',
  ];
  const guideLines = list.map((g) => {
    const stepsText = g.steps
      .map(
        (s, idx) =>
          `  ${idx + 1}. ${s.titleEn} [tab=${s.routeTab || '-'}, settings=${s.settingsCategory || '-'}, selector=${s.targetSelector || '-'}]: ${s.instructionEn}`
      )
      .join('\n');
    return `Guide [${g.id}] (${g.category}): ${g.titleEn}\n${stepsText}`;
  });
  const platformLines = PLATFORM_COMPARISON_NOTES.map(
    (p) => `- ${p.area}: Web/PWA -> ${p.webPwa} | Android APK -> ${p.androidApk}`
  );
  return [...routeLines, '', 'Guides:', ...guideLines, '', 'Platform Differences:', ...platformLines].join('\n');
}

export function pickLocalizedText(
  lang: AppGuideLanguage,
  en?: string,
  bn?: string,
  banglish?: string
): string {
  if (lang === 'bn') return (bn || en || banglish || '').trim();
  if (lang === 'banglish') return (banglish || en || bn || '').trim();
  return (en || bn || banglish || '').trim();
}

export interface GuideNavigationRequest {
  tab?: MainTab;
  openSettings?: boolean;
  settingsCategory?: SettingsCategoryId;
  openGamesHub?: boolean;
}
