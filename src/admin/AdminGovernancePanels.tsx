import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ActivityLogRecord,
  AdminEmailGrantRecord,
  AdminInviteRecord,
  AdminLoginAttemptRecord,
  AdminMemberRecord,
  AdminRoleId,
  AdminRoleMatrix,
  AdminRolePermissions,
  AppBrandingConfig,
  DEFAULT_ADMIN_ROLES,
  SystemConfig,
} from '../types';
import { SecurityCenterView } from '../components/SecurityCenterView';
import { BrandLogo } from '../components/BrandLogo';
import { processAppDownloadLogoFile } from '../services/featureService';
import { auth } from '../firebase';
import {
  grantAdminAccessByEmail,
  isPrimarySuperAdminEmail,
  PRIMARY_SUPER_ADMIN_EMAIL,
  revokeAdminEmailGrant,
  subscribeAdminEmailGrants,
  updateAdminEmailGrant,
} from '../services/adminGovernanceService';
import {
  fetchRegisteredUsersWithGmailForSuperAdmin,
  SuperAdminDirectoryUser,
} from '../services/supportKnowledgeService';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';
import { AdminLoginSecurityPanel } from './AdminLoginSecurityPanel';

interface AdminGovernancePanelsProps {
  mode:
    | 'security_center'
    | 'admin_management'
    | 'roles_permissions'
    | 'activity_logs'
    | 'auth_settings'
    | 'customization';
  currentUid: string;
  currentEmail: string;
  currentDisplayName: string;
  currentRole: AdminRoleId;
  superAdminUid?: string;
  superAdminEmail?: string;
  adminMembers: AdminMemberRecord[];
  adminInvites: AdminInviteRecord[];
  roleMatrix: AdminRoleMatrix;
  activityLogs: ActivityLogRecord[];
  loginAttempts: AdminLoginAttemptRecord[];
  systemConfig: SystemConfig;
  branding: AppBrandingConfig;
  onCreateInvite: (email: string, role: Exclude<AdminRoleId, 'super_admin'>) => Promise<AdminInviteRecord>;
  onDeleteInvite: (id: string) => Promise<void>;
  onUpdateAdminMember: (uid: string, patch: { role?: AdminRoleId; active?: boolean }) => Promise<void>;
  onDeleteAdminMember: (uid: string) => Promise<void>;
  onSaveRoleMatrix: (next: AdminRoleMatrix) => Promise<void>;
  onSaveSystemConfig: (next: SystemConfig) => Promise<void>;
  onSaveBranding: (next: AppBrandingConfig) => Promise<void>;
}

const PERMISSION_KEYS: Array<{ key: keyof AdminRolePermissions; label: string }> = [
  { key: 'manageAdmins', label: 'Manage Admins & Invites' },
  { key: 'manageFeatures', label: 'Manage 34 Features' },
  { key: 'manageSecurity', label: 'Manage Security Policies' },
  { key: 'moderateUsers', label: 'Moderate Users & Bans' },
  { key: 'moderateContent', label: 'Moderate Videos & Reports' },
  { key: 'viewChatsMetadata', label: 'View Chats/Groups Metadata' },
  { key: 'manageSystemConfig', label: 'System Config & Branding' },
  { key: 'manageAnimations', label: 'Control & Disable Animations' },
  { key: 'exportBackups', label: 'Export Full Backups' },
  { key: 'viewAuditLogs', label: 'View Immutable Audit Logs' },
];

