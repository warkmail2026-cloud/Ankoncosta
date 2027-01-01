import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Play,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  ExperienceCenterConfig,
  ExperienceSoundItem,
  SoundEventCategory,
  VoiceGenderOption,
  VoiceLangCode,
} from '../types';
import {
  BUILTIN_EXPERIENCE_SOUNDS,
  deleteExperienceSound,
  previewExperienceSoundItem,
  readAndValidateAudioFile,
  saveExperienceCenterConfig,
  saveExperienceSound,
} from '../services/experienceCenterService';
import { previewVoiceScript, stopWelcomeVoicePreview } from '../services/welcomeVoiceService';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';

interface ExperienceCenterAdminPanelProps {
  adminUid: string;
  config: ExperienceCenterConfig;
  customSounds: ExperienceSoundItem[];
  onNotify?: (msg: string, isError?: boolean) => void;
  onConfigSaved?: (saved: ExperienceCenterConfig) => void;
}

export const ExperienceCenterAdminPanel: React.FC<ExperienceCenterAdminPanelProps> = ({
  adminUid,
  config,
  customSounds,
  onNotify,
  onConfigSaved,
}) => {
  const [draft, setDraft] = useState<ExperienceCenterConfig>(config);
  const [saving, setSaving] = useState(false);

  const [newSoundName, setNewSoundName] = useState('');
  const [newSoundCat, setNewSoundCat] = useState<SoundEventCategory>('incoming');
  const [newSoundUrl, setNewSoundUrl] = useState('');
  const [uploadingSound, setUploadingSound] = useState(false);
  const [confirmDeleteSound, setConfirmDeleteSound] = useState<ExperienceSoundItem | null>(null);
  const [deletingSound, setDeletingSound] = useState(false);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const handleSaveConfig = async () => {
    setSaving(true);
    try {
      const saved = await saveExperienceCenterConfig(draft, adminUid);
      onConfigSaved?.(saved);
      onNotify?.('Experience Center configuration saved.', false);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Failed to save configuration.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingSound(true);
    try {
      const { dataUrl, sizeBytes } = await readAndValidateAudioFile(file);
      const id = `snd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await saveExperienceSound(
        {
          id,
          name: (newSoundName || file.name.replace(/\.[^.]+$/, '')).slice(0, 60),
          category: newSoundCat,
          sourceType: 'upload',
          audioUrl: dataUrl,
          enabled: true,
          isDefault: false,
          sizeBytes,
          createdAtMs: Date.now(),
          createdByUid: adminUid,
        },
        adminUid
      );
      setNewSoundName('');
      onNotify?.('Sound uploaded to Nexus Sound Studio.', false);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Audio upload failed.', true);
    } finally {
      setUploadingSound(false);
    }
  };

  const handleAddUrlSound = async () => {
    if (!newSoundName.trim() || !newSoundUrl.trim()) return;
    setUploadingSound(true);
    try {
      const id = `snd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await saveExperienceSound(
        {
          id,
          name: newSoundName.trim(),
          category: newSoundCat,
          sourceType: 'url',
          audioUrl: newSoundUrl.trim(),
          enabled: true,
          isDefault: false,
          createdAtMs: Date.now(),
          createdByUid: adminUid,
        },
        adminUid
      );
      setNewSoundName('');
      setNewSoundUrl('');
      onNotify?.('Sound URL added to Studio.', false);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Failed to add sound URL.', true);
    } finally {
      setUploadingSound(false);
    }
  };

  const allSounds = [...customSounds, ...BUILTIN_EXPERIENCE_SOUNDS];

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-[#111B21] border border-emerald-500/25 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-[#25D366]" />
            <div>
              <h3 className="text-base font-bold text-white">NEXUS EXPERIENCE CENTER Controls</h3>
              <p className="text-xs text-[#8696A0]">
                Configure AI Welcome/Goodbye Voices, Voice Assistant, Digital Identity & Sound Studio
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveConfig()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:brightness-105 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>

        {/* Welcome & Goodbye scripts */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-white/10">
          <div className="space-y-2.5 bg-[#0B141A]/60 p-4 rounded-xl border border-white/10">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#25D366]">AI Welcome Voice</span>
              <input
                type="checkbox"
                checked={draft.welcomeVoiceEnabled}
                onChange={(e) => setDraft({ ...draft, welcomeVoiceEnabled: e.target.checked })}
                className="accent-[#25D366]"
              />
            </div>
            <textarea
              rows={2}
              value={draft.welcomeVoiceText}
              onChange={(e) => setDraft({ ...draft, welcomeVoiceText: e.target.value })}
              placeholder="Use {name} to personalize greeting"
              className="w-full px-3 py-2 rounded-xl bg-[#202C33] text-xs text-white border border-white/10"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={draft.welcomeVoiceLang}
                onChange={(e) =>
                  setDraft({ ...draft, welcomeVoiceLang: e.target.value as VoiceLangCode })
                }
                className="px-2.5 py-1.5 rounded-lg bg-[#202C33] text-xs text-white border border-white/10"
              >
                <option value="en-US">English</option>
                <option value="bn-BD">Bengali</option>
              </select>
              <select
                value={draft.welcomeVoiceGender}
                onChange={(e) =>
                  setDraft({ ...draft, welcomeVoiceGender: e.target.value as VoiceGenderOption })
                }
                className="px-2.5 py-1.5 rounded-lg bg-[#202C33] text-xs text-white border border-white/10"
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await previewVoiceScript({
                  mode: draft.welcomeVoiceMode,
                  text: draft.welcomeVoiceText,
                  url: draft.welcomeVoiceUrl,
                  lang: draft.welcomeVoiceLang,
                  gender: draft.welcomeVoiceGender,
                  volume: draft.welcomeVoiceVolume,
                  displayName: 'Alex',
                });
                if (!res.ok) {
                  onNotify?.(res.message || 'Unable to preview welcome voice.', true);
                } else {
                  onNotify?.('Playing welcome voice preview.', false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366]/15 text-[#25D366] text-xs font-semibold hover:bg-[#25D366]/25 transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5" /> Test Welcome
            </button>
          </div>

          <div className="space-y-2.5 bg-[#0B141A]/60 p-4 rounded-xl border border-white/10">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#25D366]">Goodbye Voice</span>
              <input
                type="checkbox"
                checked={draft.goodbyeVoiceEnabled}
                onChange={(e) => setDraft({ ...draft, goodbyeVoiceEnabled: e.target.checked })}
                className="accent-[#25D366]"
              />
            </div>
            <textarea
              rows={2}
              value={draft.goodbyeVoiceText}
              onChange={(e) => setDraft({ ...draft, goodbyeVoiceText: e.target.value })}
              placeholder="Use {name} to personalize goodbye"
              className="w-full px-3 py-2 rounded-xl bg-[#202C33] text-xs text-white border border-white/10"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={draft.goodbyeVoiceLang}
                onChange={(e) =>
                  setDraft({ ...draft, goodbyeVoiceLang: e.target.value as VoiceLangCode })
                }
                className="px-2.5 py-1.5 rounded-lg bg-[#202C33] text-xs text-white border border-white/10"
              >
                <option value="en-US">English</option>
                <option value="bn-BD">Bengali</option>
              </select>
              <select
                value={draft.goodbyeVoiceGender}
                onChange={(e) =>
                  setDraft({ ...draft, goodbyeVoiceGender: e.target.value as VoiceGenderOption })
                }
                className="px-2.5 py-1.5 rounded-lg bg-[#202C33] text-xs text-white border border-white/10"
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  void previewVoiceScript({
                    mode: draft.goodbyeVoiceMode,
                    text: draft.goodbyeVoiceText,
                    url: draft.goodbyeVoiceUrl,
                    lang: draft.goodbyeVoiceLang,
                    gender: draft.goodbyeVoiceGender,
                    volume: draft.goodbyeVoiceVolume,
                    displayName: 'Alex',
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366]/15 text-[#25D366] text-xs font-semibold"
              >
                <Volume2 className="w-3.5 h-3.5" /> Test Goodbye
              </button>
              <button
                type="button"
                onClick={stopWelcomeVoicePreview}
                className="px-3 py-1.5 rounded-lg bg-white/10 text-xs text-white"
              >
                Stop
              </button>
            </div>
          </div>
        </div>

        {/* Module Feature Toggles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
          {[
            { key: 'aiVoiceAssistantEnabled', label: 'AI Voice Assistant' },
            { key: 'soundStudioEnabled', label: 'Sound Studio' },
            { key: 'digitalIdentityEnabled', label: 'Digital Identity Card' },
            { key: 'chatCustomizationEnabled', label: 'Chat Customization' },
          ].map((item) => {
            const k = item.key as keyof ExperienceCenterConfig;
            return (
              <label
                key={item.key}
                className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#202C33]/70 border border-white/10 text-xs cursor-pointer"
              >
                <span className="font-medium text-[#E9EDEF]">{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(draft[k])}
                  onChange={(e) => setDraft({ ...draft, [k]: e.target.checked })}
                  className="accent-[#25D366]"
                />
              </label>
            );
          })}
        </div>
      </div>

      {/* Sound Studio Uploader & Manager */}
      <div className="rounded-2xl bg-[#111B21] border border-white/10 p-5 space-y-4">
        <h4 className="text-sm font-bold text-white">Sound Studio Manager</h4>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          <input
            type="text"
            value={newSoundName}
            onChange={(e) => setNewSoundName(e.target.value)}
            placeholder="Sound Title"
            className="px-3 py-2 rounded-xl bg-[#202C33] border border-white/10 text-xs text-white"
          />
          <select
            value={newSoundCat}
            onChange={(e) => setNewSoundCat(e.target.value as SoundEventCategory)}
            className="px-3 py-2 rounded-xl bg-[#202C33] border border-white/10 text-xs text-white"
          >
            <option value="incoming">Incoming Message</option>
            <option value="outgoing">Outgoing Message</option>
            <option value="group">Group Alert</option>
            <option value="call">Call Ringtone</option>
            <option value="announcement">Announcement</option>
          </select>
          <input
            type="text"
            value={newSoundUrl}
            onChange={(e) => setNewSoundUrl(e.target.value)}
            placeholder="https://... audio URL (optional)"
            className="px-3 py-2 rounded-xl bg-[#202C33] border border-white/10 text-xs text-white"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={uploadingSound || !newSoundUrl.trim() || !newSoundName.trim()}
              onClick={() => void handleAddUrlSound()}
              className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" /> URL
            </button>
            <label className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-[#25D366] text-xs font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> File
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => void handleUploadAudioFile(e)}
              />
            </label>
          </div>
        </div>

        <div className="space-y-2 max-h-72 overflow-y-auto">
          {allSounds.map((sound) => {
            const isDefault = draft.defaultSoundIds[sound.category] === sound.id;
            const isCustom = sound.sourceType !== 'preset';
            return (
              <div
                key={sound.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#202C33]/70 border border-white/5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">
                    {sound.name}{' '}
                    <span className="text-[10px] text-[#8696A0]">({sound.category})</span>
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void previewExperienceSoundItem(sound)}
                    className="p-1.5 rounded-lg bg-white/10 text-white hover:bg-white/20"
                    title="Preview"
                  >
                    <Play className="w-3 h-3 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        defaultSoundIds: {
                          ...draft.defaultSoundIds,
                          [sound.category]: sound.id,
                        },
                      })
                    }
                    className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold ${
                      isDefault
                        ? 'bg-[#25D366] text-[#0B141A]'
                        : 'bg-white/10 text-[#AEBAC1]'
                    }`}
                  >
                    {isDefault ? (
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Default
                      </span>
                    ) : (
                      'Set Default'
                    )}
                  </button>
                  {isCustom && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSound(sound)}
                      className="p-1.5 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25"
                      title="Delete Sound"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <AdminConfirmDialog
        open={Boolean(confirmDeleteSound)}
        title={`Delete sound "${confirmDeleteSound?.name || ''}"?`}
        description="This permanently removes the custom sound from the Experience Center library."
        confirmLabel="Delete Sound"
        tone="danger"
        busy={deletingSound}
        onConfirm={async () => {
          if (!confirmDeleteSound || deletingSound) return;
          setDeletingSound(true);
          try {
            await deleteExperienceSound(confirmDeleteSound.id);
            onNotify?.(`Removed "${confirmDeleteSound.name}".`, false);
            setConfirmDeleteSound(null);
          } catch (err) {
            onNotify?.(err instanceof Error ? err.message : 'Unable to delete sound.', true);
            setConfirmDeleteSound(null);
          } finally {
            setDeletingSound(false);
          }
        }}
        onCancel={() => setConfirmDeleteSound(null)}
      />
    </div>
  );
};
