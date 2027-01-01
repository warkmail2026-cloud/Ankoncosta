import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, MessageSquare, Sparkles } from 'lucide-react';
import type {
  PetPersonalityId,
  PetSpeechLanguage,
  PetSystemConfig,
  PetUniverseUserProfile,
} from '../../types';
import { getMergedPersonalities } from '../../services/petUniverseCatalog';
import {
  ensurePetUniverseProfileInitialized,
  getEquippedPet,
  requestPetSpeechDialogue,
  savePetUniverseSpeechAndPersonality,
  subscribePetUniverseProfile,
} from '../../services/petUniverseService';
import { LiveAnimatedPet } from '../LiveAnimatedPet';

interface PetPersonalityViewProps {
  uid: string;
  petConfig?: PetSystemConfig;
  onNotice?: (msg: string) => void;
}

const LANGUAGES: Array<{ id: PetSpeechLanguage; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'bn', label: 'বাংলা (Bangla)' },
  { id: 'banglish', label: 'Banglish' },
  { id: 'mixed', label: 'Mixed' },
];

export const PetPersonalityView: React.FC<PetPersonalityViewProps> = ({
  uid,
  petConfig,
  onNotice,
}) => {
  const [profile, setProfile] = useState<PetUniverseUserProfile | null>(null);
  const [personality, setPersonality] = useState<PetPersonalityId>('friendly');
  const [language, setLanguage] = useState<PetSpeechLanguage>('en');
  const [speechEnabled, setSpeechEnabled] = useState(true);
  const [frequencySec, setFrequencySec] = useState(25);
  const [bubblePreview, setBubblePreview] = useState('Tap Mood, Chat, or Special below to hear my reaction!');
  const [speaking, setSpeaking] = useState(false);
  const [saving, setSaving] = useState(false);

  const personalities = useMemo(
    () => getMergedPersonalities(petConfig?.universeConfig),
    [petConfig?.universeConfig]
  );

  useEffect(() => {
    if (!uid) return;
    void ensurePetUniverseProfileInitialized(uid);
    const unsub = subscribePetUniverseProfile(uid, undefined, (p) => {
      setProfile(p);
      const eq = getEquippedPet(p);
      if (eq?.personality) setPersonality(eq.personality);
      if (p.speechLanguage) setLanguage(p.speechLanguage);
      if (typeof p.speechEnabled === 'boolean') setSpeechEnabled(p.speechEnabled);
      if (typeof p.speechFrequencySec === 'number') setFrequencySec(p.speechFrequencySec);
    });
    return () => unsub();
  }, [uid]);

  const equipped = profile ? getEquippedPet(profile) : null;
  const activePersObj = personalities.find((p) => p.id === personality) || personalities[0];

  const handleTriggerDialogue = async (
    mood: 'happy' | 'hungry' | 'sleepy' | 'excited'
  ) => {
    if (speaking) return;
    setSpeaking(true);
    try {
      const line = await requestPetSpeechDialogue({
        petName: equipped?.nickname || 'Buddy',
        species: equipped?.species || 'cat',
        personality,
        language,
        mood,
        useGemini: petConfig?.universeConfig?.aiGeminiDialogueEnabled !== false,
        config: petConfig,
      });
      setBubblePreview(line);
    } catch {
      setBubblePreview(activePersObj?.dialogues?.[mood]?.[0] || 'Happy to hang out with you! 💚');
    } finally {
      setSpeaking(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await savePetUniverseSpeechAndPersonality(uid, {
        activePersonality: personality,
        speechLanguage: language,
        speechEnabled,
        speechFrequencySec: frequencySec,
      });
      onNotice?.('Pet AI personality & voice preferences saved!');
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Could not save personality settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Live AI Pet & Bubble Stage */}
      <div className="p-4 rounded-2xl bg-[#111B21] border border-[#25D366]/30 flex flex-col items-center gap-3">
        <div className="relative px-4 py-2.5 rounded-2xl bg-[#202C33] border border-[#25D366]/40 text-xs text-[#E9EDEF] font-medium max-w-sm text-center shadow-md">
          {speaking ? 'Thinking...' : bubblePreview}
        </div>
        <button
          type="button"
          onClick={() => void handleTriggerDialogue('happy')}
          className="cursor-pointer transition-transform hover:scale-105"
          title="Tap pet for contextual reaction"
        >
          <LiveAnimatedPet species={equipped?.species || 'cat'} size={78} equippedSlots={equipped?.equippedSlots} />
        </button>
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {(
            [
              { mood: 'happy' as const, label: '😊 Mood Reaction' },
              { mood: 'excited' as const, label: '✨ Special Event' },
              { mood: 'hungry' as const, label: '🍓 Snack Craving' },
              { mood: 'sleepy' as const, label: '🌙 Sleepy Voice' },
            ] as const
          ).map((btn) => (
            <button
              key={btn.mood}
              type="button"
              disabled={speaking}
              onClick={() => void handleTriggerDialogue(btn.mood)}
              className="px-3 py-1 rounded-xl bg-[#182229] hover:bg-[#202C33] border border-[#2A3942] text-[11px] font-semibold text-[#E9EDEF]"
            >
              {btn.label}
            </button>
          ))}
        </div>
        <p className="text-[10.5px] text-[#8696A0] text-center">
          Gemini AI Personality with safe deterministic fallback · In-app companion reactions only.
        </p>
      </div>

      {/* Personalities Grid */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
          Choose AI Personality ({personalities.length} Profiles)
        </h4>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {personalities.map((p) => {
            const active = personality === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPersonality(p.id);
                  setBubblePreview(p.dialogues?.happy?.[0] || p.description);
                }}
                className={`p-2.5 rounded-xl border text-center transition-colors ${
                  active
                    ? 'bg-[#25D366]/15 border-[#25D366] text-[#E9EDEF]'
                    : 'bg-[#111B21] border-[#2A3942] text-[#AEBAC1] hover:border-[#3B4E5A]'
                }`}
              >
                <span className="text-xl block">{p.emoji}</span>
                <span className="text-[11px] font-bold mt-1 flex items-center justify-center gap-1 truncate">
                  {p.label}
                  {active && <Check className="w-3 h-3 text-[#25D366]" />}
                </span>
              </button>
            );
          })}
        </div>
        {activePersObj?.traits && (
          <p className="text-[11px] text-[#25D366]">
            Traits: {activePersObj.traits.join(' · ')}
          </p>
        )}
      </div>

      {/* Language & Speech Frequency */}
      <div className="p-3.5 rounded-2xl bg-[#111B21] border border-[#2A3942] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5">
            <MessageSquare className="w-4 h-4 text-[#25D366]" />
            Speech Bubble Language
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {LANGUAGES.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setLanguage(l.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                  language === l.id ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33] text-[#AEBAC1]'
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between text-xs text-[#E9EDEF]">
          <span>Show automatic speech bubbles above pet</span>
          <input
            type="checkbox"
            checked={speechEnabled}
            onChange={(e) => setSpeechEnabled(e.target.checked)}
            className="accent-[#25D366]"
          />
        </label>

        <label className="block space-y-1 text-xs text-[#E9EDEF]">
          <div className="flex justify-between">
            <span>Speech bubble frequency</span>
            <span className="text-[#8696A0]">Every {frequencySec}s</span>
          </div>
          <input
            type="range"
            min={10}
            max={120}
            step={5}
            value={frequencySec}
            onChange={(e) => setFrequencySec(Number(e.target.value))}
            className="w-full accent-[#25D366]"
          />
        </label>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="w-full h-10 rounded-xl bg-[#25D366] hover:bg-[#1EBE5D] text-[#0B141A] text-xs font-extrabold flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          Save AI Personality &amp; Speech Settings
        </button>
      </div>
    </div>
  );
};
