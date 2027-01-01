import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  Archive,
  ArrowLeft,
  CheckCircle2,
  FileText,
  Forward,
  Inbox,
  Loader2,
  Mail,
  MailOpen,
  PenSquare,
  RefreshCw,
  Reply,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../../services/apiClient';
import { useBackOverlay } from '../../contexts/NavigationContext';

type MailFolder = 'inbox' | 'sent' | 'drafts' | 'starred' | 'archive' | 'spam' | 'trash';

interface NexusMailIdentity {
  uid: string;
  address: string;
  displayName: string;
  createdAtMs: number;
}

interface NexusMailMessage {
  id: string;
  threadId: string;
  senderUid: string;
  senderAddress: string;
  senderName: string;
  toAddresses: string[];
  ccAddresses: string[];
  bccAddresses: string[];
  recipientUids: string[];
  subject: string;
  body: string;
  createdAtMs: number;
  readByUids: string[];
  starredByUids: string[];
  archivedByUids: string[];
  trashedByUids: string[];
  spamByUids: string[];
  isDraft?: boolean;
}

interface MailStatusResponse {
  ok: boolean;
  identity: NexusMailIdentity;
  unreadCount: number;
  providers: {
    internal: { enabled: boolean; status: string };
    gmail: { enabled: boolean; configured: boolean; message: string };
    externalSmtp: { enabled: boolean; configured: boolean; message: string };
  };
}

interface NexusUnifiedMailViewProps {
  isOpen: boolean;
  onClose: () => void;
  currentUid: string;
}

const FOLDERS: Array<{ id: MailFolder; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'starred', label: 'Starred', icon: Star },
  { id: 'sent', label: 'Sent', icon: Send },
  { id: 'drafts', label: 'Drafts', icon: FileText },
  { id: 'archive', label: 'Archive', icon: Archive },
  { id: 'spam', label: 'Spam', icon: AlertOctagon },
  { id: 'trash', label: 'Trash', icon: Trash2 },
];

