import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Crown,
  Disc3,
  Edit3,
  Eye,
  EyeOff,
  Flag,
  Headphones,
  ListMusic,
  Loader2,
  Mic2,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useAudiusPlayer } from '../contexts/AudiusPlayerContext';
import { apiFetch } from '../services/apiClient';
import {
  DEFAULT_NEXUS_MUSIC_CONFIG,
  type MusicPlayLogEntry,
  type MusicProviderStatus,
  type NexusAlbum,
  type NexusArtist,
  type NexusCopyrightReport,
  type NexusMusicConfig,
  type NexusMusicGenre,
  type NexusPlaylist,
  type NexusTrack,
  type MusicTrackStatus,
  createNexusTrackRecord,
  deleteNexusGenre,
  deleteNexusPlaylist,
  deleteNexusTrackRecord,
  fetchMusicAdminPlayLogs,
  formatCompactCount,
  formatMusicDuration,
  resolveCopyrightReportAdmin,
  safeMusicUrl,
  saveNexusAlbum,
  saveNexusArtistProfile,
  saveNexusGenre,
  saveNexusMusicConfig,
  subscribeAllNexusTracksAdmin,
  subscribeCopyrightReportsAdmin,
  subscribeNexusAlbums,
  subscribeNexusArtists,
  subscribeNexusGenres,
  subscribeNexusMusicConfig,
  subscribePublicPlaylists,
  updateNexusTrackRecord,
  uploadMusicMediaFile,
} from '../services/nexusMusicService';

type AdminMusicTab = 'analytics' | 'upload' | 'catalogue' | 'approvals' | 'reports' | 'settings';
type CatalogueSubTab = 'songs' | 'genres' | 'artists' | 'albums' | 'playlists';

interface NexusMusicAdminPanelProps {
  adminUid: string;
  onNotify?: (msg: string, isError?: boolean) => void;
}

const LANGUAGES = ['English', 'Bengali', 'Hindi', 'Korean', 'International', 'Arabic', 'Spanish', 'Japanese', 'Other'];
const DEFAULT_GENRE_OPTIONS = [
  'Pop',
  'Electronic',
  'Hip-Hop',
  'Lo-Fi',
  'Rock',
  'Indie',
  'Classical',
  'Folk',
  'R&B',
  'K-Pop',
  'Bollywood',
  'Bengali Modern',
  'Ambient',
  'Acoustic',
];

