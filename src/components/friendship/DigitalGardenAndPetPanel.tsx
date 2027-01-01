import React, { useState } from 'react';
import { Award, Droplets, Flower2, Gamepad2, Heart, Moon, Sparkles, Utensils } from 'lucide-react';
import {
  DigitalGardenState,
  DigitalGardenTheme,
  VirtualPetSpecies,
  VirtualPetState,
} from '../../types';
import {
  adoptVirtualPet,
  GARDEN_SPECIES_CATALOG,
  getPetEmoji,
  interactVirtualPet,
  PET_ACCESSORY_OPTIONS,
  PET_SPECIES_META,
  plantInGarden,
  updateGardenThemeAndDecor,
  waterGardenSlot,
} from '../../services/friendshipHubService';
import { LiveAnimatedPet } from '../LiveAnimatedPet';

const THEME_CLASSES: Record<DigitalGardenTheme, { label: string; bg: string }> = {
  meadow: {
    label: 'Meadow',
    bg: 'from-emerald-500/20 via-lime-500/10 to-teal-500/15 border-emerald-400/40',
  },
  sakura_grove: {
    label: 'Sakura Grove',
    bg: 'from-pink-500/20 via-rose-500/10 to-fuchsia-500/15 border-pink-400/40',
  },
  starlight: {
    label: 'Starlight',
    bg: 'from-indigo-500/25 via-purple-500/15 to-sky-500/20 border-indigo-400/40',
  },
  zen_bamboo: {
    label: 'Zen Bamboo',
    bg: 'from-teal-500/20 via-emerald-500/10 to-cyan-500/15 border-teal-400/40',
  },
};

const DECOR_ITEMS: Array<{ id: string; label: string; emoji: string }> = [
  { id: 'lantern', label: 'Paper Lantern', emoji: '🏮' },
  { id: 'fountain', label: 'Stone Fountain', emoji: '⛲' },
  { id: 'swing', label: 'Garden Swing', emoji: '🪴' },
  { id: 'fireflies', label: 'Fireflies', emoji: '✨' },
];

