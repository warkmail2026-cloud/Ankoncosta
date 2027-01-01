import React, { useEffect, useState } from 'react';
import {
  Check,
  Gift,
  Home,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  Send,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  PetCoinWalletRecord,
  PetFriendshipRecord,
  PetGiftCategory,
  PetGiftRecord,
  PetHouseCatalogItem,
  PetHouseLayoutRecord,
  PetHousePlacedItem,
  PetHouseRoomCategory,
  PetSystemConfig,
  PetUniverseUserProfile,
  PetVisitLogEntry,
} from '../../types';
import {
  clampHouseItemPlacement,
  fetchHostVisitLogs,
  logPetHouseVisit,
  openReceivedPetGift,
  respondPetFriendRequest,
  restoreDefaultPetHouseLayout,
  resolveHouseCatalog,
  resolveHouseRoomList,
  savePetHouseLayout,
  sendPetFriendInteraction,
  sendPetFriendRequest,
  sendPetGift,
  subscribeMyPetFriendships,
  subscribeMyPetGifts,
  subscribePetHouseLayout,
} from '../../services/petEntertainmentService';
import {
  ensurePetCoinWalletInitialized,
  fetchAccountXpSummary,
  fetchUniverseProfileFromServer,
  purchaseUniverseItemWithXpServer,
  subscribePetCoinWallet,
  subscribePetUniverseProfile,
} from '../../services/petUniverseService';
import { getMergedGiftCatalog } from '../../services/petUniverseCatalog';

interface ViewProps {
  uid: string;
  userName?: string;
  petConfig?: PetSystemConfig;
  initialTab?: 'friendships' | 'house' | 'gifts';
  onNotice?: (msg: string) => void;
}

const GIFT_PRESETS: Array<{ category: PetGiftCategory; itemName: string; itemEmoji: string; coinsValue: number }> = [
  { category: 'food', itemName: 'Golden Fish Treat', itemEmoji: '🐟', coinsValue: 20 },
  { category: 'toy', itemName: 'Sparkle Feather Wand', itemEmoji: '🪶', coinsValue: 35 },
  { category: 'accessory', itemName: 'Starlight Ribbon', itemEmoji: '🎀', coinsValue: 50 },
  { category: 'decor', itemName: 'Cozy Lantern', itemEmoji: '🏮', coinsValue: 65 },
  { category: 'event', itemName: 'Lucky Celebration Box', itemEmoji: '🎊', coinsValue: 80 },
];

