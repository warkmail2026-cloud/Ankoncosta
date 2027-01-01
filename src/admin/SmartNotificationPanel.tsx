import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bell,
  Check,
  CreditCard,
  Crown,
  Edit3,
  FileText,
  Gamepad2,
  Landmark,
  Loader2,
  Megaphone,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldAlert,
  Sliders,
  Smartphone,
  Trash2,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AdminUser,
  GlobalNotificationControlConfig,
  NexusNotificationCategory,
  NexusNotificationDestinationKind,
  NexusNotificationTemplate,
  NotificationDeliveryLog,
  NotificationPriority,
  SmartNotificationRecord,
} from '../types';
import {
  deleteSmartNotification,
  sendSmartAdminNotification,
} from '../services/smartNotificationService';
import {
  DEFAULT_CLIENT_NOTIFICATION_CONFIG,
  fetchAdminNotificationControl,
  saveAdminNotificationControl,
} from '../services/globalNotificationService';
import { AdminConfirmDialog } from '../components/AdminConfirmDialog';

interface SmartNotificationPanelProps {
  users: AdminUser[];
  notifications: SmartNotificationRecord[];
  adminUid: string;
  adminEmail?: string;
  onAuditLog?: (action: string, target: string, details: string) => Promise<void> | void;
}

type AdminNotifTab = 'send' | 'controls' | 'templates' | 'logs';

const PRIORITY_STYLE: Record<NotificationPriority, string> = {
  low: 'bg-slate-500/15 text-slate-300',
  normal: 'bg-[#25D366]/15 text-[#25D366]',
  high: 'bg-amber-500/15 text-amber-300',
  urgent: 'bg-rose-500/15 text-rose-300',
};

const DELIVERY_STATUS_STYLE: Record<NotificationDeliveryLog['status'], string> = {
  delivered: 'bg-[#25D366]/15 text-[#25D366]',
  partial: 'bg-amber-500/15 text-amber-300',
  in_app_only: 'bg-sky-500/15 text-sky-300',
  failed: 'bg-rose-500/15 text-rose-300',
  skipped_disabled: 'bg-slate-500/15 text-slate-300',
};

const CATEGORY_OPTIONS: Array<{
  id: NexusNotificationCategory;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'admin', label: 'Admin Announcements', icon: Megaphone },
  { id: 'payments', label: 'Payments', icon: CreditCard },
  { id: 'subscriptions', label: 'Subscriptions', icon: Crown },
  { id: 'security', label: 'Security Alerts', icon: ShieldAlert },
  { id: 'bank_card', label: 'NEXUS Bank & Card', icon: Landmark },
  { id: 'messages', label: 'Messages & Social', icon: MessageSquare },
  { id: 'games_rewards', label: 'Games & Rewards', icon: Gamepad2 },
  { id: 'account', label: 'Account & Profile', icon: UserCheck },
];

const DESTINATION_OPTIONS: Array<{ value: NexusNotificationDestinationKind; label: string }> = [
  { value: 'notifications_center', label: 'Notifications Center (Default)' },
  { value: 'admin_announcement', label: 'Admin Announcement Highlight' },
  { value: 'subscription', label: 'Subscription Plans Modal' },
  { value: 'payment_details', label: 'Payments & Checkout' },
  { value: 'bank_card', label: 'NEXUS Bank Card' },
  { value: 'bank_wallet', label: 'NEXUS Bank Wallet & Transfers' },
  { value: 'security_settings', label: 'Security Settings' },
  { value: 'account_settings', label: 'Account & Profile Settings' },
  { value: 'messages', label: 'Chats / Specific Thread' },
  { value: 'discover_requests', label: 'Discover Friend / Follow Requests' },
  { value: 'games_rewards', label: 'Games & Rewards Hub' },
  { value: 'app_updates', label: 'App Update History' },
];

const TEMPLATE_PLACEHOLDERS = [
  '{{userName}}',
  '{{amountLabel}}',
  '{{planName}}',
  '{{cardCode}}',
  '{{trxId}}',
  '{{reason}}',
  '{{platform}}',
  '{{xp}}',
  '{{senderName}}',
];

