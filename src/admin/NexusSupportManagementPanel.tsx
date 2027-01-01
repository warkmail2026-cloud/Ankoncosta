import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BarChart3,
  BookOpen,
  Headphones,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Send,
  Share2,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_SUPPORT_CENTER_CONFIG,
  SUPPORT_FAQ_CATEGORIES,
  SUPPORT_TICKET_STATUS_LABELS,
  type SupportAdminAnalyticsResponse,
  type SupportCategoryConfig,
  type SupportCenterConfig,
  type SupportFaqCategoryId,
  type SupportFaqItem,
  type SupportTicketItem,
  type SupportTicketPriority,
  type SupportTicketStatus,
  addTicketReply,
  deleteSupportFaqItem,
  fetchAdminSupportAnalytics,
  fetchSupportCenterConfig,
  saveSupportCenterConfig,
  saveSupportFaqItem,
  subscribeAllSupportTicketsAdmin,
  subscribeSupportFaqs,
  updateSupportTicketAdmin,
} from '../services/supportCenterService';
import { SocialBrandIcon } from '../components/SocialBrandIcons';
import {
  SUPPORT_ACCENT_COLOR_OPTIONS,
  SUPPORT_CATEGORY_ICON_OPTIONS,
  SupportCategoryIcon,
} from '../components/SupportCategoryIcon';

export interface NexusSupportManagementPanelProps {
  adminUid: string;
  adminName: string;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void>;
}

type AdminTabId = 'settings' | 'categories' | 'tickets' | 'social' | 'faqs' | 'analytics';

