import { AdminSectionId, MainTab, SettingsCategoryId } from '../types';

export type AppSurface =
  | 'main'
  | 'settings'
  | 'profile'
  | 'free-chat'
  | 'admin-login'
  | 'admin-dashboard';

export type DiscoverSubTab =
  | 'trending'
  | 'maps'
  | 'videos'
  | 'saved'
  | 'music'
  | 'people'
  | 'friends'
  | 'communities'
  | 'requests';

export type FreeChatTab = 'chat' | 'nearby' | 'saver' | 'zero_rated';

export interface NexusRoute {
  surface: AppSurface;
  tab: MainTab;
  chatId: string | null;
  chatsArchived?: boolean;
  settingsCategory?: SettingsCategoryId | 'lists' | null;
  profileMode?: 'profile' | 'edit';
  discoverTab?: DiscoverSubTab;
  communityId?: string | null;
  freeChatTab?: FreeChatTab;
  freeChatPeerUid?: string | null;
  adminSection?: AdminSectionId;
}

export const HOME_ROUTE: NexusRoute = {
  surface: 'main',
  tab: 'chats',
  chatId: null,
  chatsArchived: false,
};

const VALID_MAIN_TABS = new Set<MainTab>([
  'chats',
  'updates',
  'discover',
  'tiktok',
  'communities',
  'calls',
]);

const VALID_SETTINGS_CATEGORIES = new Set<SettingsCategoryId | 'lists'>([
  'account',
  'privacy',
  'security',
  'notifications',
  'chats',
  'storage',
  'appearance',
  'ai_friend',
  'subscription',
  'pet_store',
  'wellbeing',
  'help',
  'about',
  'lists',
]);

const VALID_DISCOVER_TABS = new Set<DiscoverSubTab>([
  'trending',
  'maps',
  'videos',
  'saved',
  'music',
  'people',
  'friends',
  'communities',
  'requests',
]);

const VALID_FREE_CHAT_TABS = new Set<FreeChatTab>([
  'chat',
  'nearby',
  'saver',
  'zero_rated',
]);

const VALID_ADMIN_SECTIONS = new Set<AdminSectionId>([
  'overview',
  'users',
  'verification_badges',
  'chats',
  'groups',
  'communities',
  'stories',
  'videos',
  'voice_calls',
  'video_calls',
  'features',
  'security_center',
  'auth_settings',
  'notifications_admin',
  'welcome_notice',
  'privacy_admin',
  'customization',
  'firebase_status',
  'storage_admin',
  'api_management',
  'backups',
  'admin_management',
  'roles_permissions',
  'activity_logs',
  'maintenance',
  'reports',
  'discover_admin',
  'qr_admin',
  'namedrop_admin',
  'marketplace_admin',
  'splash_controls',
  'branding_identity',
  'background_animations',
  'email_branding',
  'audio_controls',
  'app_updates',
  'app_info',
  'ai_api',
  'dynamic_ui',
  'analytics',
  'feedback_center',
  'support_inbox',
  'knowledge_base',
  'admin_visibility',
  'free_chat_admin',
  'unlimited_chat',
  'experience_center',
  'nextgen_admin',
  'meta_ai_admin',
  'expansion_admin',
  'plan_payments',
  'games_admin',
  'admin_ai_auto_reply',
  'chat_list_animations',
  'nexus_bank_admin',
  'nexus_ai_doctor',
  'legal_security_center',
  'seasonal_animation',
  'firebase_control_center',
  'admin_hierarchy',
  'nexus_ai_admin',
  'quota_guard_control',
  'motion_studio',
]);

