import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Cake,
  Calendar,
  ExternalLink,
  Heart,
  Landmark,
  Music2,
  Pin,
  Plus,
  Send,
  Sparkles,
  StickyNote,
  ThumbsUp,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  Avatar3DProfile,
  MoodCalendarEntry,
  MoodType,
  PlaylistTrackItem,
  PollData,
  ProfileKudosRecord,
  SharedNoteRecord,
  TogetherCalendarEvent,
  UserAchievementProgress,
} from '../../types';
import { ensureFriendshipDoc, getPairId } from '../../services/friendshipHubService';
import {
  MOOD_OPTIONS,
  saveMoodCalendarEntry,
  subscribeMoodCalendar,
} from '../../services/personalSpacesService';
import {
  addPlaylistTrack,
  awardAchievementAndPoints,
  deletePlaylistTrack,
  deleteSharedNote,
  deleteTogetherCalendarEvent,
  playExpansionSfx,
  saveSharedNote,
  saveTogetherCalendarEvent,
  sendProfileCheer,
  subscribeProfileKudos,
  subscribeSharedNotes,
  subscribeSharedPlaylist,
  subscribeTogetherCalendar,
  subscribeUserAchievements,
  subscribeUserAvatar3D,
  toggleUpvotePlaylistTrack,
} from '../../services/expansionService';
import { Avatar3DPreview } from './Avatar3DStudio';

const useFriendPairId = (uid: string, userName: string, peerUid?: string, peerName?: string) => {
  const pairId = useMemo(
    () => (uid && peerUid && uid !== peerUid ? getPairId(uid, peerUid) : ''),
    [uid, peerUid]
  );

  const ensurePairReady = async (): Promise<string> => {
    if (!pairId || !peerUid) throw new Error('Select a friend above to sync this shared space.');
    await ensureFriendshipDoc({
      myUid: uid,
      myName: userName,
      peerUid,
      peerName: peerName || 'Friend',
    });
    return pairId;
  };

  return { pairId, ensurePairReady };
};

