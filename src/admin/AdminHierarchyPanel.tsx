import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crown,
  ExternalLink,
  History,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import { apiFetch, parseApiJson } from '../services/apiClient';
import {
  type AdminAuthorityPermissions,
  type AdminHierarchyAuditLog,
  type AdminHierarchyRecord,
  type AdminSubRole,
} from '../types';
import { fetchMultiFirebaseOverview } from '../services/multiFirebaseManager';

interface AdminHierarchyOverview {
  caller: AdminHierarchyRecord;
  mainSuperAdmins: AdminHierarchyRecord[];
  viceSuperAdmins: AdminHierarchyRecord[];
  admins: AdminHierarchyRecord[];
  roleHistory: AdminHierarchyAuditLog[];
  securityLogs: AdminHierarchyAuditLog[];
  availableModules: string[];
  safeguards: {
    mainSuperAdminImmutable: boolean;
    viceSuperAdminMaxCount: number;
    viceCannotCreateVice: boolean;
    adminCannotEscalatePrivileges: boolean;
    immutableHashChainedAuditLogs: boolean;
    appRoleVsCloudIamNote: string;
  };
}

const SUB_ROLE_LABELS: Record<AdminSubRole, string> = {
  general: 'General Administrator',
  moderator: 'Content Moderator',
  support: 'Support Desk Agent',
  analyst: 'Analytics & Reports Analyst',
  operator: 'System Operator',
};

const PERMISSION_KEYS: Array<{ key: keyof Omit<AdminAuthorityPermissions, 'assignedModules' | 'assignedFirebaseProjectIds'>; label: string }> = [
  { key: 'canManageUsers', label: 'Manage Users & Moderation' },
  { key: 'canManagePayments', label: 'Manage Payments & Subscriptions' },
  { key: 'canManageFeatures', label: 'Manage Feature Flags' },
  { key: 'canManageSettings', label: 'Manage System Settings' },
  { key: 'canManageNotifications', label: 'Manage Notifications' },
  { key: 'canManageGames', label: 'Manage Games & Esports' },
  { key: 'canManageFirebase', label: 'Manage Assigned Firebase Projects' },
  { key: 'canManageAdmins', label: 'Manage Level 3 Admins' },
];

const EMPTY_PERMS: AdminAuthorityPermissions = {
  canManageUsers: true,
  canManagePayments: false,
  canManageFeatures: false,
  canManageSettings: false,
  canManageNotifications: true,
  canManageGames: false,
  canManageFirebase: false,
  canManageAdmins: false,
  assignedModules: ['overview', 'users', 'support_inbox'],
  assignedFirebaseProjectIds: [],
};