export const AdminGovernancePanels: React.FC<AdminGovernancePanelsProps> = ({
  mode,
  currentUid,
  currentEmail,
  currentDisplayName,
  currentRole,
  superAdminUid,
  superAdminEmail,
  adminMembers,
  adminInvites,
  roleMatrix,
  activityLogs,
  loginAttempts,
  systemConfig,
  branding,
  onCreateInvite,
  onDeleteInvite,
  onUpdateAdminMember,
  onDeleteAdminMember,
  onSaveRoleMatrix,
  onSaveSystemConfig,
  onSaveBranding,
}) => {
  const isSuperAdmin =
    isPrimarySuperAdminEmail(currentEmail) &&
    (currentRole === 'super_admin' || Boolean(auth.currentUser?.emailVerified));

  // Invite form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<AdminRoleId, 'super_admin'>>('moderator');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [copiedId, setCopiedId] = useState('');
  const [govMsg, setGovMsg] = useState('');
  const [govError, setGovError] = useState('');

  // Gmail Admin Delegation & Robust Gmail Directory Search State
  const [emailGrants, setEmailGrants] = useState<AdminEmailGrantRecord[]>([]);
  const [grantEmailInput, setGrantEmailInput] = useState('');
  const [grantRoleInput, setGrantRoleInput] =
    useState<Exclude<AdminRoleId, 'super_admin'>>('moderator');
  const [grantNoteInput, setGrantNoteInput] = useState('');
  const [grantBusy, setGrantBusy] = useState(false);

  const [adminGmailSearch, setAdminGmailSearch] = useState('');
  const [adminFilterMode, setAdminFilterMode] = useState<'all' | 'admins' | 'standard' | 'paused'>('all');
  const [directoryUsers, setDirectoryUsers] = useState<SuperAdminDirectoryUser[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState('');
  const [rowRoles, setRowRoles] = useState<Record<string, Exclude<AdminRoleId, 'super_admin'>>>({});
  const [rowBusyKey, setRowBusyKey] = useState('');
  const [pendingGovernanceConfirm, setPendingGovernanceConfirm] = useState<
    | { kind: 'revoke_grant'; grantId: string; targetUid?: string; email: string }
    | { kind: 'delete_invite'; inviteId: string; email: string }
    | { kind: 'delete_admin_member'; uid: string; email: string }
    | null
  >(null);
  const [govConfirmBusy, setGovConfirmBusy] = useState(false);

  const loadDirectoryUsers = React.useCallback(async () => {
    if (!isSuperAdmin) return;
    setDirectoryLoading(true);
    setDirectoryError('');
    try {
      const list = await fetchRegisteredUsersWithGmailForSuperAdmin(150);
      setDirectoryUsers(list);
    } catch (err) {
      setDirectoryError(
        err instanceof Error ? err.message : 'Unable to load registered user Gmail addresses.'
      );
    } finally {
      setDirectoryLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    if (mode !== 'admin_management' || !isSuperAdmin) {
      setEmailGrants([]);
      return;
    }
    const unsub = subscribeAdminEmailGrants(setEmailGrants);
    void loadDirectoryUsers();
    return unsub;
  }, [mode, isSuperAdmin, loadDirectoryUsers]);

  const grantsByEmail = useMemo(() => {
    const map = new Map<string, AdminEmailGrantRecord>();
    for (const g of emailGrants) {
      map.set(g.email.trim().toLowerCase(), g);
    }
    return map;
  }, [emailGrants]);

  const membersByUid = useMemo(() => {
    const map = new Map<string, AdminMemberRecord>();
    for (const m of adminMembers) {
      map.set(m.uid, m);
    }
    return map;
  }, [adminMembers]);

  const normalizedAdminSearch = adminGmailSearch.trim().toLowerCase();

  const filteredDirectoryUsers = useMemo(() => {
    return directoryUsers.filter((u) => {
      const emailLower = u.email.trim().toLowerCase();
      const grant = emailLower ? grantsByEmail.get(emailLower) : undefined;
      const member = membersByUid.get(u.uid);
      const isPrimary = isPrimarySuperAdminEmail(emailLower);
      const hasAnyAdmin = isPrimary || Boolean(grant?.active) || Boolean(member?.active);
      const isPaused = Boolean((grant && !grant.active) || (member && !member.active));

      if (adminFilterMode === 'admins' && !hasAnyAdmin) return false;
      if (adminFilterMode === 'standard' && (hasAnyAdmin || isPaused)) return false;
      if (adminFilterMode === 'paused' && !isPaused) return false;

      if (!normalizedAdminSearch) return true;
      const roleStr = isPrimary
        ? 'super admin'
        : (grant?.role || member?.role || 'standard user').toLowerCase();
      return (
        emailLower.includes(normalizedAdminSearch) ||
        u.name.toLowerCase().includes(normalizedAdminSearch) ||
        u.username.toLowerCase().includes(normalizedAdminSearch) ||
        roleStr.includes(normalizedAdminSearch)
      );
    });
  }, [directoryUsers, grantsByEmail, membersByUid, adminFilterMode, normalizedAdminSearch]);

  const filteredEmailGrants = useMemo(() => {
    return emailGrants.filter((g) => {
      if (adminFilterMode === 'paused' && g.active) return false;
      if (adminFilterMode === 'admins' && !g.active) return false;
      if (!normalizedAdminSearch) return true;
      return (
        g.email.toLowerCase().includes(normalizedAdminSearch) ||
        g.role.toLowerCase().includes(normalizedAdminSearch) ||
        (g.note || '').toLowerCase().includes(normalizedAdminSearch)
      );
    });
  }, [emailGrants, adminFilterMode, normalizedAdminSearch]);

  const filteredAdminMembers = useMemo(() => {
    return adminMembers.filter((m) => {
      if (adminFilterMode === 'paused' && m.active) return false;
      if (adminFilterMode === 'admins' && !m.active) return false;
      if (!normalizedAdminSearch) return true;
      return (
        m.email.toLowerCase().includes(normalizedAdminSearch) ||
        m.displayName.toLowerCase().includes(normalizedAdminSearch) ||
        m.role.toLowerCase().includes(normalizedAdminSearch)
      );
    });
  }, [adminMembers, adminFilterMode, normalizedAdminSearch]);

  const filteredAdminInvites = useMemo(() => {
    if (!normalizedAdminSearch) return adminInvites;
    return adminInvites.filter(
      (inv) =>
        inv.targetEmail.toLowerCase().includes(normalizedAdminSearch) ||
        inv.role.toLowerCase().includes(normalizedAdminSearch) ||
        inv.id.toLowerCase().includes(normalizedAdminSearch)
    );
  }, [adminInvites, normalizedAdminSearch]);

  // Local role matrix draft
  const [rolesDraft, setRolesDraft] = useState<AdminRoleMatrix>(roleMatrix);
  React.useEffect(() => {
    setRolesDraft(roleMatrix);
  }, [roleMatrix]);

  // Auth settings draft
  const [authDraft, setAuthDraft] = useState<SystemConfig>(systemConfig);
  React.useEffect(() => {
    setAuthDraft(systemConfig);
  }, [systemConfig]);

  // Branding draft
  const [brandDraft, setBrandDraft] = useState<AppBrandingConfig>(branding);
  const [logoUploading, setLogoUploading] = useState(false);
  const [brandSaving, setBrandSaving] = useState(false);
  const [brandError, setBrandError] = useState('');
  const brandLogoFileRef = useRef<HTMLInputElement | null>(null);
  React.useEffect(() => {
    setBrandDraft(branding);
  }, [branding]);

  if (mode === 'security_center') {
    return (
      <div className="space-y-6 max-w-5xl">
        <SecurityCenterView
          uid={currentUid}
          email={currentEmail}
          displayName={currentDisplayName}
          title="Administrator Security Center"
        />

        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#E9EDEF]">Admin Console Login Attempts</h3>
              <p className="text-xs text-[#8696A0]">
                Every password, TOTP, passkey, and invite login attempt recorded to Firestore
              </p>
            </div>
            <span className="text-xs font-mono text-[#25D366]">{loginAttempts.length} records</span>
          </div>

          <div className="space-y-2 max-h-80 overflow-y-auto custom-scrollbar">
            {loginAttempts.length === 0 ? (
              <p className="text-xs text-[#8696A0] py-4 text-center">No admin login telemetry logged yet.</p>
            ) : (
              loginAttempts.map((att) => (
                <div
                  key={att.id}
                  className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-bold ${
                          att.success ? 'text-[#25D366]' : 'text-rose-400'
                        }`}
                      >
                        {att.success ? 'SUCCESS' : 'DENIED'}
                      </span>
                      <span className="text-[#E9EDEF] font-medium truncate">{att.email}</span>
                      <span className="px-1.5 py-0.5 rounded bg-[#202C33] font-mono text-[10px] text-[#8696A0]">
                        {att.method}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#8696A0] mt-0.5 truncate">
                      IP: {att.ipAddress} {att.reason ? `· ${att.reason}` : ''}
                    </p>
                  </div>
                  <span className="text-[11px] text-[#8696A0] shrink-0">{att.createdAtText}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'admin_management') {
    return (
      <div className="space-y-5 max-w-5xl">
        {/* Atomic Super Admin Lock Card */}
        <div className="rounded-2xl bg-[#111B21] border border-[#25D366]/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#25D366]" />
              <h2 className="text-base font-display font-bold">Super Admin Immutable Lock</h2>
            </div>
            <p className="text-xs text-[#8696A0]">
              Primary Super Admin is restricted exclusively to verified owner accounts (including{' '}
              <span className="font-mono text-[#E9EDEF]">{PRIMARY_SUPER_ADMIN_EMAIL}</span>). Open admin registration is disabled.
            </p>
            <p className="text-xs font-mono text-[#25D366]">
              Owner: {superAdminEmail || currentEmail || PRIMARY_SUPER_ADMIN_EMAIL} ({superAdminUid?.slice(0, 12) || currentUid.slice(0, 12)}...)
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#25D366]/15 text-[#25D366] text-xs font-bold shrink-0">
            LOCKED & ENFORCED
          </span>
        </div>

        {/* Robust Gmail Search & Registered Users Permission Directory */}
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-[#25D366]" />
              <div>
                <h3 className="text-sm font-bold text-[#E9EDEF]">
                  Manage Admin — Filter Users by Gmail Address
                </h3>
                <p className="text-[11px] text-[#8696A0]">
                  Quickly search registered users, delegated Gmail grants, and admin members to update permissions.
                </p>
              </div>
            </div>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => void loadDirectoryUsers()}
                disabled={directoryLoading}
                className="px-3 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-semibold text-[#53BDEB] flex items-center gap-1.5 shrink-0 self-start sm:self-auto"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${directoryLoading ? 'animate-spin' : ''}`} />
                Refresh Directory
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={adminGmailSearch}
                onChange={(e) => setAdminGmailSearch(e.target.value)}
                placeholder="Search by Gmail address (e.g. name@gmail.com), user name, @handle, or role..."
                aria-label="Filter users by Gmail address"
                className="w-full h-10 pl-10 pr-9 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#25D366]"
              />
              {adminGmailSearch && (
                <button
                  type="button"
                  onClick={() => setAdminGmailSearch('')}
                  aria-label="Clear Gmail search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-[#8696A0] hover:text-[#E9EDEF] hover:bg-[#2A3942]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'admins', label: 'Admins' },
                  { id: 'standard', label: 'Users' },
                  { id: 'paused', label: 'Paused' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAdminFilterMode(tab.id)}
                  className={`h-10 px-3 rounded-xl text-xs font-semibold transition-colors ${
                    adminFilterMode === tab.id
                      ? 'bg-[#25D366] text-[#0B141A]'
                      : 'bg-[#202C33] text-[#AEBAC1] hover:text-[#E9EDEF] border border-[#2A3942]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {govMsg && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 text-xs text-[#25D366] font-medium">
              {govMsg}
            </div>
          )}
          {govError && (
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300 font-medium">
              {govError}
            </div>
          )}

          {isSuperAdmin && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] text-[#8696A0]">
                <span>
                  Registered Users ({filteredDirectoryUsers.length}
                  {normalizedAdminSearch || adminFilterMode !== 'all'
                    ? ` of ${directoryUsers.length}`
                    : ''}
                  )
                </span>
                <span className="font-mono text-[#53BDEB]">Verified Gmail Directory</span>
              </div>

              {directoryError && (
                <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
                  {directoryError}
                </p>
              )}

              <div className="max-h-80 overflow-y-auto custom-scrollbar divide-y divide-[#222E35] rounded-xl border border-[#222E35] bg-[#0B141A]">
                {directoryLoading && directoryUsers.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#8696A0] flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />
                    Loading registered users and Gmail addresses...
                  </div>
                ) : filteredDirectoryUsers.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#8696A0]">
                    No registered users match &ldquo;{adminGmailSearch || adminFilterMode}&rdquo;.
                  </div>
                ) : (
                  filteredDirectoryUsers.map((u) => {
                    const emailLower = u.email.trim().toLowerCase();
                    const grant = emailLower ? grantsByEmail.get(emailLower) : undefined;
                    const member = membersByUid.get(u.uid);
                    const isPrimary = isPrimarySuperAdminEmail(emailLower);
                    const currentUserRole: Exclude<AdminRoleId, 'super_admin'> =
                      (grant?.role as Exclude<AdminRoleId, 'super_admin'>) ||
                      (member?.role && member.role !== 'super_admin'
                        ? (member.role as Exclude<AdminRoleId, 'super_admin'>)
                        : 'moderator');
                    const selectedRole = rowRoles[u.uid] || currentUserRole;
                    const isBusy = rowBusyKey === u.uid;

                    return (
                      <div
                        key={u.uid}
                        className="p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {u.avatar ? (
                            <img
                              src={u.avatar}
                              alt={u.name}
                              className="w-9 h-9 rounded-full object-cover shrink-0 border border-[#2A3942]"
                            />
                          ) : (
                            <div
                              style={{ backgroundColor: u.avatarColor || '#00A884' }}
                              className="w-9 h-9 rounded-full flex items-center justify-center text-white font-bold text-xs shrink-0"
                            >
                              {u.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-[#E9EDEF] truncate">
                                {u.name}
                              </span>
                              {u.username && (
                                <span className="text-[11px] text-[#8696A0] truncate">
                                  @{u.username.replace(/^@/, '')}
                                </span>
                              )}
                              {isPrimary ? (
                                <span className="px-2 py-0.5 rounded bg-gradient-to-r from-amber-500 to-emerald-500 text-slate-950 text-[10px] font-extrabold">
                                  SUPER ADMIN
                                </span>
                              ) : grant ? (
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                                    grant.active
                                      ? 'bg-[#25D366]/15 text-[#25D366]'
                                      : 'bg-amber-500/15 text-amber-400'
                                  }`}
                                >
                                  {grant.role} • {grant.active ? 'Active' : 'Paused'}
                                </span>
                              ) : member ? (
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                                    member.active
                                      ? 'bg-sky-500/15 text-sky-300'
                                      : 'bg-rose-500/15 text-rose-400'
                                  }`}
                                >
                                  {member.role} • {member.active ? 'Active' : 'Disabled'}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded bg-[#202C33] text-[#8696A0] text-[10px]">
                                  Standard User
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#53BDEB] truncate mt-0.5">
                              <Mail className="w-3 h-3 shrink-0 opacity-75" />
                              <span className="truncate">
                                {u.email || `No verified Gmail saved (${u.uid.slice(0, 10)})`}
                              </span>
                            </div>
                          </div>
                        </div>

                        {!isPrimary && (
                          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                            {u.email ? (
                              <>
                                <select
                                  value={selectedRole}
                                  disabled={isBusy}
                                  onChange={(e) =>
                                    setRowRoles((prev) => ({
                                      ...prev,
                                      [u.uid]: e.target.value as Exclude<AdminRoleId, 'super_admin'>,
                                    }))
                                  }
                                  aria-label={`Role for ${u.email}`}
                                  className="h-8 px-2.5 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                                >
                                  <option value="moderator">Moderator</option>
                                  <option value="support">Support</option>
                                  <option value="analyst">Analyst</option>
                                </select>
                                {!grant ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setRowBusyKey(u.uid);
                                      try {
                                        const rec = await grantAdminAccessByEmail({
                                          email: u.email,
                                          role: selectedRole,
                                          grantedByUid: currentUid,
                                          grantedByEmail: currentEmail,
                                          targetUid: u.uid,
                                          note: `Granted from Gmail search directory (${u.name})`,
                                        });
                                        setGovMsg(
                                          `Granted ${rec.role} admin permissions to ${rec.email}.`
                                        );
                                        window.setTimeout(() => setGovMsg(''), 4000);
                                      } catch (err) {
                                        setGovMsg(
                                          err instanceof Error ? err.message : 'Grant failed.'
                                        );
                                      } finally {
                                        setRowBusyKey('');
                                      }
                                    }}
                                    className="h-8 px-3 rounded-lg bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] font-bold text-xs disabled:opacity-50"
                                  >
                                    {isBusy ? 'Saving...' : 'Grant Admin'}
                                  </button>
                                ) : (
                                  <>
                                    {selectedRole !== grant.role && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={async () => {
                                          setRowBusyKey(u.uid);
                                          try {
                                            await updateAdminEmailGrant(
                                              grant.id,
                                              { role: selectedRole },
                                              grant.targetUid || u.uid
                                            );
                                            setGovMsg(
                                              `Updated ${grant.email} role to ${selectedRole}.`
                                            );
                                            window.setTimeout(() => setGovMsg(''), 4000);
                                          } catch (err) {
                                            setGovMsg(
                                              err instanceof Error ? err.message : 'Update failed.'
                                            );
                                          } finally {
                                            setRowBusyKey('');
                                          }
                                        }}
                                        className="h-8 px-2.5 rounded-lg bg-[#00A884] hover:bg-[#008F72] text-white font-semibold text-xs disabled:opacity-50"
                                      >
                                        Update Role
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={async () => {
                                        setRowBusyKey(u.uid);
                                        setGovError('');
                                        try {
                                          await updateAdminEmailGrant(
                                            grant.id,
                                            { active: !grant.active },
                                            grant.targetUid || u.uid
                                          );
                                          setGovMsg(
                                            `${grant.active ? 'Paused' : 'Resumed'} admin grant for ${grant.email}.`
                                          );
                                          window.setTimeout(() => setGovMsg(''), 4000);
                                        } catch (err) {
                                          setGovError(
                                            err instanceof Error ? err.message : 'Unable to update admin grant status.'
                                          );
                                        } finally {
                                          setRowBusyKey('');
                                        }
                                      }}
                                      className="h-8 px-2.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] font-semibold text-xs disabled:opacity-50"
                                    >
                                      {grant.active ? 'Pause' : 'Resume'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        setPendingGovernanceConfirm({
                                          kind: 'revoke_grant',
                                          grantId: grant.id,
                                          targetUid: grant.targetUid || u.uid,
                                          email: grant.email,
                                        })
                                      }
                                      aria-label={`Revoke ${u.email}`}
                                      className="h-8 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 font-semibold text-xs disabled:opacity-50"
                                    >
                                      Revoke
                                    </button>
                                  </>
                                )}
                              </>
                            ) : (
                              <span className="text-[11px] text-[#8696A0]">
                                Email required for grant
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Direct Gmail Admin Panel Access Delegation */}
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#25D366]" />
              <div>
                <h3 className="text-sm font-bold">Delegate Admin Panel Access by Gmail</h3>
                <p className="text-[11px] text-[#8696A0]">
                  Grant or revoke Admin Panel visibility for any verified Gmail user account.
                </p>
              </div>
            </div>
            <span className="text-xs font-mono text-[#25D366]">
              {filteredEmailGrants.length}
              {filteredEmailGrants.length !== emailGrants.length ? ` / ${emailGrants.length}` : ''} grants
            </span>
          </div>

          {!isSuperAdmin ? (
            <p className="text-xs text-amber-400">
              Only {PRIMARY_SUPER_ADMIN_EMAIL} can grant or revoke Admin Panel access for other Gmails.
            </p>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!grantEmailInput.trim() || grantBusy) return;
                setGrantBusy(true);
                setGovError('');
                try {
                  const matchedDir = directoryUsers.find(
                    (d) => d.email.trim().toLowerCase() === grantEmailInput.trim().toLowerCase()
                  );
                  const rec = await grantAdminAccessByEmail({
                    email: grantEmailInput.trim(),
                    role: grantRoleInput,
                    grantedByUid: currentUid,
                    grantedByEmail: currentEmail,
                    targetUid: matchedDir?.uid,
                    note: grantNoteInput.trim(),
                  });
                  setGrantEmailInput('');
                  setGrantNoteInput('');
                  setGovMsg(`Granted Admin Panel (${rec.role}) access to ${rec.email}.`);
                  window.setTimeout(() => setGovMsg(''), 4000);
                } catch (err) {
                  setGovError(err instanceof Error ? err.message : 'Unable to grant Gmail access.');
                } finally {
                  setGrantBusy(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2.5"
            >
              <input
                type="email"
                required
                value={grantEmailInput}
                onChange={(e) => setGrantEmailInput(e.target.value)}
                placeholder="user@gmail.com"
                className="sm:col-span-5 h-10 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
              />
              <input
                type="text"
                value={grantNoteInput}
                onChange={(e) => setGrantNoteInput(e.target.value)}
                placeholder="Note (optional)"
                className="sm:col-span-3 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
              <select
                value={grantRoleInput}
                onChange={(e) =>
                  setGrantRoleInput(e.target.value as Exclude<AdminRoleId, 'super_admin'>)
                }
                className="sm:col-span-2 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="moderator">Moderator</option>
                <option value="support">Support</option>
                <option value="analyst">Analyst</option>
              </select>
              <button
                type="submit"
                disabled={grantBusy}
                className="sm:col-span-2 h-10 px-4 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d] disabled:opacity-50"
              >
                {grantBusy ? 'Saving...' : 'Grant Gmail'}
              </button>
            </form>
          )}

          {filteredEmailGrants.length === 0 ? (
            <p className="text-xs text-[#8696A0]">
              {emailGrants.length === 0
                ? `No delegated Gmail admins yet. Only ${PRIMARY_SUPER_ADMIN_EMAIL} sees the Admin Panel.`
                : 'No Gmail grants match the current search filter.'}
            </p>
          ) : (
            <div className="space-y-2">
              {filteredEmailGrants.map((g) => (
                <div
                  key={g.id}
                  className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-[#E9EDEF] truncate">{g.email}</span>
                      <span className="px-2 py-0.5 rounded bg-[#202C33] text-[10px] font-mono uppercase text-[#25D366]">
                        {g.role}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          g.active
                            ? 'bg-[#25D366]/15 text-[#25D366]'
                            : 'bg-amber-500/15 text-amber-400'
                        }`}
                      >
                        {g.active ? 'Active' : 'Paused'}
                      </span>
                    </div>
                    {g.note && <p className="text-[11px] text-[#8696A0] mt-0.5">{g.note}</p>}
                  </div>
                  {isSuperAdmin && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        value={g.role}
                        disabled={rowBusyKey === g.id}
                        onChange={async (e) => {
                          const nextRole = e.target.value as Exclude<AdminRoleId, 'super_admin'>;
                          setRowBusyKey(g.id);
                          setGovError('');
                          try {
                            await updateAdminEmailGrant(g.id, { role: nextRole }, g.targetUid);
                            setGovMsg(`Updated ${g.email} role to ${nextRole}.`);
                            window.setTimeout(() => setGovMsg(''), 4000);
                          } catch (err) {
                            setGovError(
                              err instanceof Error ? err.message : 'Unable to update role.'
                            );
                          } finally {
                            setRowBusyKey('');
                          }
                        }}
                        aria-label={`Change role for ${g.email}`}
                        className="h-7 px-2 rounded-lg bg-[#202C33] border border-[#2A3942] text-[11px] text-[#E9EDEF] disabled:opacity-50"
                      >
                        <option value="moderator">Moderator</option>
                        <option value="support">Support</option>
                        <option value="analyst">Analyst</option>
                      </select>
                      <button
                        type="button"
                        disabled={rowBusyKey === g.id}
                        onClick={async () => {
                          setRowBusyKey(g.id);
                          setGovError('');
                          try {
                            await updateAdminEmailGrant(g.id, { active: !g.active }, g.targetUid);
                            setGovMsg(
                              `${g.active ? 'Paused' : 'Resumed'} admin grant for ${g.email}.`
                            );
                            window.setTimeout(() => setGovMsg(''), 4000);
                          } catch (err) {
                            setGovError(
                              err instanceof Error ? err.message : 'Unable to update grant status.'
                            );
                          } finally {
                            setRowBusyKey('');
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#202C33] text-xs font-semibold text-[#E9EDEF] disabled:opacity-50"
                      >
                        {g.active ? 'Pause' : 'Resume'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingGovernanceConfirm({
                            kind: 'revoke_grant',
                            grantId: g.id,
                            targetUid: g.targetUid,
                            email: g.email,
                          })
                        }
                        aria-label={`Revoke ${g.email}`}
                        className="p-1.5 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Invite Admin Form */}
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#25D366]" />
            <h3 className="text-sm font-bold">Invite Authorized Sub-Admin</h3>
          </div>
          {!isSuperAdmin ? (
            <p className="text-xs text-amber-400">
              Only the Super Admin can invite, promote, or remove administrators.
            </p>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!inviteEmail.trim() || inviteBusy) return;
                setInviteBusy(true);
                setGovError('');
                try {
                  const inv = await onCreateInvite(inviteEmail.trim(), inviteRole);
                  setInviteEmail('');
                  setGovMsg(`Created invite token ${inv.id} for ${inv.targetEmail}.`);
                  window.setTimeout(() => setGovMsg(''), 4000);
                } catch (err) {
                  setGovError(
                    err instanceof Error ? err.message : 'Unable to generate invite token.'
                  );
                } finally {
                  setInviteBusy(false);
                }
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="colleague@domain.com"
                className="flex-1 min-w-0 w-full h-10 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as Exclude<AdminRoleId, 'super_admin'>)}
                className="h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              >
                <option value="moderator">Moderator</option>
                <option value="support">Support</option>
                <option value="analyst">Analyst</option>
              </select>
              <button
                type="submit"
                disabled={inviteBusy}
                className="h-10 px-5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d] disabled:opacity-50"
              >
                {inviteBusy ? 'Creating...' : 'Generate Invite Token'}
              </button>
            </form>
          )}
        </div>

        {/* Active Admin Members */}
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#53BDEB]" />
            <h3 className="text-sm font-bold">
              Authorized Admin Roster ({filteredAdminMembers.length}
              {filteredAdminMembers.length !== adminMembers.length ? ` / ${adminMembers.length}` : ''})
            </h3>
          </div>
          <div className="space-y-2.5">
            {filteredAdminMembers.map((m) => (
              <div
                key={m.uid}
                className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-[#E9EDEF]">{m.displayName}</span>
                    <span className="px-2 py-0.5 rounded bg-[#202C33] text-[10px] font-mono uppercase text-[#25D366]">
                      {m.role}
                    </span>
                    {!m.active && (
                      <span className="px-2 py-0.5 rounded bg-rose-500/15 text-[10px] text-rose-400 font-semibold">
                        Disabled
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#8696A0] mt-0.5">
                    {m.email} · UID: <span className="font-mono">{m.uid.slice(0, 12)}...</span>
                  </p>
                </div>

                {isSuperAdmin && m.role !== 'super_admin' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={m.role}
                      disabled={rowBusyKey === m.uid}
                      onChange={async (e) => {
                        const nextRole = e.target.value as AdminRoleId;
                        setRowBusyKey(m.uid);
                        setGovError('');
                        try {
                          await onUpdateAdminMember(m.uid, { role: nextRole });
                          setGovMsg(`Updated ${m.email} role to ${nextRole}.`);
                          window.setTimeout(() => setGovMsg(''), 4000);
                        } catch (err) {
                          setGovError(
                            err instanceof Error ? err.message : 'Unable to update admin member role.'
                          );
                        } finally {
                          setRowBusyKey('');
                        }
                      }}
                      className="h-8 px-2.5 rounded-lg bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] disabled:opacity-50"
                    >
                      <option value="moderator">Moderator</option>
                      <option value="support">Support</option>
                      <option value="analyst">Analyst</option>
                    </select>
                    <button
                      type="button"
                      disabled={rowBusyKey === m.uid}
                      onClick={async () => {
                        setRowBusyKey(m.uid);
                        setGovError('');
                        try {
                          await onUpdateAdminMember(m.uid, { active: !m.active });
                          setGovMsg(
                            `${m.active ? 'Disabled' : 'Enabled'} admin member ${m.email}.`
                          );
                          window.setTimeout(() => setGovMsg(''), 4000);
                        } catch (err) {
                          setGovError(
                            err instanceof Error ? err.message : 'Unable to update admin status.'
                          );
                        } finally {
                          setRowBusyKey('');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#202C33] text-xs font-semibold text-[#E9EDEF] disabled:opacity-50"
                    >
                      {m.active ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      disabled={rowBusyKey === m.uid}
                      onClick={() =>
                        setPendingGovernanceConfirm({
                          kind: 'delete_admin_member',
                          uid: m.uid,
                          email: m.email || m.displayName,
                        })
                      }
                      aria-label="Remove admin"
                      className="p-1.5 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Pending Invites */}
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3">
          <h3 className="text-sm font-bold">
            Admin Invitation Tokens ({filteredAdminInvites.length}
            {filteredAdminInvites.length !== adminInvites.length ? ` / ${adminInvites.length}` : ''})
          </h3>
          {filteredAdminInvites.length === 0 ? (
            <p className="text-xs text-[#8696A0]">
              {adminInvites.length === 0
                ? 'No invite tokens created.'
                : 'No invite tokens match the current Gmail filter.'}
            </p>
          ) : (
            <div className="space-y-2">
              {filteredAdminInvites.map((inv) => (
                <div
                  key={inv.id}
                  className="p-3 rounded-xl bg-[#0B141A] border border-[#222E35] flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#E9EDEF]">
                      {inv.targetEmail} · <span className="text-[#25D366]">{inv.role}</span>
                    </p>
                    <p className="font-mono text-[11px] text-[#8696A0] truncate">
                      Token: {inv.id} · {inv.used ? 'Redeemed' : 'Active'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!inv.used && (
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard?.writeText(inv.id);
                          setCopiedId(inv.id);
                          window.setTimeout(() => setCopiedId(''), 1800);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#202C33] text-[#25D366] font-semibold flex items-center gap-1"
                      >
                        {copiedId === inv.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedId === inv.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    )}
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingGovernanceConfirm({
                            kind: 'delete_invite',
                            inviteId: inv.id,
                            email: inv.targetEmail,
                          })
                        }
                        aria-label={`Delete invite for ${inv.targetEmail}`}
                        className="p-1.5 rounded-lg text-[#8696A0] hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <AdminConfirmDialog
          open={Boolean(pendingGovernanceConfirm)}
          title={
            pendingGovernanceConfirm?.kind === 'delete_invite'
              ? 'Delete Admin Invitation Token'
              : pendingGovernanceConfirm?.kind === 'delete_admin_member'
                ? 'Remove Authorized Admin'
                : 'Revoke Gmail Admin Access'
          }
          description={
            pendingGovernanceConfirm?.kind === 'delete_invite'
              ? `Permanently delete the invitation token for ${pendingGovernanceConfirm.email}? It can no longer be redeemed.`
              : pendingGovernanceConfirm?.kind === 'delete_admin_member'
                ? `Permanently remove ${pendingGovernanceConfirm.email} from the authorized admin roster?`
                : `Immediately revoke Admin Panel access for ${pendingGovernanceConfirm?.kind === 'revoke_grant' ? pendingGovernanceConfirm.email : ''}?`
          }
          confirmLabel={
            pendingGovernanceConfirm?.kind === 'delete_invite'
              ? 'Delete Token'
              : pendingGovernanceConfirm?.kind === 'delete_admin_member'
                ? 'Remove Admin'
                : 'Revoke Access'
          }
          tone="danger"
          busy={govConfirmBusy}
          onCancel={() => !govConfirmBusy && setPendingGovernanceConfirm(null)}
          onConfirm={async () => {
            if (!pendingGovernanceConfirm) return;
            setGovConfirmBusy(true);
            setGovError('');
            try {
              if (pendingGovernanceConfirm.kind === 'revoke_grant') {
                await revokeAdminEmailGrant(
                  pendingGovernanceConfirm.grantId,
                  pendingGovernanceConfirm.targetUid
                );
                setGovMsg(`Revoked admin access for ${pendingGovernanceConfirm.email}.`);
              } else if (pendingGovernanceConfirm.kind === 'delete_admin_member') {
                await onDeleteAdminMember(pendingGovernanceConfirm.uid);
                setGovMsg(`Removed admin ${pendingGovernanceConfirm.email}.`);
              } else {
                await onDeleteInvite(pendingGovernanceConfirm.inviteId);
                setGovMsg(`Deleted invite token for ${pendingGovernanceConfirm.email}.`);
              }
              window.setTimeout(() => setGovMsg(''), 4000);
              setPendingGovernanceConfirm(null);
            } catch (err) {
              setGovError(err instanceof Error ? err.message : 'Unable to complete governance action.');
            } finally {
              setGovConfirmBusy(false);
            }
          }}
        />
      </div>
    );
  }

  if (mode === 'roles_permissions') {
    const roleList: AdminRoleId[] = ['super_admin', 'moderator', 'support', 'analyst'];
    return (
      <div className="space-y-5 max-w-6xl">
        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-[#25D366]" />
              <h2 className="text-base font-display font-bold">Role & Permission Matrix (RBAC)</h2>
            </div>
            <p className="text-xs text-[#8696A0] mt-1">
              Configure fine-grained permissions per admin role tier and enforce across dashboard actions.
            </p>
          </div>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={async () => {
                setGovError('');
                try {
                  await onSaveRoleMatrix(rolesDraft);
                  setGovMsg('RBAC permissions matrix saved to Firestore.');
                  window.setTimeout(() => setGovMsg(''), 2500);
                } catch (err) {
                  setGovError(err instanceof Error ? err.message : 'Failed to save RBAC permissions matrix.');
                }
              }}
              className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d]"
            >
              Save Role Matrix
            </button>
          )}
        </div>
        {govError && <p className="text-xs text-rose-400 font-medium">{govError}</p>}
        {govMsg && <p className="text-xs text-[#25D366] font-medium">{govMsg}</p>}

        <div className="rounded-2xl bg-[#111B21] border border-[#222E35] overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-[#222E35] text-xs text-[#8696A0]">
                <th className="py-3 px-4 font-medium">Permission</th>
                {roleList.map((r) => (
                  <th key={r} className="py-3 px-4 font-medium uppercase text-center">
                    {r.replace('_', ' ')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222E35]/70 text-xs">
              {PERMISSION_KEYS.map((perm) => (
                <tr key={perm.key} className="hover:bg-[#202C33]/30">
                  <td className="py-3 px-4 font-medium text-[#E9EDEF]">{perm.label}</td>
                  {roleList.map((roleId) => {
                    const checked = Boolean(
                      rolesDraft[roleId]?.[perm.key] ?? DEFAULT_ADMIN_ROLES[roleId]?.[perm.key]
                    );
                    const disabled = !isSuperAdmin || roleId === 'super_admin';
                    return (
                      <td key={roleId} className="py-3 px-4 text-center">
                        <input
                          type="checkbox"
                          disabled={disabled}
                          checked={checked}
                          onChange={(e) =>
                            setRolesDraft((prev) => ({
                              ...prev,
                              [roleId]: {
                                ...prev[roleId],
                                [perm.key]: e.target.checked,
                              },
                            }))
                          }
                          className="w-4 h-4 accent-[#25D366] cursor-pointer disabled:opacity-60"
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === 'activity_logs') {
    return (
      <div className="space-y-4 max-w-5xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#25D366]" />
            <div>
              <h2 className="text-base font-display font-bold">Immutable Admin Activity Logs</h2>
              <p className="text-xs text-[#8696A0]">
                Append-only Firestore audit trail (`allow update, delete: if false`)
              </p>
            </div>
          </div>
          <span className="text-xs font-mono text-[#25D366]">{activityLogs.length} entries</span>
        </div>

        <div className="space-y-2">
          {activityLogs.length === 0 ? (
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-8 text-center text-xs text-[#8696A0]">
              No admin operations logged yet. Administrative actions automatically record here.
            </div>
          ) : (
            activityLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-[#25D366]/15 text-[#25D366] font-mono font-semibold">
                      {log.action}
                    </span>
                    <span className="font-semibold text-[#E9EDEF]">{log.target}</span>
                    <span className="text-[#8696A0]">by {log.actorEmail}</span>
                  </div>
                  <p className="text-[#8696A0]">{log.details}</p>
                  {log.ipAddress && (
                    <p className="text-[11px] font-mono text-[#8696A0]/80">IP: {log.ipAddress}</p>
                  )}
                </div>
                <span className="text-[11px] text-[#8696A0] shrink-0">{log.createdAtText}</span>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (mode === 'auth_settings') {
    return (
      <div className="max-w-3xl space-y-5">
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] divide-y divide-[#222E35]">
        <div className="p-5 flex items-center gap-2.5">
          <KeyRound className="w-5 h-5 text-[#25D366]" />
          <div>
            <h2 className="text-base font-display font-bold">Authentication & Session Policies</h2>
            <p className="text-xs text-[#8696A0]">Configure onboarding verification, password rules & admin timeouts</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            setAuthDraft((p) => ({ ...p, allowNewRegistrations: !p.allowNewRegistrations }))
          }
          className="w-full flex items-center justify-between p-5 text-left hover:bg-[#202C33]/35"
        >
          <div>
            <p className="text-sm font-medium text-[#E9EDEF]">Allow public user registrations</p>
            <p className="text-xs text-[#8696A0] mt-0.5">Disable to restrict onboarding to existing users only</p>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-xs font-semibold ${
              authDraft.allowNewRegistrations
                ? 'bg-[#25D366]/15 text-[#25D366]'
                : 'bg-rose-500/15 text-rose-400'
            }`}
          >
            {authDraft.allowNewRegistrations ? 'Open' : 'Paused'}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            setAuthDraft((p) => ({ ...p, requireEmailVerification: !p.requireEmailVerification }))
          }
          className="w-full flex items-center justify-between p-5 text-left hover:bg-[#202C33]/35"
        >
          <div>
            <p className="text-sm font-medium text-[#E9EDEF]">Require verified email for standard sign-ups</p>
            <p className="text-xs text-[#8696A0] mt-0.5">Enforce email verification before profile activation</p>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-xs font-semibold ${
              authDraft.requireEmailVerification
                ? 'bg-[#25D366]/15 text-[#25D366]'
                : 'bg-[#202C33] text-[#8696A0]'
            }`}
          >
            {authDraft.requireEmailVerification ? 'Required' : 'Optional'}
          </span>
        </button>

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="text-xs text-[#8696A0]">
            Minimum password length
            <input
              type="number"
              min={6}
              max={32}
              value={authDraft.passwordMinLength ?? 8}
              onChange={(e) =>
                setAuthDraft((p) => ({ ...p, passwordMinLength: Number(e.target.value) || 8 }))
              }
              className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
            />
          </label>
          <label className="text-xs text-[#8696A0]">
            Admin idle timeout (minutes)
            <input
              type="number"
              min={5}
              max={480}
              value={authDraft.adminSessionTimeoutMin ?? 60}
              onChange={(e) =>
                setAuthDraft((p) => ({
                  ...p,
                  adminSessionTimeoutMin: Number(e.target.value) || 60,
                }))
              }
              className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
            />
          </label>
        </div>

        <div className="p-5 flex items-center justify-between gap-3">
          {govError ? (
            <span className="text-xs text-rose-400">{govError}</span>
          ) : govMsg ? (
            <span className="text-xs text-[#25D366]">{govMsg}</span>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={async () => {
              setGovError('');
              try {
                await onSaveSystemConfig(authDraft);
                setGovMsg('Authentication settings saved.');
                window.setTimeout(() => setGovMsg(''), 2500);
              } catch (err) {
                setGovError(err instanceof Error ? err.message : 'Failed to save authentication settings.');
              }
            }}
            className="px-5 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d]"
          >
            Save Auth Policies
          </button>
        </div>
      </div>

      <AdminLoginSecurityPanel isSuperAdmin={isSuperAdmin} />
      </div>
    );
  }

  // mode === 'customization'
  const resolvedPreviewName = brandDraft.appName.trim() || 'NEXUS CHAT PRO';
  const resolvedShortLabel =
    resolvedPreviewName.toLowerCase() === 'chat with friend'
      ? 'ChatFriend'
      : resolvedPreviewName.toLowerCase().startsWith('nexus chat')
        ? 'NEXUS CHAT'
        : resolvedPreviewName.length <= 12
          ? resolvedPreviewName
          : resolvedPreviewName.slice(0, 12).trim();

  const handleSelectCustomAppLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBrandError('');
    setLogoUploading(true);
    try {
      const pngDataUrl = await processAppDownloadLogoFile(file);
      setBrandDraft((p) => ({ ...p, logoUrl: pngDataUrl }));
    } catch (err) {
      setBrandError(err instanceof Error ? err.message : 'Unable to process selected logo image.');
    } finally {
      setLogoUploading(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-5">
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Palette className="w-5 h-5 text-[#25D366]" />
            <div>
              <h2 className="text-base font-display font-bold">
                App Download Name, Logo &amp; Customization
              </h2>
              <p className="text-xs text-[#8696A0]">
                Controls the PWA install name, Home Screen icon (Android &amp; iPhone), page title, and active modules.
              </p>
            </div>
          </div>
        </div>

        {/* Live Download / Home Screen Icon Preview */}
        <div className="rounded-2xl bg-[#0B141A] border border-[#222E35] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-16 h-16 rounded-2xl bg-[#111B21] border border-[#2A3942] flex items-center justify-center overflow-hidden p-1.5 shadow-lg shrink-0">
              <BrandLogo size={52} src={brandDraft.logoUrl} alt={resolvedPreviewName} />
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#25D366]">
                <Smartphone className="w-3 h-3" />
                <span>PWA Download &amp; Home Screen Preview</span>
              </div>
              <p className="text-sm font-display font-bold text-[#E9EDEF] truncate mt-0.5">
                {resolvedPreviewName}
              </p>
              <p className="text-[11px] text-[#8696A0] truncate">
                Home Screen short label: <span className="font-mono text-[#E9EDEF]">{resolvedShortLabel}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={brandLogoFileRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleSelectCustomAppLogo(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={logoUploading}
              onClick={() => brandLogoFileRef.current?.click()}
              className="px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-xs font-bold text-[#0B141A] flex items-center gap-1.5 disabled:opacity-50"
            >
              {logoUploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{logoUploading ? 'Optimizing PNG...' : 'Upload App Logo'}</span>
            </button>
            {brandDraft.logoUrl && brandDraft.logoUrl !== '/pwa-192x192.png' && (
              <button
                type="button"
                onClick={() => setBrandDraft((p) => ({ ...p, logoUrl: '/pwa-192x192.png' }))}
                className="px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs text-[#E9EDEF] flex items-center gap-1.5"
                title="Reset to default logo"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#8696A0]" />
                <span>Reset Logo</span>
              </button>
            )}
          </div>
        </div>

        {brandError && (
          <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5">
            {brandError}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="text-xs text-[#8696A0]">
            App Download &amp; Display Name
            <input
              type="text"
              maxLength={60}
              value={brandDraft.appName}
              onChange={(e) => setBrandDraft((p) => ({ ...p, appName: e.target.value }))}
              placeholder="e.g. My Chat App"
              className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
            />
          </label>
          <label className="text-xs text-[#8696A0]">
            Platform Tagline / Store Description
            <input
              type="text"
              maxLength={160}
              value={brandDraft.tagline}
              onChange={(e) => setBrandDraft((p) => ({ ...p, tagline: e.target.value }))}
              className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
            />
          </label>
          <label className="text-xs text-[#8696A0]">
            App Download Logo (Upload above or paste HTTPS URL)
            <input
              type="text"
              value={brandDraft.logoUrl.startsWith('data:') ? '(Uploaded custom PNG app logo)' : brandDraft.logoUrl}
              onChange={(e) => {
                const v = e.target.value;
                if (v === '(Uploaded custom PNG app logo)') return;
                setBrandDraft((p) => ({ ...p, logoUrl: v }));
              }}
              placeholder="/pwa-192x192.png or https://example.com/logo.png"
              className="mt-1.5 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
            />
          </label>
          <label className="text-xs text-[#8696A0]">
            Primary Accent Color
            <div className="mt-1.5 flex items-center gap-2">
              <input
                type="color"
                value={brandDraft.accentColor}
                onChange={(e) => setBrandDraft((p) => ({ ...p, accentColor: e.target.value }))}
                className="w-10 h-10 rounded-lg bg-transparent border-0 cursor-pointer"
              />
              <input
                type="text"
                value={brandDraft.accentColor}
                onChange={(e) => setBrandDraft((p) => ({ ...p, accentColor: e.target.value }))}
                className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono text-[#E9EDEF]"
              />
            </div>
          </label>
        </div>

        <div className="pt-2 border-t border-[#222E35] space-y-2">
          <p className="text-xs font-semibold text-[#E9EDEF]">Enabled Navigation Modules</p>
          <div className="flex flex-wrap gap-2">
            {(['chats', 'updates', 'discover', 'tiktok', 'communities', 'calls'] as const).map((mod) => {
              const active = brandDraft.enabledModules[mod] !== false;
              return (
                <button
                  key={mod}
                  type="button"
                  onClick={() =>
                    setBrandDraft((p) => ({
                      ...p,
                      enabledModules: { ...p.enabledModules, [mod]: !active },
                    }))
                  }
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold capitalize transition-colors ${
                    active
                      ? 'bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/35'
                      : 'bg-[#202C33] text-[#8696A0] border border-[#2A3942]'
                  }`}
                >
                  {mod}: {active ? 'ON' : 'OFF'}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          {govMsg ? <span className="text-xs text-[#25D366]">{govMsg}</span> : <span />}
          <button
            type="button"
            disabled={brandSaving || logoUploading}
            onClick={async () => {
              setBrandError('');
              setBrandSaving(true);
              try {
                await onSaveBranding(brandDraft);
                setGovMsg('App download name, logo & branding saved live.');
                window.setTimeout(() => setGovMsg(''), 2800);
              } catch (err) {
                setBrandError(
                  err instanceof Error ? err.message : 'Unable to save branding configuration.'
                );
              } finally {
                setBrandSaving(false);
              }
            }}
            className="px-5 py-2.5 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold hover:bg-[#1ebe5d] disabled:opacity-50 flex items-center gap-1.5"
          >
            {brandSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{brandSaving ? 'Saving...' : 'Save Customization'}</span>
          </button>
        </div>
      </div>

      {/* Live Modular Config Snippet */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#E9EDEF]">
          <ShieldCheck className="w-4 h-4 text-[#25D366]" />
          <span>Universal Modular Configuration Snapshot (`app_config/branding`)</span>
        </div>
        <pre className="p-3.5 rounded-xl bg-[#0B141A] border border-[#222E35] text-[11px] font-mono text-[#25D366] overflow-x-auto">
          {JSON.stringify(
            {
              ...brandDraft,
              logoUrl: brandDraft.logoUrl.startsWith('data:')
                ? `(data:image/png;base64,... ${brandDraft.logoUrl.length} chars)`
                : brandDraft.logoUrl,
            },
            null,
            2
          )}
        </pre>
      </div>
    </div>
  );
};
