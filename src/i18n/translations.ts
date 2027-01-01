export type SupportedLanguage =
  | 'English (US)'
  | 'English (UK)'
  | 'Español'
  | 'Français'
  | 'বাংলা'
  | '日本語';

export interface TranslationDictionary {
  chats: string;
  updates: string;
  discover: string;
  tiktok: string;
  communities: string;
  calls: string;
  settings: string;
  account: string;
  privacy: string;
  lists: string;
  security: string;
  notifications: string;
  storageAndData: string;
  appearance: string;
  adminConsole: string;
  searchPlaceholder: string;
  all: string;
  unread: string;
  favorites: string;
  groups: string;
  archived: string;
  backToAll: string;
  online: string;
  offline: string;
  typing: string;
  typeMessage: string;
  lockScreenTitle: string;
  unlockApp: string;
}

const EN_BASE: TranslationDictionary = {
  chats: 'Chats',
  updates: 'Updates',
  discover: 'Discover',
  tiktok: 'TikTok',
  communities: 'Communities',
  calls: 'Calls',
  settings: 'Settings',
  account: 'Account',
  privacy: 'Privacy',
  lists: 'Lists',
  security: 'Security',
  notifications: 'Notifications',
  storageAndData: 'Storage and data',
  appearance: 'Appearance',
  adminConsole: 'Admin Console',
  searchPlaceholder: 'Search or start a new chat',
  all: 'All',
  unread: 'Unread',
  favorites: 'Favorites',
  groups: 'Groups',
  archived: 'Archived',
  backToAll: 'Back',
  online: 'online',
  offline: 'offline',
  typing: 'typing...',
  typeMessage: 'Type a message',
  lockScreenTitle: 'Nexus Chat X Locked',
  unlockApp: 'Unlock App',
};

const TRANSLATIONS: Record<string, TranslationDictionary> = {
  'English (US)': EN_BASE,
  'English (UK)': {
    ...EN_BASE,
    favorites: 'Favourites',
  },
  'Español': {
    chats: 'Chats',
    updates: 'Novedades',
    discover: 'Descubrir',
    tiktok: 'TikTok',
    communities: 'Comunidades',
    calls: 'Llamadas',
    settings: 'Ajustes',
    account: 'Cuenta',
    privacy: 'Privacidad',
    lists: 'Listas',
    security: 'Seguridad',
    notifications: 'Notificaciones',
    storageAndData: 'Almacenamiento y datos',
    appearance: 'Apariencia',
    adminConsole: 'Panel de Admin',
    searchPlaceholder: 'Buscar o iniciar un nuevo chat',
    all: 'Todos',
    unread: 'No leídos',
    favorites: 'Favoritos',
    groups: 'Grupos',
    archived: 'Archivados',
    backToAll: 'Volver',
    online: 'en línea',
    offline: 'desconectado',
    typing: 'escribiendo...',
    typeMessage: 'Escribe un mensaje',
    lockScreenTitle: 'Nexus Chat X Bloqueado',
    unlockApp: 'Desbloquear',
  },
  'Français': {
    chats: 'Discussions',
    updates: 'Actus',
    discover: 'Découvrir',
    tiktok: 'TikTok',
    communities: 'Communautés',
    calls: 'Appels',
    settings: 'Paramètres',
    account: 'Compte',
    privacy: 'Confidentialité',
    lists: 'Listes',
    security: 'Sécurité',
    notifications: 'Notifications',
    storageAndData: 'Stockage et données',
    appearance: 'Apparence',
    adminConsole: 'Console Admin',
    searchPlaceholder: 'Rechercher ou démarrer une discussion',
    all: 'Toutes',
    unread: 'Non lues',
    favorites: 'Favoris',
    groups: 'Groupes',
    archived: 'Archivées',
    backToAll: 'Retour',
    online: 'en ligne',
    offline: 'hors ligne',
    typing: 'écrit...',
    typeMessage: 'Écrire un message',
    lockScreenTitle: 'Nexus Chat X Verrouillé',
    unlockApp: 'Déverrouiller',
  },
  'বাংলা': {
    chats: 'চ্যাট',
    updates: 'আপডেট',
    discover: 'ডিসকভার',
    tiktok: 'টিকটক',
    communities: 'কমিউনিটি',
    calls: 'কল',
    settings: 'সেটিংস',
    account: 'অ্যাকাউন্ট',
    privacy: 'গোপনীয়তা',
    lists: 'লিস্ট',
    security: 'নিরাপত্তা',
    notifications: 'নোটিফিকেশন',
    storageAndData: 'স্টোরেজ ও ডেটা',
    appearance: 'অ্যাপিয়ারেন্স',
    adminConsole: 'অ্যাডমিন প্যানেল',
    searchPlaceholder: 'চ্যাট খুঁজুন বা নতুন চ্যাট শুরু করুন',
    all: 'সব',
    unread: 'অপঠিত',
    favorites: 'প্রিয়',
    groups: 'গ্রুপ',
    archived: 'আর্কাইভ',
    backToAll: 'ফিরে যান',
    online: 'অনলাইন',
    offline: 'অফলাইন',
    typing: 'লিখছেন...',
    typeMessage: 'মেসেজ লিখুন',
    lockScreenTitle: 'নেক্সাস চ্যাট লক করা',
    unlockApp: 'আনলক করুন',
  },
  '日本語': {
    chats: 'トーク',
    updates: 'アップデート',
    discover: '発見',
    tiktok: 'TikTok',
    communities: 'コミュニティ',
    calls: '通話',
    settings: '設定',
    account: 'アカウント',
    privacy: 'プライバシー',
    lists: 'リスト',
    security: 'セキュリティ',
    notifications: '通知',
    storageAndData: 'ストレージとデータ',
    appearance: '外観',
    adminConsole: '管理コンソール',
    searchPlaceholder: '検索または新しいトークを開始',
    all: 'すべて',
    unread: '未読',
    favorites: 'お気に入り',
    groups: 'グループ',
    archived: 'アーカイブ',
    backToAll: '戻る',
    online: 'オンライン',
    offline: 'オフライン',
    typing: '入力中...',
    typeMessage: 'メッセージを入力',
    lockScreenTitle: 'ロック中',
    unlockApp: 'ロック解除',
  },
};

export function getHtmlLangCode(language?: string): string {
  switch (language) {
    case 'English (UK)':
      return 'en-GB';
    case 'Español':
      return 'es';
    case 'Français':
      return 'fr';
    case 'বাংলা':
      return 'bn';
    case '日本語':
      return 'ja';
    default:
      return 'en-US';
  }
}

export function getTranslations(language?: string): TranslationDictionary {
  return TRANSLATIONS[language || 'English (US)'] || EN_BASE;
}
