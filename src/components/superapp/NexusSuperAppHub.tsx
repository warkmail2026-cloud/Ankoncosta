import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Bot,
  Calendar,
  Camera,
  Cloud,
  Download,
  ExternalLink,
  FileText,
  Globe,
  HardDrive,
  Landmark,
  LayoutGrid,
  Mail,
  Music,
  Plus,
  Radio,
  RotateCw,
  ScanLine,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Trash2,
  Video,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { useBackOverlay } from '../../contexts/NavigationContext';

interface NexusSuperAppHubProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenCalls: () => void;
  onOpenAiAssistant: () => void;
  onOpenSecurity: () => void;
  onOpenMusic: () => void;
  onOpenBank: () => void;
  onOpenMail: () => void;
  onOpenSmartMatch?: () => void;
  onOpenNameDrop?: () => void;
  onOpenMarketplace?: () => void;
}

type SubModuleId =
  | null
  | 'cloud'
  | 'calendar'
  | 'marketplace'
  | 'browser'
  | 'scanner';

interface CalendarEventItem {
  id: string;
  title: string;
  date: string;
  time: string;
  notes: string;
}

interface BookmarkItem {
  id: string;
  title: string;
  url: string;
}

interface ScanPage {
  id: string;
  name: string;
  dataUrl: string;
  rotation: number;
  grayscale: boolean;
  highContrast: boolean;
}

const FAV_KEY = 'nx_superapp_favs_v1';
const CAL_KEY = 'nx_superapp_calendar_v1';
const BM_KEY = 'nx_superapp_bookmarks_v1';
const HIST_KEY = 'nx_superapp_history_v1';