export const SmartNotificationPanel: React.FC<SmartNotificationPanelProps> = ({
  users,
  notifications,
  adminUid,
  adminEmail,
  onAuditLog,
}) => {
  const [activeTab, setActiveTab] = useState<AdminNotifTab>('send');

  // Send Tab State
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState<NexusNotificationCategory>('admin');
  const [priority, setPriority] = useState<NotificationPriority>('normal');
  const [targetMode, setTargetMode] = useState<'all' | 'selected'>('all');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [destinationKind, setDestinationKind] =
    useState<NexusNotificationDestinationKind>('admin_announcement');
  const [destinationTargetId, setDestinationTargetId] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [dispatchPush, setDispatchPush] = useState(true);
  const [sending, setSending] = useState(false);

  // Control Center Config + Logs State
  const [config, setConfig] = useState<GlobalNotificationControlConfig>(
    DEFAULT_CLIENT_NOTIFICATION_CONFIG
  );
  const [deliveryLogs, setDeliveryLogs] = useState<NotificationDeliveryLog[]>([]);
  const [pushStats, setPushStats] = useState({ registeredUsers: 0, registeredDevices: 0 });
  const [loadingControl, setLoadingControl] = useState(false);
  const [savingControl, setSavingControl] = useState(false);

  // Templates Editor State
  const [editingTemplate, setEditingTemplate] = useState<NexusNotificationTemplate | null>(null);
  const [tplId, setTplId] = useState('');
  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] = useState<NexusNotificationCategory>('admin');
  const [tplEventType, setTplEventType] = useState('custom_announcement');
  const [tplTitle, setTplTitle] = useState('');
  const [tplMessage, setTplMessage] = useState('');
  const [tplPriority, setTplPriority] = useState<NotificationPriority>('normal');
  const [tplDestKind, setTplDestKind] =
    useState<NexusNotificationDestinationKind>('admin_announcement');
  const [tplEnabled, setTplEnabled] = useState(true);
  const [pendingDeleteTemplate, setPendingDeleteTemplate] =
    useState<NexusNotificationTemplate | null>(null);

  // Shared Feedback + Broadcast Delete Confirm
  const [resultMsg, setResultMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [pendingDeleteNotif, setPendingDeleteNotif] = useState<SmartNotificationRecord | null>(
    null
  );
  const [deletingNotif, setDeletingNotif] = useState(false);

  const flashSuccess = (msg: string) => {
    setErrMsg('');
    setResultMsg(msg);
    window.setTimeout(() => setResultMsg(''), 5000);
  };

  const loadControlData = useCallback(async () => {
    setLoadingControl(true);
    try {
      const data = await fetchAdminNotificationControl();
      setConfig({
        ...DEFAULT_CLIENT_NOTIFICATION_CONFIG,
        ...data.config,
        categories: {
          ...DEFAULT_CLIENT_NOTIFICATION_CONFIG.categories,
          ...(data.config.categories || {}),
        },
        templates: Array.isArray(data.config.templates) ? data.config.templates : [],
      });
      setDeliveryLogs(data.deliveryLogs || []);
      setPushStats(data.pushStats || { registeredUsers: 0, registeredDevices: 0 });
    } catch (err) {
      setErrMsg(
        err instanceof Error ? err.message : 'Unable to load Global Notification Control settings.'
      );
    } finally {
      setLoadingControl(false);
    }
  }, []);

  useEffect(() => {
    void loadControlData();
  }, [loadControlData]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter(
      (u) => !q || u.name.toLowerCase().includes(q) || u.handle.toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  const applyTemplateToSendForm = (tpl: NexusNotificationTemplate) => {
    setSelectedTemplateId(tpl.id);
    setTitle(tpl.titleTemplate);
    setMessage(tpl.messageTemplate);
    setCategory(tpl.category);
    setPriority(tpl.priority);
    setDestinationKind(tpl.destinationKind || 'notifications_center');
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim() || sending) return;
    setSending(true);
    setErrMsg('');
    setResultMsg('');
    try {
      const res = await sendSmartAdminNotification({
        title: title.trim(),
        message: message.trim(),
        category,
        priority,
        targetMode,
        targetUids: selectedUids,
        adminUid,
        adminEmail,
        dispatchPush,
        destination: {
          kind: destinationKind,
          ...(destinationTargetId.trim() ? { targetId: destinationTargetId.trim() } : {}),
        },
      });
      await onAuditLog?.(
        'send_smart_notification',
        `user_notifications/${res.notifId}`,
        `category=${category}, priority=${priority}, dest=${destinationKind}, target=${targetMode} (${targetMode === 'selected' ? selectedUids.length : 'all'}), pushDelivered=${res.deliveredDevices}`
      );
      setTitle('');
      setMessage('');
      setSelectedUids([]);
      setSelectedTemplateId('');
      setDestinationTargetId('');
      flashSuccess(
        `Sent [${category}] to ${targetMode === 'all' ? 'all users' : `${res.targetedUsers || selectedUids.length} selected users`} · ${res.deliveredDevices} live push notifications delivered.`
      );
      void loadControlData();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to send global notification.');
    } finally {
      setSending(false);
    }
  };

  const handleSaveControlSettings = async () => {
    if (savingControl) return;
    setSavingControl(true);
    setErrMsg('');
    try {
      const saved = await saveAdminNotificationControl({
        enabled: config.enabled,
        categories: config.categories,
        retentionDays: config.retentionDays,
        maxInboxPerUser: config.maxInboxPerUser,
        quietHoursRespectUserDnd: config.quietHoursRespectUserDnd,
        templates: config.templates,
      });
      setConfig(saved);
      await onAuditLog?.(
        'update_global_notification_control',
        'app_config/notification_system_config',
        `enabled=${saved.enabled}, retentionDays=${saved.retentionDays}, maxInbox=${saved.maxInboxPerUser}`
      );
      flashSuccess('Global notification categories, push policies, and retention settings saved.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save notification settings.');
    } finally {
      setSavingControl(false);
    }
  };

  const resetTemplateEditor = () => {
    setEditingTemplate(null);
    setTplId('');
    setTplName('');
    setTplCategory('admin');
    setTplEventType('custom_announcement');
    setTplTitle('');
    setTplMessage('');
    setTplPriority('normal');
    setTplDestKind('admin_announcement');
    setTplEnabled(true);
  };

  const startEditTemplate = (tpl: NexusNotificationTemplate) => {
    setEditingTemplate(tpl);
    setTplId(tpl.id);
    setTplName(tpl.name);
    setTplCategory(tpl.category);
    setTplEventType(tpl.eventType);
    setTplTitle(tpl.titleTemplate);
    setTplMessage(tpl.messageTemplate);
    setTplPriority(tpl.priority);
    setTplDestKind(tpl.destinationKind);
    setTplEnabled(tpl.enabled);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim() || !tplTitle.trim() || !tplMessage.trim() || savingControl) return;
    const cleanId = (
      editingTemplate?.id ||
      tplId.trim() ||
      `tpl_${tplEventType.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_')}_${Date.now().toString(36)}`
    ).slice(0, 64);

    const nextTemplate: NexusNotificationTemplate = {
      id: cleanId,
      name: tplName.trim().slice(0, 80),
      category: tplCategory,
      eventType: tplEventType.trim().slice(0, 64) || 'custom_announcement',
      titleTemplate: tplTitle.trim().slice(0, 120),
      messageTemplate: tplMessage.trim().slice(0, 600),
      priority: tplPriority,
      destinationKind: tplDestKind,
      enabled: tplEnabled,
      updatedAtMs: Date.now(),
    };

    const exists = config.templates.some((t) => t.id === cleanId);
    const nextTemplates = exists
      ? config.templates.map((t) => (t.id === cleanId ? nextTemplate : t))
      : [nextTemplate, ...config.templates];

    setSavingControl(true);
    setErrMsg('');
    try {
      const saved = await saveAdminNotificationControl({
        ...config,
        templates: nextTemplates,
      });
      setConfig(saved);
      await onAuditLog?.(
        exists ? 'update_notification_template' : 'create_notification_template',
        `app_config/notification_system_config/${cleanId}`,
        `name=${nextTemplate.name}, category=${nextTemplate.category}`
      );
      resetTemplateEditor();
      flashSuccess(`Template "${nextTemplate.name}" saved.`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save template.');
    } finally {
      setSavingControl(false);
    }
  };

  const handleToggleTemplateEnabled = async (tpl: NexusNotificationTemplate) => {
    const nextTemplates = config.templates.map((t) =>
      t.id === tpl.id ? { ...t, enabled: !t.enabled, updatedAtMs: Date.now() } : t
    );
    setSavingControl(true);
    try {
      const saved = await saveAdminNotificationControl({
        ...config,
        templates: nextTemplates,
      });
      setConfig(saved);
      flashSuccess(`Template "${tpl.name}" ${!tpl.enabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to update template.');
    } finally {
      setSavingControl(false);
    }
  };

  const updateCategoryRule = <K extends keyof GlobalNotificationControlConfig['categories'][NexusNotificationCategory]>(
    catId: NexusNotificationCategory,
    field: K,
    value: GlobalNotificationControlConfig['categories'][NexusNotificationCategory][K]
  ) => {
    setConfig((prev) => ({
      ...prev,
      categories: {
        ...prev.categories,
        [catId]: {
          ...prev.categories[catId],
          [field]: value,
        },
      },
    }));
  };

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Header & Telemetry Summary */}
      <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-display font-bold text-[#E9EDEF]">
                NEXUS Global Notification Control Center
              </h2>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  config.enabled
                    ? 'bg-[#25D366]/15 text-[#25D366]'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {config.enabled ? 'Global Engine Active' : 'Global Engine Paused'}
              </span>
            </div>
            <p className="text-xs text-[#8696A0] mt-0.5">
              Real-time event dispatch, FCM/Web Push controls, category rules, dynamic templates, and live delivery telemetry.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="px-3 py-2 rounded-xl bg-[#0B141A] border border-[#222E35] text-xs flex items-center gap-2">
            <Users className="w-3.5 h-3.5 text-[#25D366]" />
            <span className="text-[#8696A0]">Subscribed Users:</span>
            <span className="font-bold text-[#E9EDEF] tabular-nums">{pushStats.registeredUsers}</span>
          </div>
          <div className="px-3 py-2 rounded-xl bg-[#0B141A] border border-[#222E35] text-xs flex items-center gap-2">
            <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
            <span className="text-[#8696A0]">Push Devices:</span>
            <span className="font-bold text-[#E9EDEF] tabular-nums">{pushStats.registeredDevices}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadControlData()}
            disabled={loadingControl}
            className="h-9 px-3 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-semibold text-[#E9EDEF] flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingControl ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'send', label: 'Send Notification', icon: Send },
            { id: 'controls', label: 'Category Controls & Retention', icon: Sliders },
            {
              id: 'templates',
              label: `Templates (${config.templates.length})`,
              icon: FileText,
            },
            {
              id: 'logs',
              label: `Delivery Logs (${deliveryLogs.length})`,
              icon: Activity,
            },
          ] as Array<{ id: AdminNotifTab; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`h-9 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[#25D366] text-[#0B141A]'
                  : 'bg-[#111B21] border border-[#222E35] text-[#8696A0] hover:text-[#E9EDEF]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {resultMsg && (
        <div className="rounded-xl bg-[#25D366]/15 border border-[#25D366]/30 px-4 py-3 text-xs text-[#25D366] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{resultMsg}</span>
        </div>
      )}
      {errMsg && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
          {errMsg}
        </div>
      )}

      {/* TAB 1: SEND NOTIFICATION */}
      {activeTab === 'send' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={(e) => void handleSend(e)}
            className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-4 h-fit"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#E9EDEF]">Dispatch Global Notification</h3>
                <p className="text-xs text-[#8696A0]">
                  Send real-time inbox + Android/PWA/Web Push alerts with deep-link navigation.
                </p>
              </div>
            </div>

            {config.templates.filter((t) => t.enabled).length > 0 && (
              <label className="block text-xs text-[#8696A0]">
                Quick-Fill from Template (Optional)
                <select
                  value={selectedTemplateId}
                  onChange={(e) => {
                    const tpl = config.templates.find((x) => x.id === e.target.value);
                    if (tpl) {
                      applyTemplateToSendForm(tpl);
                    } else {
                      setSelectedTemplateId('');
                    }
                  }}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="">-- Choose a notification template --</option>
                  {config.templates
                    .filter((t) => t.enabled)
                    .map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        [{tpl.category}] {tpl.name}
                      </option>
                    ))}
                </select>
              </label>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-[#8696A0]">
                Category
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as NexusNotificationCategory)}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-[#8696A0]">
                Priority
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as NotificationPriority)}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent (Require Interaction)</option>
                </select>
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1">Title *</label>
              <input
                type="text"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Account Verification Update or Scheduled Maintenance"
                className="w-full h-10 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1">Message *</label>
              <textarea
                rows={3}
                required
                maxLength={600}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write notification message..."
                className="w-full p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-[#8696A0]">
                Audience
                <select
                  value={targetMode}
                  onChange={(e) => setTargetMode(e.target.value as 'all' | 'selected')}
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="all">All Users ({users.length})</option>
                  <option value="selected">Selected Users ({selectedUids.length})</option>
                </select>
              </label>

              <label className="text-xs text-[#8696A0]">
                Tap Destination (Deep Link)
                <select
                  value={destinationKind}
                  onChange={(e) =>
                    setDestinationKind(e.target.value as NexusNotificationDestinationKind)
                  }
                  className="mt-1 w-full h-10 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  {DESTINATION_OPTIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {(destinationKind === 'messages' || destinationKind === 'payment_details') && (
              <div>
                <label className="block text-xs text-[#8696A0] mb-1">
                  Destination Target ID (Optional Chat ID or Reference)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={destinationTargetId}
                  onChange={(e) => setDestinationTargetId(e.target.value)}
                  placeholder="Optional target chat/entity ID"
                  className="w-full h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                />
              </div>
            )}

            {targetMode === 'selected' && (
              <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-[#8696A0] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search recipients..."
                      className="w-full h-8 pl-8 pr-2 rounded-lg bg-[#202C33] text-xs text-[#E9EDEF]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedUids([])}
                    className="text-[11px] text-[#8696A0] hover:text-[#E9EDEF] px-2"
                  >
                    Clear
                  </button>
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1 custom-scrollbar">
                  {filteredUsers.map((u) => {
                    const picked = selectedUids.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() =>
                          setSelectedUids((prev) =>
                            picked ? prev.filter((x) => x !== u.id) : [...prev, u.id]
                          )
                        }
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-xs ${
                          picked
                            ? 'bg-[#25D366]/15 text-[#25D366]'
                            : 'hover:bg-[#202C33] text-[#E9EDEF]'
                        }`}
                      >
                        <span className="truncate">
                          {u.name} <span className="text-[#8696A0]">{u.handle}</span>
                        </span>
                        <span className="font-bold shrink-0">{picked ? '✓' : '+'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-[#E9EDEF]">
              <input
                type="checkbox"
                checked={dispatchPush}
                onChange={(e) => setDispatchPush(e.target.checked)}
                className="accent-[#25D366]"
              />
              <span>Deliver real background Web Push & Android FCM alerts to user devices</span>
            </label>

            <button
              type="submit"
              disabled={
                sending ||
                !title.trim() ||
                !message.trim() ||
                (targetMode === 'selected' && selectedUids.length === 0)
              }
              className="w-full h-11 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-40"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>{sending ? 'Dispatching...' : 'Send Global Notification'}</span>
            </button>
          </form>

          {/* Recent Broadcasts Preview on Send Tab */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
              Recent Broadcasts ({notifications.length})
            </h3>
            {notifications.length === 0 ? (
              <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
                No admin broadcast notifications dispatched yet.
              </div>
            ) : (
              <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1 custom-scrollbar">
                {notifications.slice(0, 20).map((n) => (
                  <div
                    key={n.id}
                    className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              PRIORITY_STYLE[n.priority]
                            }`}
                          >
                            {n.priority}
                          </span>
                          {n.category && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#202C33] text-[#E9EDEF]">
                              {n.category}
                            </span>
                          )}
                          <span className="text-[11px] text-[#8696A0] flex items-center gap-1">
                            <Users className="w-3 h-3" />
                            {n.targetMode === 'all'
                              ? 'All users'
                              : `${n.targetUids.length} selected`}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-[#E9EDEF] mt-1">{n.title}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteNotif(n)}
                        aria-label="Delete notification"
                        className="p-1.5 rounded-lg text-[#8696A0] hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-xs text-[#E9EDEF]/85">{n.message}</p>
                    <div className="flex items-center justify-between text-[11px] text-[#8696A0]">
                      <span>{new Date(n.createdAtMs).toLocaleString()}</span>
                      <span className="tabular-nums">{n.pushSentCount} push devices</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CATEGORY CONTROLS & RETENTION */}
      {activeTab === 'controls' && (
        <div className="space-y-5">
          {/* Master Switch + Retention */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-[#E9EDEF]">
                  Master Global Notification System
                </h3>
                <p className="text-xs text-[#8696A0] mt-0.5">
                  When disabled, all automated event inbox notifications and push alerts are paused system-wide.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
                className={`px-4 py-2 rounded-full text-xs font-bold transition-colors shrink-0 ${
                  config.enabled
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                }`}
              >
                {config.enabled ? 'ENABLED' : 'PAUSED'}
              </button>
            </div>

            <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-5 grid grid-cols-3 gap-3 items-end">
              <label className="text-xs text-[#8696A0]">
                Retention (Days)
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={config.retentionDays}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      retentionDays: Math.max(1, Math.min(365, Number(e.target.value || 30))),
                    }))
                  }
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                />
              </label>
              <label className="text-xs text-[#8696A0]">
                Max Inbox / User
                <input
                  type="number"
                  min={20}
                  max={500}
                  value={config.maxInboxPerUser}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      maxInboxPerUser: Math.max(20, Math.min(500, Number(e.target.value || 150))),
                    }))
                  }
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  setConfig((prev) => ({
                    ...prev,
                    quietHoursRespectUserDnd: !prev.quietHoursRespectUserDnd,
                  }))
                }
                className={`h-9 px-3 rounded-xl text-[11px] font-semibold border transition-colors ${
                  config.quietHoursRespectUserDnd
                    ? 'bg-[#25D366]/15 border-[#25D366]/30 text-[#25D366]'
                    : 'bg-[#202C33] border-[#2A3942] text-[#8696A0]'
                }`}
              >
                {config.quietHoursRespectUserDnd ? 'DND Respected' : 'Ignore DND'}
              </button>
            </div>
          </div>

          {/* 8 Category Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {CATEGORY_OPTIONS.map((catMeta) => {
              const Icon = catMeta.icon;
              const rule = config.categories[catMeta.id];
              return (
                <div
                  key={catMeta.id}
                  className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-[#202C33] text-[#25D366] flex items-center justify-center">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-[#E9EDEF]">
                          {rule?.label || catMeta.label}
                        </p>
                        <p className="text-[11px] text-[#8696A0]">{catMeta.id}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => updateCategoryRule(catMeta.id, 'enabled', !rule?.enabled)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                        rule?.enabled
                          ? 'bg-[#25D366]/15 text-[#25D366]'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {rule?.enabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={!rule?.enabled}
                      onClick={() =>
                        updateCategoryRule(catMeta.id, 'pushEnabled', !rule?.pushEnabled)
                      }
                      className={`h-9 px-2.5 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 border disabled:opacity-40 ${
                        rule?.pushEnabled
                          ? 'bg-[#25D366]/10 border-[#25D366]/30 text-[#25D366]'
                          : 'bg-[#202C33] border-[#2A3942] text-[#8696A0]'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>{rule?.pushEnabled ? 'Push ON' : 'Push OFF'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!rule?.enabled}
                      onClick={() =>
                        updateCategoryRule(catMeta.id, 'soundEnabled', !rule?.soundEnabled)
                      }
                      className={`h-9 px-2.5 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1.5 border disabled:opacity-40 ${
                        rule?.soundEnabled
                          ? 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                          : 'bg-[#202C33] border-[#2A3942] text-[#8696A0]'
                      }`}
                    >
                      {rule?.soundEnabled ? (
                        <Volume2 className="w-3.5 h-3.5" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" />
                      )}
                      <span>{rule?.soundEnabled ? 'Sound ON' : 'Silent'}</span>
                    </button>

                    <select
                      value={rule?.defaultPriority || 'normal'}
                      disabled={!rule?.enabled}
                      onChange={(e) =>
                        updateCategoryRule(
                          catMeta.id,
                          'defaultPriority',
                          e.target.value as NotificationPriority
                        )
                      }
                      aria-label={`${catMeta.label} default priority`}
                      className="h-9 px-2 rounded-xl bg-[#202C33] border border-[#2A3942] text-[11px] text-[#E9EDEF] disabled:opacity-40"
                    >
                      <option value="low">Priority: Low</option>
                      <option value="normal">Priority: Normal</option>
                      <option value="high">Priority: High</option>
                      <option value="urgent">Priority: Urgent</option>
                    </select>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleSaveControlSettings()}
              disabled={savingControl}
              className="h-11 px-6 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-sm font-bold flex items-center gap-2 disabled:opacity-50"
            >
              {savingControl ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>{savingControl ? 'Saving Policies...' : 'Save Global Notification Policies'}</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: TEMPLATES MANAGER */}
      {activeTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => void handleSaveTemplate(e)}
            className="lg:col-span-5 rounded-2xl bg-[#111B21] border border-[#222E35] p-5 space-y-3 h-fit"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#E9EDEF]">
                {editingTemplate ? `Edit Template: ${editingTemplate.name}` : 'Create Template'}
              </h3>
              {editingTemplate && (
                <button
                  type="button"
                  onClick={resetTemplateEditor}
                  className="text-xs text-[#8696A0] hover:text-[#E9EDEF]"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-2.5 text-[11px] text-[#8696A0]">
              Supported placeholders:{' '}
              <span className="text-[#25D366]">{TEMPLATE_PLACEHOLDERS.join(', ')}</span>
            </div>

            <label className="block text-xs text-[#8696A0]">
              Template Name *
              <input
                type="text"
                required
                maxLength={80}
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="e.g. Subscription Expiring Reminder"
                className="mt-1 w-full h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="text-xs text-[#8696A0]">
                Category
                <select
                  value={tplCategory}
                  onChange={(e) => setTplCategory(e.target.value as NexusNotificationCategory)}
                  className="mt-1 w-full h-9 px-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-[#8696A0]">
                Event Key
                <input
                  type="text"
                  required
                  maxLength={64}
                  value={tplEventType}
                  onChange={(e) => setTplEventType(e.target.value)}
                  placeholder="subscription_expiring"
                  className="mt-1 w-full h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                />
              </label>
            </div>

            <label className="block text-xs text-[#8696A0]">
              Title Template *
              <input
                type="text"
                required
                maxLength={120}
                value={tplTitle}
                onChange={(e) => setTplTitle(e.target.value)}
                placeholder="{{planName}} Subscription Expiring"
                className="mt-1 w-full h-9 px-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
              />
            </label>

            <label className="block text-xs text-[#8696A0]">
              Message Template *
              <textarea
                rows={3}
                required
                maxLength={600}
                value={tplMessage}
                onChange={(e) => setTplMessage(e.target.value)}
                placeholder="Hi {{userName}}, your {{planName}} plan expires soon."
                className="mt-1 w-full p-3 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF] resize-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="text-xs text-[#8696A0]">
                Priority
                <select
                  value={tplPriority}
                  onChange={(e) => setTplPriority(e.target.value as NotificationPriority)}
                  className="mt-1 w-full h-9 px-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </label>

              <label className="text-xs text-[#8696A0]">
                Destination
                <select
                  value={tplDestKind}
                  onChange={(e) =>
                    setTplDestKind(e.target.value as NexusNotificationDestinationKind)
                  }
                  className="mt-1 w-full h-9 px-2.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs text-[#E9EDEF]"
                >
                  {DESTINATION_OPTIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#E9EDEF]">
              <input
                type="checkbox"
                checked={tplEnabled}
                onChange={(e) => setTplEnabled(e.target.checked)}
                className="accent-[#25D366]"
              />
              <span>Template enabled for automated & quick-fill usage</span>
            </label>

            <button
              type="submit"
              disabled={savingControl || !tplName.trim() || !tplTitle.trim() || !tplMessage.trim()}
              className="w-full h-10 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-[#0B141A] text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              {editingTemplate ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{editingTemplate ? 'Save Template Changes' : 'Add Template'}</span>
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
              Configured Event & Admin Templates ({config.templates.length})
            </h3>
            {config.templates.length === 0 ? (
              <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
                No templates found. Add one using the editor.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[640px] overflow-y-auto pr-1 custom-scrollbar">
                {config.templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-[#E9EDEF]">{tpl.name}</span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#202C33] text-[#E9EDEF]">
                            {tpl.category}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              PRIORITY_STYLE[tpl.priority]
                            }`}
                          >
                            {tpl.priority}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              tpl.enabled
                                ? 'bg-[#25D366]/15 text-[#25D366]'
                                : 'bg-slate-500/15 text-slate-400'
                            }`}
                          >
                            {tpl.enabled ? 'Active' : 'Disabled'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8696A0] mt-0.5">
                          event: <span className="text-[#E9EDEF]/80">{tpl.eventType}</span> · dest:{' '}
                          <span className="text-[#E9EDEF]/80">{tpl.destinationKind}</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            applyTemplateToSendForm(tpl);
                            setActiveTab('send');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#25D366]/15 text-[#25D366] text-[11px] font-semibold hover:bg-[#25D366]/25"
                        >
                          Use
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleTemplateEnabled(tpl)}
                          className="px-2.5 py-1 rounded-lg bg-[#202C33] text-[#E9EDEF] text-[11px] font-semibold hover:bg-[#2A3942]"
                        >
                          {tpl.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditTemplate(tpl)}
                          aria-label={`Edit ${tpl.name}`}
                          className="p-1.5 rounded-lg text-[#8696A0] hover:text-[#E9EDEF]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteTemplate(tpl)}
                          aria-label={`Delete ${tpl.name}`}
                          className="p-1.5 rounded-lg text-[#8696A0] hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#0B141A] border border-[#222E35] p-2.5 space-y-1">
                      <p className="text-xs font-semibold text-[#E9EDEF]">{tpl.titleTemplate}</p>
                      <p className="text-xs text-[#8696A0]">{tpl.messageTemplate}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: DELIVERY LOGS & BROADCAST HISTORY */}
      {activeTab === 'logs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
                Live Notification & Push Delivery Logs ({deliveryLogs.length})
              </h3>
            </div>
            {deliveryLogs.length === 0 ? (
              <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
                No delivery telemetry recorded yet. Events dispatched across the platform appear here in real time.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[640px] overflow-y-auto pr-1 custom-scrollbar">
                {deliveryLogs.map((log) => (
                  <div
                    key={log.logId}
                    className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              DELIVERY_STATUS_STYLE[log.status]
                            }`}
                          >
                            {log.status.replace('_', ' ')}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#202C33] text-[#E9EDEF]">
                            {log.category}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              PRIORITY_STYLE[log.priority]
                            }`}
                          >
                            {log.priority}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-[#E9EDEF] mt-1">{log.title}</p>
                        <p className="text-[11px] text-[#8696A0]">event: {log.eventType}</p>
                      </div>
                      <span className="text-[11px] text-[#8696A0] shrink-0">
                        {new Date(log.createdAtMs).toLocaleString()}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2 text-[11px] rounded-xl bg-[#0B141A] border border-[#222E35] px-3 py-2 text-[#8696A0]">
                      <div>
                        Users: <span className="font-bold text-[#E9EDEF]">{log.targetedUsers}</span>
                      </div>
                      <div>
                        Devices:{' '}
                        <span className="font-bold text-[#E9EDEF]">{log.targetedDevices}</span>
                      </div>
                      <div>
                        Delivered:{' '}
                        <span className="font-bold text-[#25D366]">{log.deliveredDevices}</span>
                      </div>
                      <div>
                        Failed:{' '}
                        <span
                          className={`font-bold ${
                            log.failedDevices > 0 ? 'text-rose-400' : 'text-[#8696A0]'
                          }`}
                        >
                          {log.failedDevices}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#8696A0]">
              Admin Broadcast History ({notifications.length})
            </h3>
            {notifications.length === 0 ? (
              <div className="rounded-2xl bg-[#111B21] border border-[#222E35] p-6 text-center text-xs text-[#8696A0]">
                No admin broadcasts sent yet.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[640px] overflow-y-auto pr-1 custom-scrollbar">
                {notifications.slice(0, 40).map((n) => (
                  <div
                    key={n.id}
                    className="rounded-2xl bg-[#111B21] border border-[#222E35] p-4 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-[#E9EDEF]">{n.title}</p>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteNotif(n)}
                        aria-label="Delete broadcast"
                        className="p-1 rounded-lg text-[#8696A0] hover:text-rose-400 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs text-[#8696A0]">{n.message}</p>
                    <div className="flex items-center justify-between text-[11px] text-[#8696A0]">
                      <span>{new Date(n.createdAtMs).toLocaleString()}</span>
                      <span>{n.pushSentCount} push sent</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirm Delete Broadcast */}
      <AdminConfirmDialog
        open={Boolean(pendingDeleteNotif)}
        title="Delete Broadcast Notification"
        description={`Remove broadcast "${pendingDeleteNotif?.title || ''}" from sent history and user inboxes?`}
        confirmLabel="Delete"
        tone="danger"
        busy={deletingNotif}
        onCancel={() => !deletingNotif && setPendingDeleteNotif(null)}
        onConfirm={async () => {
          if (!pendingDeleteNotif) return;
          setDeletingNotif(true);
          setErrMsg('');
          try {
            await deleteSmartNotification(pendingDeleteNotif.id);
            await onAuditLog?.(
              'delete_smart_notification',
              `user_notifications/${pendingDeleteNotif.id}`,
              `Deleted notification "${pendingDeleteNotif.title}"`
            );
            setPendingDeleteNotif(null);
            flashSuccess('Broadcast notification removed.');
          } catch (err) {
            setErrMsg(err instanceof Error ? err.message : 'Unable to delete notification.');
          } finally {
            setDeletingNotif(false);
          }
        }}
      />

      {/* Confirm Delete Template */}
      <AdminConfirmDialog
        open={Boolean(pendingDeleteTemplate)}
        title="Delete Notification Template"
        description={`Delete template "${pendingDeleteTemplate?.name || ''}"?`}
        confirmLabel="Delete"
        tone="danger"
        busy={savingControl}
        onCancel={() => !savingControl && setPendingDeleteTemplate(null)}
        onConfirm={async () => {
          if (!pendingDeleteTemplate) return;
          setSavingControl(true);
          setErrMsg('');
          try {
            const nextTemplates = config.templates.filter(
              (t) => t.id !== pendingDeleteTemplate.id
            );
            const saved = await saveAdminNotificationControl({
              ...config,
              templates: nextTemplates,
            });
            setConfig(saved);
            await onAuditLog?.(
              'delete_notification_template',
              `app_config/notification_system_config/${pendingDeleteTemplate.id}`,
              `Deleted template "${pendingDeleteTemplate.name}"`
            );
            setPendingDeleteTemplate(null);
            flashSuccess('Notification template deleted.');
          } catch (err) {
            setErrMsg(err instanceof Error ? err.message : 'Unable to delete template.');
          } finally {
            setSavingControl(false);
          }
        }}
      />
    </div>
  );
};