export const NexusMusicAdminPanel: React.FC<NexusMusicAdminPanelProps> = ({
  adminUid,
  onNotify,
}) => {
  const { nexusTrack, isPlaying, playNexusTrack, togglePlayPause } = useAudiusPlayer();

  const [tab, setTab] = useState<AdminMusicTab>('analytics');
  const [catTab, setCatTab] = useState<CatalogueSubTab>('songs');

  const [config, setConfig] = useState<NexusMusicConfig>(DEFAULT_NEXUS_MUSIC_CONFIG);
  const [configDirty, setConfigDirty] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  const [tracks, setTracks] = useState<NexusTrack[]>([]);
  const [artists, setArtists] = useState<NexusArtist[]>([]);
  const [albums, setAlbums] = useState<NexusAlbum[]>([]);
  const [genres, setGenres] = useState<NexusMusicGenre[]>([]);
  const [playlists, setPlaylists] = useState<NexusPlaylist[]>([]);
  const [reports, setReports] = useState<NexusCopyrightReport[]>([]);
  const [playLogs, setPlayLogs] = useState<MusicPlayLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const [providers, setProviders] = useState<MusicProviderStatus[]>([]);
  const [providerCheckedAt, setProviderCheckedAt] = useState<number | null>(null);
  const [providerError, setProviderError] = useState<string | null>(null);
  const [checkingProviders, setCheckingProviders] = useState(false);

  // Search / filter in catalogue
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | MusicTrackStatus>('all');
  const [editingTrack, setEditingTrack] = useState<NexusTrack | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Rejection modal state
  const [rejectTarget, setRejectTarget] = useState<NexusTrack | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Report resolution note
  const [reportNoteMap, setReportNoteMap] = useState<Record<string, string>>({});

  // Genre creation form
  const [newGenreName, setNewGenreName] = useState('');
  const [newGenreDesc, setNewGenreDesc] = useState('');

  // Admin upload form state
  const [upTitle, setUpTitle] = useState('');
  const [upArtist, setUpArtist] = useState('');
  const [upAlbum, setUpAlbum] = useState('');
  const [upGenre, setUpGenre] = useState('Pop');
  const [upLanguage, setUpLanguage] = useState('English');
  const [upCountry, setUpCountry] = useState('Global');
  const [upReleaseDate, setUpReleaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [upDescription, setUpDescription] = useState('');
  const [upCopyrightOwner, setUpCopyrightOwner] = useState('');
  const [upLicenseInfo, setUpLicenseInfo] = useState('Licensed / Owned by NEXUS MUSIC PRO');
  const [upStatus, setUpStatus] = useState<MusicTrackStatus>('published');
  const [upFeatured, setUpFeatured] = useState(false);
  const [upPremiumOnly, setUpPremiumOnly] = useState(false);
  const [upOwnershipChecked, setUpOwnershipChecked] = useState(false);
  const [upDurationSec, setUpDurationSec] = useState(0);
  const [upCoverFile, setUpCoverFile] = useState<File | null>(null);
  const [upCoverUrl, setUpCoverUrl] = useState('');
  const [upAudioFile, setUpAudioFile] = useState<File | null>(null);
  const [upAudioUrl, setUpAudioUrl] = useState('');
  const [upProgress, setUpProgress] = useState(0);
  const [upBusy, setUpBusy] = useState(false);

  const notify = useCallback(
    (msg: string, isError = false) => {
      if (onNotify) onNotify(msg, isError);
    },
    [onNotify]
  );

  useEffect(() => {
    const unsubs = [
      subscribeNexusMusicConfig((cfg) => {
        setConfig((prev) => (configDirty ? prev : cfg));
      }),
      subscribeAllNexusTracksAdmin(setTracks),
      subscribeNexusArtists(setArtists),
      subscribeNexusAlbums(setAlbums),
      subscribeNexusGenres(setGenres),
      subscribePublicPlaylists(setPlaylists),
      subscribeCopyrightReportsAdmin(setReports),
    ];
    return () => unsubs.forEach((u) => u());
  }, [configDirty]);

  const loadPlayLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const logs = await fetchMusicAdminPlayLogs();
      setPlayLogs(logs);
    } catch {
      notify('Could not load recent music play logs.', true);
    } finally {
      setLoadingLogs(false);
    }
  }, [notify]);

  const checkProviderHealth = useCallback(async () => {
    setCheckingProviders(true);
    setProviderError(null);
    try {
      const res = await apiFetch('/api/music/admin/provider-health');
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setProviderError(data?.error || `HTTP ${res.status}`);
        return;
      }
      setProviders(Array.isArray(data.providers) ? data.providers : []);
      setProviderCheckedAt(typeof data.checkedAtMs === 'number' ? data.checkedAtMs : Date.now());
    } catch (err) {
      setProviderError(err instanceof Error ? err.message : 'Failed to check provider health');
    } finally {
      setCheckingProviders(false);
    }
  }, []);

  useEffect(() => {
    void loadPlayLogs();
    void checkProviderHealth();
  }, [loadPlayLogs, checkProviderHealth]);

  const pendingApprovals = useMemo(
    () => tracks.filter((t) => t.status === 'pending_approval'),
    [tracks]
  );
  const openReports = useMemo(
    () => reports.filter((r) => r.status === 'open'),
    [reports]
  );

  // Analytics metrics computed strictly from real Firestore docs + play logs
  const analytics = useMemo(() => {
    const publishedCount = tracks.filter((t) => t.status === 'published').length;
    const totalPlaysFromTracks = tracks.reduce((sum, t) => sum + (Number(t.playCount) || 0), 0);
    const activeUsersSet = new Set(playLogs.map((l) => l.uid).filter(Boolean));
    const now = Date.now();
    const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
    const monthlyPlays = playLogs.filter((l) => l.playedAtMs >= thirtyDaysAgo).length;

    // Daily listening buckets for last 7 days
    const dailyBuckets: Array<{ label: string; key: string; count: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { weekday: 'short' });
      dailyBuckets.push({ label, key, count: 0 });
    }
    const bucketMap = new Map(dailyBuckets.map((b) => [b.key, b]));
    for (const log of playLogs) {
      const k = new Date(log.playedAtMs).toISOString().slice(0, 10);
      const b = bucketMap.get(k);
      if (b) b.count += 1;
    }
    const maxDaily = Math.max(1, ...dailyBuckets.map((b) => b.count));

    // Most played songs (merge track play counts + play logs)
    const logCountsByTrack = new Map<string, { title: string; artist: string; count: number }>();
    for (const log of playLogs) {
      const prev = logCountsByTrack.get(log.trackId);
      if (prev) {
        prev.count += 1;
      } else {
        logCountsByTrack.set(log.trackId, {
          title: log.title || 'Untitled',
          artist: log.artist || 'Unknown Artist',
          count: 1,
        });
      }
    }
    for (const t of tracks) {
      const existing = logCountsByTrack.get(t.id);
      const count = Math.max(existing?.count || 0, Number(t.playCount) || 0);
      logCountsByTrack.set(t.id, { title: t.title, artist: t.artist, count });
    }
    const topSongs = Array.from(logCountsByTrack.entries())
      .map(([id, data]) => ({ id, ...data }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    // Popular artists by total plays
    const artistPlays = new Map<string, number>();
    for (const t of tracks) {
      const name = t.artist || 'Unknown Artist';
      artistPlays.set(name, (artistPlays.get(name) || 0) + (Number(t.playCount) || 0));
    }
    for (const log of playLogs) {
      const name = log.artist || 'Unknown Artist';
      if (!artistPlays.has(name)) {
        artistPlays.set(name, 1);
      }
    }
    const topArtists = Array.from(artistPlays.entries())
      .map(([name, plays]) => ({ name, plays }))
      .sort((a, b) => b.plays - a.plays)
      .slice(0, 6);

    return {
      publishedCount,
      totalPlaysFromTracks,
      activeUsersCount: activeUsersSet.size,
      monthlyPlays,
      dailyBuckets,
      maxDaily,
      topSongs,
      topArtists,
    };
  }, [tracks, playLogs]);

  const filteredTracks = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return tracks.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q) ||
        t.genre.toLowerCase().includes(q) ||
        t.language.toLowerCase().includes(q)
      );
    });
  }, [tracks, searchTerm, statusFilter]);

  const handleTogglePlayTrack = (track: NexusTrack) => {
    if (nexusTrack?.id === track.id) {
      togglePlayPause();
    } else {
      playNexusTrack(track, [track]);
    }
  };

  const handleAudioFileChange = (file: File | null) => {
    setUpAudioFile(file);
    if (!file) return;
    try {
      const tempUrl = URL.createObjectURL(file);
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setUpDurationSec(Math.round(audio.duration));
        }
        URL.revokeObjectURL(tempUrl);
      };
      audio.onerror = () => URL.revokeObjectURL(tempUrl);
      audio.src = tempUrl;
    } catch {
      // ignore metadata read failure
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!upTitle.trim() || !upArtist.trim()) {
      notify('Song title and artist name are required.', true);
      return;
    }
    if (!upCopyrightOwner.trim()) {
      notify('Copyright owner is required before uploading music.', true);
      return;
    }
    if (!upOwnershipChecked) {
      notify('Please confirm ownership or licensed playback rights.', true);
      return;
    }
    if (!upAudioFile && !safeMusicUrl(upAudioUrl)) {
      notify('Upload an audio file or provide a valid HTTPS streaming URL.', true);
      return;
    }

    setUpBusy(true);
    setUpProgress(0);
    try {
      let finalAudioUrl = safeMusicUrl(upAudioUrl);
      let finalCoverUrl = safeMusicUrl(upCoverUrl);

      if (upAudioFile) {
        finalAudioUrl = await uploadMusicMediaFile(
          upAudioFile,
          'audio',
          adminUid,
          (pct) => setUpProgress(Math.round(pct * 0.75))
        );
      }
      if (upCoverFile) {
        finalCoverUrl = await uploadMusicMediaFile(
          upCoverFile,
          'cover',
          adminUid,
          (pct) => setUpProgress(75 + Math.round(pct * 0.2))
        );
      }

      if (!finalAudioUrl) {
        throw new Error('Missing valid audio URL after upload.');
      }

      await createNexusTrackRecord({
        title: upTitle.trim(),
        artist: upArtist.trim(),
        artistId: upArtist.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        album: upAlbum.trim() || 'Single',
        genre: upGenre.trim() || 'Pop',
        language: upLanguage,
        country: upCountry.trim() || 'Global',
        artworkUrl: finalCoverUrl,
        streamUrl: finalAudioUrl,
        durationSec: upDurationSec,
        releaseDate: upReleaseDate,
        description: upDescription.trim(),
        copyrightOwner: upCopyrightOwner.trim(),
        licenseInfo: upLicenseInfo.trim() || 'Licensed by NEXUS MUSIC PRO',
        ownershipVerified: true,
        status: upStatus,
        isFeatured: upFeatured,
        isPremiumOnly: upPremiumOnly,
        uploadedByUid: adminUid,
        uploadedByName: 'NEXUS Admin',
        isAdminUpload: true,
      });

      setUpProgress(100);
      notify(`"${upTitle.trim()}" uploaded (${upStatus}).`);
      setUpTitle('');
      setUpArtist('');
      setUpAlbum('');
      setUpDescription('');
      setUpCopyrightOwner('');
      setUpAudioFile(null);
      setUpAudioUrl('');
      setUpCoverFile(null);
      setUpCoverUrl('');
      setUpDurationSec(0);
      setUpFeatured(false);
      setUpPremiumOnly(false);
      setUpOwnershipChecked(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Upload failed.', true);
    } finally {
      setUpBusy(false);
      setUpProgress(0);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingTrack) return;
    setSavingEdit(true);
    try {
      await updateNexusTrackRecord(editingTrack.id, {
        title: editingTrack.title.trim(),
        artist: editingTrack.artist.trim(),
        album: editingTrack.album.trim(),
        genre: editingTrack.genre.trim(),
        language: editingTrack.language,
        country: editingTrack.country,
        description: editingTrack.description || '',
        status: editingTrack.status,
        isFeatured: Boolean(editingTrack.isFeatured),
        isPremiumOnly: Boolean(editingTrack.isPremiumOnly),
        copyrightOwner: editingTrack.copyrightOwner || '',
        licenseInfo: editingTrack.licenseInfo || '',
      });
      notify('Track updated.');
      setEditingTrack(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update track.', true);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleApproveTrack = async (track: NexusTrack) => {
    try {
      await updateNexusTrackRecord(track.id, {
        status: 'published',
        ownershipVerified: true,
        rejectionReason: '',
      });
      notify(`Approved & published "${track.title}".`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Approval failed.', true);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget) return;
    try {
      await updateNexusTrackRecord(rejectTarget.id, {
        status: 'rejected',
        rejectionReason: rejectReason.trim() || 'Insufficient copyright/ownership documentation.',
      });
      notify(`Rejected "${rejectTarget.title}".`);
      setRejectTarget(null);
      setRejectReason('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Rejection failed.', true);
    }
  };

  const handleDeleteTrack = async (track: NexusTrack) => {
    try {
      await deleteNexusTrackRecord(track.id);
      notify(`Deleted "${track.title}".`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', true);
    }
  };

  const handleAddGenre = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newGenreName.trim();
    if (!name) return;
    try {
      const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      await saveNexusGenre({
        id,
        name,
        accentColor: '#25D366',
        enabled: true,
        order: genres.length + 1,
      });
      setNewGenreName('');
      setNewGenreDesc('');
      notify(`Genre "${name}" saved.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save genre.', true);
    }
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      await saveNexusMusicConfig({
        ...config,
        updatedAtMs: Date.now(),
      });
      setConfigDirty(false);
      notify('NEXUS Music Pro settings saved.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save settings.', true);
    } finally {
      setSavingConfig(false);
    }
  };

  const updateCfg = <K extends keyof NexusMusicConfig>(key: K, value: NexusMusicConfig[K]) => {
    setConfigDirty(true);
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  const statusBadge = (status: MusicTrackStatus) => {
    switch (status) {
      case 'published':
        return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
      case 'pending_approval':
        return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
      case 'rejected':
      case 'taken_down':
        return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
      default:
        return 'bg-slate-500/15 text-slate-300 border-slate-500/30';
    }
  };

  return (
    <div className="space-y-5 text-[#E9EDEF]">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-[#111B21] via-[#13251E] to-[#0B141A] border border-[#25D366]/25 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center shrink-0">
            <Music className="w-6 h-6 text-[#25D366]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold tracking-tight text-white">
                NEXUS Music Pro Control Center
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/30">
                Multi-Provider Streaming
              </span>
            </div>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Upload licensed songs, approve artist submissions, review copyright reports, and manage premium streaming settings.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            void loadPlayLogs();
            void checkProviderHealth();
          }}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#E9EDEF] transition-colors shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs || checkingProviders ? 'animate-spin' : ''}`} />
          Refresh Data
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'analytics', label: 'Analytics', icon: BarChart3 },
            { id: 'upload', label: 'Upload Song', icon: Upload },
            { id: 'catalogue', label: `Catalogue (${tracks.length})`, icon: ListMusic },
            {
              id: 'approvals',
              label: 'Approvals',
              icon: Clock,
              badge: pendingApprovals.length,
            },
            {
              id: 'reports',
              label: 'Copyright Reports',
              icon: Flag,
              badge: openReports.length,
            },
            { id: 'settings', label: 'Premium & Providers', icon: Server },
          ] as Array<{
            id: AdminMusicTab;
            label: string;
            icon: React.ComponentType<{ className?: string }>;
            badge?: number;
          }>
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border whitespace-nowrap transition-all shrink-0 ${
                active
                  ? 'bg-[#25D366] text-[#0B141A] border-[#25D366]'
                  : 'bg-[#111B21] text-[#AEBAC1] border-[#2A3942] hover:bg-[#1A262D]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
              {item.badge && item.badge > 0 ? (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                    active ? 'bg-[#0B141A]/20 text-[#0B141A]' : 'bg-amber-500 text-[#0B141A]'
                  }`}
                >
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* ANALYTICS TAB */}
      {tab === 'analytics' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {[
              { label: 'Total Songs', value: tracks.length, sub: `${analytics.publishedCount} published`, icon: Music, color: 'text-[#25D366]' },
              { label: 'Total Artists', value: artists.length, sub: `${analytics.topArtists.length} active`, icon: Mic2, color: 'text-sky-400' },
              { label: 'Total Albums', value: albums.length, sub: 'Managed library', icon: Disc3, color: 'text-violet-400' },
              { label: 'Public Playlists', value: playlists.length, sub: 'Community curated', icon: ListMusic, color: 'text-emerald-400' },
              { label: 'Active Music Users', value: analytics.activeUsersCount, sub: 'Recent listeners', icon: Users, color: 'text-cyan-400' },
              { label: 'Total Track Plays', value: analytics.totalPlaysFromTracks, sub: `${analytics.monthlyPlays} in 30d logs`, icon: Headphones, color: 'text-[#25D366]' },
              { label: 'Pending Approvals', value: pendingApprovals.length, sub: 'Awaiting review', icon: Clock, color: 'text-amber-400' },
              { label: 'Open Reports', value: openReports.length, sub: 'Copyright / DMCA', icon: Flag, color: 'text-rose-400' },
            ].map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div
                  key={kpi.label}
                  className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#8696A0]">{kpi.label}</span>
                    <Icon className={`w-4 h-4 ${kpi.color}`} />
                  </div>
                  <div className="text-2xl font-bold text-white mt-2 tabular-nums">
                    {formatCompactCount(kpi.value)}
                  </div>
                  <div className="text-[11px] text-[#667781] mt-0.5">{kpi.sub}</div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Daily Listening Activity */}
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#25D366]" />
                  <h3 className="text-sm font-bold text-white">Daily Listening Activity (7 Days)</h3>
                </div>
                <span className="text-[11px] text-[#8696A0]">
                  Monthly: {analytics.monthlyPlays} plays
                </span>
              </div>
              <div className="flex items-end justify-between gap-2 h-36 px-1">
                {analytics.dailyBuckets.map((b) => {
                  const pct = Math.max(6, Math.round((b.count / analytics.maxDaily) * 100));
                  return (
                    <div key={b.key} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                      <span className="text-[10px] text-[#8696A0] tabular-nums">{b.count}</span>
                      <div
                        className="w-full max-w-[36px] rounded-t-lg bg-gradient-to-t from-[#00A884] to-[#25D366] transition-all"
                        style={{ height: `${b.count === 0 ? 4 : pct}%`, opacity: b.count === 0 ? 0.25 : 1 }}
                      />
                      <span className="text-[10px] text-[#8696A0] font-medium">{b.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Most Played Songs */}
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
              <div className="flex items-center gap-2 mb-3">
                <Sparkles className="w-4 h-4 text-[#25D366]" />
                <h3 className="text-sm font-bold text-white">Most Played Songs</h3>
              </div>
              {analytics.topSongs.length === 0 ? (
                <p className="text-xs text-[#8696A0] py-8 text-center">
                  No play activity recorded yet. Plays update live as users stream songs.
                </p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {analytics.topSongs.map((song, idx) => (
                    <div
                      key={song.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[#0B141A] border border-[#202C33]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-5 text-[11px] font-bold text-[#25D366] tabular-nums">
                          #{idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{song.title}</div>
                          <div className="text-[10px] text-[#8696A0] truncate">{song.artist}</div>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-[#E9EDEF] tabular-nums shrink-0">
                        {formatCompactCount(song.count)} plays
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Popular Artists */}
          <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4">
            <div className="flex items-center gap-2 mb-3">
              <Mic2 className="w-4 h-4 text-sky-400" />
              <h3 className="text-sm font-bold text-white">Popular Artists</h3>
            </div>
            {analytics.topArtists.length === 0 ? (
              <p className="text-xs text-[#8696A0]">No artist listening stats yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {analytics.topArtists.map((a) => (
                  <div
                    key={a.name}
                    className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#0B141A] border border-[#202C33]"
                  >
                    <span className="text-xs font-semibold text-white truncate">{a.name}</span>
                    <span className="text-[11px] font-semibold text-[#25D366] tabular-nums shrink-0">
                      {formatCompactCount(a.plays)} plays
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* UPLOAD SONG TAB */}
      {tab === 'upload' && (
        <form
          onSubmit={handleUploadSubmit}
          className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white">Upload Licensed Track</h3>
              <p className="text-xs text-[#8696A0]">
                Audio is validated (max 50MB) and uploaded to Firebase Storage. Only upload audio you own or have permission to distribute.
              </p>
            </div>
            <ShieldCheck className="w-5 h-5 text-[#25D366] shrink-0" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <label className="space-y-1 text-xs">
              <span className="text-[#AEBAC1] font-medium">Song Title *</span>
              <input
                value={upTitle}
                onChange={(e) => setUpTitle(e.target.value)}
                required
                placeholder="Midnight Pulse"
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[#AEBAC1] font-medium">Artist Name *</span>
              <input
                value={upArtist}
                onChange={(e) => setUpArtist(e.target.value)}
                required
                placeholder="Artist or Label"
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[#AEBAC1] font-medium">Album Name</span>
              <input
                value={upAlbum}
                onChange={(e) => setUpAlbum(e.target.value)}
                placeholder="Single"
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[#AEBAC1] font-medium">Genre</span>
              <select
                value={upGenre}
                onChange={(e) => setUpGenre(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none"
              >
                {Array.from(new Set([...DEFAULT_GENRE_OPTIONS, ...genres.map((g) => g.name)])).map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[#AEBAC1] font-medium">Language</span>
              <select
                value={upLanguage}
                onChange={(e) => setUpLanguage(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none"
              >
                {LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[#AEBAC1] font-medium">Country / Region</span>
              <input
                value={upCountry}
                onChange={(e) => setUpCountry(e.target.value)}
                placeholder="Global"
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[#AEBAC1] font-medium">Release Date</span>
              <input
                type="date"
                value={upReleaseDate}
                onChange={(e) => setUpReleaseDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[#AEBAC1] font-medium">Publishing Status</span>
              <select
                value={upStatus}
                onChange={(e) => setUpStatus(e.target.value as MusicTrackStatus)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none"
              >
                <option value="published">Published (Live)</option>
                <option value="draft">Draft (Hidden)</option>
                <option value="pending_approval">Pending Approval</option>
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[#AEBAC1] font-medium">Duration (seconds)</span>
              <input
                type="number"
                min={0}
                value={upDurationSec || ''}
                onChange={(e) => setUpDurationSec(Math.max(0, Number(e.target.value) || 0))}
                placeholder="Auto-detected from file"
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="space-y-1 text-xs">
              <span className="text-[#AEBAC1] font-medium">Copyright Owner *</span>
              <input
                value={upCopyrightOwner}
                onChange={(e) => setUpCopyrightOwner(e.target.value)}
                required
                placeholder="e.g. NEXUS Records / Artist Name"
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-[#AEBAC1] font-medium">License Information</span>
              <input
                value={upLicenseInfo}
                onChange={(e) => setUpLicenseInfo(e.target.value)}
                placeholder="CC-BY / Direct License / Exclusive Rights"
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="text-[#AEBAC1] font-medium">Description</span>
            <textarea
              rows={2}
              value={upDescription}
              onChange={(e) => setUpDescription(e.target.value)}
              placeholder="About this track, credits, or mood tags..."
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none resize-none"
            />
          </label>

          {/* Audio & Cover Upload */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#202C33] space-y-2.5">
              <span className="text-xs font-semibold text-white block">
                Audio File (MP3/WAV/M4A/OGG/FLAC, max 50MB)
              </span>
              <input
                type="file"
                accept="audio/mpeg,audio/mp3,audio/mp4,audio/m4a,audio/wav,audio/ogg,audio/webm,audio/flac"
                onChange={(e) => handleAudioFileChange(e.target.files?.[0] || null)}
                className="w-full text-[11px] text-[#AEBAC1] file:mr-2 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-[#25D366]/15 file:text-[#25D366] file:font-semibold"
              />
              {upAudioFile && (
                <div className="text-[11px] text-[#25D366]">
                  Selected: {upAudioFile.name} ({(upAudioFile.size / 1024 / 1024).toFixed(1)} MB)
                </div>
              )}
              <input
                value={upAudioUrl}
                onChange={(e) => setUpAudioUrl(e.target.value)}
                placeholder="Or paste HTTPS direct audio URL"
                className="w-full px-3 py-1.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white focus:border-[#25D366] outline-none"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-[#0B141A] border border-[#202C33] space-y-2.5">
              <span className="text-xs font-semibold text-white block">
                Cover Artwork (JPG/PNG/WebP, max 15MB)
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => setUpCoverFile(e.target.files?.[0] || null)}
                className="w-full text-[11px] text-[#AEBAC1] file:mr-2 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-[#25D366]/15 file:text-[#25D366] file:font-semibold"
              />
              {upCoverFile && (
                <div className="text-[11px] text-[#25D366]">Selected: {upCoverFile.name}</div>
              )}
              <input
                value={upCoverUrl}
                onChange={(e) => setUpCoverUrl(e.target.value)}
                placeholder="Or paste HTTPS cover artwork URL"
                className="w-full px-3 py-1.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-xs text-white focus:border-[#25D366] outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={upFeatured}
                onChange={(e) => setUpFeatured(e.target.checked)}
                className="accent-[#25D366] w-4 h-4"
              />
              <span>Featured on Home</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={upPremiumOnly}
                onChange={(e) => setUpPremiumOnly(e.target.checked)}
                className="accent-amber-400 w-4 h-4"
              />
              <span className="inline-flex items-center gap-1">
                <Crown className="w-3.5 h-3.5 text-amber-400" />
                Premium Subscribers Only
              </span>
            </label>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 cursor-pointer">
            <input
              type="checkbox"
              checked={upOwnershipChecked}
              onChange={(e) => setUpOwnershipChecked(e.target.checked)}
              className="mt-0.5 accent-[#25D366] w-4 h-4 shrink-0"
            />
            <span>
              <strong>Ownership & Licensing Verification (Required):</strong> I confirm that NEXUS CHAT PRO owns or holds valid commercial/distribution permission for this audio recording and cover artwork.
            </span>
          </label>

          {upBusy && (
            <div className="space-y-1">
              <div className="h-2 w-full rounded-full bg-[#202C33] overflow-hidden">
                <div
                  className="h-full bg-[#25D366] transition-all duration-200"
                  style={{ width: `${upProgress}%` }}
                />
              </div>
              <div className="text-[11px] text-[#25D366]">Uploading & publishing… {upProgress}%</div>
            </div>
          )}

          <button
            type="submit"
            disabled={upBusy}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1FD05D] disabled:opacity-60 text-[#0B141A] text-sm font-bold transition-colors"
          >
            {upBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            Upload & Save Track
          </button>
        </form>
      )}

      {/* CATALOGUE TAB */}
      {tab === 'catalogue' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {(
              [
                { id: 'songs', label: `Songs (${tracks.length})` },
                { id: 'genres', label: `Genres (${genres.length})` },
                { id: 'artists', label: `Artists (${artists.length})` },
                { id: 'albums', label: `Albums (${albums.length})` },
                { id: 'playlists', label: `Playlists (${playlists.length})` },
              ] as Array<{ id: CatalogueSubTab; label: string }>
            ).map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setCatTab(sub.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap ${
                  catTab === sub.id
                    ? 'bg-[#202C33] text-[#25D366] border-[#25D366]/40'
                    : 'bg-[#111B21] text-[#8696A0] border-[#222E35]'
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>

          {catTab === 'songs' && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#8696A0] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search title, artist, album, genre, language..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-white focus:border-[#25D366] outline-none"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | MusicTrackStatus)}
                  className="px-3 py-2 rounded-xl bg-[#111B21] border border-[#2A3942] text-xs text-white focus:border-[#25D366] outline-none"
                >
                  <option value="all">All Statuses</option>
                  <option value="published">Published</option>
                  <option value="pending_approval">Pending Approval</option>
                  <option value="draft">Draft</option>
                  <option value="rejected">Rejected</option>
                  <option value="taken_down">Taken Down</option>
                </select>
              </div>

              {filteredTracks.length === 0 ? (
                <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-8 text-center text-xs text-[#8696A0]">
                  No tracks match your filter.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredTracks.map((track) => {
                    const active = nexusTrack?.id === track.id && isPlaying;
                    return (
                      <div
                        key={track.id}
                        className="rounded-2xl bg-[#111B21] border border-[#222E35] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() => handleTogglePlayTrack(track)}
                            className="relative w-12 h-12 rounded-xl bg-[#202C33] overflow-hidden shrink-0 flex items-center justify-center group"
                          >
                            {track.artworkUrl ? (
                              <img src={track.artworkUrl} alt={track.title} className="w-full h-full object-cover" loading="lazy" />
                            ) : (
                              <Disc3 className="w-5 h-5 text-[#25D366]" />
                            )}
                            <span className="absolute inset-0 bg-black/45 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                              {active ? <Pause className="w-5 h-5 text-white" /> : <Play className="w-5 h-5 text-white" />}
                            </span>
                          </button>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-white truncate">{track.title}</span>
                              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold border ${statusBadge(track.status || 'published')}`}>
                                {(track.status || 'published').replace('_', ' ')}
                              </span>
                              {track.isFeatured && (
                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/30">
                                  Featured
                                </span>
                              )}
                              {track.isPremiumOnly && (
                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 inline-flex items-center gap-0.5">
                                  <Crown className="w-2.5 h-2.5" /> Premium
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[#8696A0] truncate mt-0.5">
                              {track.artist} • {track.album} • {track.genre} • {track.language} • {formatMusicDuration(track.durationSec)} • {formatCompactCount(track.playCount || 0)} plays
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void updateNexusTrackRecord(track.id, {
                                status: track.status === 'published' ? 'draft' : 'published',
                              }).then(() => notify(`Track ${track.status === 'published' ? 'unpublished' : 'published'}.`))
                            }
                            title={track.status === 'published' ? 'Unpublish' : 'Publish'}
                            className="p-2 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF]"
                          >
                            {track.status === 'published' ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-[#25D366]" />}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void updateNexusTrackRecord(track.id, { isFeatured: !track.isFeatured }).then(() =>
                                notify(track.isFeatured ? 'Removed from Featured.' : 'Added to Featured.')
                              )
                            }
                            title="Toggle Featured"
                            className={`p-2 rounded-lg ${track.isFeatured ? 'bg-[#25D366]/20 text-[#25D366]' : 'bg-[#202C33] text-[#8696A0]'} hover:opacity-90`}
                          >
                            <Star className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void updateNexusTrackRecord(track.id, { isPremiumOnly: !track.isPremiumOnly }).then(() =>
                                notify(track.isPremiumOnly ? 'Opened to Free users.' : 'Set as Premium-only.')
                              )
                            }
                            title="Toggle Premium Only"
                            className={`p-2 rounded-lg ${track.isPremiumOnly ? 'bg-amber-500/20 text-amber-300' : 'bg-[#202C33] text-[#8696A0]'} hover:opacity-90`}
                          >
                            <Crown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTrack({ ...track })}
                            title="Edit track"
                            className="p-2 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-sky-300"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteTrack(track)}
                            title="Delete track"
                            className="p-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {catTab === 'genres' && (
            <div className="space-y-4">
              <form onSubmit={handleAddGenre} className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex flex-col sm:flex-row gap-2.5">
                <input
                  value={newGenreName}
                  onChange={(e) => setNewGenreName(e.target.value)}
                  placeholder="Genre name (e.g. Bangla Indie)"
                  className="flex-1 px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white focus:border-[#25D366] outline-none"
                />
                <input
                  value={newGenreDesc}
                  onChange={(e) => setNewGenreDesc(e.target.value)}
                  placeholder="Short description"
                  className="flex-1 px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white focus:border-[#25D366] outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Genre
                </button>
              </form>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {genres.map((g) => (
                  <div key={g.id} className="rounded-xl bg-[#111B21] border border-[#222E35] p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{g.name}</div>
                      <div className="text-[11px] text-[#8696A0] truncate">Order #{g.order} • Music genre</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void saveNexusGenre({ ...g, enabled: !g.enabled })}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold ${g.enabled ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-[#202C33] text-[#8696A0]'}`}
                      >
                        {g.enabled ? 'Active' : 'Hidden'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteNexusGenre(g.id)}
                        className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {catTab === 'artists' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {artists.length === 0 ? (
                <div className="col-span-full rounded-2xl bg-[#111B21] border border-[#222E35] p-8 text-center text-xs text-[#8696A0]">
                  No artist profiles created yet.
                </div>
              ) : (
                artists.map((a) => (
                  <div key={a.id} className="rounded-2xl bg-[#111B21] border border-[#222E35] p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-full bg-[#202C33] overflow-hidden shrink-0 flex items-center justify-center">
                        {a.avatarUrl ? <img src={a.avatarUrl} alt={a.name} className="w-full h-full object-cover" loading="lazy" /> : <Mic2 className="w-5 h-5 text-[#25D366]" />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-white truncate">{a.name}</span>
                          {a.verified && <CheckCircle2 className="w-3.5 h-3.5 text-[#25D366] shrink-0" />}
                        </div>
                        <div className="text-[11px] text-[#8696A0] truncate">
                          {a.country || 'Global'} • {formatCompactCount(a.followerCount || 0)} followers
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void saveNexusArtistProfile({ ...a, verified: !a.verified })}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0 ${a.verified ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-[#202C33] text-[#AEBAC1]'}`}
                    >
                      {a.verified ? 'Verified' : 'Verify'}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {catTab === 'albums' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {albums.length === 0 ? (
                <div className="col-span-full rounded-2xl bg-[#111B21] border border-[#222E35] p-8 text-center text-xs text-[#8696A0]">
                  No albums published yet.
                </div>
              ) : (
                albums.map((al) => (
                  <div key={al.id} className="rounded-2xl bg-[#111B21] border border-[#222E35] p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{al.title}</div>
                      <div className="text-[11px] text-[#8696A0] truncate">{al.artist} • {al.genre}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void saveNexusAlbum({ ...al, isFeatured: !al.isFeatured })}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0 ${al.isFeatured ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-[#202C33] text-[#8696A0]'}`}
                    >
                      {al.isFeatured ? 'Featured' : 'Feature'}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {catTab === 'playlists' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {playlists.length === 0 ? (
                <div className="col-span-full rounded-2xl bg-[#111B21] border border-[#222E35] p-8 text-center text-xs text-[#8696A0]">
                  No public playlists yet.
                </div>
              ) : (
                playlists.map((pl) => (
                  <div key={pl.id} className="rounded-2xl bg-[#111B21] border border-[#222E35] p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{pl.title}</div>
                      <div className="text-[11px] text-[#8696A0] truncate">
                        by {pl.ownerName} • {(pl.tracks || []).length} tracks
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteNexusPlaylist(pl.id).then(() => notify('Playlist deleted.'))}
                      className="p-1.5 rounded-lg bg-rose-500/15 text-rose-300 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* APPROVALS TAB */}
      {tab === 'approvals' && (
        <div className="space-y-3">
          {pendingApprovals.length === 0 ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-8 text-center text-xs text-[#8696A0]">
              <CheckCircle2 className="w-8 h-8 text-[#25D366] mx-auto mb-2 opacity-70" />
              All artist song submissions are reviewed. No pending approvals!
            </div>
          ) : (
            pendingApprovals.map((track) => {
              const active = nexusTrack?.id === track.id && isPlaying;
              return (
                <div
                  key={track.id}
                  className="rounded-2xl bg-[#111B21] border border-amber-500/30 p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleTogglePlayTrack(track)}
                        className="w-12 h-12 rounded-xl bg-[#202C33] flex items-center justify-center shrink-0 text-[#25D366]"
                      >
                        {active ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
                      </button>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">{track.title}</div>
                        <div className="text-xs text-[#8696A0] truncate">
                          {track.artist} • {track.genre} • {track.language} • {formatMusicDuration(track.durationSec)}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleApproveTrack(track)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve & Publish
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectTarget(track);
                          setRejectReason('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] bg-[#0B141A] rounded-xl p-3 border border-[#202C33]">
                    <div>
                      <span className="text-[#8696A0]">Copyright Owner: </span>
                      <span className="text-white font-semibold">{track.copyrightOwner || 'Not provided'}</span>
                    </div>
                    <div>
                      <span className="text-[#8696A0]">License Info: </span>
                      <span className="text-white font-semibold">{track.licenseInfo || 'Not provided'}</span>
                    </div>
                    {track.description && (
                      <div className="sm:col-span-2 text-[#AEBAC1]">{track.description}</div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* COPYRIGHT REPORTS TAB */}
      {tab === 'reports' && (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-8 text-center text-xs text-[#8696A0]">
              No copyright or takedown reports submitted.
            </div>
          ) : (
            reports.map((report) => (
              <div
                key={report.id}
                className={`rounded-2xl bg-[#111B21] border p-4 space-y-3 ${
                  report.status === 'open' ? 'border-rose-500/35' : 'border-[#222E35] opacity-75'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-white">{report.trackTitle}</span>
                      <span className="text-xs text-[#8696A0]">by {report.artistName}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          report.status === 'open'
                            ? 'bg-rose-500/15 text-rose-300'
                            : 'bg-[#202C33] text-[#8696A0]'
                        }`}
                      >
                        {report.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#8696A0] mt-0.5">
                      Reported by {report.reporterName || report.reporterUid} • Track ID: {report.trackId}
                    </div>
                  </div>
                </div>
                <div className="rounded-xl bg-[#0B141A] border border-[#202C33] p-3 text-xs space-y-1">
                  <div className="text-rose-200 font-semibold">Reason: {report.reason}</div>
                  {report.evidenceUrl && <div className="text-[#AEBAC1] truncate">Evidence: {report.evidenceUrl}</div>}
                  {report.adminNote && (
                    <div className="text-emerald-300 mt-1">Admin Note: {report.adminNote}</div>
                  )}
                </div>
                {report.status === 'open' && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      value={reportNoteMap[report.id] || ''}
                      onChange={(e) =>
                        setReportNoteMap((prev) => ({ ...prev, [report.id]: e.target.value }))
                      }
                      placeholder="Optional resolution note..."
                      className="flex-1 px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white focus:border-[#25D366] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void resolveCopyrightReportAdmin(
                          report.id,
                          'removed',
                          reportNoteMap[report.id] || 'Removed following copyright verification.',
                          report.trackId.startsWith('nxm_') ? report.trackId : undefined
                        ).then(() => notify('Track taken down & report resolved.'))
                      }
                      className="px-3.5 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold shrink-0"
                    >
                      Remove Track & Resolve
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void resolveCopyrightReportAdmin(
                          report.id,
                          'dismissed',
                          reportNoteMap[report.id] || 'Dismissed after review.'
                        ).then(() => notify('Report dismissed.'))
                      }
                      className="px-3.5 py-2 rounded-xl bg-[#202C33] text-[#E9EDEF] text-xs font-bold shrink-0"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* SETTINGS & PROVIDERS TAB */}
      {tab === 'settings' && (
        <div className="space-y-4">
          {/* Provider Health Matrix */}
          <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">Streaming Provider Health</h3>
                <p className="text-[11px] text-[#8696A0]">
                  Server-side provider credentials are read securely from environment variables.
                  {providerCheckedAt ? ` Last checked: ${new Date(providerCheckedAt).toLocaleTimeString()}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void checkProviderHealth()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#202C33] text-xs font-semibold"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingProviders ? 'animate-spin' : ''}`} />
                Re-check
              </button>
            </div>
            {providerError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {providerError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {providers.map((p) => (
                <div key={p.id} className="rounded-xl bg-[#0B141A] border border-[#202C33] p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">{p.name}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        p.configured
                          ? 'bg-[#25D366]/15 text-[#25D366]'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {p.configured ? 'Active' : 'Needs Key'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#8696A0]">
                    Mode: {p.playback}
                  </div>
                  {p.envVar && (
                    <div className="text-[10px] font-mono text-[#667781]">{p.envVar}</div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Premium & Access Config */}
          <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Platform & Subscription Access</h3>
              <span className="text-[11px] text-[#25D366]">Reuses existing NEXUS Subscriptions</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {(
                [
                  { key: 'enabled', label: 'Enable NEXUS Music Pro' },
                  { key: 'freeAccessEnabled', label: 'Allow Free Tier Listening' },
                  { key: 'premiumAccessEnabled', label: 'Enable Premium Music Perks' },
                  { key: 'freeCanPlayPremiumTracks', label: 'Allow Free Users to Play Premium Tracks' },
                  { key: 'allowArtistSubmissions', label: 'Allow Artist Song Submissions' },
                  { key: 'requireAdminApproval', label: 'Require Admin Approval Before Publish' },
                  { key: 'showFriendsListening', label: 'Show Friends Currently Playing Bar' },
                ] as Array<{ key: keyof NexusMusicConfig; label: string }>
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#0B141A] border border-[#202C33] cursor-pointer"
                >
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(config[item.key])}
                    onChange={(e) => updateCfg(item.key, e.target.checked as never)}
                    className="accent-[#25D366] w-4 h-4 shrink-0"
                  />
                </label>
              ))}
              {(
                [
                  { provider: 'audius', label: 'Enable Audius Open Catalog' },
                  { provider: 'itunes', label: 'Enable iTunes Search & 30s Previews' },
                  { provider: 'jamendo', label: 'Enable Jamendo Open API (Indie Full Stream)' },
                ] as const
              ).map((item) => (
                <label
                  key={item.provider}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#0B141A] border border-[#202C33] cursor-pointer"
                >
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={config.enabledProviders?.[item.provider] !== false}
                    onChange={(e) =>
                      updateCfg('enabledProviders', {
                        ...config.enabledProviders,
                        [item.provider]: e.target.checked,
                      })
                    }
                    className="accent-[#25D366] w-4 h-4 shrink-0"
                  />
                </label>
              ))}
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-[#AEBAC1] font-medium">Premium Benefits Copy</span>
              <textarea
                rows={2}
                value={config.premiumBenefitsText}
                onChange={(e) => updateCfg('premiumBenefitsText', e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white focus:border-[#25D366] outline-none resize-none"
              />
            </label>

            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleSaveConfig()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold disabled:opacity-60"
            >
              {savingConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Music Settings
            </button>
          </div>
        </div>
      )}

      {/* EDIT TRACK MODAL */}
      {editingTrack && (
        <div className="fixed inset-0 z-[1500] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Edit Track</h3>
              <button type="button" onClick={() => setEditingTrack(null)} className="p-1 text-[#8696A0]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#AEBAC1]">Title</span>
                <input
                  value={editingTrack.title}
                  onChange={(e) => setEditingTrack({ ...editingTrack, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#AEBAC1]">Artist</span>
                <input
                  value={editingTrack.artist}
                  onChange={(e) => setEditingTrack({ ...editingTrack, artist: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#AEBAC1]">Genre</span>
                <input
                  value={editingTrack.genre}
                  onChange={(e) => setEditingTrack({ ...editingTrack, genre: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#AEBAC1]">Language</span>
                <select
                  value={editingTrack.language}
                  onChange={(e) => setEditingTrack({ ...editingTrack, language: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#AEBAC1]">Status</span>
                <select
                  value={editingTrack.status}
                  onChange={(e) =>
                    setEditingTrack({ ...editingTrack, status: e.target.value as MusicTrackStatus })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
                >
                  <option value="published">Published</option>
                  <option value="pending_approval">Pending Approval</option>
                  <option value="draft">Draft</option>
                  <option value="rejected">Rejected</option>
                  <option value="taken_down">Taken Down</option>
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingTrack(null)}
                className="px-4 py-2 rounded-xl bg-[#202C33] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => void handleSaveEdit()}
                className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold"
              >
                {savingEdit ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REJECT MODAL */}
      {rejectTarget && (
        <div className="fixed inset-0 z-[1500] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#111B21] border border-rose-500/35 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Reject Submission: {rejectTarget.title}</h3>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Explain why this submission was rejected (shown to the artist)..."
              className="w-full px-3 py-2 rounded-xl bg-[#0B141A] border border-[#2A3942] text-xs text-white outline-none focus:border-rose-400 resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-[#202C33] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmReject()}
                className="px-3.5 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold"
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