export const AdminHierarchyPanel: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'tiers' | 'history' | 'security'>('tiers');
  const [overview, setOverview] = useState<AdminHierarchyOverview | null>(null);
  const [firebaseProjectOptions, setFirebaseProjectOptions] = useState<Array<{ id: string; name: string; projectId: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Appoint / Edit Modal
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState<'appoint' | 'edit'>('appoint');
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [targetEmail, setTargetEmail] = useState('');
  const [targetDisplayName, setTargetDisplayName] = useState('');
  const [targetLevel, setTargetLevel] = useState<'vice_super_admin' | 'admin'>('admin');
  const [targetSubRole, setTargetSubRole] = useState<AdminSubRole>('general');
  const [targetPermissions, setTargetPermissions] = useState<AdminAuthorityPermissions>({ ...EMPTY_PERMS });
  const [explicitConfirm, setExplicitConfirm] = useState(false);
  const [saving, setSaving] = useState(false);

  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    action: () => Promise<void>;
  } | null>(null);

  const loadHierarchyData = async (silent = false) => {
    if (!silent) setLoading(true);
    setErrorMsg(null);
    const currentUser = auth.currentUser;
    if (!currentUser) {
      setErrorMsg('Authentication required.');
      setLoading(false);
      return;
    }
    try {
      const [res, fbData] = await Promise.all([
        apiFetch('/api/admin-hierarchy/overview', {
          method: 'GET',
          withAuth: true,
          cache: 'no-store',
        }),
        fetchMultiFirebaseOverview(),
      ]);
      const json = await parseApiJson<{ ok?: boolean } & AdminHierarchyOverview>(
        res,
        'Failed to load admin hierarchy.'
      );
      setOverview(json);
      if (fbData?.projects) {
        setFirebaseProjectOptions(
          fbData.projects.map((p) => ({
            id: p.id,
            name: p.config.projectName,
            projectId: p.config.projectId,
          }))
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load admin hierarchy.');
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadHierarchyData();
  }, []);

  const flashSuccess = (msg: string) => {
    setSuccessMsg(msg);
    window.setTimeout(() => setSuccessMsg(null), 4000);
  };

  const openAppointModal = () => {
    setModalMode('appoint');
    setEditingUid(null);
    setTargetEmail('');
    setTargetDisplayName('');
    setTargetLevel('admin');
    setTargetSubRole('general');
    setTargetPermissions({ ...EMPTY_PERMS, assignedModules: ['overview', 'users', 'support_inbox'], assignedFirebaseProjectIds: [] });
    setExplicitConfirm(false);
    setShowModal(true);
  };

  const openEditModal = (admin: AdminHierarchyRecord) => {
    setModalMode('edit');
    setEditingUid(admin.uid);
    setTargetEmail(admin.email);
    setTargetDisplayName(admin.displayName);
    setTargetLevel(admin.level === 'vice_super_admin' ? 'vice_super_admin' : 'admin');
    setTargetSubRole(admin.subRole || 'general');
    setTargetPermissions({
      ...admin.permissions,
      assignedModules: [...(admin.permissions?.assignedModules || [])],
      assignedFirebaseProjectIds: [...(admin.permissions?.assignedFirebaseProjectIds || [])],
    });
    setExplicitConfirm(false);
    setShowModal(true);
  };

  const toggleModule = (mod: string) => {
    setTargetPermissions((prev) => {
      const has = prev.assignedModules.includes(mod);
      return {
        ...prev,
        assignedModules: has ? prev.assignedModules.filter((m) => m !== mod) : [...prev.assignedModules, mod],
      };
    });
  };

  const toggleFirebaseProject = (pid: string) => {
    setTargetPermissions((prev) => {
      const has = prev.assignedFirebaseProjectIds.includes(pid);
      return {
        ...prev,
        assignedFirebaseProjectIds: has
          ? prev.assignedFirebaseProjectIds.filter((id) => id !== pid)
          : [...prev.assignedFirebaseProjectIds, pid],
      };
    });
  };

  const handleSubmitModal = async () => {
    if (!explicitConfirm) {
      setErrorMsg('Please confirm the authority change checkbox before saving.');
      return;
    }
    const currentUser = auth.currentUser;
    if (!currentUser) return;

    setSaving(true);
    setErrorMsg(null);
    try {
      if (modalMode === 'edit' && editingUid) {
        const res = await apiFetch('/api/admin-hierarchy/permissions', {
          method: 'POST',
          withAuth: true,
          body: JSON.stringify({
            targetUid: editingUid,
            subRole: targetSubRole,
            permissions: targetPermissions,
            confirmed: true,
          }),
        });
        const json = await parseApiJson<{ ok?: boolean; error?: string }>(
          res,
          'Failed to update permissions.'
        );
        if (json.ok) {
          flashSuccess(`Updated permissions for ${targetEmail}.`);
          setShowModal(false);
          await loadHierarchyData(true);
        } else {
          setErrorMsg(json.error || 'Failed to update permissions.');
        }
      } else {
        if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
          setErrorMsg('Valid email address is required.');
          setSaving(false);
          return;
        }
        const res = await apiFetch('/api/admin-hierarchy/appoint', {
          method: 'POST',
          withAuth: true,
          body: JSON.stringify({
            email: targetEmail.trim().toLowerCase(),
            displayName: targetDisplayName.trim() || targetEmail.split('@')[0],
            level: targetLevel,
            subRole: targetSubRole,
            permissions: targetPermissions,
            confirmed: true,
          }),
        });
        const json = await parseApiJson<{ ok?: boolean; error?: string }>(
          res,
          'Failed to appoint admin.'
        );
        if (json.ok) {
          flashSuccess(`Appointed ${targetEmail} as ${targetLevel.replace(/_/g, ' ')}.`);
          setShowModal(false);
          await loadHierarchyData(true);
        } else {
          setErrorMsg(json.error || 'Failed to appoint admin.');
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Request failed.');
    }
    setSaving(false);
  };

  const handleRevokeAdmin = (uid: string, email: string) => {
    setConfirmModal({
      title: `Revoke Admin Access for ${email}?`,
      message: 'This immediately removes all in-app administrative permissions and records an immutable audit entry.',
      action: async () => {
        if (!auth.currentUser) return;
        const res = await apiFetch('/api/admin-hierarchy/revoke', {
          method: 'POST',
          withAuth: true,
          body: JSON.stringify({ targetUid: uid, confirmed: true }),
        });
        const json = await parseApiJson<{ ok?: boolean; error?: string }>(
          res,
          'Failed to revoke admin.'
        );
        if (json.ok) {
          flashSuccess(`Revoked admin access for ${email}.`);
          await loadHierarchyData(true);
        } else {
          setErrorMsg(json.error || 'Failed to revoke admin.');
        }
      },
    });
  };

  if (loading) {
    return (
      <div className="bg-[#111B21] border border-[#22303A] rounded-2xl p-10 flex flex-col items-center justify-center space-y-3 min-h-[360px]">
        <Loader2 className="w-8 h-8 text-[#25D366] animate-spin" />
        <p className="text-sm text-[#8696A0]">Loading 3-Level Admin Hierarchy...</p>
      </div>
    );
  }

  const caller = overview?.caller;
  const isMainOwner = caller?.level === 'main_super_admin';
  const canAppoint = isMainOwner || (caller?.level === 'vice_super_admin' && caller?.permissions?.canManageAdmins);
  const availableModules = overview?.availableModules || [];

  return (
    <div className="bg-[#111B21] border border-[#22303A] rounded-2xl p-5 sm:p-6 space-y-6 text-[#E9EDEF]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#22303A]">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center shrink-0">
            <Crown className="w-5 h-5 text-[#25D366]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-white tracking-tight">
              3-Level Admin Authority &amp; Hierarchy
            </h2>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Your level: {caller?.level ? caller.level.replace(/_/g, ' ') : 'admin'} · Server-enforced authorization &amp; hash-chained audit logs
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadHierarchyData()}
            className="px-3.5 py-2 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] border border-[#22303A] text-xs font-semibold text-white inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#25D366]" />
            <span>Refresh</span>
          </button>
          {canAppoint && (
            <button
              type="button"
              onClick={openAppointModal}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-xs font-bold text-[#0B141A] inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Appoint Admin</span>
            </button>
          )}
        </div>
      </div>

      {/* App Admin vs Google Cloud IAM Ownership Distinction */}
      <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <p className="text-[#AEBAC1] flex-1 min-w-0">
          {overview?.safeguards?.appRoleVsCloudIamNote ||
            'Application Admin authority is separate from Google Cloud IAM Project Ownership and Billing.'}
        </p>
        <a
          href="https://cloud.google.com/iam/docs/understanding-roles"
          target="_blank"
          rel="noreferrer"
          className="px-3 py-1.5 rounded-lg bg-[#1F2C34] hover:bg-[#2A3942] text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <span>Cloud IAM Docs</span>
          <ExternalLink className="w-3.5 h-3.5 text-[#25D366]" />
        </a>
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3.5 flex items-start gap-2.5 text-xs text-rose-200">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div className="flex-1">{errorMsg}</div>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-400 hover:text-rose-200">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl bg-[#25D366]/10 border border-[#25D366]/35 p-3.5 flex items-start gap-2.5 text-xs text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-[#25D366] shrink-0 mt-0.5" />
          <div className="flex-1">{successMsg}</div>
          <button type="button" onClick={() => setSuccessMsg(null)} className="text-[#25D366] hover:text-emerald-200">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#22303A] pb-3">
        {[
          { id: 'tiers', label: 'Authority Tiers', icon: Users },
          { id: 'history', label: `Role History (${overview?.roleHistory?.length || 0})`, icon: History },
          { id: 'security', label: `Security Logs (${overview?.securityLogs?.length || 0})`, icon: ShieldAlert },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#25D366] text-[#0B141A]'
                  : 'bg-[#1F2C34] hover:bg-[#2A3942] text-[#AEBAC1] hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: AUTHORITY TIERS */}
      {activeTab === 'tiers' && (
        <div className="space-y-6">
          {/* LEVEL 1: MAIN SUPER ADMIN */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-[#AEBAC1] flex items-center gap-2">
              <Crown className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Level 1 — Main Super Admin (Protected Immutable Owner)</span>
            </h3>
            {(overview?.mainSuperAdmins || []).map((admin) => (
              <div
                key={admin.uid}
                className="rounded-2xl bg-[#0B141A] border border-[#25D366]/35 p-5 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-white truncate">{admin.displayName || admin.email}</h4>
                  <p className="text-xs font-mono text-[#8696A0] truncate mt-0.5">
                    {admin.email} · Immutable owner · All modules &amp; Firebase projects
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#25D366]">Protected Active</span>
              </div>
            ))}
          </div>

          {/* LEVEL 2: VICE SUPER ADMIN */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-[#AEBAC1] flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-[#53BDEB]" />
              <span>Level 2 — Vice Super Admin (Max 1 Active)</span>
            </h3>
            {(overview?.viceSuperAdmins || []).length === 0 ? (
              <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4 text-xs text-[#8696A0]">
                No Vice Super Admin appointed currently.
              </div>
            ) : (
              (overview?.viceSuperAdmins || []).map((admin) => (
                <div
                  key={admin.uid}
                  className="rounded-2xl bg-[#0B141A] border border-[#53BDEB]/35 p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-0.5">
                    <h4 className="text-sm font-bold text-white truncate">{admin.displayName || admin.email}</h4>
                    <p className="text-xs font-mono text-[#8696A0] truncate">
                      {admin.email} · Appointed by {admin.appointedByEmail || 'Owner'}
                    </p>
                    <p className="text-[11px] font-mono text-[#8696A0]">
                      Firebase projects: {admin.permissions?.assignedFirebaseProjectIds?.join(', ') || 'None'}
                    </p>
                  </div>
                  {isMainOwner && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(admin)}
                        className="px-3 py-1.5 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] text-xs font-semibold text-white inline-flex items-center gap-1.5"
                      >
                        <Pencil className="w-3.5 h-3.5 text-[#53BDEB]" />
                        <span>Edit Permissions</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRevokeAdmin(admin.uid, admin.email)}
                        className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold border border-rose-500/35"
                      >
                        Revoke
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* LEVEL 3: SCOPED ADMINS */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-[#AEBAC1] flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-[#25D366]" />
              <span>Level 3 — Scoped Administrators ({overview?.admins?.length || 0})</span>
            </h3>
            {(overview?.admins || []).length === 0 ? (
              <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4 text-xs text-[#8696A0]">
                No Level 3 Scoped Admins appointed yet.
              </div>
            ) : (
              (overview?.admins || []).map((admin) => (
                <div
                  key={admin.uid}
                  className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-0.5">
                    <h4 className="text-sm font-bold text-white truncate">
                      {admin.displayName || admin.email}
                    </h4>
                    <p className="text-xs font-mono text-[#8696A0] truncate">
                      {admin.email} · {SUB_ROLE_LABELS[admin.subRole] || 'Administrator'} · {admin.active ? 'Active' : 'Inactive'}
                    </p>
                    <p className="text-[11px] font-mono text-[#8696A0] break-words">
                      Modules: {admin.permissions?.assignedModules?.join(', ') || 'None'} · Firebase: {admin.permissions?.assignedFirebaseProjectIds?.join(', ') || 'None'}
                    </p>
                  </div>

                  {canAppoint && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(admin)}
                        className="px-3 py-1.5 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] text-xs font-semibold text-white inline-flex items-center gap-1.5"
                      >
                        <Pencil className="w-3.5 h-3.5 text-[#53BDEB]" />
                        <span>Permissions</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRevokeAdmin(admin.uid, admin.email)}
                        className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold border border-rose-500/35"
                      >
                        Revoke
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ROLE HISTORY */}
      {activeTab === 'history' && (
        <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-5 space-y-3">
          {(overview?.roleHistory || []).length === 0 ? (
            <p className="text-xs text-[#8696A0]">No role history events recorded yet.</p>
          ) : (
            <div className="divide-y divide-[#1E2A32]">
              {(overview?.roleHistory || []).map((log) => (
                <div key={log.id} className="py-3 space-y-1 text-xs">
                  <p className="font-semibold text-white">{log.summary}</p>
                  <p className="text-[11px] font-mono text-[#8696A0]">
                    {new Date(log.timestampMs).toLocaleString()} · {log.actorEmail} ({log.actorLevel}) → {log.targetEmail}
                  </p>
                  <p className="text-[11px] font-mono text-[#53BDEB]">
                    Hash: {log.prevHash?.slice(0, 8)} → {log.entryHash?.slice(0, 12)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SECURITY AUDIT LOGS */}
      {activeTab === 'security' && (
        <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-5 space-y-3">
          {(overview?.securityLogs || []).length === 0 ? (
            <p className="text-xs text-[#8696A0]">No security log entries recorded yet.</p>
          ) : (
            <div className="divide-y divide-[#1E2A32]">
              {(overview?.securityLogs || []).map((log) => {
                const blocked = log.action === 'blocked_escalation_attempt';
                return (
                  <div key={log.id} className="py-3 space-y-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className={`font-semibold ${blocked ? 'text-rose-300' : 'text-white'}`}>
                        {log.summary}
                      </p>
                      <span className="font-mono text-[11px] text-[#8696A0]">{log.action}</span>
                    </div>
                    <p className="text-[11px] font-mono text-[#8696A0]">
                      {new Date(log.timestampMs).toLocaleString()} · Actor: {log.actorEmail} · IP: {log.sourceIp} · #{log.entryHash?.slice(0, 12)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* APPOINT / EDIT PERMISSIONS MODAL */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#111B21] border border-[#22303A] rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#22303A]">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <UserCog className="w-5 h-5 text-[#25D366]" />
                <span>{modalMode === 'edit' ? `Edit Permissions — ${targetEmail}` : 'Appoint Admin Authority'}</span>
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="text-[#8696A0] hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              {modalMode === 'appoint' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[#8696A0] font-medium">Administrator Email</label>
                    <input
                      type="email"
                      value={targetEmail}
                      onChange={(e) => setTargetEmail(e.target.value)}
                      placeholder="admin@gmail.com"
                      className="w-full rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5 focus:outline-none focus:border-[#25D366]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[#8696A0] font-medium">Display Name</label>
                    <input
                      type="text"
                      value={targetDisplayName}
                      onChange={(e) => setTargetDisplayName(e.target.value)}
                      placeholder="e.g. Alex Support Lead"
                      className="w-full rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5 focus:outline-none focus:border-[#25D366]"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {modalMode === 'appoint' && (
                  <div className="space-y-1">
                    <label className="text-[#8696A0] font-medium">Authority Level</label>
                    <select
                      value={targetLevel}
                      onChange={(e) => setTargetLevel(e.target.value as 'vice_super_admin' | 'admin')}
                      className="w-full rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5 focus:outline-none focus:border-[#25D366]"
                    >
                      {isMainOwner && <option value="vice_super_admin">Level 2 — Vice Super Admin (Max 1)</option>}
                      <option value="admin">Level 3 — Scoped Administrator</option>
                    </select>
                  </div>
                )}

                {targetLevel === 'admin' && (
                  <div className="space-y-1">
                    <label className="text-[#8696A0] font-medium">Sub-Role</label>
                    <select
                      value={targetSubRole}
                      onChange={(e) => setTargetSubRole(e.target.value as AdminSubRole)}
                      className="w-full rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5 focus:outline-none focus:border-[#25D366]"
                    >
                      <option value="general">General Administrator</option>
                      <option value="moderator">Content Moderator</option>
                      <option value="support">Support Desk Agent</option>
                      <option value="analyst">Analytics &amp; Reports Analyst</option>
                      <option value="operator">System Operator</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Granular Permissions */}
              <div className="space-y-2">
                <p className="text-[#AEBAC1] font-semibold">Granular Permissions</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PERMISSION_KEYS.map(({ key, label }) => {
                    const actorHas = isMainOwner || Boolean(caller?.permissions?.[key]);
                    const disabled = !isMainOwner && (key === 'canManageAdmins' || !actorHas);
                    return (
                      <label
                        key={key}
                        className={`flex items-center gap-2.5 rounded-xl bg-[#0B141A] border border-[#22303A] px-3 py-2 ${
                          disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer hover:border-[#374248]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={disabled}
                          checked={Boolean(targetPermissions[key])}
                          onChange={(e) =>
                            setTargetPermissions((prev) => ({
                              ...prev,
                              [key]: e.target.checked,
                            }))
                          }
                          className="accent-[#25D366]"
                        />
                        <span className="text-[#E9EDEF]">{label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Assigned App Modules */}
              {availableModules.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[#AEBAC1] font-semibold">Assigned Application Modules</p>
                  <div className="flex flex-wrap gap-2">
                    {availableModules.map((mod) => {
                      const active = targetPermissions.assignedModules.includes(mod);
                      const disabled = !isMainOwner && !caller?.permissions?.assignedModules?.includes(mod);
                      return (
                        <button
                          key={mod}
                          type="button"
                          disabled={disabled}
                          onClick={() => toggleModule(mod)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono border transition-colors disabled:opacity-40 ${
                            active
                              ? 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/45'
                              : 'bg-[#0B141A] text-[#8696A0] border-[#22303A] hover:text-white'
                          }`}
                        >
                          {mod}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Assigned Firebase Projects */}
              <div className="space-y-2">
                <p className="text-[#AEBAC1] font-semibold">Assigned Firebase Projects (App Access Only — Not Cloud IAM)</p>
                {firebaseProjectOptions.length === 0 ? (
                  <p className="text-[11px] text-[#8696A0]">No Firebase projects available to assign.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {firebaseProjectOptions.map((fp) => {
                      const active =
                        targetPermissions.assignedFirebaseProjectIds.includes('*') ||
                        targetPermissions.assignedFirebaseProjectIds.includes(fp.id);
                      return (
                        <button
                          key={fp.id}
                          type="button"
                          onClick={() => toggleFirebaseProject(fp.id)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono border transition-colors ${
                            active
                              ? 'bg-[#53BDEB]/15 text-[#53BDEB] border-[#53BDEB]/45'
                              : 'bg-[#0B141A] text-[#8696A0] border-[#22303A] hover:text-white'
                          }`}
                        >
                          {fp.name} ({fp.projectId})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <label className="flex items-start gap-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={explicitConfirm}
                  onChange={(e) => setExplicitConfirm(e.target.checked)}
                  className="accent-amber-500 mt-0.5"
                />
                <span className="text-amber-200 leading-relaxed">
                  I confirm this authority change. It is recorded in an immutable hash-chained audit log and does not alter Google Cloud IAM ownership or billing.
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-[#22303A]">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2.5 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSubmitModal()}
                disabled={saving || !explicitConfirm || (modalMode === 'appoint' && !targetEmail)}
                className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] disabled:opacity-40 text-xs font-bold text-[#0B141A] inline-flex items-center gap-2"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{modalMode === 'edit' ? 'Save Permissions' : 'Confirm Appointment'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REVOKE CONFIRMATION MODAL */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#111B21] border border-[#22303A] rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">{confirmModal.title}</h3>
            </div>
            <p className="text-xs text-[#8696A0] leading-relaxed">{confirmModal.message}</p>
            <div className="flex items-center justify-end gap-2.5 pt-3">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] text-xs font-semibold text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmModal.action;
                  setConfirmModal(null);
                  await fn();
                }}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-xs font-bold text-white"
              >
                Revoke Authority
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
