import React, { useEffect, useState } from 'react';
import {
  Award,
  Crown,
  Dumbbell,
  Gamepad2,
  Gift,
  Heart,
  HeartHandshake,
  Home,
  MessageCircleHeart,
  PawPrint,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Trophy,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import type { PetSystemConfig, PetUniverseUserProfile, PetXpProfile } from '../../types';
import { useBackOverlay } from '../../contexts/NavigationContext';
import {
  fetchAccountXpSummary,
  fetchUniverseProfileFromServer,
  getEquippedPet,
  subscribePetUniverseProfile,
} from '../../services/petUniverseService';
import { fetchPetXpProfile } from '../../services/petProgressionService';
import { PetShopAndInventoryView } from './PetShopAndInventoryView';
import { PetProfileAndCareView } from './PetProfileAndCareView';
import { PetAccessoriesAndRewardsView } from './PetAccessoriesAndRewardsView';
import { PetMiniGamesView } from './PetMiniGamesView';
import { PetRacingView } from './PetRacingView';
import { PetSocialHouseView } from './PetSocialHouseView';
import { PetMissionsAndShowcaseView } from './PetMissionsAndShowcaseView';
import { PetPersonalityView } from './PetPersonalityView';

interface PetUniverseHubProps {
  open: boolean;
  onClose: () => void;
  uid: string;
  userName?: string;
  petConfig?: PetSystemConfig;
  initialSection?: PetHubSectionId;
  onNotice?: (msg: string) => void;
}

export type PetHubSectionId =
  | 'main'
  | 'shop'
  | 'mypets'
  | 'profile'
  | 'care'
  | 'animation'
  | 'xp_levels'
  | 'evolution'
  | 'minigames'
  | 'racing'
  | 'friendship'
  | 'gifts'
  | 'fashion'
  | 'accessories'
  | 'house'
  | 'missions'
  | 'mystery'
  | 'personality';

export const PetUniverseHub: React.FC<PetUniverseHubProps> = ({
  open,
  onClose,
  uid,
  userName,
  petConfig,
  initialSection = 'main',
  onNotice,
}) => {
  const [activeSection, setActiveSection] = useState<PetHubSectionId>(initialSection);
  const [profile, setProfile] = useState<PetUniverseUserProfile | null>(null);
  const [petXp, setPetXp] = useState<PetXpProfile | null>(null);
  const [accountXpAvailable, setAccountXpAvailable] = useState<number>(0);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) setActiveSection(initialSection);
  }, [open, initialSection]);

  useEffect(() => {
    if (!open || !uid) return;
    let active = true;
    const unsub = subscribePetUniverseProfile(uid, userName, (p) => active && setProfile(p));
    void fetchUniverseProfileFromServer()
      .then((res) => {
        if (!active) return;
        setProfile(res.profile);
        setAccountXpAvailable(res.xpSummary.xpAvailable);
        if (res.petXpProfile) setPetXp(res.petXpProfile);
      })
      .catch(() => {});
    void fetchPetXpProfile(uid).then((xp) => active && xp && setPetXp(xp)).catch(() => {});
    void fetchAccountXpSummary().then((s) => active && setAccountXpAvailable(s.xpAvailable)).catch(() => {});
    const onXpEvt = (e: Event) => {
      const rem = (e as CustomEvent<{ xpRemaining?: number }>).detail?.xpRemaining;
      if (typeof rem === 'number') setAccountXpAvailable(rem);
    };
    window.addEventListener('nexus:account-xp-updated', onXpEvt);
    return () => {
      active = false;
      unsub();
      window.removeEventListener('nexus:account-xp-updated', onXpEvt);
    };
  }, [open, uid, userName]);

  useBackOverlay(
    open,
    () => {
      if (activeSection !== 'main') {
        setActiveSection('main');
        scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        onClose();
      }
    },
    'pet-universe-hub'
  );

  if (!open) return null;

  const navigateToSection = (sec: PetHubSectionId) => {
    setActiveSection(sec);
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // All 16 User Features in clean 4x4 grid
  const HUB_BOXES: Array<{
    id: PetHubSectionId;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'shop', title: '1. Pet Store', desc: 'Adopt with XP', icon: ShoppingBag },
    { id: 'mypets', title: '2. My Pets', desc: 'Switch & manage', icon: PawPrint },
    { id: 'profile', title: '3. Pet Profile', desc: '5-Tier Abilities', icon: Zap },
    { id: 'care', title: '4. Pet Care', desc: 'Feed, Play & Hug', icon: Heart },
    { id: 'animation', title: '5. Live Motion', desc: 'Interactive stage', icon: Wand2 },
    { id: 'xp_levels', title: '6. XP & Level', desc: 'Milestones & chat', icon: Award },
    { id: 'evolution', title: '7. Evolution', desc: 'Stage unlocks', icon: TrendingUp },
    { id: 'minigames', title: '8. Mini Games', desc: '6 Real arcade', icon: Gamepad2 },
    { id: 'racing', title: '9. Pet Racing', desc: 'AI & friend race', icon: Dumbbell },
    { id: 'friendship', title: '10. Friendship', desc: 'Accept & high-five', icon: HeartHandshake },
    { id: 'gifts', title: '11. Visit & Gift', desc: 'Rooms & treats', icon: Gift },
    { id: 'fashion', title: '12. Pet Fashion', desc: '9 Wardrobe & show', icon: Crown },
    { id: 'house', title: '13. Pet House', desc: 'Decorate 6 rooms', icon: Home },
    { id: 'missions', title: '14. Missions', desc: 'Daily & weekly', icon: Trophy },
    { id: 'mystery', title: '15. Mystery Box', desc: 'Fair drop odds', icon: Sparkles },
    { id: 'personality', title: '16. AI Voice', desc: 'Gemini & BN/EN', icon: MessageCircleHeart },
  ];

  const activeMeta = HUB_BOXES.find((b) => b.id === activeSection);
  const equippedPet = profile ? getEquippedPet(profile) : undefined;
  const uCfg = petConfig?.universeConfig;

  return (
    <div
      className="fixed inset-0 z-[115] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-3xl rounded-t-3xl sm:rounded-3xl bg-[#0B141A] border border-[#2A3942] shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col safe-bottom">
        {/* Hub Header */}
        <div className="px-4 py-3.5 bg-[#111B21] border-b border-[#2A3942] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {activeSection !== 'main' ? (
              <button
                type="button"
                onClick={() => navigateToSection('main')}
                className="px-2.5 py-1 rounded-xl bg-[#202C33] text-[#25D366] text-xs font-semibold hover:bg-[#2A3942]"
              >
                ← All 16 Features
              </button>
            ) : (
              <span className="w-9 h-9 rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center text-[#25D366] shrink-0">
                <Sparkles className="w-4.5 h-4.5" />
              </span>
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#E9EDEF] truncate">
                {activeMeta ? activeMeta.title : 'NEXUS Virtual Pet Universe 2.0'}
              </h3>
              <p className="text-[11px] text-[#8696A0] truncate">
                {equippedPet ? `${equippedPet.nickname} (Lv.${petXp?.level || 1})` : 'Companion'} · Account XP:{' '}
                {accountXpAvailable.toLocaleString()} XP
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close hub"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-[#8696A0] hover:bg-[#2A3942] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content View */}
        <div ref={scrollRef} className="p-4 sm:p-5 overflow-y-auto custom-scrollbar flex-1 space-y-4">
          {uCfg?.announcementBanner && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-300">
              {uCfg.announcementBanner}
            </div>
          )}

          {(uCfg?.globalMaintenanceMode || uCfg?.emergencyFreeze || profile?.suspended) && (
            <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-xs font-semibold text-rose-200">
              {profile?.suspended
                ? profile.suspendedReason || 'Pet actions are currently restricted by Admin.'
                : uCfg?.maintenanceMessage || 'Pet Universe actions are temporarily paused by Admin.'}
            </div>
          )}

          {activeSection === 'main' && (
            <div className="space-y-4">
              {/* Economy & Companion HUD */}
              <div className="grid grid-cols-3 gap-2.5 p-3.5 rounded-2xl bg-[#111B21] border border-[#25D366]/30 text-xs">
                <div>
                  <p className="text-[10.5px] text-[#8696A0]">Account XP (Store)</p>
                  <p className="text-sm font-bold text-amber-300 tabular-nums">
                    {accountXpAvailable.toLocaleString()} XP
                  </p>
                </div>
                <div>
                  <p className="text-[10.5px] text-[#8696A0]">Pet Level &amp; XP</p>
                  <p className="text-sm font-bold text-[#25D366] tabular-nums">
                    Lv.{petXp?.level || 1} ({(petXp?.totalXp || 0).toLocaleString()} XP)
                  </p>
                </div>
                <div>
                  <p className="text-[10.5px] text-[#8696A0]">Companions</p>
                  <p className="text-sm font-bold text-[#E9EDEF] truncate">
                    {profile?.ownedPets?.length || 1} · {equippedPet?.nickname || 'Mochi'}
                  </p>
                </div>
              </div>

              {/* All 16 Features Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {HUB_BOXES.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateToSection(item.id)}
                      className="group p-3 rounded-2xl bg-[#111B21] hover:bg-[#182229] border border-[#2A3942] hover:border-[#25D366]/55 flex flex-col items-center text-center gap-1.5 transition-all shadow-sm"
                    >
                      <div className="w-9 h-9 rounded-xl bg-[#25D366]/12 border border-[#25D366]/30 text-[#25D366] flex items-center justify-center shrink-0">
                        <Icon className="w-4.5 h-4.5" />
                      </div>
                      <h5 className="text-[11.5px] font-bold text-[#E9EDEF] truncate w-full group-hover:text-[#25D366] transition-colors">
                        {item.title}
                      </h5>
                      <p className="text-[10px] text-[#8696A0] truncate w-full leading-tight">
                        {item.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(activeSection === 'shop' || activeSection === 'mypets') && (
            <PetShopAndInventoryView
              uid={uid}
              petConfig={petConfig}
              initialTab={activeSection === 'shop' ? 'shop' : 'collection'}
              onNotice={onNotice}
            />
          )}
          {(activeSection === 'profile' || activeSection === 'care' || activeSection === 'animation') && (
            <PetProfileAndCareView
              uid={uid}
              userName={userName}
              petConfig={petConfig}
              initialTab={activeSection}
              onNotice={onNotice}
            />
          )}
          {(activeSection === 'fashion' ||
            activeSection === 'accessories' ||
            activeSection === 'evolution' ||
            activeSection === 'xp_levels') && (
            <PetAccessoriesAndRewardsView
              uid={uid}
              petConfig={petConfig}
              initialTab={
                activeSection === 'evolution'
                  ? 'evolution'
                  : activeSection === 'xp_levels'
                    ? 'xp'
                    : 'wardrobe'
              }
              onNotice={onNotice}
            />
          )}
          {activeSection === 'minigames' && (
            <PetMiniGamesView uid={uid} userName={userName} petConfig={petConfig} onNotice={onNotice} />
          )}
          {activeSection === 'racing' && (
            <PetRacingView uid={uid} userName={userName} petConfig={petConfig} onNotice={onNotice} />
          )}
          {(activeSection === 'friendship' || activeSection === 'gifts' || activeSection === 'house') && (
            <PetSocialHouseView
              uid={uid}
              userName={userName}
              petConfig={petConfig}
              initialTab={activeSection === 'friendship' ? 'friendships' : activeSection === 'gifts' ? 'gifts' : 'house'}
              onNotice={onNotice}
            />
          )}
          {(activeSection === 'missions' || activeSection === 'mystery') && (
            <PetMissionsAndShowcaseView
              uid={uid}
              petConfig={petConfig}
              initialTab={activeSection}
              onNotice={onNotice}
            />
          )}
          {activeSection === 'personality' && (
            <PetPersonalityView uid={uid} petConfig={petConfig} onNotice={onNotice} />
          )}
        </div>
      </div>
    </div>
  );
};
