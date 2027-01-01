import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Sparkles, Vote } from 'lucide-react';
import type {
  PetFashionEntry,
  PetMysteryBoxHistoryEntry,
  PetSystemConfig,
  PetUniverseUserProfile,
  PetXpProfile,
} from '../../types';
import {
  buildPetUniverseMissions,
  claimPetUniverseMission,
  fetchPetUniverseLeaderboards,
  fetchMysteryBoxHistory,
  openMysteryRewardBox,
  submitFashionShowEntry,
  subscribeFashionShowEntries,
  voteFashionEntryOnce,
  reportFashionEntry,
  type PetLeaderboardRow,
} from '../../services/petEntertainmentService';
import {
  ensurePetUniverseProfileInitialized,
  fetchAccountXpSummary,
  fetchUniverseProfileFromServer,
  subscribePetUniverseProfile,
} from '../../services/petUniverseService';
import {
  getMergedMysteryBoxes,
  getMergedMysteryTiers,
  PET_RARITY_META,
} from '../../services/petUniverseCatalog';
import { fetchPetXpProfile } from '../../services/petProgressionService';
import { getPetDateKey } from '../../services/petXpEngine';

interface ViewProps {
  uid: string;
  petConfig?: PetSystemConfig;
  initialTab?: 'missions' | 'leaderboards' | 'mystery' | 'fashion';
  onNotice?: (msg: string) => void;
}