export const NexusUnifiedMailView: React.FC<NexusUnifiedMailViewProps> = ({
  isOpen,
  onClose,
  currentUid,
}) => {
  useBackOverlay(isOpen, onClose, 'nexus_unified_mail');

  const [folder, setFolder] = useState<MailFolder>('inbox');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<MailStatusResponse | null>(null);
  const [messages, setMessages] = useState<NexusMailMessage[]>([]);
  const [directory, setDirectory] = useState<NexusMailIdentity[]>([]);
  const [selected, setSelected] = useState<NexusMailMessage | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  // Composer state
  const [composeOpen, setComposeOpen] = useState(false);
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [toInput, setToInput] = useState('');
  const [ccInput, setCcInput] = useState('');
  const [bccInput, setBccInput] = useState('');
  const [subjectInput, setSubjectInput] = useState('');
  const [bodyInput, setBodyInput] = useState('');
  const [replyThreadId, setReplyThreadId] = useState<string | undefined>(undefined);
  const [draftId, setDraftId] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3000);
  };

  const loadStatusAndDir = useCallback(async () => {
    try {
      const [sRes, dRes] = await Promise.all([
        apiFetch('/api/mail/status', { withAuth: true }),
        apiFetch('/api/mail/directory', { withAuth: true }),
      ]);
      const sData = await sRes.json();
      if (sRes.ok && sData.ok) setStatus(sData);
      const dData = await dRes.json();
      if (dRes.ok && dData.ok && Array.isArray(dData.directory)) setDirectory(dData.directory);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load mail identity.');
    }
  }, []);

  const loadMessages = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const qs = new URLSearchParams({ folder, ...(search.trim() ? { q: search.trim() } : {}) });
      const res = await apiFetch(`/api/mail/messages?${qs.toString()}`, { withAuth: true });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to fetch mail.');
      const list = Array.isArray(data.messages) ? (data.messages as NexusMailMessage[]) : [];
      setMessages(list);
      setSelected((prev) => (prev ? list.find((m) => m.id === prev.id) || null : null));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch messages.');
    } finally {
      setLoading(false);
    }
  }, [folder, search]);

  useEffect(() => {
    if (!isOpen) return;
    void loadStatusAndDir();
  }, [isOpen, loadStatusAndDir]);

  useEffect(() => {
    if (!isOpen) return;
    void loadMessages();
  }, [isOpen, loadMessages]);

  const handleAction = async (
    messageId: string,
    action: 'read' | 'unread' | 'star' | 'unstar' | 'archive' | 'unarchive' | 'trash' | 'restore' | 'spam'
  ) => {
    try {
      const res = await apiFetch('/api/mail/message/action', {
        method: 'POST',
        withAuth: true,
        body: JSON.stringify({ messageId, action }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Action failed.');
      await Promise.all([loadMessages(), loadStatusAndDir()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update message.');
    }
  };

  const openComposeNew = () => {
    setDraftId(undefined);
    setReplyThreadId(undefined);
    setToInput('');
    setCcInput('');
    setBccInput('');
    setSubjectInput('');
    setBodyInput('');
    setShowCcBcc(false);
    setComposeOpen(true);
  };

  const openReply = (msg: NexusMailMessage) => {
    setDraftId(undefined);
    setReplyThreadId(msg.threadId);
    setToInput(msg.senderAddress);
    setCcInput('');
    setBccInput('');
    setSubjectInput(msg.subject.startsWith('Re:') ? msg.subject : `Re: ${msg.subject}`);
    setBodyInput(`\n\n--- On ${new Date(msg.createdAtMs).toLocaleString()}, ${msg.senderName} wrote:\n${msg.body}`);
    setComposeOpen(true);
  };

  const openForward = (msg: NexusMailMessage) => {
    setDraftId(undefined);
    setReplyThreadId(undefined);
    setToInput('');
    setCcInput('');
    setBccInput('');
    setSubjectInput(msg.subject.startsWith('Fwd:') ? msg.subject : `Fwd: ${msg.subject}`);
    setBodyInput(`\n\n--- Forwarded message ---\nFrom: ${msg.senderName} <${msg.senderAddress}>\nDate: ${new Date(msg.createdAtMs).toLocaleString()}\nSubject: ${msg.subject}\n\n${msg.body}`);
    setComposeOpen(true);
  };

  const openDraft = (msg: NexusMailMessage) => {
    setDraftId(msg.id);
    setReplyThreadId(msg.threadId);
    setToInput(msg.toAddresses.join(', '));
    setCcInput(msg.ccAddresses.join(', '));
    setBccInput(msg.bccAddresses.join(', '));
    setSubjectInput(msg.subject === '(No Subject)' ? '' : msg.subject);
    setBodyInput(msg.body);
    setShowCcBcc(msg.ccAddresses.length > 0 || msg.bccAddresses.length > 0);
    setComposeOpen(true);
  };

  const handleSend = async (asDraft: boolean) => {
    setSending(true);
    setErrorMsg('');
    try {
      const res = await apiFetch('/api/mail/send', {
        method: 'POST',
        withAuth: true,
        body: JSON.stringify({
          to: toInput,
          cc: ccInput,
          bcc: bccInput,
          subject: subjectInput,
          body: bodyInput,
          threadId: replyThreadId,
          isDraft: asDraft,
          draftId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Send failed.');
      setComposeOpen(false);
      showToast(asDraft ? 'Saved to Drafts' : 'Message sent via NEXUS Mail');
      await Promise.all([loadMessages(), loadStatusAndDir()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send email.');
    } finally {
      setSending(false);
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
            onClick={onClose}
            aria-label="Close NEXUS Mail"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-[#202C33]"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-[#25D366] shrink-0" />
              <h1 className="truncate text-base font-bold">NEXUS Unified Mail Pro</h1>
            </div>
            <p className="truncate text-[11px] text-[#8696A0]">
              {status?.identity?.address || 'Loading identity...'}
              {typeof status?.unreadCount === 'number' ? ` • ${status.unreadCount} unread` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void Promise.all([loadStatusAndDir(), loadMessages()])}
            aria-label="Refresh inbox"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#2A3942] bg-[#202C33] hover:bg-[#2A3942]"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={openComposeNew}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-2 text-xs font-bold text-[#0B141A] hover:bg-[#1FD060]"
          >
            <PenSquare className="h-4 w-4" />
            <span className="hidden sm:inline">Compose</span>
          </button>
        </div>
      </header>

      {/* Honest Provider Status Strip */}
      {status && (!status.providers.gmail.configured || !status.providers.externalSmtp.configured) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[#2A3942] bg-[#182229] px-4 py-2 text-[11px] text-amber-200">
          <span className="inline-flex items-center gap-1.5 text-[#25D366]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Internal NEXUS Mail: Connected
          </span>
          {!status.providers.gmail.configured && (
            <span className="inline-flex items-center gap-1 text-amber-300">
              <ShieldAlert className="h-3.5 w-3.5" />
              Gmail Sync requires Google OAuth setup (no fake emails shown)
            </span>
          )}
          {!status.providers.externalSmtp.configured && (
            <span className="inline-flex items-center gap-1 text-[#8696A0]">
              External SMTP delivery awaits SMTP credentials
            </span>
          )}
        </div>
      )}

      {toastMsg && (
        <div className="bg-[#25D366] px-4 py-1.5 text-center text-xs font-bold text-[#0B141A]">
          {toastMsg}
        </div>
      )}
      {errorMsg && (
        <div className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row safe-x safe-bottom">
        {/* Folders Sidebar */}
        <aside className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#2A3942] bg-[#111B21] p-2 md:w-48 md:flex-col md:border-b-0 md:border-r md:p-3">
          {FOLDERS.map((f) => {
            const Icon = f.icon;
            const active = folder === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setFolder(f.id);
                  setSelected(null);
                }}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#25D366]/15 text-[#25D366]'
                    : 'text-[#8696A0] hover:bg-[#202C33] hover:text-[#E9EDEF]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{f.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Message List */}
        <section
          className={`${
            selected ? 'hidden md:flex' : 'flex'
          } min-h-0 w-full flex-col border-r border-[#2A3942] md:w-80 lg:w-96`}
        >
          <div className="border-b border-[#2A3942] p-3">
            <div className="flex items-center gap-2 rounded-xl border border-[#2A3942] bg-[#111B21] px-3 py-2">
              <Search className="h-4 w-4 text-[#8696A0]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${folder}...`}
                className="w-full bg-transparent text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-12 text-xs text-[#8696A0]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#25D366]" />
                Loading {folder}...
              </div>
            ) : messages.length === 0 ? (
              <div className="px-6 py-16 text-center text-xs text-[#8696A0]">
                <Inbox className="mx-auto mb-2 h-8 w-8 opacity-40" />
                <p>No messages in {folder}.</p>
                {folder === 'inbox' && (
                  <button
                    type="button"
                    onClick={openComposeNew}
                    className="mt-3 text-[#25D366] underline"
                  >
                    Send your first NEXUS Mail
                  </button>
                )}
              </div>
            ) : (
              messages.map((m) => {
                const isRead = m.readByUids.includes(currentUid);
                const isStarred = m.starredByUids.includes(currentUid);
                const active = selected?.id === m.id;
                return (
                  <div
                    key={m.id}
                    onClick={() => {
                      if (m.isDraft) {
                        openDraft(m);
                        return;
                      }
                      setSelected(m);
                      if (!isRead) void handleAction(m.id, 'read');
                    }}
                    className={`cursor-pointer border-b border-[#2A3942]/60 px-4 py-3 transition-colors ${
                      active ? 'bg-[#202C33]' : 'hover:bg-[#111B21]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`truncate text-xs ${
                          isRead ? 'text-[#AEBAC1]' : 'font-bold text-[#E9EDEF]'
                        }`}
                      >
                        {folder === 'sent'
                          ? `To: ${m.toAddresses[0] || '(Draft)'}`
                          : m.senderName || m.senderAddress}
                      </span>
                      <span className="shrink-0 text-[10px] text-[#8696A0]">
                        {new Date(m.createdAtMs).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      {!isRead && <span className="h-2 w-2 shrink-0 rounded-full bg-[#25D366]" />}
                      <span
                        className={`truncate text-xs ${
                          isRead ? 'text-[#E9EDEF]/85' : 'font-semibold text-[#E9EDEF]'
                        }`}
                      >
                        {m.subject}
                      </span>
                      {isStarred && <Star className="ml-auto h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-[#8696A0]">{m.body}</p>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Reading Pane */}
        <main className={`${selected ? 'flex' : 'hidden md:flex'} min-h-0 flex-1 flex-col bg-[#0B141A]`}>
          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-[#8696A0]">
              <MailOpen className="mb-3 h-10 w-10 opacity-30" />
              <p className="text-sm font-medium text-[#E9EDEF]/70">Select a message to read</p>
              <p className="mt-1 text-xs">
                Internal NEXUS Mail uses verified Firebase Auth identity.
              </p>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2A3942] bg-[#111B21] px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="inline-flex items-center gap-1 text-xs text-[#8696A0] md:hidden"
                >
                  <ArrowLeft className="h-4 w-4" /> Back
                </button>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void handleAction(
                        selected.id,
                        selected.starredByUids.includes(currentUid) ? 'unstar' : 'star'
                      )
                    }
                    className="rounded-lg p-2 hover:bg-[#202C33]"
                    title="Star / Unstar"
                  >
                    <Star
                      className={`h-4 w-4 ${
                        selected.starredByUids.includes(currentUid)
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-[#8696A0]'
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleAction(
                        selected.id,
                        selected.readByUids.includes(currentUid) ? 'unread' : 'read'
                      )
                    }
                    className="rounded-lg p-2 text-[#8696A0] hover:bg-[#202C33]"
                    title="Toggle Read/Unread"
                  >
                    <Mail className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleAction(
                        selected.id,
                        selected.archivedByUids.includes(currentUid) ? 'unarchive' : 'archive'
                      )
                    }
                    className="rounded-lg p-2 text-[#8696A0] hover:bg-[#202C33]"
                    title="Archive"
                  >
                    <Archive className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAction(selected.id, 'spam')}
                    className="rounded-lg p-2 text-[#8696A0] hover:bg-[#202C33]"
                    title="Mark Spam"
                  >
                    <AlertOctagon className="h-4 w-4" />
                  </button>
                  {folder === 'trash' || folder === 'spam' ? (
                    <button
                      type="button"
                      onClick={() => void handleAction(selected.id, 'restore')}
                      className="rounded-lg p-2 text-[#25D366] hover:bg-[#202C33]"
                      title="Restore"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleAction(selected.id, 'trash')}
                      className="rounded-lg p-2 text-rose-400 hover:bg-[#202C33]"
                      title="Move to Trash"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5">
                <h2 className="text-lg font-bold text-[#E9EDEF]">{selected.subject}</h2>
                <div className="mt-3 rounded-xl border border-[#2A3942] bg-[#111B21] p-3 text-xs text-[#8696A0]">
                  <div>
                    <span className="font-semibold text-[#E9EDEF]">{selected.senderName}</span>{' '}
                    &lt;{selected.senderAddress}&gt;
                  </div>
                  <div className="mt-1">To: {selected.toAddresses.join(', ')}</div>
                  {selected.ccAddresses.length > 0 && (
                    <div className="mt-0.5">CC: {selected.ccAddresses.join(', ')}</div>
                  )}
                  {selected.bccAddresses.length > 0 && (
                    <div className="mt-0.5">BCC: {selected.bccAddresses.join(', ')}</div>
                  )}
                  <div className="mt-1 text-[11px]">
                    {new Date(selected.createdAtMs).toLocaleString()}
                  </div>
                </div>
                <div className="mt-5 whitespace-pre-wrap text-sm leading-relaxed text-[#E9EDEF]/90">
                  {selected.body}
                </div>
                <div className="mt-6 flex gap-2">
                  <button
                    type="button"
                    onClick={() => openReply(selected)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#202C33] px-3.5 py-2 text-xs font-semibold hover:bg-[#2A3942]"
                  >
                    <Reply className="h-4 w-4 text-[#25D366]" /> Reply
                  </button>
                  <button
                    type="button"
                    onClick={() => openForward(selected)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#202C33] px-3.5 py-2 text-xs font-semibold hover:bg-[#2A3942]"
                  >
                    <Forward className="h-4 w-4 text-[#25D366]" /> Forward
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Compose Modal */}
      {composeOpen && (
        <div className="fixed inset-0 z-[1220] flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4">
          <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-3xl border border-[#2A3942] bg-[#111B21] sm:rounded-3xl">
            <div className="flex items-center justify-between border-b border-[#2A3942] px-5 py-3.5">
              <h3 className="text-sm font-bold text-[#E9EDEF]">New NEXUS Mail</h3>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="rounded-full p-1.5 hover:bg-[#202C33]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-[#8696A0]">
                  <span>To (comma-separated)</span>
                  <button
                    type="button"
                    onClick={() => setShowCcBcc((s) => !s)}
                    className="text-[#25D366]"
                  >
                    {showCcBcc ? 'Hide CC/BCC' : 'Add CC/BCC'}
                  </button>
                </div>
                <input
                  value={toInput}
                  onChange={(e) => setToInput(e.target.value)}
                  placeholder="friend@nexusmail.local"
                  className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-[#E9EDEF]"
                />
                {directory.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[10px] text-[#8696A0]">
                      <Users className="h-3 w-3" /> Directory:
                    </span>
                    {directory.slice(0, 6).map((d) => (
                      <button
                        key={d.uid}
                        type="button"
                        onClick={() =>
                          setToInput((prev) =>
                            prev.trim() ? `${prev.trim()}, ${d.address}` : d.address
                          )
                        }
                        className="rounded-md bg-[#202C33] px-2 py-0.5 text-[10px] text-[#E9EDEF] hover:bg-[#2A3942]"
                      >
                        {d.displayName} ({d.address})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {showCcBcc && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    value={ccInput}
                    onChange={(e) => setCcInput(e.target.value)}
                    placeholder="CC addresses..."
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-[#E9EDEF]"
                  />
                  <input
                    value={bccInput}
                    onChange={(e) => setBccInput(e.target.value)}
                    placeholder="BCC addresses..."
                    className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-[#E9EDEF]"
                  />
                </div>
              )}

              <input
                value={subjectInput}
                onChange={(e) => setSubjectInput(e.target.value)}
                placeholder="Subject"
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-xs text-[#E9EDEF]"
              />
              <textarea
                value={bodyInput}
                onChange={(e) => setBodyInput(e.target.value)}
                rows={8}
                placeholder="Write your message..."
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2.5 text-xs text-[#E9EDEF]"
              />
            </div>
            <div className="flex items-center justify-between border-t border-[#2A3942] px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleSend(true)}
                className="rounded-xl border border-[#2A3942] bg-[#202C33] px-3.5 py-2 text-xs font-medium hover:bg-[#2A3942] disabled:opacity-50"
              >
                Save Draft
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleSend(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-[#0B141A] hover:bg-[#1FD060] disabled:opacity-50"
              >
                {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Send Mail
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
