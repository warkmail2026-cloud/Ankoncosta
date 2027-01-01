import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dumbbell, Flag, Loader2, Play, Trophy } from 'lucide-react';
import type {
  OwnedPetInstance,
  PetRaceFormat,
  PetRaceRoomRecord,
  PetSystemConfig,
  PetUniverseUserProfile,
} from '../../types';
import { DEFAULT_RACE_ADMIN_CONFIG, getMergedPetCatalog } from '../../services/petUniverseCatalog';
import {
  completePetRaceServer,
  createOrJoinPetRaceRoom,
  listOpenPetRaceRooms,
  sendRaceProgressTap,
  startPetRaceRoom,
  subscribePetRaceRoom,
} from '../../services/petEntertainmentService';
import {
  fetchUniverseProfileFromServer,
  getEquippedPet,
  subscribePetUniverseProfile,
} from '../../services/petUniverseService';

interface ViewProps {
  uid: string;
  userName?: string;
  petConfig?: PetSystemConfig;
  onNotice?: (msg: string) => void;
}

const SOLO_BOTS = [
  { id: 'bot_1', name: 'Bolt Fox', emoji: '🦊', pace: 3.1 },
  { id: 'bot_2', name: 'Blaze Pup', emoji: '🐶', pace: 2.7 },
  { id: 'bot_3', name: 'Turbo Penguin', emoji: '🐧', pace: 2.4 },
];