export const PetSocialHouseView: React.FC<ViewProps> = ({
  uid,
  userName,
  petConfig,
  initialTab = 'house',
  onNotice,
}) => {
  const [tab, setTab] = useState<'friendships' | 'house' | 'gifts'>(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [universeProfile, setUniverseProfile] = useState<PetUniverseUserProfile | null>(null);
  const [coinWallet, setCoinWallet] = useState<PetCoinWalletRecord | null>(null);
  const [accountXpAvailable, setAccountXpAvailable] = useState<number>(0);
  const [friendships, setFriendships] = useState<PetFriendshipRecord[]>([]);
  const [gifts, setGifts] = useState<PetGiftRecord[]>([]);
  const [visits, setVisits] = useState<PetVisitLogEntry[]>([]);
  const [houseLayout, setHouseLayout] = useState<PetHouseLayoutRecord | null>(null);
  const [selectedPlacementId, setSelectedPlacementId] = useState<string | null>(null);
  const [targetFriendUid, setTargetFriendUid] = useState('');
  const [targetFriendName, setTargetFriendName] = useState('');
  const [selectedRoom, setSelectedRoom] = useState<PetHouseRoomCategory>('living_room');
  const [giftToUid, setGiftToUid] = useState('');
  const [giftToName, setGiftToName] = useState('');
  const [giftPresetIdx, setGiftPresetIdx] = useState(0);
  const [giftMessage, setGiftMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    void ensurePetCoinWalletInitialized(uid).catch(() => {});
    const unsubProfile = subscribePetUniverseProfile(uid, userName, (prof) => active && setUniverseProfile(prof));
    const unsubWallet = subscribePetCoinWallet(uid, (w) => active && setCoinWallet(w));
    const unsubF = subscribeMyPetFriendships(uid, (res) => active && setFriendships(res));
    const unsubG = subscribeMyPetGifts(uid, (res) => active && setGifts(res));
    const unsubH = subscribePetHouseLayout(uid, (res) => {
      if (!active) return;
      setHouseLayout(res);
      if (res?.activeRoom) setSelectedRoom(res.activeRoom);
    });
    void fetchUniverseProfileFromServer()
      .then((res) => {
        if (!active) return;
        setUniverseProfile(res.profile);
        setAccountXpAvailable(res.xpSummary.xpAvailable);
      })
      .catch(() => {});
    void fetchAccountXpSummary().then((s) => active && setAccountXpAvailable(s.xpAvailable)).catch(() => {});
    void fetchHostVisitLogs(uid).then((res) => active && setVisits(res));
    return () => {
      active = false;
      unsubProfile();
      unsubWallet();
      unsubF();
      unsubG();
      unsubH();
    };
  }, [uid, userName]);

  const rooms = resolveHouseRoomList();
  const catalog = resolveHouseCatalog(petConfig);
  const giftPresets = getMergedGiftCatalog(petConfig?.universeConfig);
  const ownedHouseIds = new Set(universeProfile?.ownedHouseItemIds || []);
  const activePet =
    universeProfile?.ownedPets?.find((p) => p.instanceId === universeProfile.equippedPetId) ||
    universeProfile?.ownedPets?.[0];
  const acceptedFriends = friendships.filter((f) => f.status === 'accepted');

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetFriendUid.trim() || busy) return;
    setBusy(true);
    try {
      await sendPetFriendRequest({
        fromUid: uid,
        fromName: userName || 'Trainer',
        fromPetName: activePet?.nickname || 'Companion',
        fromSpecies: activePet?.species || 'cat',
        toUid: targetFriendUid.trim(),
        toName: targetFriendName.trim() || 'Friend',
      });
      onNotice?.('Pet friendship request sent successfully!');
      setTargetFriendUid('');
      setTargetFriendName('');
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not send friend request.');
    } finally {
      setBusy(false);
    }
  };

  const handleRespondRequest = async (friendshipId: string, accept: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await respondPetFriendRequest(friendshipId, uid, accept);
      onNotice?.(accept ? 'Pet friendship accepted!' : 'Pet friendship request declined.');
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not update request.');
    } finally {
      setBusy(false);
    }
  };

  const handleVisitFriendHouse = async (f: PetFriendshipRecord) => {
    const hostUid = f.uidA === uid ? f.uidB : f.uidA;
    const hostName = f.uidA === uid ? f.nameB : f.nameA;
    try {
      await logPetHouseVisit({
        hostUid,
        visitorUid: uid,
        visitorName: userName || 'Trainer',
        visitorPetName: activePet?.nickname || 'Companion',
        reactionEmoji: '🐾',
      });
      onNotice?.(`Visited ${hostName}'s Pet House and left a paw wave!`);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not record house visit.');
    }
  };

  const handlePlaceItem = (catItem: PetHouseCatalogItem) => {
    if (!houseLayout) return;
    const newItem = clampHouseItemPlacement({
      placementId: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      itemId: catItem.id,
      roomCategory: selectedRoom,
      xPct: 30 + Math.round(Math.random() * 40),
      yPct: 45 + Math.round(Math.random() * 30),
      rotationDeg: 0,
      scale: 1,
    });
    const next: PetHouseLayoutRecord = {
      ...houseLayout,
      activeRoom: selectedRoom,
      placedItems: [...(houseLayout.placedItems || []), newItem],
      updatedAtMs: Date.now(),
    };
    setHouseLayout(next);
    setSelectedPlacementId(newItem.placementId);
    void savePetHouseLayout(uid, next);
    onNotice?.(`Placed ${catItem.name} in your ${selectedRoom.replace('_', ' ')}!`);
  };

  const handleBuyOrPlace = async (catItem: PetHouseCatalogItem) => {
    if (ownedHouseIds.has(catItem.id)) {
      handlePlaceItem(catItem);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const priceXp = Math.max(0, Math.round(catItem.priceXp ?? catItem.priceCoins ?? 0));
      const res = await purchaseUniverseItemWithXpServer({
        kind: 'house_item',
        itemId: catItem.id,
      });
      setUniverseProfile(res.profile);
      setAccountXpAvailable(res.xpRemaining);
      onNotice?.(`Bought ${catItem.name} for ${priceXp} Account XP and placed it!`);
      handlePlaceItem(catItem);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Not enough Account XP to buy this decor item.');
    } finally {
      setBusy(false);
    }
  };

  const handleTransformSelected = (delta: { rotate?: number; scale?: number; dx?: number; dy?: number }) => {
    if (!houseLayout || !selectedPlacementId) return;
    const nextItems = (houseLayout.placedItems || []).map((item) => {
      if (item.placementId !== selectedPlacementId) return item;
      return clampHouseItemPlacement({
        ...item,
        rotationDeg: item.rotationDeg + (delta.rotate || 0),
        scale: item.scale + (delta.scale || 0),
        xPct: item.xPct + (delta.dx || 0),
        yPct: item.yPct + (delta.dy || 0),
      });
    });
    const next: PetHouseLayoutRecord = { ...houseLayout, placedItems: nextItems, updatedAtMs: Date.now() };
    setHouseLayout(next);
    void savePetHouseLayout(uid, next);
  };

  const handleRemovePlaced = (placementId: string) => {
    if (!houseLayout) return;
    const next: PetHouseLayoutRecord = {
      ...houseLayout,
      placedItems: (houseLayout.placedItems || []).filter((i) => i.placementId !== placementId),
      updatedAtMs: Date.now(),
    };
    if (selectedPlacementId === placementId) setSelectedPlacementId(null);
    setHouseLayout(next);
    void savePetHouseLayout(uid, next);
  };

  const handleResetHouse = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const fresh = await restoreDefaultPetHouseLayout(uid);
      setHouseLayout(fresh);
      setSelectedPlacementId(null);
      setSelectedRoom(fresh.activeRoom);
      onNotice?.('Pet House layout reset to default!');
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not reset layout.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendGift = async (e: React.FormEvent) => {
    e.preventDefault();
    const toUid = giftToUid.trim();
    if (!toUid || busy) return;
    const rawPreset = (giftPresets[giftPresetIdx] || giftPresets[0] || GIFT_PRESETS[0]) as {
      category: PetGiftCategory;
      name?: string;
      itemName?: string;
      emoji?: string;
      itemEmoji?: string;
      priceXp?: number;
      coinsValue?: number;
    };
    const itemName = rawPreset.name ?? rawPreset.itemName ?? 'Gift';
    const itemEmoji = rawPreset.emoji ?? rawPreset.itemEmoji ?? '🎁';
    const coinsValue = rawPreset.priceXp ?? rawPreset.coinsValue ?? 20;
    setBusy(true);
    try {
      await sendPetGift({
        fromUid: uid,
        fromName: userName || 'Trainer',
        toUid,
        toName: giftToName.trim() || 'Friend',
        category: rawPreset.category,
        itemName,
        itemEmoji,
        coinsValue,
        message: giftMessage.trim(),
      });
      onNotice?.(`Sent ${itemName} to ${giftToName.trim() || 'Friend'}!`);
      setGiftMessage('');
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not send gift.');
    } finally {
      setBusy(false);
    }
  };

  const selectedPlaced = houseLayout?.placedItems?.find((i) => i.placementId === selectedPlacementId) || null;

  return (
    <div className="space-y-4">
      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 p-1 rounded-2xl bg-[#111B21] border border-[#2A3942]">
        <button
          type="button"
          onClick={() => setTab('house')}
          className={`flex-1 py-2 rounded-xl text-xs font-semibold ${
            tab === 'house' ? 'bg-[#25D366] text-[#0B141A]' : 'text-[#AEBAC1] hover:bg-[#202C33]'
          }`}
        >
          🏡 Pet House &amp; Decor
        </button>
        <button
          type="button"
          onClick={() => setTab('friendships')}
          className={`flex-1 py-2 rounded-xl text-xs font-semibold ${
            tab === 'friendships' ? 'bg-[#25D366] text-[#0B141A]' : 'text-[#AEBAC1] hover:bg-[#202C33]'
          }`}
        >
          👥 Friendships ({friendships.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('gifts')}
          className={`flex-1 py-2 rounded-xl text-xs font-semibold ${
            tab === 'gifts' ? 'bg-[#25D366] text-[#0B141A]' : 'text-[#AEBAC1] hover:bg-[#202C33]'
          }`}
        >
          🎁 Gifts ({gifts.filter((g) => !g.opened).length})
        </button>
      </div>

      {tab === 'house' && houseLayout && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#AEBAC1] font-medium flex items-center gap-1.5">
              <Home className="w-3.5 h-3.5 text-[#25D366]" />
              Account XP: <strong className="text-amber-300 font-mono tabular-nums">{accountXpAvailable.toLocaleString()} XP</strong>
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResetHouse()}
              className="px-3 py-1.5 rounded-xl bg-[#111B21] hover:bg-[#182229] border border-[#2A3942] text-[#AEBAC1] hover:text-white inline-flex items-center gap-1.5 text-[11px] font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Default
            </button>
          </div>

          {/* Room Selector */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {rooms.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  setSelectedRoom(r.id);
                  setSelectedPlacementId(null);
                }}
                className={`p-2.5 rounded-xl border text-center transition-colors ${
                  selectedRoom === r.id
                    ? 'bg-[#25D366]/20 border-[#25D366] text-[#25D366]'
                    : 'bg-[#111B21] border-[#2A3942] text-[#AEBAC1] hover:border-[#25D366]/40'
                }`}
              >
                <span className="text-xl leading-none">{r.emoji}</span>
                <p className="text-[11px] font-semibold truncate mt-1">{r.label}</p>
              </button>
            ))}
          </div>

          {/* Room Decor Canvas */}
          <div className="relative w-full h-72 rounded-3xl bg-[#132229] border-2 border-[#2A3942] overflow-hidden flex flex-col items-center justify-center p-4 shadow-inner">
            <span className="absolute top-3 left-4 text-xs font-bold text-[#8696A0] uppercase tracking-wider">
              {selectedRoom.replace('_', ' ')} Room Canvas
            </span>

            {/* Placed items */}
            <div className="absolute inset-0 pointer-events-none">
              {(houseLayout.placedItems || [])
                .filter((item) => item.roomCategory === selectedRoom)
                .map((item) => {
                  const catItem = catalog.find((c) => c.id === item.itemId);
                  const isSel = selectedPlacementId === item.placementId;
                  return (
                    <div
                      key={item.placementId}
                      onClick={() => setSelectedPlacementId(item.placementId)}
                      className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 group cursor-pointer rounded-xl p-1 ${
                        isSel ? 'ring-2 ring-[#25D366] bg-[#25D366]/10' : ''
                      }`}
                      style={{
                        left: `${item.xPct}%`,
                        top: `${item.yPct}%`,
                        transform: `translate(-50%, -50%) rotate(${item.rotationDeg}deg) scale(${item.scale})`,
                      }}
                    >
                      <div className="text-3xl drop-shadow-md select-none">{catItem?.emoji || '🪑'}</div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemovePlaced(item.placementId);
                        }}
                        className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                        title="Remove item"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Transform Toolbar for Selected Placed Item */}
          {selectedPlaced && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-[#111B21] border border-[#25D366]/40 text-xs">
              <span className="text-[#E9EDEF] font-semibold">
                Editing item ({selectedPlaced.rotationDeg}° · {selectedPlaced.scale}x)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleTransformSelected({ dx: -6 })}
                  className="px-2 py-1 rounded-lg bg-[#182229] border border-[#2A3942] text-white"
                  title="Move Left"
                >
                  ←
                </button>
                <button
                  type="button"
                  onClick={() => handleTransformSelected({ dx: 6 })}
                  className="px-2 py-1 rounded-lg bg-[#182229] border border-[#2A3942] text-white"
                  title="Move Right"
                >
                  →
                </button>
                <button
                  type="button"
                  onClick={() => handleTransformSelected({ dy: -6 })}
                  className="px-2 py-1 rounded-lg bg-[#182229] border border-[#2A3942] text-white"
                  title="Move Up"
                >
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => handleTransformSelected({ dy: 6 })}
                  className="px-2 py-1 rounded-lg bg-[#182229] border border-[#2A3942] text-white"
                  title="Move Down"
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => handleTransformSelected({ rotate: 45 })}
                  className="px-2.5 py-1 rounded-lg bg-[#182229] border border-[#2A3942] text-[#53BDEB] inline-flex items-center gap-1"
                >
                  <RotateCw className="w-3.5 h-3.5" /> Rotate
                </button>
                <button
                  type="button"
                  onClick={() => handleTransformSelected({ scale: -0.1 })}
                  className="px-2 py-1 rounded-lg bg-[#182229] border border-[#2A3942] text-white"
                  title="Shrink"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleTransformSelected({ scale: 0.1 })}
                  className="px-2 py-1 rounded-lg bg-[#182229] border border-[#2A3942] text-white"
                  title="Enlarge"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* House Catalog Item Picker */}
          <div className="space-y-2">
            <h5 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
              Available Decor &amp; Furniture (Buy with Account XP or Place Owned)
            </h5>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {catalog.map((catItem) => {
                const owned = ownedHouseIds.has(catItem.id);
                const priceXp = Math.max(0, Math.round(catItem.priceXp ?? catItem.priceCoins ?? 0));
                return (
                  <button
                    key={catItem.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleBuyOrPlace(catItem)}
                    className="p-3 rounded-2xl bg-[#111B21] hover:bg-[#182229] disabled:opacity-60 border border-[#2A3942] flex items-center gap-2.5 text-left transition-colors"
                  >
                    <span className="text-2xl shrink-0">{catItem.emoji}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#E9EDEF] truncate">{catItem.name}</p>
                      <p className={`text-[10.5px] font-mono ${owned ? 'text-[#25D366]' : 'text-amber-300'}`}>
                        {owned ? 'Owned · Place' : `${priceXp} XP`}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {tab === 'friendships' && (
        <div className="space-y-4">
          <form onSubmit={handleSendRequest} className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-3">
            <h5 className="text-xs font-bold text-[#E9EDEF]">Connect Pet Friendships</h5>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Friend User UID..."
                value={targetFriendUid}
                onChange={(e) => setTargetFriendUid(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
              <input
                type="text"
                placeholder="Friend Name..."
                value={targetFriendName}
                onChange={(e) => setTargetFriendName(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !targetFriendUid.trim()}
              className="px-4 py-2 rounded-xl bg-[#25D366] disabled:opacity-50 text-[#0B141A] text-xs font-bold flex items-center gap-1.5"
            >
              <UserPlus className="w-3.5 h-3.5" /> Send Pet Friend Request
            </button>
          </form>

          <div className="space-y-2">
            {friendships.length === 0 ? (
              <p className="text-xs text-[#8696A0] p-4 rounded-2xl bg-[#111B21] border border-[#2A3942]">
                No pet friendships yet. Add a friend using their User UID above.
              </p>
            ) : (
              friendships.map((f) => {
                const isIncomingPending = f.status === 'pending' && f.requestedBy !== uid;
                return (
                  <div
                    key={f.id}
                    className="p-3.5 rounded-2xl bg-[#111B21] border border-[#2A3942] flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[#E9EDEF]">
                        {f.petNameA} &amp; {f.petNameB} ({f.status})
                      </p>
                      <p className="text-[11px] text-[#8696A0]">
                        Friendship Level {f.friendshipLevel} (XP: {f.friendshipXp})
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {isIncomingPending && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRespondRequest(f.id, true)}
                            className="px-3 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] font-bold inline-flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" /> Accept
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRespondRequest(f.id, false)}
                            className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 border border-rose-500/35 font-semibold inline-flex items-center gap-1"
                          >
                            <X className="w-3.5 h-3.5" /> Decline
                          </button>
                        </>
                      )}
                      {f.status === 'accepted' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void sendPetFriendInteraction(f.id, uid)
                                .then((lv) => onNotice?.(`Sent high-five! Friendship Lv.${lv}`))
                                .catch((err) => onNotice?.(err.message))
                            }
                            className="px-3 py-1.5 rounded-xl bg-[#25D366]/20 text-[#25D366] font-semibold"
                          >
                            High-Five 🐾
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleVisitFriendHouse(f)}
                            className="px-3 py-1.5 rounded-xl bg-[#182229] border border-[#2A3942] text-[#53BDEB] font-semibold"
                          >
                            Visit House 🏡
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-2">
            <h5 className="text-xs font-bold text-[#E9EDEF]">Recent House Visitors ({visits.length})</h5>
            {visits.length === 0 ? (
              <p className="text-[11px] text-[#8696A0]">No visitors logged yet.</p>
            ) : (
              <div className="space-y-1.5">
                {visits.slice(0, 8).map((v) => (
                  <p key={v.id} className="text-[11px] text-[#AEBAC1]">
                    {v.reactionEmoji} <strong>{v.visitorName}</strong> ({v.visitorPetName}) ·{' '}
                    {new Date(v.visitedAtMs).toLocaleString()}
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'gifts' && (
        <div className="space-y-4">
          <form onSubmit={handleSendGift} className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h5 className="text-xs font-bold text-[#E9EDEF] flex items-center gap-1.5">
                <Gift className="w-3.5 h-3.5 text-[#25D366]" /> Send a Pet Gift
              </h5>
              <span className="text-[11px] text-[#25D366] font-mono tabular-nums">
                Balance: {coinWallet?.balance ?? 0} 🪙
              </span>
            </div>

            {acceptedFriends.length > 0 && (
              <select
                value={giftToUid}
                onChange={(e) => {
                  const chosenUid = e.target.value;
                  setGiftToUid(chosenUid);
                  const found = acceptedFriends.find((f) => (f.uidA === uid ? f.uidB : f.uidA) === chosenUid);
                  if (found) setGiftToName(found.uidA === uid ? found.nameB : found.nameA);
                }}
                className="w-full h-10 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="">Choose an accepted friend...</option>
                {acceptedFriends.map((f) => {
                  const friendUid = f.uidA === uid ? f.uidB : f.uidA;
                  const friendName = f.uidA === uid ? f.nameB : f.nameA;
                  return (
                    <option key={f.id} value={friendUid}>
                      {friendName} ({friendUid.slice(0, 8)}...)
                    </option>
                  );
                })}
              </select>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Recipient UID..."
                value={giftToUid}
                onChange={(e) => setGiftToUid(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
              <input
                type="text"
                placeholder="Recipient Name..."
                value={giftToName}
                onChange={(e) => setGiftToName(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={giftPresetIdx}
                onChange={(e) => setGiftPresetIdx(Number(e.target.value))}
                className="h-10 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                {giftPresets.map((p, idx) => (
                  <option key={p.id} value={idx}>
                    {p.emoji} {p.name} (+{p.friendshipXpBonus} Bond XP)
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Short note (optional)..."
                value={giftMessage}
                onChange={(e) => setGiftMessage(e.target.value)}
                className="h-10 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
            </div>

            <button
              type="submit"
              disabled={busy || !giftToUid.trim()}
              className="px-4 py-2 rounded-xl bg-[#25D366] disabled:opacity-50 text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" /> Send Gift
            </button>
          </form>

          <div className="space-y-2">
            {gifts.length === 0 ? (
              <p className="text-xs text-[#8696A0] p-4 rounded-2xl bg-[#111B21] border border-[#2A3942]">
                No received gifts yet.
              </p>
            ) : (
              gifts.map((g) => (
                <div
                  key={g.id}
                  className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-2xl">{g.itemEmoji}</span>
                    <div>
                      <p className="font-bold text-[#E9EDEF]">
                        {g.itemName} from {g.fromName}
                      </p>
                      <p className="text-[11px] text-[#8696A0]">{g.message || 'Enjoy this gift!'}</p>
                    </div>
                  </div>
                  {g.opened ? (
                    <span className="text-[#25D366] font-semibold">Opened</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        void openReceivedPetGift(g.id, uid)
                          .then((c) => onNotice?.(`Opened gift! Won +${c} Coins!`))
                          .catch((err) => onNotice?.(err.message))
                      }
                      className="px-3.5 py-1.5 rounded-xl bg-[#25D366] text-[#0B141A] font-bold"
                    >
                      Open Gift
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