export const DigitalGardenPanel: React.FC<{
  pairId: string;
  myUid: string;
  garden: DigitalGardenState;
  extensionsEnabled?: boolean;
}> = ({ pairId, myUid, garden, extensionsEnabled = true }) => {
  const [selectedSpecies, setSelectedSpecies] = useState('rose');
  const [busySlot, setBusySlot] = useState<string | null>(null);
  const themeStyle = THEME_CLASSES[garden.theme] || THEME_CLASSES.meadow;

  const toggleDecor = async (decorId: string) => {
    const active = garden.activeDecorations || [];
    const next = active.includes(decorId) ? active.filter((x: string) => x !== decorId) : [...active, decorId];
    await updateGardenThemeAndDecor(pairId, garden, { activeDecorations: next });
  };

  return (
    <div className="space-y-4">
      {/* Garden Hero Banner */}
      <div className={`rounded-3xl bg-gradient-to-br border p-5 ${themeStyle.bg}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-300 flex items-center gap-1.5">
              <Flower2 className="w-4 h-4" />
              <span>Shared Digital Garden · Level {garden.level}</span>
            </p>
            <h4 className="text-lg font-display font-bold text-slate-900 dark:text-white mt-0.5">
              {garden.xp} XP · {garden.wateringsCount || 0} Waterings
            </h4>
          </div>

          {extensionsEnabled && (
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(THEME_CLASSES) as DigitalGardenTheme[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => void updateGardenThemeAndDecor(pairId, garden, { theme: t })}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold transition-colors ${
                    garden.theme === t
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white/75 dark:bg-[#202C33]/80 text-slate-700 dark:text-[#E9EDEF]'
                  }`}
                >
                  {THEME_CLASSES[t].label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Active Decorations Display */}
        {extensionsEnabled && (garden.activeDecorations || []).length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-700 dark:text-[#E9EDEF]">
            <span className="opacity-70">Decor:</span>
            {DECOR_ITEMS.filter((d) => garden.activeDecorations?.includes(d.id)).map((d) => (
              <span key={d.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/60 dark:bg-black/25">
                {d.emoji} {d.label}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Plant New Seed */}
      <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
        <p className="text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]">
          Plant Together (Unlock rare plants by watering &amp; leveling up)
        </p>
        <div className="flex flex-wrap gap-2">
          {GARDEN_SPECIES_CATALOG.map((sp) => {
            const unlocked = garden.level >= sp.unlockLevel || garden.unlockedSpecies?.includes(sp.id);
            const active = selectedSpecies === sp.id;
            return (
              <button
                key={sp.id}
                type="button"
                disabled={!unlocked}
                onClick={() => setSelectedSpecies(sp.id)}
                className={`px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 ${
                  active
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-50 dark:bg-[#202C33] border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#AEBAC1]'
                }`}
              >
                <span>{sp.emoji}</span>
                <span>{sp.name}</span>
                {!unlocked && <span className="text-[10px]">(Lv.{sp.unlockLevel})</span>}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => void plantInGarden(pairId, garden, selectedSpecies, myUid)}
          className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white text-xs font-semibold shadow-xs"
        >
          🌱 Plant Selected Seed
        </button>
      </div>

      {/* Garden Slots Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {(garden.slots || []).length === 0 ? (
          <div className="col-span-full text-center py-6 rounded-2xl bg-slate-50 dark:bg-[#182229]/60 border border-dashed border-slate-200 dark:border-[#2A3942] text-xs text-slate-500">
            Your garden bed is empty — plant your first shared seed above!
          </div>
        ) : (
          garden.slots.map((slot) => (
            <div
              key={slot.slotId}
              className="rounded-2xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 flex flex-col items-center text-center space-y-2"
            >
              <span className="text-4xl">{slot.emoji}</span>
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">{slot.label}</p>
                <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">
                  Stage {slot.stage + 1}/4 · {slot.hydration}% water
                </p>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-[#2A3942] overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${Math.min(100, slot.hydration)}%` }}
                />
              </div>
              <button
                type="button"
                disabled={busySlot === slot.slotId}
                onClick={async () => {
                  setBusySlot(slot.slotId);
                  try {
                    await waterGardenSlot(pairId, garden, slot.slotId);
                  } finally {
                    setBusySlot(null);
                  }
                }}
                className="w-full py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-600 dark:text-sky-300 text-xs font-semibold inline-flex items-center justify-center gap-1"
              >
                <Droplets className="w-3.5 h-3.5" />
                <span>Water</span>
              </button>
            </div>
          ))
        )}
      </div>

      {/* Decorations & Achievements Extensions */}
      {extensionsEnabled && (
        <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
            <Award className="w-4 h-4 text-amber-500" />
            <span>Garden Decorations &amp; Achievements</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {DECOR_ITEMS.map((d) => {
              const unlocked = garden.unlockedDecorations?.includes(d.id) || d.id === 'lantern';
              const active = garden.activeDecorations?.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => void toggleDecor(d.id)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-medium disabled:opacity-40 ${
                    active
                      ? 'bg-amber-500/15 border-amber-400 text-amber-600 dark:text-amber-300'
                      : 'bg-slate-50 dark:bg-[#202C33] border-slate-200 dark:border-[#2A3942] text-slate-600 dark:text-[#AEBAC1]'
                  }`}
                >
                  {d.emoji} {d.label}
                </button>
              );
            })}
          </div>
          {(garden.achievements || []).length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {garden.achievements.map((ach) => (
                <span
                  key={ach}
                  className="px-2.5 py-1 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[11px] font-semibold"
                >
                  🏆 {ach}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const PET_EMOJI: Record<VirtualPetSpecies, string> = {
  cat: '🐱',
  puppy: '🐶',
  bunny: '🐰',
  fox: '🦊',
  dragon: '🐲',
  panda: '🐼',
  penguin: '🐧',
  tiger: '🐯',
  lion: '🦁',
  dinosaur: '🦕',
  wolf: '🐺',
  bear: '🐻',
  unicorn: '🦄',
  phoenix: '🔥',
  griffin: '🦅',
  celestial: '🐉',
  starlight_kit: '✨',
};

export const VirtualPetPanel: React.FC<{
  pairId: string;
  myName: string;
  pet: VirtualPetState | null;
}> = ({ pairId, myName, pet }) => {
  const [petName, setPetName] = useState('Mochi');
  const [species, setSpecies] = useState<VirtualPetSpecies>('cat');
  const [adopting, setAdopting] = useState(false);

  if (!pet) {
    return (
      <div className="rounded-3xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-5 text-center space-y-4">
        <div className="flex justify-center">
          <LiveAnimatedPet species={species} state="idle" size={88} />
        </div>
        <div>
          <h4 className="text-base font-display font-bold text-slate-900 dark:text-white">
            Adopt a Shared Virtual Pet
          </h4>
          <p className="text-xs text-slate-500 dark:text-[#8696A0] mt-1">
            Raise, feed, play, and customize a companion together!
          </p>
        </div>
        <div className="flex justify-center flex-wrap gap-2">
          {PET_SPECIES_META.map((sp) => (
            <button
              key={sp.id}
              type="button"
              onClick={() => setSpecies(sp.id)}
              className={`px-3 py-2 rounded-xl border text-xs font-semibold capitalize ${
                species === sp.id
                  ? 'bg-[#25D366]/15 border-[#25D366] text-[#00A884] dark:text-[#25D366]'
                  : 'bg-slate-50 dark:bg-[#202C33] border-slate-200 dark:border-[#2A3942] text-slate-700 dark:text-[#AEBAC1]'
              }`}
            >
              {sp.emoji} {sp.label}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={petName}
          onChange={(e) => setPetName(e.target.value)}
          maxLength={28}
          placeholder="Name your pet..."
          className="w-full max-w-xs mx-auto block px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#202C33] text-sm text-center text-slate-900 dark:text-white focus:outline-none"
        />
        <button
          type="button"
          disabled={adopting || !petName.trim()}
          onClick={async () => {
            setAdopting(true);
            try {
              await adoptVirtualPet(pairId, petName, species);
            } finally {
              setAdopting(false);
            }
          }}
          className="min-h-[44px] px-6 rounded-2xl bg-gradient-to-r from-[#00A884] to-[#25D366] text-white text-sm font-semibold shadow-sm"
        >
          {adopting ? 'Adopting...' : `Adopt ${petName || 'Pet'}`}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-gradient-to-br from-amber-500/15 via-pink-500/10 to-indigo-500/15 border border-amber-300/40 dark:border-amber-500/30 p-5 text-center space-y-3">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/80 dark:bg-black/30 text-xs font-semibold text-amber-600 dark:text-amber-300">
          <Sparkles className="w-3.5 h-3.5" />
          <span>Level {pet.level} · {pet.xp} XP</span>
        </div>
        <div className="flex justify-center py-1">
          <LiveAnimatedPet
            species={pet.species}
            state="happy"
            size={92}
            equippedAccessory={pet.equippedAccessory}
          />
        </div>
        <div>
          <h4 className="text-lg font-display font-bold text-slate-900 dark:text-white">{pet.name}</h4>
          <p className="text-xs text-slate-600 dark:text-[#AEBAC1]">{pet.lastInteractionBy}</p>
        </div>

        {/* Stat Bars */}
        <div className="grid grid-cols-3 gap-2 pt-2 text-left">
          {[
            { label: 'Hunger', val: pet.hunger, color: 'bg-amber-500' },
            { label: 'Happy', val: pet.happiness, color: 'bg-rose-500' },
            { label: 'Energy', val: pet.energy, color: 'bg-sky-500' },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl bg-white/75 dark:bg-[#182229]/80 p-2.5">
              <div className="flex justify-between text-[11px] font-semibold text-slate-700 dark:text-[#E9EDEF] mb-1">
                <span>{stat.label}</span>
                <span>{stat.val}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-[#2A3942] overflow-hidden">
                <div className={`h-full ${stat.color} transition-all`} style={{ width: `${stat.val}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Care Actions */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => void interactVirtualPet(pairId, pet, 'feed', myName)}
          className="min-h-[48px] rounded-2xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-700 dark:text-amber-300 text-xs font-semibold flex flex-col items-center justify-center gap-1"
        >
          <Utensils className="w-4 h-4" />
          <span>Feed</span>
        </button>
        <button
          type="button"
          onClick={() => void interactVirtualPet(pairId, pet, 'play', myName)}
          className="min-h-[48px] rounded-2xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-600 dark:text-rose-300 text-xs font-semibold flex flex-col items-center justify-center gap-1"
        >
          <Gamepad2 className="w-4 h-4" />
          <span>Play</span>
        </button>
        <button
          type="button"
          onClick={() => void interactVirtualPet(pairId, pet, 'nap', myName)}
          className="min-h-[48px] rounded-2xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/30 text-indigo-600 dark:text-indigo-300 text-xs font-semibold flex flex-col items-center justify-center gap-1"
        >
          <Moon className="w-4 h-4" />
          <span>Rest</span>
        </button>
      </div>

      {/* Accessories */}
      <div className="rounded-2xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-2.5">
        <p className="text-xs font-semibold text-slate-800 dark:text-[#E9EDEF] flex items-center gap-1.5">
          <Heart className="w-3.5 h-3.5 text-pink-500" />
          <span>Style Accessories</span>
        </p>
        <div className="flex flex-wrap gap-2">
          {PET_ACCESSORY_OPTIONS.map((acc) => {
            const active = pet.accessories?.includes(acc);
            return (
              <button
                key={acc}
                type="button"
                onClick={() => void interactVirtualPet(pairId, pet, 'accessory', myName, acc)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-medium ${
                  active
                    ? 'bg-pink-500/15 border-pink-400 text-pink-600 dark:text-pink-300'
                    : 'bg-slate-50 dark:bg-[#202C33] border-slate-200 dark:border-[#2A3942] text-slate-600 dark:text-[#AEBAC1]'
                }`}
              >
                {acc}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