// ===== 4. TOGETHER CALENDAR =====
export const TogetherCalendarSection: React.FC<{
  uid: string;
  userName: string;
  peerUid?: string;
  peerName?: string;
}> = ({ uid, userName, peerUid, peerName }) => {
  const { pairId, ensurePairReady } = useFriendPairId(uid, userName, peerUid, peerName);
  const [events, setEvents] = useState<TogetherCalendarEvent[]>([]);
  const [title, setTitle] = useState('');
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState<TogetherCalendarEvent['category']>('meetup');
  const [notes, setNotes] = useState('');
  const [emoji, setEmoji] = useState('🎉');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!pairId) {
      setEvents([]);
      return;
    }
    return subscribeTogetherCalendar(pairId, setEvents);
  }, [pairId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      const pid = await ensurePairReady();
      await saveTogetherCalendarEvent(pid, {
        creatorUid: uid,
        creatorName: userName,
        title: title.trim(),
        dateStr,
        category,
        notes: notes.trim(),
        emoji,
        reminderEnabled: true,
      });
      await awardAchievementAndPoints({
        uid,
        displayName: userName,
        achievementId: 'ach_shared_planner',
        pointsDelta: 40,
      }).catch(() => {});
      playExpansionSfx('celebration');
      setTitle('');
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save calendar event.');
    } finally {
      setSaving(false);
    }
  };

  if (!peerUid) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 dark:border-[#2A3942] p-6 text-center text-xs text-slate-500 dark:text-[#8696A0]">
        Select a friend in the header selector above to open your synced Together Calendar.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSave}
        className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-2.5"
      >
        <p className="text-xs font-bold text-slate-800 dark:text-[#E9EDEF] flex items-center gap-1.5">
          <Calendar className="w-4 h-4 text-[#25D366]" />
          <span>Add Event with {peerName || 'Friend'}</span>
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            required
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Event title (e.g. Bestie Birthday)"
            className="px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
          />
          <input
            type="date"
            required
            value={dateStr}
            onChange={(e) => setDateStr(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as TogetherCalendarEvent['category'])}
            className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-800 dark:text-[#E9EDEF]"
          >
            <option value="birthday">Birthday</option>
            <option value="anniversary">Anniversary</option>
            <option value="meetup">Meetup</option>
            <option value="reminder">Reminder</option>
          </select>
          {['🎉', '🎂', '☕', '✈️', '💖'].map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => setEmoji(em)}
              className={`px-2 py-1 rounded-lg text-sm border ${
                emoji === em
                  ? 'border-[#25D366] bg-[#25D366]/15'
                  : 'border-slate-200 dark:border-[#2A3942]'
              }`}
            >
              {em}
            </button>
          ))}
        </div>
        <input
          type="text"
          maxLength={250}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notes or location..."
          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
        />
        {error && <p className="text-xs text-rose-500">{error}</p>}
        <button
          type="submit"
          disabled={saving || !title.trim()}
          className="w-full py-2 rounded-xl bg-[#25D366] hover:bg-[#1FB857] text-[#111B21] text-xs font-bold min-h-[40px]"
        >
          {saving ? 'Syncing...' : 'Save Shared Event'}
        </button>
      </form>

      <div className="space-y-2">
        {events.map((ev) => (
          <div
            key={ev.id}
            className="rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-2xl">{ev.emoji}</span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] truncate">{ev.title}</p>
                <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                  {ev.dateStr} · {ev.category} · by {ev.creatorName}
                </p>
                {ev.notes && <p className="text-[11px] text-slate-600 dark:text-[#D1D7DB] mt-0.5">{ev.notes}</p>}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void deleteTogetherCalendarEvent(pairId, ev.id)}
              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
              aria-label="Delete calendar event"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

// ===== 11. SHARED NOTES =====
const NOTE_BG: Record<SharedNoteRecord['colorTheme'], string> = {
  emerald: 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-700/50',
  amber: 'bg-amber-50 dark:bg-amber-950/35 border-amber-300 dark:border-amber-700/50',
  sky: 'bg-sky-50 dark:bg-sky-950/35 border-sky-300 dark:border-sky-700/50',
  rose: 'bg-rose-50 dark:bg-rose-950/35 border-rose-300 dark:border-rose-700/50',
};

export const SharedNotesSection: React.FC<{
  uid: string;
  userName: string;
  peerUid?: string;
  peerName?: string;
}> = ({ uid, userName, peerUid, peerName }) => {
  const { pairId, ensurePairReady } = useFriendPairId(uid, userName, peerUid, peerName);
  const [notes, setNotes] = useState<SharedNoteRecord[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [colorTheme, setColorTheme] = useState<SharedNoteRecord['colorTheme']>('emerald');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!pairId) {
      setNotes([]);
      return;
    }
    return subscribeSharedNotes(pairId, setNotes);
  }, [pairId]);

  if (!peerUid) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 dark:border-[#2A3942] p-6 text-center text-xs text-slate-500 dark:text-[#8696A0]">
        Select a friend above to co-edit Shared Notes.
      </div>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      const pid = await ensurePairReady();
      await saveSharedNote(pid, {
        authorUid: uid,
        authorName: userName,
        title: title.trim(),
        content: content.trim(),
        colorTheme,
        pinned: false,
      });
      await awardAchievementAndPoints({
        uid,
        displayName: userName,
        achievementId: 'ach_note_taker',
        pointsDelta: 40,
        challengeId: 'chal_creative',
      }).catch(() => {});
      setTitle('');
      setContent('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save shared note.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSave}
        className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-2.5"
      >
        <p className="text-xs font-bold text-slate-800 dark:text-[#E9EDEF] flex items-center gap-1.5">
          <StickyNote className="w-4 h-4 text-[#25D366]" />
          <span>New Shared Note with {peerName || 'Friend'}</span>
        </p>
        <input
          type="text"
          required
          maxLength={80}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Note title (e.g. Weekend Trip Checklist)"
          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
        />
        <textarea
          rows={3}
          required
          maxLength={2500}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Write ideas, lists, or reminders together..."
          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
        />
        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-1.5">
            {(['emerald', 'amber', 'sky', 'rose'] as const).map((theme) => (
              <button
                key={theme}
                type="button"
                onClick={() => setColorTheme(theme)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize border ${
                  colorTheme === theme
                    ? 'border-[#25D366] bg-[#25D366]/15 text-slate-900 dark:text-white'
                    : 'border-slate-200 dark:border-[#2A3942] text-slate-500'
                }`}
              >
                {theme}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-[#25D366] text-[#111B21] text-xs font-bold"
          >
            {saving ? 'Saving...' : 'Post Note'}
          </button>
        </div>
        {error && <p className="text-xs text-rose-500">{error}</p>}
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {notes.map((n) => (
          <div key={n.id} className={`rounded-2xl border p-3.5 space-y-1.5 ${NOTE_BG[n.colorTheme]}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] truncate">{n.title}</p>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    void saveSharedNote(pairId, {
                      id: n.id,
                      authorUid: n.authorUid,
                      authorName: n.authorName,
                      title: n.title,
                      content: n.content,
                      colorTheme: n.colorTheme,
                      pinned: !n.pinned,
                    })
                  }
                  className={`p-1 rounded ${n.pinned ? 'text-[#25D366]' : 'text-slate-400'}`}
                  aria-label="Pin note"
                >
                  <Pin className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void deleteSharedNote(pairId, n.id)}
                  className="p-1 rounded text-rose-500"
                  aria-label="Delete note"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <p className="text-xs text-slate-700 dark:text-[#D1D7DB] whitespace-pre-wrap">{n.content}</p>
            <p className="text-[10px] text-slate-500 dark:text-[#8696A0]">by {n.authorName}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

// ===== 14. SHARED PLAYLIST =====
export const SharedPlaylistSection: React.FC<{
  uid: string;
  userName: string;
  peerUid?: string;
  peerName?: string;
}> = ({ uid, userName, peerUid, peerName }) => {
  const { pairId, ensurePairReady } = useFriendPairId(uid, userName, peerUid, peerName);
  const [tracks, setTracks] = useState<PlaylistTrackItem[]>([]);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [trackUrl, setTrackUrl] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!pairId) {
      setTracks([]);
      return;
    }
    return subscribeSharedPlaylist(pairId, setTracks);
  }, [pairId]);

  if (!peerUid) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 dark:border-[#2A3942] p-6 text-center text-xs text-slate-500 dark:text-[#8696A0]">
        Select a friend above to manage your Shared Playlist.
      </div>
    );
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || adding) return;
    setAdding(true);
    setError('');
    try {
      const pid = await ensurePairReady();
      await addPlaylistTrack(pid, {
        addedByUid: uid,
        addedByName: userName,
        title: title.trim(),
        artist: artist.trim() || 'Unknown Artist',
        trackUrl: trackUrl.trim(),
      });
      setTitle('');
      setArtist('');
      setTrackUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add track to playlist.');
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleAdd}
        className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3.5 space-y-2.5"
      >
        <p className="text-xs font-bold text-slate-800 dark:text-[#E9EDEF] flex items-center gap-1.5">
          <Music2 className="w-4 h-4 text-[#25D366]" />
          <span>Add Track to Playlist with {peerName}</span>
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            required
            maxLength={100}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Song title"
            className="px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
          />
          <input
            type="text"
            maxLength={80}
            value={artist}
            onChange={(e) => setArtist(e.target.value)}
            placeholder="Artist name"
            className="px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
          />
        </div>
        <div className="flex gap-2">
          <input
            type="url"
            maxLength={350}
            value={trackUrl}
            onChange={(e) => setTrackUrl(e.target.value)}
            placeholder="Spotify / YouTube / Audio link (optional)"
            className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
          />
          <button
            type="submit"
            disabled={adding}
            className="px-4 py-2 rounded-xl bg-[#25D366] text-[#111B21] text-xs font-bold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>
        {error && <p className="text-xs text-rose-500">{error}</p>}
      </form>

      <div className="space-y-2">
        {tracks.map((trk) => {
          const voted = trk.upvoterUids.includes(uid);
          return (
            <div
              key={trk.id}
              className="rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-3 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] truncate">{trk.title}</p>
                <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                  {trk.artist} · added by {trk.addedByName}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {trk.trackUrl && /^https?:\/\//i.test(trk.trackUrl) && (
                  <a
                    href={trk.trackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF]"
                    aria-label="Open track link"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void toggleUpvotePlaylistTrack(pairId, trk, uid)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 ${
                    voted
                      ? 'bg-[#25D366] text-[#111B21]'
                      : 'bg-slate-100 dark:bg-[#202C33] text-slate-700 dark:text-[#E9EDEF]'
                  }`}
                >
                  <ThumbsUp className="w-3 h-3" />
                  <span>{trk.upvoterUids.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void deletePlaylistTrack(pairId, trk.id)}
                  className="p-1.5 rounded-lg text-rose-500"
                  aria-label="Remove track"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ===== 13. DIGITAL MUSEUM =====
export const DigitalMuseumSection: React.FC<{ uid: string; userName: string }> = ({
  uid,
  userName,
}) => {
  const [ach, setAch] = useState<UserAchievementProgress>({ uid, unlockedIds: [], updatedAtMs: 0 });
  const [avatar, setAvatar] = useState<Avatar3DProfile | null>(null);

  useEffect(() => {
    const u1 = subscribeUserAchievements(uid, setAch);
    const u2 = subscribeUserAvatar3D(uid, setAvatar);
    return () => {
      u1();
      u2();
    };
  }, [uid]);

  return (
    <div className="space-y-4">
      <div className="rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-5 border border-indigo-400/30 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-amber-300 font-bold flex items-center gap-1.5">
              <Landmark className="w-3.5 h-3.5" />
              <span>Digital Friendship Museum</span>
            </p>
            <h3 className="text-lg font-bold">{userName}&apos;s Curated Wing</h3>
          </div>
          <Avatar3DPreview avatar={avatar} size="sm" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-xs font-bold text-amber-300">Exhibit I · Identity</p>
            <p className="text-[11px] text-slate-200 mt-1">
              {avatar ? `${avatar.hairStyle} style · ${avatar.outfitStyle}` : 'Default Starter Sculpture'}
            </p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-xs font-bold text-emerald-300">Exhibit II · Trophies</p>
            <p className="text-[11px] text-slate-200 mt-1">
              {ach.unlockedIds.length} Milestone Badges Displayed
            </p>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <p className="text-xs font-bold text-sky-300">Exhibit III · Archives</p>
            <p className="text-[11px] text-slate-200 mt-1">
              Memory Pins, Frames &amp; Shared Notes preserved live
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

// ===== 12. POLL CREATOR =====
export const PollCreatorSection: React.FC<{
  activeChatId?: string | null;
  onSendPollToChat?: (chatId: string, poll: PollData) => Promise<void>;
}> = ({ activeChatId, onSendPollToChat }) => {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOpts = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || cleanOpts.length < 2) return;
    setSending(true);
    setNotice('');
    try {
      const pollData: PollData = {
        question: question.trim(),
        allowMultiple: false,
        options: cleanOpts.map((text, idx) => ({
          id: `opt_${Date.now()}_${idx}`,
          text,
          votes: [],
        })),
      };
      if (activeChatId && onSendPollToChat) {
        await onSendPollToChat(activeChatId, pollData);
        setNotice('Live Poll sent to active chat!');
      } else {
        setNotice('Open any chat first to publish this Poll directly into the thread.');
      }
      setQuestion('');
      setOptions(['', '']);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to publish poll.');
    } finally {
      setSending(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3"
    >
      <p className="text-xs font-bold text-slate-800 dark:text-[#E9EDEF] flex items-center gap-1.5">
        <BarChart3 className="w-4 h-4 text-[#25D366]" />
        <span>Create Interactive Chat Poll</span>
      </p>
      <input
        type="text"
        required
        maxLength={140}
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder="Ask a question..."
        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
      />
      <div className="space-y-2">
        {options.map((opt, idx) => (
          <input
            key={idx}
            type="text"
            required={idx < 2}
            maxLength={60}
            value={opt}
            onChange={(e) =>
              setOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
            }
            placeholder={`Option ${idx + 1}`}
            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
          />
        ))}
        {options.length < 5 && (
          <button
            type="button"
            onClick={() => setOptions((prev) => [...prev, ''])}
            className="text-xs font-semibold text-[#008069] dark:text-[#25D366]"
          >
            + Add another option
          </button>
        )}
      </div>
      {notice && <p className="text-xs font-semibold text-[#008069] dark:text-[#25D366]">{notice}</p>}
      <button
        type="submit"
        disabled={sending}
        className="w-full py-2.5 rounded-xl bg-[#25D366] text-[#111B21] text-xs font-bold flex items-center justify-center gap-1.5"
      >
        <Send className="w-3.5 h-3.5" />
        <span>{activeChatId ? 'Send Poll to Active Chat' : 'Prepare Poll'}</span>
      </button>
    </form>
  );
};

// ===== 6. EMOTION REACTIONS, 20. BIRTHDAY SURPRISE, 22. MOOD TRACKER, 23. INTERACTIVE PROFILE, 24. CUSTOM SFX =====
export const ExpressiveExtrasSection: React.FC<{
  feature: 'emotionReactions' | 'birthdaySurprise' | 'moodTracker' | 'interactiveProfile' | 'customSoundEffects';
  uid: string;
  userName: string;
  peerUid?: string;
  peerName?: string;
}> = ({ feature, uid, userName, peerUid, peerName }) => {
  const [selectedEmotion, setSelectedEmotion] = useState('🥳 Hyped');
  const [confettiActive, setConfettiActive] = useState(false);
  const [birthdayNote, setBirthdayNote] = useState('Wishing you an unforgettable year ahead!');
  const [moodList, setMoodList] = useState<MoodCalendarEntry[]>([]);
  const [moodNote, setMoodNote] = useState('');
  const [kudos, setKudos] = useState<ProfileKudosRecord>({
    uid,
    cheersCount: 0,
    recentCheeredBy: [],
    updatedAtMs: 0,
  });
  const [avatar, setAvatar] = useState<Avatar3DProfile | null>(null);

  useEffect(() => {
    const u1 = subscribeMoodCalendar(uid, setMoodList);
    const u2 = subscribeProfileKudos(peerUid || uid, setKudos);
    const u3 = subscribeUserAvatar3D(peerUid || uid, setAvatar);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [uid, peerUid]);

  if (feature === 'emotionReactions') {
    const emotions = ['🥳 Hyped', '🥹 Touched', '🔥 Fired Up', '🫶 Grateful', '😎 Chill Vibes', '🤣 Dying Laughing'];
    return (
      <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
        <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF]">Expressive Emotion Reactions</p>
        <div className="flex flex-wrap gap-2">
          {emotions.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => {
                setSelectedEmotion(em);
                playExpansionSfx('cheer');
              }}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-transform active:scale-95 ${
                selectedEmotion === em
                  ? 'bg-[#25D366] text-[#111B21]'
                  : 'bg-white dark:bg-[#111B21] text-slate-800 dark:text-[#E9EDEF] border border-slate-200 dark:border-[#2A3942]'
              }`}
            >
              {em}
            </button>
          ))}
        </div>
        <div className="rounded-xl bg-white dark:bg-[#111B21] p-3 text-xs text-slate-700 dark:text-[#D1D7DB]">
          Current Emotion Pulse: <span className="font-bold text-[#008069] dark:text-[#25D366]">{selectedEmotion}</span>
        </div>
      </div>
    );
  }

  if (feature === 'birthdaySurprise') {
    return (
      <div className="rounded-2xl bg-gradient-to-br from-rose-500/15 via-amber-500/15 to-violet-500/15 border border-rose-400/35 p-5 space-y-3 text-center relative overflow-hidden">
        <Cake className={`w-10 h-10 mx-auto text-rose-500 ${confettiActive ? 'animate-bounce' : ''}`} />
        <h4 className="text-base font-extrabold text-slate-900 dark:text-[#E9EDEF]">
          Birthday Surprise Card {peerName ? `for ${peerName}` : ''}
        </h4>
        <textarea
          rows={2}
          value={birthdayNote}
          onChange={(e) => setBirthdayNote(e.target.value)}
          className="w-full px-3 py-2 rounded-xl bg-white/90 dark:bg-[#111B21]/90 border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF] text-center"
        />
        <button
          type="button"
          onClick={() => {
            setConfettiActive(true);
            playExpansionSfx('celebration');
            window.setTimeout(() => setConfettiActive(false), 2600);
          }}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 text-white text-xs font-bold inline-flex items-center gap-2 shadow-lg"
        >
          <Sparkles className="w-4 h-4" />
          <span>{confettiActive ? '🎉 Happy Birthday! Confetti Triggered!' : 'Launch Birthday Celebration'}</span>
        </button>
      </div>
    );
  }

  if (feature === 'moodTracker') {
    const todayKey = new Date().toISOString().slice(0, 10);
    return (
      <div className="space-y-3">
        <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
          <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF]">Log Today&apos;s Mood ({todayKey})</p>
          <div className="flex flex-wrap gap-2">
            {MOOD_OPTIONS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  void saveMoodCalendarEntry({
                    uid,
                    dateKey: todayKey,
                    mood: m.id as MoodType,
                    note: moodNote,
                    sharedWithFriends: true,
                  });
                  playExpansionSfx('cheer');
                }}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] hover:border-[#25D366] text-xs font-semibold text-slate-800 dark:text-[#E9EDEF]"
              >
                {m.emoji} {m.label}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={moodNote}
            onChange={(e) => setMoodNote(e.target.value)}
            placeholder="Optional note about how you feel..."
            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] text-xs text-slate-900 dark:text-[#E9EDEF]"
          />
        </div>
        <div className="space-y-1.5">
          {moodList.slice(0, 5).map((entry) => (
            <div
              key={entry.dateKey}
              className="rounded-xl bg-white dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] px-3 py-2 flex items-center justify-between text-xs"
            >
              <span className="font-semibold text-slate-800 dark:text-[#E9EDEF]">
                {entry.emoji} {entry.mood} · {entry.dateKey}
              </span>
              <span className="text-slate-500 dark:text-[#8696A0] truncate max-w-[160px]">{entry.note}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (feature === 'interactiveProfile') {
    const targetUid = peerUid || uid;
    const targetName = peerName || userName;
    return (
      <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-5 flex flex-col items-center text-center space-y-3">
        <Avatar3DPreview avatar={avatar} size="xl" />
        <div>
          <h4 className="text-base font-bold text-slate-900 dark:text-[#E9EDEF]">{targetName}</h4>
          <p className="text-xs text-slate-500 dark:text-[#8696A0]">
            Interactive 3D Profile Showcase · {kudos.cheersCount} Cheers Received
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void sendProfileCheer(targetUid, uid);
            playExpansionSfx('cheer');
          }}
          className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1FB857] text-[#111B21] text-xs font-bold flex items-center gap-2"
        >
          <Heart className="w-4 h-4 fill-current" />
          <span>Send Live Profile Cheer ({kudos.cheersCount})</span>
        </button>
      </div>
    );
  }

  // customSoundEffects
  const soundButtons: Array<{ id: Parameters<typeof playExpansionSfx>[0]; label: string; emoji: string }> = [
    { id: 'celebration', label: 'Party Chime', emoji: '🎉' },
    { id: 'hologram', label: 'Hologram Shimmer', emoji: '✨' },
    { id: 'win', label: 'Victory Fanfare', emoji: '🏆' },
    { id: 'sticker', label: 'Sticker Pop', emoji: '🎨' },
    { id: 'level_up', label: 'XP Level Up', emoji: '⚡' },
    { id: 'cheer', label: 'Profile Cheer', emoji: '💚' },
  ];

  return (
    <div className="rounded-2xl bg-slate-50 dark:bg-[#182229] border border-slate-200 dark:border-[#2A3942] p-4 space-y-3">
      <p className="text-xs font-bold text-slate-900 dark:text-[#E9EDEF] flex items-center gap-1.5">
        <Volume2 className="w-4 h-4 text-[#25D366]" />
        <span>Interactive Custom Sound Effects Studio</span>
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {soundButtons.map((sb) => (
          <button
            key={sb.id}
            type="button"
            onClick={() => playExpansionSfx(sb.id)}
            className="p-3 rounded-xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#2A3942] hover:border-[#25D366] text-xs font-bold text-slate-800 dark:text-[#E9EDEF] flex items-center gap-2"
          >
            <span className="text-lg">{sb.emoji}</span>
            <span>{sb.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
