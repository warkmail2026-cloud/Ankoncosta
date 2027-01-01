import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Globe,
  Loader2,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  AdminQrCodeRecord,
  AdminQrCodeType,
  AdminUser,
  Community,
} from '../types';
import {
  buildAdminQrToken,
  buildQrLinkForToken,
  createAdminQrCode,
  deleteAdminQrCode,
  generateQrDataUrl,
  renderBrandedQrPngDataUrl,
  subscribeAdminQrCodes,
  toggleAdminQrCodeActive,
} from '../services/qrConnectService';
import { performAdminQrUserAction } from '../services/nextGenService';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';

interface QrAdminPanelProps {
  adminUid: string;
  users: AdminUser[];
  communities: Community[];
  onAuditLog: (action: string, target: string, details: string) => void;
}

export const QrAdminPanel: React.FC<QrAdminPanelProps> = ({
  adminUid,
  users,
  communities,
  onAuditLog,
}) => {
  const [records, setRecords] = useState<AdminQrCodeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [qrType, setQrType] = useState<AdminQrCodeType>('official_nexus');
  const [targetId, setTargetId] = useState('nexus_official');
  const [title, setTitle] = useState('NEXUS CHAT X Official');
  const [subtitle, setSubtitle] = useState('Verified Official Nexus Connect Portal');
  const [badgeLabel, setBadgeLabel] = useState('OFFICIAL NEXUS');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [qrActionError, setQrActionError] = useState('');
  const [confirmQrAction, setConfirmQrAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'danger' | 'warning';
    run: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [userQrTargetUid, setUserQrTargetUid] = useState('');
  const [userQrBusy, setUserQrBusy] = useState(false);
  const [userQrStatusMsg, setUserQrStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const unsub = subscribeAdminQrCodes((list) => {
      setRecords(list);
      setLoading(false);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    let cancelled = false;
    records.forEach((rec) => {
      if (qrMap[rec.id]) return;
      const link = buildQrLinkForToken(buildAdminQrToken(rec.type, rec.id));
      void generateQrDataUrl(link, 220)
        .then((url) => {
          if (!cancelled) {
            setQrMap((prev) => ({ ...prev, [rec.id]: url }));
          }
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, [records, qrMap]);

  const handleTypeSelect = (next: AdminQrCodeType) => {
    setQrType(next);
    setError(null);
    if (next === 'official_nexus') {
      setTargetId('nexus_official');
      setTitle('NEXUS CHAT X Official');
      setSubtitle('Verified Official Nexus Connect Portal');
      setBadgeLabel('OFFICIAL NEXUS');
    } else if (next === 'community') {
      const first = communities[0];
      setTargetId(first?.id || '');
      setTitle(first?.name || 'Community QR');
      setSubtitle(first?.description || 'Join official community via QR');
      setBadgeLabel('OFFICIAL COMMUNITY');
    } else {
      const first = users[0];
      setTargetId(first?.id || '');
      setTitle(first?.name || 'Official Profile');
      setSubtitle(first?.handle || '@official');
      setBadgeLabel('OFFICIAL PROFILE');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    if (!targetId.trim() || !title.trim()) {
      setError('Select a target and enter a QR title.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const created = await createAdminQrCode({
        type: qrType,
        targetId: targetId.trim(),
        title: title.trim(),
        subtitle: subtitle.trim(),
        badgeLabel: badgeLabel.trim(),
        adminUid,
      });
      onAuditLog(
        'ADMIN_QR_CREATED',
        created.id,
        `Issued ${created.type} QR "${created.title}" -> ${created.targetId}`
      );
      if (qrType === 'official_nexus') {
        setTitle('NEXUS CHAT X Official');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create Admin QR code.');
    } finally {
      setCreating(false);
    }
  };

  const handleDownloadPng = async (rec: AdminQrCodeRecord) => {
    setError('');
    try {
      const link = buildQrLinkForToken(buildAdminQrToken(rec.type, rec.id));
      const pngUrl = await renderBrandedQrPngDataUrl({
        qrValue: link,
        title: rec.title,
        subtitle: rec.subtitle || rec.type.replace('_', ' '),
        badgeLabel: rec.badgeLabel || 'OFFICIAL NEXUS',
      });
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `nexus-admin-qr-${rec.id}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to render Admin QR PNG.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-display font-bold text-[#E9EDEF] flex items-center gap-2">
            <QrCode className="w-5 h-5 text-[#25D366]" />
            <span>Admin QR Connect Generator</span>
          </h2>
          <p className="text-xs text-[#8696A0] mt-0.5">
            Issue Official NEXUS, Community, and Official Profile QR codes backed by Firebase validation.
          </p>
        </div>
      </div>

      {/* Generator Form */}
      <form
        onSubmit={handleCreate}
        className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 sm:p-5 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              { id: 'official_nexus', label: 'Official NEXUS QR', icon: ShieldCheck },
              { id: 'community', label: 'Community QR', icon: Globe },
              { id: 'official_profile', label: 'Official Profile QR', icon: UserCheck },
            ] as const
          ).map((opt) => {
            const Icon = opt.icon;
            const active = qrType === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleTypeSelect(opt.id)}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                  active
                    ? 'bg-[#25D366]/15 border-[#25D366] text-[#25D366]'
                    : 'bg-[#202C33] border-[#2A3942] text-[#E9EDEF] hover:border-[#374854]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="text-xs font-semibold">{opt.label}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {qrType === 'community' && (
            <div>
              <label className="block text-[11px] font-medium text-[#8696A0] mb-1">
                Target Community
              </label>
              <select
                value={targetId}
                onChange={(e) => {
                  const chosen = communities.find((c) => c.id === e.target.value);
                  setTargetId(e.target.value);
                  if (chosen) {
                    setTitle(chosen.name);
                    setSubtitle(chosen.description || 'Public Nexus Community');
                  }
                }}
                className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none"
              >
                <option value="">Select community...</option>
                {communities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.isPublic === false ? 'Private' : 'Public'})
                  </option>
                ))}
              </select>
            </div>
          )}

          {qrType === 'official_profile' && (
            <div>
              <label className="block text-[11px] font-medium text-[#8696A0] mb-1">
                Target User Account
              </label>
              <select
                value={targetId}
                onChange={(e) => {
                  const chosen = users.find((u) => u.id === e.target.value);
                  setTargetId(e.target.value);
                  if (chosen) {
                    setTitle(chosen.name);
                    setSubtitle(chosen.handle);
                  }
                }}
                className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none"
              >
                <option value="">Select user...</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.handle})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-[#8696A0] mb-1">
              Display Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={80}
              required
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:ring-1 focus:ring-[#25D366]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#8696A0] mb-1">
              Badge Label
            </label>
            <input
              type="text"
              value={badgeLabel}
              onChange={(e) => setBadgeLabel(e.target.value)}
              maxLength={40}
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:ring-1 focus:ring-[#25D366]"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-[#8696A0] mb-1">
              Subtitle / Description
            </label>
            <input
              type="text"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              maxLength={160}
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] focus:outline-none focus:ring-1 focus:ring-[#25D366]"
            />
          </div>
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-xs font-bold flex items-center gap-1.5"
          >
            {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            <span>Generate Official QR</span>
          </button>
        </div>
      </form>

      {/* Issued Admin QR List */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-[#E9EDEF]">
          Issued QR Codes ({records.length})
        </h3>
        {loading ? (
          <div className="py-10 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#25D366]" />
          </div>
        ) : records.length === 0 ? (
          <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-6 text-center text-xs text-[#8696A0]">
            No official QR codes generated yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {records.map((rec) => {
              const token = buildAdminQrToken(rec.type, rec.id);
              const link = buildQrLinkForToken(token);
              return (
                <div
                  key={rec.id}
                  className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 flex items-center gap-3.5"
                >
                  <div className="w-20 h-20 rounded-xl bg-white p-1.5 shrink-0 flex items-center justify-center">
                    {qrMap[rec.id] ? (
                      <img src={qrMap[rec.id]} alt={rec.title} className="w-full h-full object-contain" />
                    ) : (
                      <Loader2 className="w-5 h-5 animate-spin text-[#00A884]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-full bg-[#25D366]/15 text-[#25D366] text-[10px] font-bold">
                        {rec.badgeLabel || rec.type}
                      </span>
                      {!rec.active && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-semibold">
                          Revoked
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-bold text-[#E9EDEF] truncate">{rec.title}</p>
                    <p className="text-[11px] text-[#8696A0] truncate">{rec.subtitle || rec.targetId}</p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleDownloadPng(rec)}
                        className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-medium text-[#E9EDEF] flex items-center gap-1"
                      >
                        <Download className="w-3 h-3 text-[#25D366]" />
                        <span>PNG</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(link);
                          setCopiedId(rec.id);
                          window.setTimeout(() => setCopiedId(null), 1800);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-medium text-[#E9EDEF] flex items-center gap-1"
                      >
                        {copiedId === rec.id ? (
                          <Check className="w-3 h-3 text-[#25D366]" />
                        ) : (
                          <Copy className="w-3 h-3 text-[#25D366]" />
                        )}
                        <span>{copiedId === rec.id ? 'Copied' : 'Link'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setQrActionError('');
                          if (rec.active) {
                            setConfirmQrAction({
                              title: `Revoke QR "${rec.title}"?`,
                              description: 'Scanning this official QR code will immediately stop working until reactivated.',
                              confirmLabel: 'Revoke QR',
                              tone: 'warning',
                              run: async () => {
                                await toggleAdminQrCodeActive(rec.id, false);
                                onAuditLog('ADMIN_QR_REVOKED', rec.id, `Deactivated QR "${rec.title}"`);
                              },
                            });
                          } else {
                            try {
                              await toggleAdminQrCodeActive(rec.id, true);
                              onAuditLog('ADMIN_QR_ACTIVATED', rec.id, `Activated QR "${rec.title}"`);
                            } catch (err) {
                              setQrActionError(err instanceof Error ? err.message : 'Unable to update QR state.');
                            }
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[11px] font-medium text-amber-300"
                      >
                        {rec.active ? 'Revoke' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmQrAction({
                            title: `Delete QR "${rec.title}"?`,
                            description: 'This permanently deletes the QR code record from Firestore.',
                            confirmLabel: 'Delete QR',
                            tone: 'danger',
                            run: async () => {
                              await deleteAdminQrCode(rec.id);
                              onAuditLog('ADMIN_QR_DELETED', rec.id, `Deleted QR "${rec.title}"`);
                            },
                          })
                        }
                        aria-label="Delete QR"
                        className="p-1.5 rounded-lg bg-[#202C33] hover:bg-rose-500/20 text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* User Profile QR Revocation & Suspension Governance */}
      <div className="rounded-2xl bg-[#111B21] border border-[#2A3942] p-4 sm:p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#E9EDEF]">
            User Profile QR Governance (Revoke / Regenerate / Suspend)
          </h3>
          <p className="text-xs text-[#8696A0] mt-0.5">
            Invalidate compromised user profile QR tokens immediately, force new versioned tokens, or suspend QR Connect per user.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-[#8696A0] mb-1">Select Registered User</label>
            <select
              value={userQrTargetUid}
              onChange={(e) => setUserQrTargetUid(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
            >
              <option value="">Choose user...</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.handle}) — {u.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[#8696A0] mb-1">Or Enter User UID</label>
            <input
              type="text"
              value={userQrTargetUid}
              onChange={(e) => setUserQrTargetUid(e.target.value)}
              placeholder="Paste Firebase UID..."
              className="w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
            />
          </div>
        </div>

        {userQrStatusMsg && (
          <div
            className={`px-3.5 py-2 rounded-xl text-xs font-medium ${
              userQrStatusMsg.ok
                ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                : 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
            }`}
          >
            {userQrStatusMsg.text}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {(
            [
              { action: 'revoke', label: 'Revoke Existing QR', cls: 'bg-amber-500/15 text-amber-300' },
              { action: 'regenerate', label: 'Force Regenerate QR', cls: 'bg-[#25D366]/15 text-[#25D366]' },
              { action: 'suspend', label: 'Suspend User QR', cls: 'bg-rose-500/15 text-rose-300' },
              { action: 'unsuspend', label: 'Restore User QR', cls: 'bg-[#202C33] text-[#E9EDEF]' },
            ] as const
          ).map((btn) => (
            <button
              key={btn.action}
              type="button"
              disabled={userQrBusy || !userQrTargetUid.trim()}
              onClick={async () => {
                const uid = userQrTargetUid.trim();
                if (!uid || userQrBusy) return;
                setUserQrBusy(true);
                setUserQrStatusMsg(null);
                try {
                  await performAdminQrUserAction(uid, btn.action);
                  setUserQrStatusMsg({
                    ok: true,
                    text: `Successfully executed QR action "${btn.action}" for ${uid}.`,
                  });
                  onAuditLog('USER_QR_GOVERNANCE', uid, `Executed "${btn.action}" on user QR token`);
                } catch (err) {
                  setUserQrStatusMsg({
                    ok: false,
                    text: err instanceof Error ? err.message : 'Unable to execute user QR action.',
                  });
                } finally {
                  setUserQrBusy(false);
                }
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold disabled:opacity-45 ${btn.cls}`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {qrActionError && (
        <div className="px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">
          {qrActionError}
        </div>
      )}

      <AdminConfirmDialog
        open={Boolean(confirmQrAction)}
        title={confirmQrAction?.title || 'Confirm action'}
        description={confirmQrAction?.description || ''}
        confirmLabel={confirmQrAction?.confirmLabel || 'Confirm'}
        tone={confirmQrAction?.tone || 'danger'}
        busy={confirmBusy}
        onConfirm={async () => {
          if (!confirmQrAction || confirmBusy) return;
          setConfirmBusy(true);
          setQrActionError('');
          try {
            await confirmQrAction.run();
            setConfirmQrAction(null);
          } catch (err) {
            setQrActionError(err instanceof Error ? err.message : 'Unable to execute QR action.');
            setConfirmQrAction(null);
          } finally {
            setConfirmBusy(false);
          }
        }}
        onCancel={() => setConfirmQrAction(null)}
      />
    </div>
  );
};