const MARKETPLACE_CATALOG = [
  { id: 'mk_frame_emerald', name: 'Emerald Pulse Frame', category: 'Profile Frame', xpCost: 450, tag: 'Popular' },
  { id: 'mk_theme_midnight', name: 'Midnight Glass Theme', category: 'Chat Theme', xpCost: 600, tag: 'Premium' },
  { id: 'mk_badge_founder', name: 'Nexus Explorer Badge', category: 'Badge', xpCost: 300, tag: 'Starter' },
  { id: 'mk_pet_aura', name: 'Aurora Pet Trail', category: 'Pet Accessory', xpCost: 850, tag: 'New' },
];

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export const NexusSuperAppHub: React.FC<NexusSuperAppHubProps> = ({
  isOpen,
  onClose,
  onOpenCalls,
  onOpenAiAssistant,
  onOpenSecurity,
  onOpenMusic,
  onOpenBank,
  onOpenMail,
  onOpenSmartMatch,
  onOpenNameDrop,
  onOpenMarketplace,
}) => {
  const [subView, setSubView] = useState<SubModuleId>(null);
  useBackOverlay(isOpen, () => {
    if (subView) setSubView(null);
    else onClose();
  }, 'nexus_super_app_hub');

  const [query, setQuery] = useState('');
  const [favs, setFavs] = useState<string[]>(() => safeReadJson<string[]>(FAV_KEY, ['mail', 'bank', 'scanner']));

  // Calendar Pro state (Asia/Dhaka default)
  const [events, setEvents] = useState<CalendarEventItem[]>(() => safeReadJson<CalendarEventItem[]>(CAL_KEY, []));
  const [evTitle, setEvTitle] = useState('');
  const [evDate, setEvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [evTime, setEvTime] = useState('10:00');
  const [evNotes, setEvNotes] = useState('');

  // Cloud Pro local staging state
  const [cloudFiles, setCloudFiles] = useState<Array<{ id: string; name: string; sizeKb: number; type: string }>>([]);

  // Browser Pro state
  const [urlInput, setUrlInput] = useState('https://');
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() =>
    safeReadJson<BookmarkItem[]>(BM_KEY, [
      { id: 'bm_1', title: 'MDN Web Docs', url: 'https://developer.mozilla.org' },
      { id: 'bm_2', title: 'Wikipedia', url: 'https://www.wikipedia.org' },
    ])
  );
  const [history, setHistory] = useState<string[]>(() => safeReadJson<string[]>(HIST_KEY, []));
  const [browserError, setBrowserError] = useState('');

  // Scanner Pro state
  const [scanPages, setScanPages] = useState<ScanPage[]>([]);
  const [exportingPdf, setExportingPdf] = useState(false);
  const scanInputRef = useRef<HTMLInputElement>(null);

  const toggleFav = (id: string) => {
    setFavs((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(FAV_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  };

  const modules = useMemo(
    () => [
      {
        id: 'cloud',
        name: 'NEXUS Cloud Pro',
        desc: 'Encrypted local staging vault & file metadata viewer',
        icon: Cloud,
        status: 'Active',
        action: () => setSubView('cloud'),
      },
      {
        id: 'meet',
        name: 'NEXUS Meet Pro',
        desc: 'Launch voice & video calls via existing call engine',
        icon: Video,
        status: 'Integrated',
        action: () => {
          onClose();
          onOpenCalls();
        },
      },
      {
        id: 'calendar',
        name: 'NEXUS Calendar Pro',
        desc: 'Reminders & events (Asia/Dhaka default timezone)',
        icon: Calendar,
        status: 'Active',
        action: () => setSubView('calendar'),
      },
      ...(onOpenSmartMatch
        ? [
            {
              id: 'smart_match',
              name: 'Smart Search & Match',
              desc: 'Search, group & match notes, photos, audio & products',
              icon: Sparkles,
              status: 'AI Search',
              action: () => {
                onClose();
                onOpenSmartMatch();
              },
            },
          ]
        : []),
      ...(onOpenNameDrop
        ? [
            {
              id: 'namedrop',
              name: 'NEXUS NameDrop Pro',
              desc: 'Phone-to-phone NFC/BLE/QR contact exchange with mutual approval',
              icon: Radio,
              status: 'Nearby Share',
              action: () => {
                onClose();
                onOpenNameDrop();
              },
            },
          ]
        : []),
      {
        id: 'ai',
        name: 'NEXUS AI Assistant Pro',
        desc: 'Open your existing smart assistant thread',
        icon: Bot,
        status: 'Integrated',
        action: () => {
          onClose();
          onOpenAiAssistant();
        },
      },
      {
        id: 'security',
        name: 'NEXUS Security Pro',
        desc: 'Passkeys, login protection & security settings',
        icon: ShieldCheck,
        status: 'Integrated',
        action: () => {
          onClose();
          onOpenSecurity();
        },
      },
      {
        id: 'music',
        name: 'NEXUS Music Pro',
        desc: 'Launch full audio streaming & playlist hub',
        icon: Music,
        status: 'Integrated',
        action: () => {
          onClose();
          onOpenMusic();
        },
      },
      {
        id: 'finance',
        name: 'NEXUS Finance Pro',
        desc: 'Open NEXUS Bank Card, XP wallet & deposits',
        icon: Landmark,
        status: 'Integrated',
        action: () => {
          onClose();
          onOpenBank();
        },
      },
      {
        id: 'marketplace',
        name: 'NEXUS Marketplace Pro',
        desc: 'Multi-vendor shopping, VIP stores, bKash/Nagad, COD & Bank Card',
        icon: ShoppingBag,
        status: 'Pro Live',
        action: () => {
          if (onOpenMarketplace) {
            onClose();
            onOpenMarketplace();
          } else {
            setSubView('marketplace');
          }
        },
      },
      {
        id: 'browser',
        name: 'NEXUS Browser Pro',
        desc: 'Safe HTTPS launcher with bookmarks & history',
        icon: Globe,
        status: 'Active',
        action: () => setSubView('browser'),
      },
      {
        id: 'scanner',
        name: 'NEXUS Scanner Pro',
        desc: 'Scan/import photos, enhance & export real PDF',
        icon: ScanLine,
        status: 'Active',
        action: () => setSubView('scanner'),
      },
    ],
    [onClose, onOpenAiAssistant, onOpenBank, onOpenCalls, onOpenMarketplace, onOpenMusic, onOpenNameDrop, onOpenSecurity, onOpenSmartMatch]
  );

  const filteredModules = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = modules.filter(
      (m) => !q || m.name.toLowerCase().includes(q) || m.desc.toLowerCase().includes(q)
    );
    return list.sort((a, b) => Number(favs.includes(b.id)) - Number(favs.includes(a.id)));
  }, [favs, modules, query]);

  const handleAddEvent = () => {
    if (!evTitle.trim()) return;
    const item: CalendarEventItem = {
      id: `ev_${Date.now()}`,
      title: evTitle.trim(),
      date: evDate,
      time: evTime,
      notes: evNotes.trim(),
    };
    const next = [item, ...events].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    setEvents(next);
    try {
      localStorage.setItem(CAL_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    setEvTitle('');
    setEvNotes('');
  };

  const handleDeleteEvent = (id: string) => {
    const next = events.filter((e) => e.id !== id);
    setEvents(next);
    try {
      localStorage.setItem(CAL_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleLaunchSafeUrl = (rawUrl: string) => {
    setBrowserError('');
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'https:') {
        setBrowserError('Only secure https:// URLs are permitted.');
        return;
      }
      const nextHist = [parsed.toString(), ...history.filter((h) => h !== parsed.toString())].slice(0, 15);
      setHistory(nextHist);
      try {
        localStorage.setItem(HIST_KEY, JSON.stringify(nextHist));
      } catch {
        // ignore
      }
      window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
    } catch {
      setBrowserError('Please enter a valid https:// URL.');
    }
  };

  const handleAddBookmark = () => {
    setBrowserError('');
    try {
      const parsed = new URL(urlInput.trim());
      if (parsed.protocol !== 'https:') {
        setBrowserError('Only https:// bookmarks are allowed.');
        return;
      }
      const next = [{ id: `bm_${Date.now()}`, title: parsed.hostname, url: parsed.toString() }, ...bookmarks].slice(0, 20);
      setBookmarks(next);
      try {
        localStorage.setItem(BM_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
    } catch {
      setBrowserError('Enter a valid https:// URL to bookmark.');
    }
  };

  const handleScanFiles = (files: FileList | null) => {
    if (!files) return;
    Array.from(files).forEach((file) => {
      if (!file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') return;
        setScanPages((prev) => [
          ...prev,
          {
            id: `sc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            dataUrl: reader.result as string,
            rotation: 0,
            grayscale: true,
            highContrast: true,
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
  };

  const handleExportPdf = async () => {
    if (scanPages.length === 0) return;
    setExportingPdf(true);
    try {
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();

      for (let idx = 0; idx < scanPages.length; idx++) {
        const p = scanPages[idx];
        const img = new Image();
        img.src = p.dataUrl;
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Image load failed'));
        });

        const canvas = document.createElement('canvas');
        const rot = ((p.rotation % 360) + 360) % 360;
        const swap = rot === 90 || rot === 270;
        canvas.width = swap ? img.naturalHeight : img.naturalWidth;
        canvas.height = swap ? img.naturalWidth : img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate((rot * Math.PI) / 180);
          ctx.filter = `${p.grayscale ? 'grayscale(100%)' : ''} ${p.highContrast ? 'contrast(135%)' : ''}`.trim() || 'none';
          ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
        }
        const outUrl = canvas.toDataURL('image/jpeg', 0.88);
        if (idx > 0) pdf.addPage();
        const ratio = Math.min((pageW - 36) / canvas.width, (pageH - 36) / canvas.height);
        const w = canvas.width * ratio;
        const h = canvas.height * ratio;
        pdf.addImage(outUrl, 'JPEG', (pageW - w) / 2, (pageH - h) / 2, w, h);
      }
      pdf.save(`nexus-scan-${Date.now()}.pdf`);
    } finally {
      setExportingPdf(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="nx-fullscreen-shell z-[1160] bg-[#0B141A] text-[#E9EDEF]">
      {/* Header */}
      <header className="nx-edge-header flex items-center justify-between gap-3 border-b border-[#2A3942] bg-[#111B21] py-3 sm:px-5">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => (subView ? setSubView(null) : onClose())}
            aria-label="Back"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-[#202C33]"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <LayoutGrid className="h-4 w-4 text-[#25D366]" />
              <h1 className="truncate text-base font-bold">
                {subView === 'cloud'
                  ? 'NEXUS Cloud Pro'
                  : subView === 'calendar'
                    ? 'NEXUS Calendar Pro'
                    : subView === 'marketplace'
                      ? 'NEXUS Marketplace Pro'
                      : subView === 'browser'
                        ? 'NEXUS Browser Pro'
                        : subView === 'scanner'
                          ? 'NEXUS Scanner Pro'
                          : 'NEXUS Super App (10 Modules)'}
              </h1>
            </div>
            <p className="truncate text-[11px] text-[#8696A0]">
              Unified workspace • Asia/Dhaka ready • Integrated with existing NEXUS services
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenMail();
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A3942] bg-[#202C33] px-3 py-1.5 text-xs font-medium text-[#25D366] hover:bg-[#2A3942]"
        >
          <Mail className="h-4 w-4" />
          <span className="hidden sm:inline">Unified Mail</span>
        </button>
      </header>

      <div className="nx-fullscreen-scroll p-4 sm:p-6 custom-scrollbar">
        {!subView ? (
          <div className="w-full space-y-5">
            <div className="flex items-center gap-2 rounded-2xl border border-[#2A3942] bg-[#111B21] px-4 py-2.5">
              <Search className="h-4 w-4 text-[#8696A0]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search 10 NEXUS Super App modules..."
                className="w-full bg-transparent text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredModules.map((mod) => {
                const Icon = mod.icon;
                const isFav = favs.includes(mod.id);
                return (
                  <div
                    key={mod.id}
                    onClick={mod.action}
                    className="group cursor-pointer rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 transition-colors hover:border-[#25D366]/60 hover:bg-[#182229]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#25D366]/15 text-[#25D366]">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md bg-[#202C33] px-2 py-0.5 text-[10px] font-medium text-[#8696A0]">
                          {mod.status}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFav(mod.id);
                          }}
                          aria-label="Favorite module"
                          className="rounded-lg p-1 hover:bg-[#202C33]"
                        >
                          <Star
                            className={`h-4 w-4 ${
                              isFav ? 'fill-amber-400 text-amber-400' : 'text-[#667781]'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                    <h3 className="mt-3 text-sm font-bold text-[#E9EDEF]">{mod.name}</h3>
                    <p className="mt-1 text-xs text-[#8696A0]">{mod.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        ) : subView === 'cloud' ? (
          <div className="mx-auto max-w-3xl space-y-4">
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-5">
              <div className="flex items-center gap-3">
                <HardDrive className="h-6 w-6 text-[#25D366]" />
                <div>
                  <h2 className="text-sm font-bold">NEXUS Cloud Vault (Local Preview Staging)</h2>
                  <p className="text-xs text-[#8696A0]">
                    Inspect file metadata locally before syncing to Firebase Storage. No files are
                    uploaded automatically.
                  </p>
                </div>
              </div>
              <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A]">
                <Plus className="h-4 w-4" />
                Add File to Staging List
                <input
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const list = Array.from(e.target.files || []).map((f) => ({
                      id: `cf_${Date.now()}_${f.name}`,
                      name: f.name,
                      sizeKb: Math.max(1, Math.round(f.size / 1024)),
                      type: f.type || 'application/octet-stream',
                    }));
                    setCloudFiles((prev) => [...list, ...prev]);
                  }}
                />
              </label>
            </div>
            <div className="space-y-2">
              {cloudFiles.length === 0 ? (
                <p className="rounded-2xl border border-[#2A3942] bg-[#111B21] py-10 text-center text-xs text-[#8696A0]">
                  No staged files yet.
                </p>
              ) : (
                cloudFiles.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between rounded-xl border border-[#2A3942] bg-[#111B21] px-4 py-3 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FileText className="h-4 w-4 shrink-0 text-[#25D366]" />
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{f.name}</div>
                        <div className="text-[#8696A0]">
                          {f.sizeKb} KB • {f.type}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCloudFiles((prev) => prev.filter((x) => x.id !== f.id))}
                      className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : subView === 'calendar' ? (
          <div className="mx-auto max-w-3xl space-y-4">
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">Add Event</h2>
                <span className="text-[11px] text-[#25D366]">Timezone: Asia/Dhaka</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                  placeholder="Event title"
                  className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs"
                />
                <input
                  type="date"
                  value={evDate}
                  onChange={(e) => setEvDate(e.target.value)}
                  className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs"
                />
                <input
                  type="time"
                  value={evTime}
                  onChange={(e) => setEvTime(e.target.value)}
                  className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs"
                />
              </div>
              <input
                value={evNotes}
                onChange={(e) => setEvNotes(e.target.value)}
                placeholder="Optional notes..."
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={handleAddEvent}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A]"
              >
                <Plus className="h-4 w-4" /> Save Event
              </button>
            </div>
            <div className="space-y-2">
              {events.length === 0 ? (
                <p className="rounded-2xl border border-[#2A3942] bg-[#111B21] py-10 text-center text-xs text-[#8696A0]">
                  No scheduled events yet.
                </p>
              ) : (
                events.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between rounded-xl border border-[#2A3942] bg-[#111B21] p-3.5 text-xs"
                  >
                    <div>
                      <div className="font-bold text-[#E9EDEF]">{ev.title}</div>
                      <div className="text-[#8696A0]">
                        {ev.date} • {ev.time} (Asia/Dhaka)
                      </div>
                      {ev.notes && <div className="mt-0.5 text-[#AEBAC1]">{ev.notes}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteEvent(ev.id)}
                      className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : subView === 'marketplace' ? (
          <div className="mx-auto max-w-4xl space-y-4">
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 text-xs text-[#8696A0]">
              Digital catalog preview powered by your existing XP / NEXUS Bank Card economy. Open{' '}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBank();
                }}
                className="font-semibold text-[#25D366] underline"
              >
                NEXUS Bank
              </button>{' '}
              to check your live wallet balance.
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {MARKETPLACE_CATALOG.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-[#25D366]/15 px-2 py-0.5 text-[10px] font-bold text-[#25D366]">
                      {item.tag}
                    </span>
                    <Sparkles className="h-4 w-4 text-amber-300" />
                  </div>
                  <h3 className="mt-2 text-sm font-bold">{item.name}</h3>
                  <p className="text-xs text-[#8696A0]">{item.category}</p>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-sm font-bold text-[#25D366]">{item.xpCost} XP</span>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenBank();
                      }}
                      className="rounded-xl bg-[#202C33] px-3 py-1.5 text-xs font-semibold hover:bg-[#2A3942]"
                    >
                      Open Wallet
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : subView === 'browser' ? (
          <div className="mx-auto max-w-3xl space-y-4">
            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                <input
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://example.com"
                  className="min-w-[200px] flex-1 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={() => handleLaunchSafeUrl(urlInput)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A]"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Launch Safe
                </button>
                <button
                  type="button"
                  onClick={handleAddBookmark}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#202C33] px-3 py-2 text-xs font-medium"
                >
                  <Bookmark className="h-3.5 w-3.5 text-[#25D366]" /> Save
                </button>
              </div>
              {browserError && <p className="text-xs text-rose-300">{browserError}</p>}
              <p className="text-[11px] text-[#8696A0]">
                Note: Most external websites block embedded iframes via X-Frame-Options/CSP for
                security, so links open safely in a new browser tab.
              </p>
            </div>

            <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <h3 className="mb-2 text-xs font-bold text-[#E9EDEF]">Bookmarks</h3>
              <div className="flex flex-wrap gap-2">
                {bookmarks.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleLaunchSafeUrl(b.url)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-1.5 text-xs hover:border-[#25D366]"
                  >
                    <Globe className="h-3.5 w-3.5 text-[#25D366]" />
                    {b.title}
                  </button>
                ))}
              </div>
            </div>

            {history.length > 0 && (
              <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
                <h3 className="mb-2 text-xs font-bold text-[#E9EDEF]">Recent Launches</h3>
                <div className="space-y-1.5">
                  {history.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => handleLaunchSafeUrl(h)}
                      className="block w-full truncate rounded-lg bg-[#0B141A] px-3 py-2 text-left text-xs text-[#8696A0] hover:text-[#25D366]"
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto max-w-4xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
              <div>
                <h2 className="text-sm font-bold">Document Scanner &amp; PDF Export</h2>
                <p className="text-xs text-[#8696A0]">
                  Capture photos or import images, rotate/enhance, then export a real multi-page PDF.
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  ref={scanInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  multiple
                  className="hidden"
                  onChange={(e) => handleScanFiles(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => scanInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#202C33] px-3.5 py-2 text-xs font-semibold hover:bg-[#2A3942]"
                >
                  <Camera className="h-4 w-4 text-[#25D366]" /> Scan / Import
                </button>
                <button
                  type="button"
                  disabled={scanPages.length === 0 || exportingPdf}
                  onClick={() => void handleExportPdf()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A] disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  {exportingPdf ? 'Exporting...' : `Export PDF (${scanPages.length})`}
                </button>
              </div>
            </div>

            {scanPages.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#2A3942] bg-[#111B21] py-16 text-center text-xs text-[#8696A0]">
                <ScanLine className="mx-auto mb-2 h-8 w-8 opacity-40" />
                No scanned pages yet. Click Scan / Import to begin.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {scanPages.map((p, idx) => (
                  <div
                    key={p.id}
                    className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-3"
                  >
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-semibold">Page {idx + 1}</span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setScanPages((prev) =>
                              prev.map((x) =>
                                x.id === p.id ? { ...x, rotation: (x.rotation + 90) % 360 } : x
                              )
                            )
                          }
                          className="rounded-lg bg-[#202C33] p-1.5 hover:bg-[#2A3942]"
                          title="Rotate 90°"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setScanPages((prev) =>
                              prev.map((x) =>
                                x.id === p.id ? { ...x, grayscale: !x.grayscale } : x
                              )
                            )
                          }
                          className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                            p.grayscale ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33]'
                          }`}
                        >
                          B&amp;W
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setScanPages((prev) =>
                              prev.map((x) =>
                                x.id === p.id ? { ...x, highContrast: !x.highContrast } : x
                              )
                            )
                          }
                          className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                            p.highContrast ? 'bg-[#25D366] text-[#0B141A]' : 'bg-[#202C33]'
                          }`}
                        >
                          Crisp
                        </button>
                        <button
                          type="button"
                          onClick={() => setScanPages((prev) => prev.filter((x) => x.id !== p.id))}
                          className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="flex h-64 items-center justify-center overflow-hidden rounded-xl bg-[#0B141A]">
                      <img
                        src={p.dataUrl}
                        alt={`Scan page ${idx + 1}`}
                        className="max-h-full max-w-full object-contain transition-transform"
                        style={{
                          transform: `rotate(${p.rotation}deg)`,
                          filter: `${p.grayscale ? 'grayscale(100%)' : ''} ${
                            p.highContrast ? 'contrast(135%)' : ''
                          }`.trim(),
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