export const PetRacingView: React.FC<ViewProps> = ({ uid, userName, petConfig, onNotice }) => {
  const [profile, setProfile] = useState<PetUniverseUserProfile | null>(null);
  const [rooms, setRooms] = useState<PetRaceRoomRecord[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<PetRaceRoomRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [claimedPodium, setClaimedPodium] = useState(false);

  // Solo AI Sprint Race State
  const [soloFormat, setSoloFormat] = useState<PetRaceFormat>('solo_sprint');
  const [soloActive, setSoloActive] = useState(false);
  const [soloFinished, setSoloFinished] = useState(false);
  const [soloProgress, setSoloProgress] = useState(0);
  const [botProgress, setBotProgress] = useState<Record<string, number>>({ bot_1: 0, bot_2: 0, bot_3: 0 });
  const [soloRank, setSoloRank] = useState<number | null>(null);
  const [raceHistory, setRaceHistory] = useState<Array<{ id: string; rank: number; xp: number; timeSec: number; format: string }>>([]);

  const soloStartMsRef = useRef(0);
  const soloTapsRef = useRef(0);
  const soloSettledRef = useRef(false);

  const raceCfg = useMemo(
    () => ({ ...DEFAULT_RACE_ADMIN_CONFIG, ...(petConfig?.universeConfig?.raceConfig || {}) }),
    [petConfig?.universeConfig?.raceConfig]
  );

  useEffect(() => {
    if (!uid) return;
    const unsubProf = subscribePetUniverseProfile(uid, userName, (p) => setProfile(p));
    void fetchUniverseProfileFromServer()
      .then((res) => setProfile(res.profile))
      .catch(() => {});
    return () => unsubProf();
  }, [uid, userName]);

  const equippedPet: OwnedPetInstance | undefined = useMemo(
    () => (profile ? getEquippedPet(profile) : undefined),
    [profile]
  );
  const equippedCatalog = useMemo(
    () => getMergedPetCatalog(petConfig?.universeConfig, true).find((c) => c.id === equippedPet?.catalogId),
    [petConfig?.universeConfig, equippedPet?.catalogId]
  );
  const petBaseSpeed = equippedCatalog?.baseSpeed || 55;

  useEffect(() => {
    void listOpenPetRaceRooms().then(setRooms);
    const t = window.setInterval(() => {
      if (!activeRoomId && !soloActive) void listOpenPetRaceRooms().then(setRooms);
    }, 5000);
    return () => window.clearInterval(t);
  }, [activeRoomId, soloActive]);

  // Multiplayer room listener
  useEffect(() => {
    if (!activeRoomId) {
      setActiveRoom(null);
      return;
    }
    return subscribePetRaceRoom(activeRoomId, (room) => {
      setActiveRoom(room);
      if (room?.status === 'finished') {
        const me = room.participants.find((p) => p.uid === uid);
        if (me && typeof me.finishedRank === 'number' && !claimedPodium) {
          setClaimedPodium(true);
          const durSec = Math.max(4, Math.round((me.finishTimeMs || 6000) / 1000));
          void completePetRaceServer({
            roomId: room.id,
            format: 'friend_duel',
            rank: me.finishedRank,
            durationSec: durSec,
            tapsCount: me.tapsCount || 14,
          })
            .then((res) => {
              onNotice?.(`Race Rank #${res.rank}! Earned +${res.xpAwarded} Pet XP!`);
              setRaceHistory((prev) => [
                { id: room.id, rank: res.rank, xp: res.xpAwarded, timeSec: durSec, format: 'Multiplayer' },
                ...prev.slice(0, 9),
              ]);
            })
            .catch((err) => onNotice?.(err instanceof Error ? err.message : 'Race reward error.'));
        }
      }
    });
  }, [activeRoomId, uid, claimedPodium, onNotice]);

  // Solo AI race loop
  useEffect(() => {
    if (!soloActive || soloFinished) return;
    const id = window.setInterval(() => {
      setBotProgress((prev) => {
        const mult = soloFormat === 'friend_duel' ? 0.9 : soloFormat === 'grand_prix' ? 1.15 : 1;
        return {
          bot_1: Math.min(100, Number((prev.bot_1 + SOLO_BOTS[0].pace * mult).toFixed(1))),
          bot_2: Math.min(100, Number((prev.bot_2 + SOLO_BOTS[1].pace * mult).toFixed(1))),
          bot_3: Math.min(100, Number((prev.bot_3 + SOLO_BOTS[2].pace * mult).toFixed(1))),
        };
      });
    }, 220);
    return () => window.clearInterval(id);
  }, [soloActive, soloFinished, soloFormat]);

  const finishSoloRace = async (finalBots: Record<string, number>) => {
    if (soloSettledRef.current) return;
    soloSettledRef.current = true;
    setSoloFinished(true);
    const botsAhead = Object.values(finalBots).filter((v) => v >= 100).length;
    const rank = Math.min(4, botsAhead + 1);
    setSoloRank(rank);
    const durSec = Math.max(raceCfg.minFinishSec || 4, Number(((Date.now() - soloStartMsRef.current) / 1000).toFixed(1)));
    try {
      const res = await completePetRaceServer({
        format: soloFormat,
        rank,
        durationSec: durSec,
        tapsCount: soloTapsRef.current,
      });
      setProfile(res.profile);
      setRaceHistory((prev) => [
        { id: `solo_${Date.now()}`, rank: res.rank, xp: res.xpAwarded, timeSec: durSec, format: soloFormat },
        ...prev.slice(0, 9),
      ]);
      onNotice?.(
        `Finished Rank #${res.rank} with ${equippedPet?.nickname || 'Pet'}! Won +${res.xpAwarded} Pet XP${
          res.speedBonusPct > 0 ? ` (+${res.speedBonusPct}% Speed Ability)` : ''
        }!`
      );
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not finalize solo race.');
    }
  };

  const handleStartSoloSprint = () => {
    soloSettledRef.current = false;
    soloStartMsRef.current = Date.now();
    soloTapsRef.current = 0;
    setSoloProgress(0);
    setBotProgress({ bot_1: 0, bot_2: 0, bot_3: 0 });
    setSoloRank(null);
    setSoloFinished(false);
    setSoloActive(true);
  };

  const handleTapSoloBoost = () => {
    if (!soloActive || soloFinished) return;
    soloTapsRef.current += 1;
    const speedStep =
      4.2 + ((petBaseSpeed - 50) / 100) * (raceCfg.speedAttrWeight || 1.2) * 1.4;
    const nextPct = Math.min(100, Number((soloProgress + Math.max(3.5, Math.min(8.5, speedStep))).toFixed(1)));
    setSoloProgress(nextPct);
    if (nextPct >= 100) {
      void finishSoloRace(botProgress);
    }
  };

  const handleCreateRoom = async () => {
    if (busy) return;
    setBusy(true);
    setClaimedPodium(false);
    try {
      const room = await createOrJoinPetRaceRoom({
        uid,
        displayName: userName || 'Trainer',
        petName: equippedPet?.nickname || 'Mochi',
        species: equippedPet?.species || 'cat',
      });
      setActiveRoomId(room.id);
      onNotice?.('Created new Multiplayer Pet Race room!');
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not create race room.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async (roomId: string) => {
    if (busy) return;
    setBusy(true);
    setClaimedPodium(false);
    try {
      const room = await createOrJoinPetRaceRoom({
        uid,
        displayName: userName || 'Trainer',
        petName: equippedPet?.nickname || 'Companion',
        species: equippedPet?.species || 'puppy',
        roomId,
      });
      setActiveRoomId(room.id);
      onNotice?.('Joined Pet Race room!');
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not join race room.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Equipped Racer Banner */}
      <div className="p-3.5 rounded-2xl bg-[#111B21] border border-[#25D366]/30 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <p className="font-bold text-[#E9EDEF]">
            Racer: {equippedPet?.nickname || 'Mochi'} ({equippedPet?.species || 'cat'})
          </p>
          <p className="text-[11px] text-[#8696A0]">
            Base Speed {petBaseSpeed} · Win Reward +{raceCfg.winXpReward} Pet XP · Daily Cap {raceCfg.dailyRaceLimit}
          </p>
        </div>
        {!activeRoom && !soloActive && (
          <div className="flex items-center gap-2">
            <select
              value={soloFormat}
              onChange={(e) => setSoloFormat(e.target.value as PetRaceFormat)}
              className="h-9 px-2.5 rounded-xl bg-[#182229] border border-[#2A3942] text-xs text-[#E9EDEF]"
            >
              {raceCfg.allowedFormats.map((f: PetRaceFormat) => (
                <option key={f} value={f}>
                  {f.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!raceCfg.enabled}
              onClick={handleStartSoloSprint}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5 fill-current" /> Race vs AI
            </button>
          </div>
        )}
      </div>

      {/* SOLO AI TRACK */}
      {soloActive && (
        <div className="p-5 rounded-3xl bg-[#111B21] border border-[#25D366] space-y-4 animate-fade-in">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-[#E9EDEF] capitalize">
              <Flag className="w-4 h-4 inline text-[#25D366] mr-1" />
              {soloFormat.replace(/_/g, ' ')}
            </h4>
            <button
              type="button"
              onClick={() => setSoloActive(false)}
              className="px-3 py-1 rounded-xl bg-[#202C33] text-[#AEBAC1] text-xs font-semibold"
            >
              Close Track
            </button>
          </div>

          <div className="space-y-2.5">
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="font-bold text-[#25D366]">
                  🐾 {equippedPet?.nickname || 'You'} (YOU)
                </span>
                <span className="font-mono text-[#25D366]">{soloProgress}%</span>
              </div>
              <div className="h-3.5 rounded-full bg-[#182229] border border-[#25D366]/40 overflow-hidden p-0.5">
                <div
                  className="h-full rounded-full bg-[#25D366] transition-all duration-100"
                  style={{ width: `${Math.max(4, soloProgress)}%` }}
                />
              </div>
            </div>

            {SOLO_BOTS.map((bot) => (
              <div key={bot.id} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[#E9EDEF]">
                    {bot.emoji} {bot.name}
                  </span>
                  <span className="font-mono text-[#8696A0]">{botProgress[bot.id] || 0}%</span>
                </div>
                <div className="h-3 rounded-full bg-[#182229] border border-[#2A3942] overflow-hidden p-0.5">
                  <div
                    className="h-full rounded-full bg-sky-400 transition-all duration-200"
                    style={{ width: `${Math.max(4, botProgress[bot.id] || 0)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {!soloFinished ? (
            <button
              type="button"
              onClick={handleTapSoloBoost}
              className="w-full py-4 rounded-2xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-base font-extrabold active:scale-95 transition-transform"
            >
              ⚡ TAP BOOST TO SPRINT!
            </button>
          ) : (
            <div className="p-4 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/40 text-center space-y-2">
              <Trophy className="w-7 h-7 text-[#25D366] mx-auto" />
              <p className="text-sm font-bold text-[#E9EDEF]">Finished Rank #{soloRank || 1}!</p>
              <button
                type="button"
                onClick={handleStartSoloSprint}
                className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
              >
                Race Again
              </button>
            </div>
          )}
        </div>
      )}

      {/* MULTIPLAYER RACE ROOM */}
      {activeRoom ? (
        <div className="p-5 rounded-3xl bg-[#111B21] border border-[#25D366] space-y-5 animate-fade-in">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-bold text-[#E9EDEF]">
                Multiplayer Sprint ({activeRoom.status.toUpperCase()})
              </h4>
              <p className="text-[11px] text-[#8696A0]">Code: {activeRoom.inviteCode || 'PUBLIC'}</p>
            </div>
            {activeRoom.status === 'waiting' && activeRoom.hostUid === uid && (
              <button
                type="button"
                onClick={() => void startPetRaceRoom(activeRoom.id, uid)}
                className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
              >
                Start Race Now
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveRoomId(null)}
              className="px-3 py-1.5 rounded-xl bg-[#202C33] text-[#AEBAC1] text-xs font-semibold"
            >
              Leave Room
            </button>
          </div>

          <div className="space-y-3 py-2">
            {activeRoom.participants.map((p) => (
              <div key={p.uid} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#E9EDEF] truncate">
                    {p.petName} ({p.displayName})
                  </span>
                  <span className="font-mono text-[#25D366] tabular-nums">
                    {typeof p.finishedRank === 'number' ? `#${p.finishedRank} Finished!` : `${p.progressPct}%`}
                  </span>
                </div>
                <div className="h-3 rounded-full bg-[#182229] border border-[#2A3942] overflow-hidden p-0.5">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#25D366] to-sky-400 transition-all duration-300"
                    style={{ width: `${Math.max(4, p.progressPct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {activeRoom.status === 'racing' && (
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() =>
                  void sendRaceProgressTap({ roomId: activeRoom.id, uid, stepPct: 7.5 })
                }
                className="w-full sm:w-auto px-8 py-4 rounded-2xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-base font-bold shadow-2xl active:scale-95 transition-transform"
              >
                🏃 TAP SPRINT FAST!
              </button>
            </div>
          )}
        </div>
      ) : (
        !soloActive && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
                Open Multiplayer Rooms
              </h4>
              <button
                type="button"
                disabled={busy || !raceCfg.enabled}
                onClick={() => void handleCreateRoom()}
                className="px-4 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] text-xs font-bold flex items-center gap-1.5"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Dumbbell className="w-4 h-4" />} Create Room
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {rooms.map((r) => (
                <div
                  key={r.id}
                  className="p-4 rounded-2xl bg-[#111B21] border border-[#2A3942] flex items-center justify-between gap-3"
                >
                  <div>
                    <h5 className="text-xs font-bold text-[#E9EDEF]">{r.hostName}&apos;s Race</h5>
                    <p className="text-[11px] text-[#8696A0] mt-0.5">
                      {r.participants.length} / 6 Trainers Joined
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleJoinRoom(r.id)}
                    className="px-3.5 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-bold"
                  >
                    Join
                  </button>
                </div>
              ))}
              {rooms.length === 0 && (
                <div className="col-span-full py-6 text-center text-xs text-[#8696A0]">
                  Use &ldquo;Race vs AI&rdquo; above for instant sprints or create a multiplayer room!
                </div>
              )}
            </div>
          </div>
        )
      )}

      {raceHistory.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-1.5">
          <h5 className="text-[11px] font-bold uppercase tracking-wider text-[#8696A0]">Recent Race Results</h5>
          {raceHistory.map((r) => (
            <div key={r.id} className="flex items-center justify-between text-xs">
              <span className="text-[#E9EDEF]">
                Rank #{r.rank} · {r.format.replace(/_/g, ' ')} ({r.timeSec}s)
              </span>
              <span className="font-mono font-bold text-[#25D366]">+{r.xp} Pet XP</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