export const NexusSupportManagementPanel: React.FC<NexusSupportManagementPanelProps> = ({
  adminUid,
  adminName,
  onAuditLog,
}) => {
  const [tab, setTab] = useState<AdminTabId>('categories');
  const [cfg, setCfg] = useState<SupportCenterConfig>(DEFAULT_SUPPORT_CENTER_CONFIG);
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [faqs, setFaqs] = useState<SupportFaqItem[]>([]);
  const [analytics, setAnalytics] = useState<SupportAdminAnalyticsResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  // Add custom category form
  const [newCatTitle, setNewCatTitle] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newCatIcon, setNewCatIcon] = useState<string>('sparkles');
  const [newCatColor, setNewCatColor] = useState<string>('#25D366');
  const [newCatSubs, setNewCatSubs] = useState('');
  const [subInputs, setSubInputs] = useState<Record<string, string>>({});

  // New FAQ form
  const [faqCat, setFaqCat] = useState<SupportFaqCategoryId>('updates_apk');
  const [faqQ, setFaqQ] = useState('');
  const [faqA, setFaqA] = useState('');

  const loadAnalytics = useCallback(async () => {
    try {
      const data = await fetchAdminSupportAnalytics();
      setAnalytics(data);
    } catch {
      setAnalytics(null);
    }
  }, []);

  useEffect(() => {
    void fetchSupportCenterConfig().then(setCfg);
    const unsubTickets = subscribeAllSupportTicketsAdmin(setTickets);
    const unsubFaqs = subscribeSupportFaqs(setFaqs, true);
    void loadAnalytics();
    return () => {
      unsubTickets();
      unsubFaqs();
    };
  }, [loadAnalytics]);

  const handleSaveConfig = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await saveSupportCenterConfig(cfg);
      setNotice({ ok: true, msg: 'Support Center configuration saved.' });
      void onAuditLog?.('support_center_config', 'app_config/support_center', 'Updated settings/social links');
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!faqQ.trim() || !faqA.trim()) return;
    await saveSupportFaqItem({
      category: faqCat,
      question: faqQ,
      answer: faqA,
      keywords: faqQ.split(/\s+/).slice(0, 6),
      published: true,
      order: faqs.length + 1,
    });
    setFaqQ('');
    setFaqA('');
    setNotice({ ok: true, msg: 'FAQ article added.' });
  };

  const selectedTicket = tickets.find((t) => t.id === selectedTicketId) || null;

  return (
    <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-5 space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Headphones className="w-4 h-4 text-[#25D366]" />
            NEXUS SUPPORT MANAGEMENT
          </h3>
          <p className="text-[11px] text-[#8696A0]">
            Manage 20+ Support Categories &amp; logos, subcategories, 9 official social/contact channels, tickets, FAQs &amp; analytics.
          </p>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: 'categories', label: `Categories (${cfg.categories.length})`, icon: LayoutGrid },
              { id: 'social', label: 'Social Logos (9)', icon: Share2 },
              { id: 'settings', label: 'System', icon: Activity },
              { id: 'tickets', label: `Tickets (${tickets.length})`, icon: Ticket },
              { id: 'faqs', label: `FAQs (${faqs.length})`, icon: BookOpen },
              { id: 'analytics', label: 'Analytics', icon: BarChart3 },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
                  tab === item.id
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-[#202C33] text-[#AEBAC1] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div
          className={`p-2.5 rounded-xl text-xs font-semibold ${
            notice.ok
              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
              : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
          }`}
        >
          {notice.msg}
        </div>
      )}

      {tab === 'categories' && (
        <div className="space-y-4 text-xs">
          {/* Add New Custom Category */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const title = newCatTitle.trim();
              if (!title) return;
              const slug = title
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '_')
                .replace(/^_+|_+$/g, '')
                .slice(0, 32);
              const newId = `custom_${slug || 'cat'}_${Date.now().toString(36)}`;
              const created: SupportCategoryConfig = {
                id: newId,
                title,
                description: newCatDesc.trim() || 'Dedicated support resources and direct assistance',
                iconKey: newCatIcon,
                accentColor: newCatColor,
                enabled: true,
                order: cfg.categories.length + 1,
                isCustom: true,
                destination: 'category_detail',
                ticketCategory: slug || newId,
                subcategories: newCatSubs
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .slice(0, 12),
              };
              setCfg({ ...cfg, categories: [...cfg.categories, created] });
              setNewCatTitle('');
              setNewCatDesc('');
              setNewCatSubs('');
              setNotice({ ok: true, msg: `Added "${title}". Click "Save All Categories" to publish live.` });
            }}
            className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-bold text-white flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-[#25D366]" /> Add Custom Support Category
              </span>
              <span className="text-[10px] text-[#8696A0]">Live synced to user Support Center</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              <input
                type="text"
                required
                placeholder="Category name"
                value={newCatTitle}
                onChange={(e) => setNewCatTitle(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
              />
              <input
                type="text"
                placeholder="Short description"
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
              />
              <select
                value={newCatIcon}
                onChange={(e) => setNewCatIcon(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
              >
                {SUPPORT_CATEGORY_ICON_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    Icon: {opt.label}
                  </option>
                ))}
              </select>
              <select
                value={newCatColor}
                onChange={(e) => setNewCatColor(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
              >
                {SUPPORT_ACCENT_COLOR_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    Accent: {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                placeholder="Subcategories (comma-separated, e.g. Setup, Errors, Refunds)"
                value={newCatSubs}
                onChange={(e) => setNewCatSubs(e.target.value)}
                className="flex-1 h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
              />
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-[#202C33] hover:bg-[#2A3942] border border-[#25D366]/40 text-[#25D366] font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" /> Add Category
              </button>
            </div>
          </form>

          {/* Save Bar */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] text-[#8696A0]">
              {cfg.categories.filter((c) => c.enabled).length} of {cfg.categories.length} categories enabled
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveConfig()}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] font-bold inline-flex items-center gap-1.5"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save All Categories
            </button>
          </div>

          {/* Independent Editable Category Cards */}
          <div className="space-y-2.5">
            {cfg.categories.map((cat, idx) => {
              const updateCategory = (patch: Partial<SupportCategoryConfig>) => {
                const next = [...cfg.categories];
                next[idx] = { ...cat, ...patch };
                setCfg({ ...cfg, categories: next });
              };
              const moveCategory = (delta: number) => {
                const target = idx + delta;
                if (target < 0 || target >= cfg.categories.length) return;
                const next = [...cfg.categories];
                const [item] = next.splice(idx, 1);
                next.splice(target, 0, item);
                setCfg({
                  ...cfg,
                  categories: next.map((c, i) => ({ ...c, order: i + 1 })),
                });
              };
              const deleteCategory = () => {
                const next = cfg.categories.filter((_, i) => i !== idx);
                setCfg({
                  ...cfg,
                  categories: next.map((c, i) => ({ ...c, order: i + 1 })),
                });
              };
              const addSub = () => {
                const val = (subInputs[cat.id] || '').trim();
                if (!val || cat.subcategories.includes(val)) return;
                updateCategory({ subcategories: [...cat.subcategories, val].slice(0, 12) });
                setSubInputs((prev) => ({ ...prev, [cat.id]: '' }));
              };

              return (
                <div
                  key={cat.id}
                  className={`rounded-xl bg-[#0B141A] border p-3.5 space-y-2.5 ${
                    cat.enabled ? 'border-[#2A3942]' : 'border-rose-500/30 opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-[10px] font-bold text-[#8696A0] tabular-nums w-5">
                        {idx + 1}.
                      </span>
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: `${cat.accentColor}22`,
                          color: cat.accentColor,
                          border: `1px solid ${cat.accentColor}44`,
                        }}
                      >
                        <SupportCategoryIcon iconKey={cat.iconKey} className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{cat.title}</p>
                        <p className="text-[10px] text-[#8696A0]">
                          {cat.isCustom ? 'Custom Category' : 'Built-in Category'} · Destination: {cat.destination}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => moveCategory(-1)}
                        disabled={idx === 0}
                        className="p-1.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-[#AEBAC1] hover:text-white disabled:opacity-35"
                        aria-label="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveCategory(1)}
                        disabled={idx === cfg.categories.length - 1}
                        className="p-1.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-[#AEBAC1] hover:text-white disabled:opacity-35"
                        aria-label="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#111B21] border border-[#2A3942] cursor-pointer text-[11px] font-semibold">
                        <input
                          type="checkbox"
                          checked={cat.enabled}
                          onChange={(e) => updateCategory({ enabled: e.target.checked })}
                          className="accent-[#25D366]"
                        />
                        <span className={cat.enabled ? 'text-[#25D366]' : 'text-[#8696A0]'}>
                          {cat.enabled ? 'On' : 'Off'}
                        </span>
                      </label>
                      {cat.isCustom && (
                        <button
                          type="button"
                          onClick={deleteCategory}
                          className="p-1.5 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25"
                          aria-label="Delete custom category"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    <input
                      type="text"
                      value={cat.title}
                      onChange={(e) => updateCategory({ title: e.target.value })}
                      placeholder="Category title"
                      className="h-8 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
                    />
                    <input
                      type="text"
                      value={cat.description}
                      onChange={(e) => updateCategory({ description: e.target.value })}
                      placeholder="Category description"
                      className="h-8 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
                    />
                    <select
                      value={cat.iconKey}
                      onChange={(e) => updateCategory({ iconKey: e.target.value })}
                      className="h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
                    >
                      {SUPPORT_CATEGORY_ICON_OPTIONS.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={cat.accentColor}
                      onChange={(e) => updateCategory({ accentColor: e.target.value })}
                      className="h-8 px-2 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
                    >
                      {SUPPORT_ACCENT_COLOR_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Subcategories Editor */}
                  <div className="space-y-1.5 pt-0.5">
                    <div className="flex flex-wrap gap-1.5">
                      {cat.subcategories.map((sub) => (
                        <span
                          key={sub}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-[10px] text-[#AEBAC1]"
                        >
                          {sub}
                          <button
                            type="button"
                            onClick={() =>
                              updateCategory({
                                subcategories: cat.subcategories.filter((x) => x !== sub),
                              })
                            }
                            className="hover:text-rose-400"
                            aria-label={`Remove ${sub}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={subInputs[cat.id] || ''}
                        onChange={(e) =>
                          setSubInputs((prev) => ({ ...prev, [cat.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addSub();
                          }
                        }}
                        placeholder="Add subcategory topic..."
                        className="flex-1 h-7 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-[11px] text-white"
                      />
                      <button
                        type="button"
                        onClick={addSub}
                        className="h-7 px-2.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-bold text-[#25D366]"
                      >
                        + Topic
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveConfig()}
            className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] font-bold inline-flex items-center gap-1.5"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save All Categories
          </button>
        </div>
      )}

      {tab === 'settings' && (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.supportEnabled}
                onChange={(e) => setCfg({ ...cfg, supportEnabled: e.target.checked })}
                className="accent-[#25D366]"
              />
              <span className="text-white font-semibold">Support Center Enabled</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.aiSupportEnabled}
                onChange={(e) => setCfg({ ...cfg, aiSupportEnabled: e.target.checked })}
                className="accent-[#25D366]"
              />
              <span className="text-white font-semibold">AI Support Enabled</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.humanSupportEnabled}
                onChange={(e) => setCfg({ ...cfg, humanSupportEnabled: e.target.checked })}
                className="accent-[#25D366]"
              />
              <span className="text-white font-semibold">Live Human Support Enabled</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-[#8696A0] font-semibold">Human Support Status</span>
              <select
                value={cfg.humanOnlineStatus}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    humanOnlineStatus: e.target.value as SupportCenterConfig['humanOnlineStatus'],
                  })
                }
                className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              >
                <option value="auto">Schedule-based</option>
                <option value="online">Online Now</option>
                <option value="offline">Offline</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[#8696A0] font-semibold">Support Hours</span>
              <input
                type="text"
                value={cfg.supportHoursText}
                onChange={(e) => setCfg({ ...cfg, supportHoursText: e.target.value })}
                className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#8696A0] font-semibold">Support Email</span>
              <input
                type="email"
                value={cfg.supportEmail}
                onChange={(e) => setCfg({ ...cfg, supportEmail: e.target.value })}
                className="w-full h-9 px-3 rounded-xl bg-[#0B141A] border border-[#2A3942] text-white"
              />
            </label>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveConfig()}
            className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Support Settings
          </button>
        </div>
      )}

      {tab === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
            {tickets.length === 0 ? (
              <p className="text-[#8696A0] py-6 text-center">No support tickets yet.</p>
            ) : (
              tickets.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTicketId(t.id)}
                  className={`w-full text-left p-3 rounded-xl border ${
                    selectedTicketId === t.id
                      ? 'bg-[#182229] border-[#25D366]/50'
                      : 'bg-[#0B141A] border-[#2A3942]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white truncate">{t.subject}</span>
                    <span className="px-2 py-0.5 rounded bg-[#202C33] text-[#25D366] text-[10px] font-bold shrink-0">
                      {SUPPORT_TICKET_STATUS_LABELS[t.status] || t.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#8696A0] mt-1 truncate">
                    {t.userName} · {t.priority.toUpperCase()} {t.isBugReport ? '· BUG' : ''}
                  </p>
                </button>
              ))
            )}
          </div>

          {selectedTicket ? (
            <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-4 space-y-3">
              <div>
                <h4 className="font-bold text-white">{selectedTicket.subject}</h4>
                <p className="text-[11px] text-[#8696A0]">{selectedTicket.userName} ({selectedTicket.userEmail})</p>
                <p className="text-[#AEBAC1] mt-2 whitespace-pre-line">{selectedTicket.description}</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={selectedTicket.status}
                  onChange={(e) =>
                    void updateSupportTicketAdmin({
                      ticketId: selectedTicket.id,
                      status: e.target.value as SupportTicketStatus,
                    })
                  }
                  className="h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
                >
                  {Object.entries(SUPPORT_TICKET_STATUS_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  value={selectedTicket.priority}
                  onChange={(e) =>
                    void updateSupportTicketAdmin({
                      ticketId: selectedTicket.id,
                      priority: e.target.value as SupportTicketPriority,
                    })
                  }
                  className="h-9 px-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write official reply..."
                  className="flex-1 h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!replyText.trim()) return;
                    await addTicketReply({
                      ticketId: selectedTicket.id,
                      senderRole: 'admin',
                      senderUid: adminUid,
                      senderName: adminName,
                      text: replyText,
                      nextStatus: 'waiting_for_user',
                    });
                    setReplyText('');
                    setNotice({ ok: true, msg: 'Official reply sent.' });
                  }}
                  className="px-3.5 rounded-lg bg-[#25D366] text-[#0B141A] font-bold inline-flex items-center gap-1"
                >
                  <Send className="w-3.5 h-3.5" /> Reply
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-6 text-center text-[#8696A0]">
              Select a ticket to inspect, update status, or reply.
            </div>
          )}
        </div>
      )}

      {tab === 'social' && (
        <div className="space-y-3 text-xs">
          <p className="text-[11px] text-[#8696A0]">
            Configure all 9 official social &amp; contact channels with authentic brand logos. For Email, enter an address (e.g. support@domain.com); for Phone Call, enter a number with country code (e.g. +8801XXXXXXXXX).
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {cfg.socialLinks.map((link, idx) => (
              <div key={link.id} className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[#111B21] border border-[#2A3942] flex items-center justify-center shrink-0">
                      <SocialBrandIcon platform={link.id} className="w-5 h-5" />
                    </div>
                    <input
                      type="text"
                      value={link.title}
                      onChange={(e) => {
                        const next = [...cfg.socialLinks];
                        next[idx] = { ...link, title: e.target.value };
                        setCfg({ ...cfg, socialLinks: next });
                      }}
                      className="font-bold text-white bg-transparent border-b border-transparent focus:border-[#25D366]/60 focus:outline-none truncate"
                    />
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-[#AEBAC1] shrink-0">
                    <input
                      type="checkbox"
                      checked={link.enabled}
                      onChange={(e) => {
                        const next = [...cfg.socialLinks];
                        next[idx] = { ...link, enabled: e.target.checked };
                        setCfg({ ...cfg, socialLinks: next });
                      }}
                      className="accent-[#25D366]"
                    />
                    Visible
                  </label>
                </div>
                <input
                  type="text"
                  value={link.description}
                  placeholder="Card description"
                  onChange={(e) => {
                    const next = [...cfg.socialLinks];
                    next[idx] = { ...link, description: e.target.value };
                    setCfg({ ...cfg, socialLinks: next });
                  }}
                  className="w-full h-8 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-[11px] text-[#AEBAC1]"
                />
                <input
                  type="text"
                  value={link.url}
                  placeholder={
                    link.id === 'email'
                      ? 'mailto:support@yourdomain.com'
                      : link.id === 'phone'
                        ? '+8801XXXXXXXXX'
                        : 'https://...'
                  }
                  onChange={(e) => {
                    const next = [...cfg.socialLinks];
                    next[idx] = { ...link, url: e.target.value };
                    setCfg({ ...cfg, socialLinks: next });
                  }}
                  className="w-full h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
                />
              </div>
            ))}
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveConfig()}
            className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] font-bold inline-flex items-center gap-1.5"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save All 9 Official Brand Cards
          </button>
        </div>
      )}

      {tab === 'faqs' && (
        <div className="space-y-3 text-xs">
          <form onSubmit={handleCreateFaq} className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3.5 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                value={faqCat}
                onChange={(e) => setFaqCat(e.target.value as SupportFaqCategoryId)}
                className="h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
              >
                {SUPPORT_FAQ_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="Question"
                value={faqQ}
                onChange={(e) => setFaqQ(e.target.value)}
                className="h-9 px-3 rounded-lg bg-[#111B21] border border-[#2A3942] text-white"
              />
            </div>
            <textarea
              rows={2}
              required
              placeholder="Answer"
              value={faqA}
              onChange={(e) => setFaqA(e.target.value)}
              className="w-full p-2.5 rounded-lg bg-[#111B21] border border-[#2A3942] text-white resize-none"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-[#25D366] text-[#0B141A] font-bold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add FAQ Item
            </button>
          </form>

          <div className="space-y-1.5 max-h-64 overflow-y-auto">
            {faqs.map((f) => (
              <div
                key={f.id}
                className="p-3 rounded-xl bg-[#0B141A] border border-[#2A3942] flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-bold text-white">{f.question}</p>
                  <p className="text-[11px] text-[#8696A0] mt-0.5 line-clamp-2">{f.answer}</p>
                </div>
                {!f.id.startsWith('faq_') && (
                  <button
                    type="button"
                    onClick={() => void deleteSupportFaqItem(f.id)}
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 shrink-0"
                    aria-label="Delete FAQ"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'analytics' && (
        <div className="space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-white">Real Support Center Analytics</span>
            <button
              type="button"
              onClick={() => void loadAnalytics()}
              className="px-3 py-1 rounded-lg bg-[#202C33] text-white inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> Refresh
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3">
              <p className="text-[10px] uppercase text-[#8696A0]">Total Tickets</p>
              <p className="text-lg font-bold text-white tabular-nums">{tickets.length}</p>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3">
              <p className="text-[10px] uppercase text-[#8696A0]">Open Tickets</p>
              <p className="text-lg font-bold text-sky-400 tabular-nums">
                {tickets.filter((t) => t.status === 'open' || t.status === 'pending').length}
              </p>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3">
              <p className="text-[10px] uppercase text-[#8696A0]">Social Clicks</p>
              <p className="text-lg font-bold text-[#25D366] tabular-nums">
                {analytics?.totalSocialClicks ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3">
              <p className="text-[10px] uppercase text-[#8696A0]">AI Replies</p>
              <p className="text-lg font-bold text-amber-300 tabular-nums">
                {analytics?.aiRuntimeTotals.successCount ?? 0}
              </p>
            </div>
          </div>
          {analytics && (
            <div className="rounded-xl bg-[#0B141A] border border-[#2A3942] p-3 text-[11px] text-[#AEBAC1]">
              Overall Probed Service Status:{' '}
              <strong className="text-white uppercase">{analytics.overallServiceStatus}</strong> · Diagnostics Sanitized:{' '}
              <strong className="text-white">{analytics.diagnosticsSubmittedCount}</strong>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