export const PetMissionsAndShowcaseView: React.FC<ViewProps> = ({
  uid,
  petConfig,
  initialTab = 'missions',
  onNotice,
}) => {
  const [tab, setTab] = useState<'missions' | 'leaderboards' | 'mystery' | 'fashion'>(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const [profile, setProfile] = useState<PetUniverseUserProfile | null>(null);
  const [xpProf, setXpProf] = useState<PetXpProfile | null>(null);
  const [accountXpAvailable, setAccountXpAvailable] = useState<number>(0);
  const [leaderboards, setLeaderboards] = useState<{
    xpLevel: PetLeaderboardRow[];
    coins: PetLeaderboardRow[];
    collectionValue: PetLeaderboardRow[];
    miniGames: PetLeaderboardRow[];
    fashionVotes: PetLeaderboardRow[];
  }>({ xpLevel: [], coins: [], collectionValue: [], miniGames: [], fashionVotes: [] });
  const [mysteryHistory, setMysteryHistory] = useState<PetMysteryBoxHistoryEntry[]>([]);
  const [lastReward, setLastReward] = useState<PetMysteryBoxHistoryEntry | null>(null);
  const [fashionEntries, setFashionEntries] = useState<PetFashionEntry[]>([]);
  const [openingBox, setOpeningBox] = useState(false);
  const [selectedBoxId, setSelectedBoxId] = useState<string>('');
  const [outfitTitle, setOutfitTitle] = useState('Emerald Gala Look');
  const [busyId, setBusyId] = useState<string | null>(null);

  const boxes = useMemo(() => getMergedMysteryBoxes(petConfig?.universeConfig), [petConfig?.universeConfig]);
  const tiers = useMemo(() => getMergedMysteryTiers(petConfig?.universeConfig), [petConfig?.universeConfig]);

  useEffect(() => {
    if (!selectedBoxId && boxes.length > 0) setSelectedBoxId(boxes[0].id);
  }, [boxes, selectedBoxId]);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    void ensurePetUniverseProfileInitialized(uid);
    const unsubProf = subscribePetUniverseProfile(uid, undefined, (p) => active && setProfile(p));
    const unsubFash = subscribeFashionShowEntries((e) => active && setFashionEntries(e));
    void fetchUniverseProfileFromServer()
      .then((res) => {
        if (!active) return;
        setProfile(res.profile);
        setAccountXpAvailable(res.xpSummary.xpAvailable);
        if (res.petXpProfile) setXpProf(res.petXpProfile);
      })
      .catch(() => {});
    void fetchPetXpProfile(uid).then((p) => active && p && setXpProf(p));
    void fetchAccountXpSummary().then((s) => active && setAccountXpAvailable(s.xpAvailable)).catch(() => {});
    void fetchPetUniverseLeaderboards().then((res) => active && setLeaderboards(res));
    void fetchMysteryBoxHistory(uid).then((res) => active && setMysteryHistory(res));
    return () => {
      active = false;
      unsubProf();
      unsubFash();
    };
  }, [uid]);

  const missions = useMemo(
    () =>
      buildPetUniverseMissions({
        universeProfile: profile || ({} as PetUniverseUserProfile),
        petXpProfile: xpProf || ({} as PetXpProfile),
        config: petConfig,
      }),
    [profile, xpProf, petConfig]
  );

  const handleClaim = async (mission: (typeof missions)[number]) => {
    if (busyId) return;
    setBusyId(mission.claimKey);
    try {
      const res = await claimPetUniverseMission(uid, mission);
      if (res.profile) setProfile(res.profile);
      onNotice?.(`Claimed mission reward: +${res.petXpAwarded ?? mission.rewardXp} Pet XP!`);
      const lb = await fetchPetUniverseLeaderboards();
      setLeaderboards(lb);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not claim mission reward.');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenMysteryBox = async () => {
    if (openingBox) return;
    setOpeningBox(true);
    try {
      const entry = await openMysteryRewardBox({
        uid,
        config: petConfig,
        boxId: selectedBoxId || boxes[0]?.id,
      });
      if (entry.profile) setProfile(entry.profile);
      if (typeof entry.xpRemaining === 'number') setAccountXpAvailable(entry.xpRemaining);
      setLastReward(entry);
      setMysteryHistory((prev) => [entry, ...prev.slice(0, 19)]);
      onNotice?.(
        `Mystery Box Opened! Won ${entry.emoji} ${entry.rewardLabel} (+${entry.xpWon} Pet XP${
          entry.unlockedItemName ? ` + Unlocked ${entry.unlockedItemName}` : ''
        })!`
      );
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not open mystery box.');
    } finally {
      setOpeningBox(false);
    }
  };

  const handleEnterFashion = async () => {
    if (busyId) return;
    setBusyId('fashion_enter');
    try {
      const equipped =
        profile?.ownedPets?.find((p) => p.instanceId === profile.equippedPetId) || profile?.ownedPets?.[0];
      await submitFashionShowEntry({
        uid,
        ownerName: profile?.displayName || 'Trainer',
        petName: equipped?.nickname || 'Mochi',
        species: equipped?.species || 'cat',
        rarity: equipped?.rarity || 'Common',
        personality: profile?.activePersonality || 'friendly',
        outfitTitle,
        equippedAccessoryIds: profile?.ownedAccessoryIds || [],
      });
      onNotice?.('Successfully entered Pet Fashion Show!');
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not enter fashion show.');
    } finally {
      setBusyId(null);
    }
  };

  const today = getPetDateKey();
  const openedToday = profile?.mysteryBoxDateKey === today ? profile.mysteryBoxesOpenedToday || 0 : 0;
  const dailyBoxLimit = petConfig?.universeConfig?.dailyMysteryBoxLimit ?? 3;
  const remainingBoxes = Math.max(0, dailyBoxLimit - openedToday);
  const totalTierWeight = Math.max(1, tiers.reduce((s, t) => s + Number(t.weightPct || 0), 0));
  const activeBox = boxes.find((b) => b.id === selectedBoxId) || boxes[0];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-[#111B21] border border-[#2A3942] text-xs">
        {(
          [
            { id: 'missions', label: 'Missions' },
            { id: 'mystery', label: 'Mystery Box' },
            { id: 'fashion', label: 'Fashion Show' },
            { id: 'leaderboards', label: 'Rankings' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`py-2 rounded-xl font-semibold ${
              tab === t.id ? 'bg-[#25D366] text-[#0B141A]' : 'text-[#AEBAC1]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'missions' && (
        <div className="space-y-2.5">
          {missions.map((m) => (
            <div
              key={m.claimKey}
              className="p-3.5 rounded-2xl bg-[#111B21] border border-[#2A3942] flex items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span className="text-xl shrink-0">{m.emoji}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="font-bold text-[#E9EDEF] truncate">{m.title}</p>
                    <span className="text-[10px] uppercase font-mono text-[#25D366]">{m.scope}</span>
                  </div>
                  <p className="text-[11px] text-[#8696A0] truncate">{m.description}</p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-full bg-[#182229] overflow-hidden">
                      <div
                        className="h-full bg-[#25D366] transition-all"
                        style={{ width: `${Math.min(100, Math.round((m.progress / Math.max(1, m.target)) * 100))}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-mono text-[#AEBAC1] tabular-nums">
                      {m.progress}/{m.target}
                    </span>
                  </div>
                </div>
              </div>
              <div className="shrink-0">
                {m.claimed ? (
                  <span className="px-3 py-1.5 rounded-xl bg-[#25D366]/20 text-[#25D366] font-bold flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> Claimed
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={!m.completed || busyId === m.claimKey}
                    onClick={() => void handleClaim(m)}
                    className={`px-3 py-1.5 rounded-xl font-bold flex items-center gap-1 ${
                      m.completed
                        ? 'bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A]'
                        : 'bg-[#202C33] text-[#8696A0] opacity-55'
                    }`}
                  >
                    {busyId === m.claimKey ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <span>+{m.rewardXp} Pet XP</span>
                    )}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'leaderboards' && (
        <div className="space-y-4">
          <h5 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">Top Trainers &amp; Collectors</h5>
          <div className="space-y-2">
            {leaderboards.xpLevel.map((row, idx) => (
              <div
                key={row.uid}
                className="p-3 rounded-2xl bg-[#111B21] border border-[#2A3942] flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono font-bold text-[#25D366] w-5">#{idx + 1}</span>
                  <div>
                    <p className="font-bold text-[#E9EDEF]">{row.label}</p>
                    <p className="text-[10.5px] text-[#8696A0]">{row.subLabel}</p>
                  </div>
                </div>
                <span className="font-mono font-bold text-amber-300">{row.value.toLocaleString()} XP</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'mystery' && (
        <div className="space-y-4">
          <div className="p-5 rounded-3xl bg-[#111B21] border border-[#2A3942] text-center space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[#25D366]">
                Daily Openings Left: {remainingBoxes}/{dailyBoxLimit}
              </span>
              <span className="font-mono text-amber-300">Account XP: {accountXpAvailable.toLocaleString()} XP</span>
            </div>

            {boxes.length > 1 && (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {boxes.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedBoxId(b.id)}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                      activeBox?.id === b.id
                        ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                        : 'bg-[#182229] border-[#2A3942] text-[#AEBAC1]'
                    }`}
                  >
                    <span>{b.emoji}</span>
                    <span>{b.name}</span>
                    <span className="text-[10px] text-amber-300">
                      ({b.costXp > 0 ? `${b.costXp} XP` : 'Free'})
                    </span>
                  </button>
                ))}
              </div>
            )}

            <span className="text-5xl block animate-bounce">{activeBox?.emoji || '🎁'}</span>
            <div>
              <h4 className="text-sm font-bold text-[#E9EDEF]">{activeBox?.name || 'Daily Mystery Reward Box'}</h4>
              <p className="text-xs text-[#8696A0] mt-0.5">{activeBox?.description}</p>
            </div>

            <button
              type="button"
              disabled={openingBox || remainingBoxes <= 0 || (activeBox ? accountXpAvailable < activeBox.costXp : false)}
              onClick={() => void handleOpenMysteryBox()}
              className="px-6 py-3 rounded-2xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 mx-auto disabled:opacity-50"
            >
              {openingBox ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>
                {remainingBoxes <= 0
                  ? 'Daily Limit Reached'
                  : activeBox && activeBox.costXp > 0
                    ? `Open (${activeBox.costXp} Account XP)`
                    : 'Open Free Mystery Box'}
              </span>
            </button>

            {lastReward && (
              <div className="p-3.5 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/45 text-xs font-bold text-[#E9EDEF]">
                Reward Won: {lastReward.emoji} {lastReward.rewardLabel} (+{lastReward.xpWon} Pet XP
                {lastReward.unlockedItemName ? ` · Unlocked ${lastReward.unlockedItemName}` : ''})
              </div>
            )}
          </div>

          {/* Transparent Drop Odds Table */}
          <div className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-2">
            <h5 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
              Transparent Drop Probabilities (%)
            </h5>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {tiers.map((t) => {
                const pct = ((Number(t.weightPct || 0) / totalTierWeight) * 100).toFixed(1);
                const rMeta = PET_RARITY_META[t.rarity] || PET_RARITY_META.Common;
                return (
                  <div
                    key={t.id}
                    className="p-2.5 rounded-xl bg-[#182229] border border-[#2A3942] flex items-center justify-between text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#E9EDEF] truncate">
                        {t.emoji} {t.label}
                      </p>
                      <p className={`text-[10px] ${rMeta.color}`}>
                        {t.rarity} · +{t.xpBonus} Pet XP
                      </p>
                    </div>
                    <span className="font-mono font-bold text-[#25D366] shrink-0">{pct}%</span>
                  </div>
                );
              })}
            </div>
          </div>

          {mysteryHistory.length > 0 && (
            <div className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-1.5">
              <h5 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">Recent Mystery Rewards</h5>
              {mysteryHistory.slice(0, 6).map((h) => (
                <div key={h.id} className="flex items-center justify-between text-xs">
                  <span className="text-[#E9EDEF]">
                    {h.emoji} {h.rewardLabel}
                    {h.unlockedItemName ? ` (${h.unlockedItemName})` : ''}
                  </span>
                  <span className="font-mono text-[#25D366]">+{h.xpWon} Pet XP</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'fashion' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] flex flex-col sm:flex-row items-center gap-3">
            <input
              type="text"
              maxLength={48}
              value={outfitTitle}
              onChange={(e) => setOutfitTitle(e.target.value)}
              placeholder="Outfit theme title..."
              className="w-full sm:flex-1 h-10 px-3 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-[#E9EDEF]"
            />
            <button
              type="button"
              disabled={busyId === 'fashion_enter'}
              onClick={() => void handleEnterFashion()}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold shrink-0"
            >
              Enter Fashion Show
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {fashionEntries.map((e) => (
              <div key={e.id} className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] flex items-center justify-between gap-3">
                <div>
                  <h5 className="text-xs font-bold text-[#E9EDEF]">
                    {e.petName} ({e.ownerName})
                  </h5>
                  <p className="text-[11px] text-[#25D366] mt-0.5">&ldquo;{e.outfitTitle}&rdquo;</p>
                  <p className="text-[10px] text-[#8696A0] mt-1">
                    {e.votesCount} Votes · {e.likesCount} Likes
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void voteFashionEntryOnce(e.id, uid).then(() => onNotice?.('Voted for entry!'))}
                    className="px-3 py-1.5 rounded-xl bg-[#25D366]/20 text-[#25D366] text-xs font-bold flex items-center gap-1"
                  >
                    <Vote className="w-3.5 h-3.5" /> Vote
                  </button>
                  <button
                    type="button"
                    onClick={() => void reportFashionEntry(e.id, uid).then(() => onNotice?.('Reported entry.'))}
                    className="px-2 py-1.5 rounded-xl bg-[#202C33] text-[#8696A0] text-xs"
                    title="Report"
                  >
                    Flag
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