export function normalizeRoute(
  patch: Partial<NexusRoute>,
  base?: NexusRoute
): NexusRoute {
  const ref = base || HOME_ROUTE;
  const surface: AppSurface = patch.surface ?? ref.surface ?? 'main';
  const rawTab = patch.tab ?? ref.tab ?? 'chats';
  const tab: MainTab = VALID_MAIN_TABS.has(rawTab) ? rawTab : 'chats';

  if (surface === 'settings') {
    const rawCat =
      patch.settingsCategory !== undefined
        ? patch.settingsCategory
        : ref.surface === 'settings'
          ? ref.settingsCategory
          : null;
    const settingsCategory =
      rawCat && VALID_SETTINGS_CATEGORIES.has(rawCat) ? rawCat : null;
    return {
      surface: 'settings',
      tab,
      chatId: null,
      chatsArchived: false,
      settingsCategory,
    };
  }

  if (surface === 'profile') {
    const profileMode =
      patch.profileMode !== undefined
        ? patch.profileMode
        : ref.surface === 'profile'
          ? ref.profileMode || 'profile'
          : 'profile';
    return {
      surface: 'profile',
      tab,
      chatId: null,
      chatsArchived: false,
      profileMode: profileMode === 'edit' ? 'edit' : 'profile',
    };
  }

  if (surface === 'free-chat') {
    const rawFreeTab =
      patch.freeChatTab !== undefined
        ? patch.freeChatTab
        : ref.surface === 'free-chat'
          ? ref.freeChatTab || 'chat'
          : 'chat';
    const freeChatTab = VALID_FREE_CHAT_TABS.has(rawFreeTab) ? rawFreeTab : 'chat';
    const freeChatPeerUid =
      patch.freeChatPeerUid !== undefined
        ? patch.freeChatPeerUid
        : ref.surface === 'free-chat' && freeChatTab === 'chat'
          ? ref.freeChatPeerUid ?? null
          : null;
    return {
      surface: 'free-chat',
      tab,
      chatId: null,
      chatsArchived: false,
      freeChatTab,
      freeChatPeerUid: freeChatTab === 'chat' ? freeChatPeerUid : null,
    };
  }

  if (surface === 'admin-login') {
    return {
      surface: 'admin-login',
      tab,
      chatId: null,
      chatsArchived: false,
    };
  }

  if (surface === 'admin-dashboard') {
    const rawSec =
      patch.adminSection !== undefined
        ? patch.adminSection
        : ref.surface === 'admin-dashboard'
          ? ref.adminSection || 'overview'
          : 'overview';
    const adminSection = VALID_ADMIN_SECTIONS.has(rawSec) ? rawSec : 'overview';
    return {
      surface: 'admin-dashboard',
      tab,
      chatId: null,
      chatsArchived: false,
      adminSection,
    };
  }

  // surface === 'main'
  if (tab === 'chats') {
    const chatId =
      patch.chatId !== undefined
        ? patch.chatId
        : patch.tab !== undefined || patch.surface !== undefined
          ? patch.chatId ?? null
          : ref.chatId ?? null;
    const chatsArchived =
      chatId
        ? false
        : patch.chatsArchived !== undefined
          ? Boolean(patch.chatsArchived)
          : ref.surface === 'main' && ref.tab === 'chats' && patch.surface === undefined && patch.tab === undefined
            ? Boolean(ref.chatsArchived)
            : false;
    return {
      surface: 'main',
      tab: 'chats',
      chatId: chatId || null,
      chatsArchived,
    };
  }

  if (tab === 'discover') {
    const rawDiscover =
      patch.discoverTab !== undefined
        ? patch.discoverTab
        : ref.tab === 'discover'
          ? ref.discoverTab || 'trending'
          : 'trending';
    const discoverTab = VALID_DISCOVER_TABS.has(rawDiscover)
      ? rawDiscover
      : 'trending';
    return {
      surface: 'main',
      tab: 'discover',
      chatId: null,
      chatsArchived: false,
      discoverTab,
    };
  }

  if (tab === 'communities') {
    const communityId =
      patch.communityId !== undefined
        ? patch.communityId
        : ref.surface === 'main' && ref.tab === 'communities'
          ? ref.communityId ?? null
          : null;
    return {
      surface: 'main',
      tab: 'communities',
      chatId: null,
      chatsArchived: false,
      communityId: communityId || null,
    };
  }

  return {
    surface: 'main',
    tab,
    chatId: null,
    chatsArchived: false,
  };
}

export function getRouteKey(route: NexusRoute): string {
  switch (route.surface) {
    case 'settings':
      return route.settingsCategory
        ? `settings/${route.settingsCategory}`
        : 'settings';
    case 'profile':
      return route.profileMode === 'edit' ? 'profile/edit' : 'profile';
    case 'free-chat':
      if (route.freeChatPeerUid) {
        return `free-chat/peer/${encodeURIComponent(route.freeChatPeerUid)}`;
      }
      if (route.freeChatTab && route.freeChatTab !== 'chat') {
        return `free-chat/${route.freeChatTab}`;
      }
      return 'free-chat';
    case 'admin-login':
      return 'admin-login';
    case 'admin-dashboard':
      return `admin/${route.adminSection || 'overview'}`;
    case 'main':
    default:
      if (route.tab === 'chats') {
        if (route.chatId) {
          return `chats/t/${encodeURIComponent(route.chatId)}`;
        }
        if (route.chatsArchived) {
          return 'chats/archived';
        }
        return 'chats';
      }
      if (route.tab === 'discover') {
        return `discover/${route.discoverTab || 'trending'}`;
      }
      if (route.tab === 'communities' && route.communityId) {
        return `communities/${encodeURIComponent(route.communityId)}`;
      }
      return route.tab;
  }
}

export function routeToHash(route: NexusRoute): string {
  return `#/${getRouteKey(route)}`;
}

export function isHomeRoute(route: NexusRoute): boolean {
  return (
    route.surface === 'main' &&
    route.tab === 'chats' &&
    !route.chatId &&
    !route.chatsArchived
  );
}

export function parseHashToRoute(hash: string): NexusRoute | null {
  if (!hash) return null;
  const cleaned = hash.replace(/^#\/?/, '').trim();
  if (!cleaned) return { ...HOME_ROUTE };

  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length === 0) return { ...HOME_ROUTE };

  const head = parts[0];

  if (head === 'chats') {
    if (parts[1] === 'archived') {
      return normalizeRoute({
        surface: 'main',
        tab: 'chats',
        chatId: null,
        chatsArchived: true,
      });
    }
    if (parts[1] === 't' && parts[2]) {
      try {
        return normalizeRoute({
          surface: 'main',
          tab: 'chats',
          chatId: decodeURIComponent(parts.slice(2).join('/')),
        });
      } catch {
        return { ...HOME_ROUTE };
      }
    }
    return { ...HOME_ROUTE };
  }

  if (head === 'updates' || head === 'tiktok' || head === 'calls') {
    return normalizeRoute({ surface: 'main', tab: head });
  }

  if (head === 'discover') {
    const sub = parts[1] as DiscoverSubTab | undefined;
    return normalizeRoute({
      surface: 'main',
      tab: 'discover',
      discoverTab: sub && VALID_DISCOVER_TABS.has(sub) ? sub : 'trending',
    });
  }

  if (head === 'communities') {
    const cid = parts[1] ? decodeURIComponent(parts.slice(1).join('/')) : null;
    return normalizeRoute({
      surface: 'main',
      tab: 'communities',
      communityId: cid,
    });
  }

  if (head === 'settings') {
    const cat = parts[1] as (SettingsCategoryId | 'lists') | undefined;
    return normalizeRoute({
      surface: 'settings',
      settingsCategory:
        cat && VALID_SETTINGS_CATEGORIES.has(cat) ? cat : null,
    });
  }

  if (head === 'profile') {
    return normalizeRoute({
      surface: 'profile',
      profileMode: parts[1] === 'edit' ? 'edit' : 'profile',
    });
  }

  if (head === 'free-chat') {
    if (parts[1] === 'peer' && parts[2]) {
      return normalizeRoute({
        surface: 'free-chat',
        freeChatTab: 'chat',
        freeChatPeerUid: decodeURIComponent(parts.slice(2).join('/')),
      });
    }
    const ft = parts[1] as FreeChatTab | undefined;
    return normalizeRoute({
      surface: 'free-chat',
      freeChatTab: ft && VALID_FREE_CHAT_TABS.has(ft) ? ft : 'chat',
    });
  }

  if (head === 'admin-login') {
    return normalizeRoute({ surface: 'admin-login' });
  }

  if (head === 'admin') {
    const sec = parts[1] as AdminSectionId | undefined;
    return normalizeRoute({
      surface: 'admin-dashboard',
      adminSection: sec && VALID_ADMIN_SECTIONS.has(sec) ? sec : 'overview',
    });
  }

  return null;
}

/**
 * Constructs a sensible parent stack when arriving cold via a direct deep-link URL
 * so pressing Back walks cleanly back toward Home step-by-step instead of exiting.
 */
export function buildFallbackParentChain(route: NexusRoute): NexusRoute[] {
  if (isHomeRoute(route)) return [{ ...HOME_ROUTE }];

  const chain: NexusRoute[] = [{ ...HOME_ROUTE }];

  if (route.surface === 'settings') {
    const rootSettings = normalizeRoute({
      surface: 'settings',
      settingsCategory: null,
    });
    if (route.settingsCategory) {
      chain.push(rootSettings, route);
    } else {
      chain.push(route);
    }
    return chain;
  }

  if (route.surface === 'profile') {
    const rootProfile = normalizeRoute({
      surface: 'profile',
      profileMode: 'profile',
    });
    if (route.profileMode === 'edit') {
      chain.push(rootProfile, route);
    } else {
      chain.push(route);
    }
    return chain;
  }

  if (route.surface === 'free-chat') {
    const rootFreeChat = normalizeRoute({
      surface: 'free-chat',
      freeChatTab: 'chat',
      freeChatPeerUid: null,
    });
    if (route.freeChatPeerUid || (route.freeChatTab && route.freeChatTab !== 'chat')) {
      chain.push(rootFreeChat, route);
    } else {
      chain.push(route);
    }
    return chain;
  }

  if (route.surface === 'admin-dashboard') {
    const overview = normalizeRoute({
      surface: 'admin-dashboard',
      adminSection: 'overview',
    });
    if (route.adminSection && route.adminSection !== 'overview') {
      chain.push(overview, route);
    } else {
      chain.push(route);
    }
    return chain;
  }

  if (route.surface === 'main') {
    if (route.tab === 'discover' && route.discoverTab && route.discoverTab !== 'trending') {
      chain.push(
        normalizeRoute({
          surface: 'main',
          tab: 'discover',
          discoverTab: 'trending',
        }),
        route
      );
      return chain;
    }
    if (route.tab === 'communities' && route.communityId) {
      chain.push(
        normalizeRoute({
          surface: 'main',
          tab: 'communities',
          communityId: null,
        }),
        route
      );
      return chain;
    }
  }

  chain.push(route);
  return chain;
}

const SESSION_STACK_KEY = 'nexus_nav_stack_v1';
const MAX_STACK_DEPTH = 40;

export function saveSessionStack(stack: NexusRoute[]): void {
  try {
    const trimmed = stack.slice(-MAX_STACK_DEPTH);
    sessionStorage.setItem(SESSION_STACK_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

export function loadSessionStack(): NexusRoute[] | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const cleaned = parsed
      .filter((item): item is Partial<NexusRoute> => Boolean(item && typeof item === 'object'))
      .map((item) => normalizeRoute(item));
    return cleaned.length > 0 ? cleaned.slice(-MAX_STACK_DEPTH) : null;
  } catch {
    return null;
  }
}

export function clearSessionStack(): void {
  try {
    sessionStorage.removeItem(SESSION_STACK_KEY);
  } catch {
    // Ignore
  }
}
