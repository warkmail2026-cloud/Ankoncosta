import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRightLeft,
  BookOpen,
  Check,
  CheckCircle2,
  Clipboard,
  Cloud,
  Database,
  ExternalLink,
  Gauge,
  HardDrive,
  History,
  KeyRound,
  Layers,
  LayoutGrid,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  addSecondaryFirebaseProject,
  controlDualLiveSync,
  controlDualMigration,
  createPrimaryBackupSnapshot,
  disconnectSecondaryFirebaseProject,
  fetchMultiFirebaseOverview,
  flushDualSyncOutbox,
  generateDualMigrationPlan,
  parseFirebaseConfigSnippet,
  performControlledCutover,
  rollbackWorkloadRouting,
  runMultiFirebaseHealthCheck,
  runPrimaryFirebaseScan,
  saveDualFailoverConfig,
  saveWorkloadRoutingAssignments,
  testSecondaryFirebaseConnection,
  toggleSecondaryFirebaseProject,
  updateSecondaryFirebaseProject,
  type FirebaseProjectConfig,
  type FirebaseWorkloadModule,
  type MultiFirebaseOverview,
} from '../services/multiFirebaseManager';
import { FirebaseResilienceAdminCard } from './FirebaseResilienceAdminCard';

type FirebaseHubCategoryId =
  | 'overview'
  | 'primary'
  | 'secondary'
  | 'auth'
  | 'database'
  | 'storage'
  | 'migration'
  | 'sync'
  | 'workload'
  | 'failover'
  | 'quota'
  | 'diagnostics'
  | 'security'
  | 'backup'
  | 'history'
  | 'errors'
  | 'guide';

const HUB_CATEGORIES: Array<{
  id: Exclude<FirebaseHubCategoryId, 'guide'>;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}> = [
  { id: 'overview', title: 'Overview', subtitle: 'Summary & quick status', icon: LayoutGrid, tone: 'text-[#25D366] bg-[#25D366]/15 border-[#25D366]/30' },
  { id: 'primary', title: 'Primary Firebase', subtitle: 'Locked default project', icon: ShieldCheck, tone: 'text-[#25D366] bg-emerald-500/15 border-emerald-500/25' },
  { id: 'secondary', title: 'Secondary Firebase', subtitle: 'Add, toggle, edit, remove', icon: Cloud, tone: 'text-[#53BDEB] bg-sky-500/15 border-sky-500/25' },
  { id: 'auth', title: 'Authentication', subtitle: 'Auth domain & sign-in', icon: Users, tone: 'text-indigo-300 bg-indigo-500/15 border-indigo-500/25' },
  { id: 'database', title: 'Database Management', subtitle: 'Firestore scan & manifest', icon: Database, tone: 'text-amber-300 bg-amber-500/15 border-amber-500/25' },
  { id: 'storage', title: 'Storage Management', subtitle: 'Buckets & media routing', icon: HardDrive, tone: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/25' },
  { id: 'migration', title: 'Full Migration Center', subtitle: 'Plan, start, pause, verify', icon: ArrowRightLeft, tone: 'text-violet-300 bg-violet-500/15 border-violet-500/25' },
  { id: 'sync', title: 'Live Synchronization', subtitle: 'Sync & owner matrix', icon: RefreshCw, tone: 'text-teal-300 bg-teal-500/15 border-teal-500/25' },
  { id: 'workload', title: 'Smart Workload Routing', subtitle: '8-module traffic split', icon: Layers, tone: 'text-[#25D366] bg-emerald-500/15 border-emerald-500/25' },
  { id: 'failover', title: 'Automatic Failover', subtitle: 'Modes & quota thresholds', icon: AlertTriangle, tone: 'text-amber-300 bg-amber-500/15 border-amber-500/25' },
  { id: 'quota', title: 'Quota Monitoring', subtitle: 'Usage vs billing console', icon: Gauge, tone: 'text-sky-300 bg-sky-500/15 border-sky-500/25' },
  { id: 'diagnostics', title: 'Connection Diagnostics', subtitle: 'Live probes & latency', icon: Activity, tone: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/25' },
  { id: 'security', title: 'Security & Permissions', subtitle: 'IAM & env readiness', icon: KeyRound, tone: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/25' },
  { id: 'backup', title: 'Backup & Recovery', subtitle: 'Snapshots & rollback', icon: Archive, tone: 'text-orange-300 bg-orange-500/15 border-orange-500/25' },
  { id: 'history', title: 'Migration History', subtitle: 'Real operation timeline', icon: History, tone: 'text-indigo-300 bg-indigo-500/15 border-indigo-500/25' },
  { id: 'errors', title: 'Error Logs', subtitle: 'Backend & probe errors', icon: AlertOctagon, tone: 'text-rose-300 bg-rose-500/15 border-rose-500/25' },
];

const MODULE_LABELS: Record<FirebaseWorkloadModule, { label: string; desc: string }> = {
  authentication: { label: 'Authentication & Users', desc: 'Firebase Auth user records & sign-in tokens' },
  user_profiles: { label: 'User Profiles & Presence', desc: 'Public profiles, metadata & online status' },
  chat_messages: { label: 'Chat Messages & Threads', desc: '1:1 chats, group chats & real-time messages' },
  notifications: { label: 'Push & FCM Notifications', desc: 'Web push subscriptions, tokens & alerts' },
  games_multiplayer: { label: 'Games & Multiplayer Hub', desc: 'Minigames, rooms, scores & leaderboards' },
  media_storage: { label: 'Media & Storage Metadata', desc: 'Chat attachments, avatars & story objects' },
  activity_logs: { label: 'Activity Logs & Analytics', desc: 'Admin audit logs, usage counters & metrics' },
  future_modules: { label: 'Future Nexus Features', desc: 'Expansion studio modules & custom extensions' },
};

const REQUIRED_FIELDS_REFERENCE = [
  { field: 'projectName', required: 'Yes', example: 'NEXUS Secondary Games DB' },
  { field: 'projectId', required: 'Yes', example: 'nexus-games-prod' },
  { field: 'apiKey', required: 'Yes', example: 'AIzaSyD-ExampleWebApiKey...' },
  { field: 'authDomain', required: 'Yes', example: 'nexus-games-prod.firebaseapp.com' },
  { field: 'storageBucket', required: 'Optional', example: 'nexus-games-prod.firebasestorage.app' },
  { field: 'messagingSenderId', required: 'Yes', example: '123456789012' },
  { field: 'appId', required: 'Yes', example: '1:123456789012:web:abcdef123456' },
  { field: 'databaseURL', required: 'Optional', example: 'https://nexus-games-prod-default-rtdb.firebaseio.com' },
  { field: 'firestoreDatabaseId', required: 'Optional', example: '(default)' },
];

const EXAMPLE_SNIPPET = `const firebaseConfig = {
  projectName: "NEXUS Secondary Store",
  apiKey: "AIzaSyD-ExampleWebKeyReplaceMe",
  authDomain: "nexus-store-prod.firebaseapp.com",
  projectId: "nexus-store-prod",
  storageBucket: "nexus-store-prod.firebasestorage.app",
  messagingSenderId: "123456789012",
  appId: "1:123456789012:web:abcdef123456",
  databaseURL: "https://nexus-store-prod-default-rtdb.firebaseio.com"
};`;

const GUIDE_STEPS = [
  {
    step: 1,
    title: 'Create a New Firebase Project in Console',
    summary: 'Open the Firebase Console, click Add Project, enter a descriptive project name, and finish creation. Each project receives its own independent free-tier quota.',
    warning: 'Multiple projects do not automatically pool quota onto Primary — workloads must be deliberately routed.',
    illustration: 'console',
  },
  {
    step: 2,
    title: 'Register a Web App',
    summary: 'In Project Overview, click the Web icon (</>) to register a new Web App nickname (e.g., "NEXUS Web Client") so Firebase generates your client SDK configuration.',
    warning: 'Hosting setup is optional — you only need the Web App configuration values.',
    illustration: 'webapp',
  },
  {
    step: 3,
    title: 'Open Project Settings & Copy Web Configuration',
    summary: 'Go to Project Settings > General > Your apps, switch to Config, and copy the firebaseConfig object. Paste it directly into the Nexus config parser.',
    warning: 'Never paste a Service Account JSON file or private_key into these fields — the backend blocks it automatically.',
    illustration: 'config',
  },
  {
    step: 4,
    title: 'Create & Configure Cloud Firestore Database',
    summary: 'In Build > Firestore Database, click Create Database. Select Production mode and choose the region closest to your users.',
    warning: 'Firestore location cannot be easily changed later. Record a custom database ID if you do not use (default).',
    illustration: 'firestore',
  },
  {
    step: 5,
    title: 'Deploy Independent Firestore Security Rules',
    summary: 'Open Firestore Database > Rules and publish strict rules matching the collections routed to this secondary project.',
    warning: 'Each Firebase project maintains its own completely independent Security Rules and Auth users.',
    illustration: 'rules',
  },
  {
    step: 6,
    title: 'Configure Backend Service Accounts & Google Cloud IAM',
    summary: 'For full server-side migration and live sync, configure FIREBASE_SERVICE_ACCOUNT_JSON and SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON in backend env vars with proper IAM roles.',
    warning: 'NEXUS App Admin email and Firebase Project Owner Gmail can be completely separate.',
    illustration: 'iam',
  },
  {
    step: 7,
    title: 'Connect & Run Live Connection Test',
    summary: 'Open Secondary Firebase > Add Firebase Project, paste your Web config snippet, and click Test Connection to verify Firestore & Auth endpoint reachability.',
    warning: 'The backend only saves a connection after endpoint validation passes.',
    illustration: 'test',
  },
  {
    step: 8,
    title: 'Assign Workloads & Verify Rollback Snapshots',
    summary: 'Open Smart Workload Routing to route supported modules to a validated secondary project. Every change stores a rollback snapshot.',
    warning: 'Existing production data is never migrated automatically without server-side service account credentials.',
    illustration: 'route',
  },
] as const;

const GuideIllustration: React.FC<{ kind: string; onCopyExample: () => void; copied: boolean }> = ({
  kind,
  onCopyExample,
  copied,
}) => (
  <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8696A0]">
      <span className="font-semibold text-[#25D366] flex items-center gap-1.5">
        <Terminal className="w-3.5 h-3.5" />
        Diagram Illustration — Not a live screenshot
      </span>
      {kind === 'config' && (
        <button
          type="button"
          onClick={onCopyExample}
          className="px-2.5 py-1 rounded-lg bg-[#1F2C34] hover:bg-[#2A3942] text-[11px] font-semibold text-[#25D366] inline-flex items-center gap-1.5"
        >
          {copied ? <Check className="w-3 h-3" /> : <Clipboard className="w-3 h-3" />}
          <span>{copied ? 'Copied Example' : 'Copy Example Config'}</span>
        </button>
      )}
    </div>
    {kind === 'config' ? (
      <pre className="text-[11px] font-mono text-[#AEBAC1] overflow-x-auto p-3 rounded-lg bg-[#111B21] border border-[#1E2A32] leading-relaxed">
        {EXAMPLE_SNIPPET}
      </pre>
    ) : (
      <div className="rounded-lg bg-[#111B21] border border-[#1E2A32] p-4 text-xs text-[#AEBAC1] flex items-center gap-3">
        <Server className="w-5 h-5 text-[#25D366] shrink-0" />
        <span>
          Setup phase: <strong className="text-white uppercase">{kind}</strong> — follow the step description and warning below inside Google Cloud / Firebase Console.
        </span>
      </div>
    )}
  </div>
);

export const NexusFirebaseControlCenterPanel: React.FC = () => {
  const topRef = useRef<HTMLDivElement | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<FirebaseHubCategoryId | null>(null);
  const [categorySearch, setCategorySearch] = useState('');
  const [overview, setOverview] = useState<MultiFirebaseOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Add / Edit Project Modal State
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [modalMode, setModalMode] = useState<'add' | 'edit'>('add');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rawSnippet, setRawSnippet] = useState('');
  const [projectName, setProjectName] = useState('');
  const [projectId, setProjectId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [authDomain, setAuthDomain] = useState('');
  const [storageBucket, setStorageBucket] = useState('');
  const [messagingSenderId, setMessagingSenderId] = useState('');
  const [appId, setAppId] = useState('');
  const [databaseURL, setDatabaseURL] = useState('');
  const [firestoreDatabaseId, setFirestoreDatabaseId] = useState('(default)');
  const [testingConnection, setTestingConnection] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; detail: string; error?: string; latencyMs?: number } | null>(null);

  // Workload routing draft
  const [routingDraft, setRoutingDraft] = useState<Record<FirebaseWorkloadModule, string>>({} as Record<FirebaseWorkloadModule, string>);
  const [savingRouting, setSavingRouting] = useState(false);

  // Failover draft
  const [failoverMode, setFailoverMode] = useState<'primary_only' | 'secondary_only' | 'split_workload' | 'controlled_failover'>('split_workload');
  const [autoFailoverEnabled, setAutoFailoverEnabled] = useState(false);
  const [warnPct, setWarnPct] = useState(75);
  const [critPct, setCritPct] = useState(92);

  // Migration target
  const [migrationTargetId, setMigrationTargetId] = useState('');

  // Confirmations
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    tone?: 'amber' | 'rose';
    action: () => Promise<void>;
  } | null>(null);

  // Guide step
  const [guideStep, setGuideStep] = useState(1);
  const [copiedExampleJson, setCopiedExampleJson] = useState(false);

  const activeGuide = useMemo(() => GUIDE_STEPS.find((g) => g.step === guideStep) || GUIDE_STEPS[0], [guideStep]);

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return HUB_CATEGORIES;
    return HUB_CATEGORIES.filter((c) => `${c.title} ${c.subtitle} ${c.id}`.toLowerCase().includes(q));
  }, [categorySearch]);

  const openCategory = (id: FirebaseHubCategoryId) => {
    setSelectedCategory(id);
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    setErrorMsg(null);
    const data = await fetchMultiFirebaseOverview();
    if (data) {
      setOverview(data);
      setRoutingDraft(data.routing || ({} as Record<FirebaseWorkloadModule, string>));
      if (data.failoverConfig) {
        setFailoverMode(data.failoverConfig.mode);
        setAutoFailoverEnabled(Boolean(data.failoverConfig.autoFailoverEnabled));
        setWarnPct(data.failoverConfig.quotaWarnThresholdPct ?? 75);
        setCritPct(data.failoverConfig.quotaCriticalThresholdPct ?? 92);
      }
      const firstSec = data.projects?.find((p) => !p.isPrimary);
      if (firstSec && !migrationTargetId) setMigrationTargetId(firstSec.id);
    } else {
      setErrorMsg('Failed to load Multi-Firebase control center data. Ensure you are signed in as an authorized admin.');
    }
    setLoading(false);
    setRefreshing(false);
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const flashSuccess = (msg: string) => {
    setSuccessMsg(msg);
    window.setTimeout(() => setSuccessMsg(null), 4500);
  };

  const resetModalForm = () => {
    setEditingId(null);
    setRawSnippet('');
    setProjectName('');
    setProjectId('');
    setApiKey('');
    setAuthDomain('');
    setStorageBucket('');
    setMessagingSenderId('');
    setAppId('');
    setDatabaseURL('');
    setFirestoreDatabaseId('(default)');
    setTestResult(null);
  };

  const openAddModal = () => {
    setModalMode('add');
    resetModalForm();
    setShowProjectModal(true);
  };

  const openEditModal = (proj: MultiFirebaseOverview['projects'][number]) => {
    setModalMode('edit');
    setEditingId(proj.id);
    setRawSnippet('');
    setProjectName(proj.config.projectName || '');
    setProjectId(proj.config.projectId || '');
    setApiKey(proj.config.apiKey || '');
    setAuthDomain(proj.config.authDomain || '');
    setStorageBucket(proj.config.storageBucket || '');
    setMessagingSenderId(proj.config.messagingSenderId || '');
    setAppId(proj.config.appId || '');
    setDatabaseURL(proj.config.databaseURL || '');
    setFirestoreDatabaseId(proj.config.firestoreDatabaseId || '(default)');
    setTestResult(null);
    setShowProjectModal(true);
  };

  const handleRunHealthCheck = async () => {
    setRefreshing(true);
    setErrorMsg(null);
    const ok = await runMultiFirebaseHealthCheck();
    await loadData(true);
    if (ok) flashSuccess('Health check completed across all active Firebase projects.');
  };

  const handleParseSnippet = () => {
    const parsed = parseFirebaseConfigSnippet(rawSnippet);
    if (!parsed) {
      setErrorMsg('Could not parse Firebase config snippet. Paste valid JSON or const firebaseConfig = {...} code.');
      return;
    }
    setProjectName(parsed.projectName);
    setProjectId(parsed.projectId);
    setApiKey(parsed.apiKey);
    setAuthDomain(parsed.authDomain);
    setStorageBucket(parsed.storageBucket);
    setMessagingSenderId(parsed.messagingSenderId);
    setAppId(parsed.appId);
    setDatabaseURL(parsed.databaseURL || '');
    setFirestoreDatabaseId(parsed.firestoreDatabaseId || '(default)');
    setErrorMsg(null);
    flashSuccess('Firebase Web App config extracted from snippet.');
  };

  const buildFormConfig = (): FirebaseProjectConfig => ({
    projectName: projectName.trim() || projectId.trim() || 'Secondary Project',
    projectId: projectId.trim(),
    apiKey: apiKey.trim(),
    authDomain: authDomain.trim(),
    storageBucket: storageBucket.trim(),
    messagingSenderId: messagingSenderId.trim(),
    appId: appId.trim(),
    ...(databaseURL.trim() ? { databaseURL: databaseURL.trim() } : {}),
    firestoreDatabaseId: firestoreDatabaseId.trim() || '(default)',
  });

  const handleTestProject = async () => {
    setTestingConnection(true);
    setTestResult(null);
    setErrorMsg(null);
    const res = await testSecondaryFirebaseConnection(buildFormConfig());
    setTestingConnection(false);
    if (res.ok && res.testResult) {
      setTestResult(res.testResult);
      if (res.testResult.ok) flashSuccess('Firebase connection test passed.');
      else setErrorMsg(res.testResult.error || res.testResult.detail || 'Connection test did not pass.');
    } else {
      setTestResult({ ok: false, detail: res.error || 'Connection failed' });
      setErrorMsg(res.error || 'Connection test failed.');
    }
  };

  const handleSaveProject = async () => {
    setSavingProject(true);
    setErrorMsg(null);
    const cfg = buildFormConfig();
    const res =
      modalMode === 'edit' && editingId
        ? await updateSecondaryFirebaseProject(editingId, cfg)
        : await addSecondaryFirebaseProject(cfg);
    setSavingProject(false);
    if (res.ok) {
      flashSuccess(
        modalMode === 'edit'
          ? 'Secondary Firebase configuration updated and verified.'
          : 'Secondary Firebase project validated and connected.'
      );
      setShowProjectModal(false);
      resetModalForm();
      await loadData(true);
    } else {
      setErrorMsg(res.error || 'Failed to save Firebase project.');
    }
  };

  const handleSaveWorkloadRouting = () => {
    setConfirmModal({
      title: 'Apply Feature Workload Routing?',
      message:
        'A rollback snapshot of the current routing will be saved automatically before applying. Existing data is never migrated automatically between Firebase projects.',
      confirmLabel: 'Apply Routing',
      tone: 'amber',
      action: async () => {
        setSavingRouting(true);
        setErrorMsg(null);
        const res = await saveWorkloadRoutingAssignments(routingDraft, true);
        setSavingRouting(false);
        if (res.ok) {
          flashSuccess('Workload routing updated across active Firebase projects.');
          await loadData(true);
        } else {
          setErrorMsg(res.error || 'Failed to save workload routing assignments.');
        }
      },
    });
  };

  const handleScanPrimary = async () => {
    setActionBusy(true);
    setErrorMsg(null);
    const res = await runPrimaryFirebaseScan();
    setActionBusy(false);
    await loadData(true);
    if (res.ok) {
      flashSuccess(
        res.blockerReason
          ? `Primary scan completed (${res.scanMode}): ${res.blockerReason}`
          : `Primary Firebase scan completed (${res.scanMode || 'live'}).`
      );
    } else {
      setErrorMsg(res.error || 'Primary Firebase scan failed.');
    }
  };

  const handleCreateBackup = async () => {
    setActionBusy(true);
    setErrorMsg(null);
    const res = await createPrimaryBackupSnapshot();
    setActionBusy(false);
    await loadData(true);
    if (res.ok) flashSuccess(res.note || 'Backup snapshot recorded.');
    else setErrorMsg(res.error || 'Could not create backup snapshot.');
  };

  const handleGeneratePlan = async () => {
    setActionBusy(true);
    setErrorMsg(null);
    const res = await generateDualMigrationPlan(migrationTargetId || undefined);
    setActionBusy(false);
    await loadData(true);
    if (res.ok) flashSuccess('Migration plan generated from real scanned collections.');
    else setErrorMsg(res.error || 'Could not generate migration plan.');
  };

  const handleMigrationControl = async (action: 'start' | 'pause' | 'resume' | 'retry_failed' | 'verify') => {
    setActionBusy(true);
    setErrorMsg(null);
    const res = await controlDualMigration(action);
    setActionBusy(false);
    await loadData(true);
    if (res.ok) flashSuccess(`Migration action "${action}" completed.`);
    else setErrorMsg(res.blockerReason || res.error || `Migration action "${action}" blocked.`);
  };

  const handleSaveFailover = async () => {
    setActionBusy(true);
    setErrorMsg(null);
    const res = await saveDualFailoverConfig({
      mode: failoverMode,
      autoFailoverEnabled,
      quotaWarnThresholdPct: warnPct,
      quotaCriticalThresholdPct: critPct,
    });
    setActionBusy(false);
    await loadData(true);
    if (res.ok) flashSuccess('Failover & routing mode saved.');
    else setErrorMsg(res.error || 'Failed to save failover config.');
  };

  const handleToggleLiveSync = async (enabled: boolean) => {
    setActionBusy(true);
    setErrorMsg(null);
    const res = await controlDualLiveSync({ enabled });
    setActionBusy(false);
    await loadData(true);
    if (res.ok) flashSuccess(enabled ? 'Live sync enabled.' : 'Live sync paused.');
    else setErrorMsg(res.error || 'Live sync blocked by missing backend credentials.');
  };

  const handleFlushOutbox = async () => {
    setActionBusy(true);
    setErrorMsg(null);
    const res = await flushDualSyncOutbox();
    setActionBusy(false);
    await loadData(true);
    if (res.ok) flashSuccess(`Outbox flushed: ${res.synced ?? 0} synced, ${res.failed ?? 0} failed.`);
    else setErrorMsg(res.error || 'Outbox flush blocked by missing backend credentials.');
  };

  const handleControlledCutover = () => {
    setConfirmModal({
      title: 'Perform Controlled Production Cutover?',
      message:
        'A pre-cutover rollback snapshot is created first. Only Main Super Admin can trigger cutover, and routing changes pause automatically if migration verification is below 100%.',
      confirmLabel: 'Confirm Cutover',
      tone: 'amber',
      action: async () => {
        setActionBusy(true);
        setErrorMsg(null);
        const res = await performControlledCutover({
          targetProjectId: migrationTargetId || undefined,
          confirmed: true,
        });
        setActionBusy(false);
        await loadData(true);
        if (res.ok) {
          flashSuccess(`Cutover completed for [${(res.switchedModules || []).join(', ')}].`);
        } else {
          setErrorMsg(res.error || 'Controlled cutover blocked safely.');
        }
      },
    });
  };

  const handleCopyExample = () => {
    void navigator.clipboard?.writeText(EXAMPLE_SNIPPET);
    setCopiedExampleJson(true);
    window.setTimeout(() => setCopiedExampleJson(false), 2500);
  };

  const renderProjectCard = (proj: MultiFirebaseOverview['projects'][number]) => {
    const isPrimary = proj.isPrimary;
    return (
      <div
        key={proj.id}
        className={`rounded-2xl border p-5 space-y-4 ${
          isPrimary ? 'bg-[#0B141A] border-[#25D366]/35' : 'bg-[#0B141A] border-[#22303A]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isPrimary ? 'bg-[#25D366]/15 text-[#25D366]' : 'bg-[#1F2C34] text-[#53BDEB]'
              }`}
            >
              {isPrimary ? <ShieldCheck className="w-5 h-5" /> : <Cloud className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h4 className="text-sm font-bold text-white truncate">{proj.config.projectName}</h4>
              <p className="text-xs font-mono text-[#8696A0] truncate">
                {proj.config.projectId}
                {isPrimary ? ' · Locked default' : ''}
              </p>
            </div>
          </div>
          <span
            className={`text-[11px] font-semibold uppercase tracking-wide shrink-0 ${
              proj.status === 'connected'
                ? 'text-[#25D366]'
                : proj.status === 'disabled'
                  ? 'text-[#8696A0]'
                  : proj.status === 'untested'
                    ? 'text-amber-300'
                    : 'text-rose-400'
            }`}
          >
            {proj.status}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-[11px] bg-[#111B21] rounded-xl p-3 border border-[#1E2A32]">
          <div>
            <span className="text-[#8696A0] block">Auth Domain</span>
            <span className="font-mono text-white truncate block">{proj.config.authDomain}</span>
          </div>
          <div>
            <span className="text-[#8696A0] block">Firestore DB</span>
            <span className="font-mono text-white truncate block">{proj.config.firestoreDatabaseId || '(default)'}</span>
          </div>
          <div>
            <span className="text-[#8696A0] block">Latency</span>
            <span className="font-mono tabular-nums text-[#25D366] block">
              {proj.lastLatencyMs ? `${proj.lastLatencyMs} ms` : '—'}
            </span>
          </div>
        </div>

        <div className="text-xs text-[#8696A0] space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[#AEBAC1]">Assigned Modules ({proj.assignedModules.length})</span>
            <span className="font-mono tabular-nums text-[11px]">
              Reads {proj.readsRecorded} · Writes {proj.writesRecorded}
            </span>
          </div>
          <p className="text-[11px] font-mono text-[#8696A0] break-words">
            {proj.assignedModules.length > 0 ? proj.assignedModules.join(' · ') : 'None currently routed'}
          </p>
        </div>

        {proj.lastError && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-2.5 text-[11px] text-rose-200">
            <strong>Last error:</strong> {proj.lastError}
          </div>
        )}

        {!isPrimary && canManage && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#1E2A32]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openEditModal(proj)}
                className="px-3 py-1.5 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] text-xs font-semibold text-white inline-flex items-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5 text-[#53BDEB]" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextEnabled = !proj.enabled;
                  setConfirmModal({
                    title: nextEnabled ? `Enable ${proj.config.projectName}?` : `Disable ${proj.config.projectName}?`,
                    message: nextEnabled
                      ? 'Re-enabling this project runs a live connectivity probe before marking it active.'
                      : 'Disabling this project automatically restores any assigned modules safely back to Primary Firebase.',
                    confirmLabel: nextEnabled ? 'Enable Project' : 'Disable Project',
                    tone: 'amber',
                    action: async () => {
                      const r = await toggleSecondaryFirebaseProject(proj.id, nextEnabled, true);
                      if (!r.ok) setErrorMsg(r.error || 'Unable to update project state.');
                      else flashSuccess(nextEnabled ? 'Project enabled.' : 'Project disabled and workloads returned to Primary.');
                      await loadData(true);
                    },
                  });
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                  proj.enabled
                    ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/35'
                    : 'bg-[#25D366]/10 hover:bg-[#25D366]/20 text-[#25D366] border-[#25D366]/35'
                }`}
              >
                {proj.enabled ? 'Disable' : 'Enable'}
              </button>
            </div>

            {overview?.callerLevel === 'main_super_admin' && (
              <button
                type="button"
                onClick={() => {
                  setConfirmModal({
                    title: `Disconnect ${proj.config.projectName}?`,
                    message:
                      'A rollback snapshot is stored first, then any modules assigned here return to Primary Firebase. Your data inside the external Firebase project is never deleted.',
                    confirmLabel: 'Disconnect',
                    tone: 'rose',
                    action: async () => {
                      const r = await disconnectSecondaryFirebaseProject(proj.id);
                      if (!r.ok) setErrorMsg(r.error || 'Unable to disconnect project.');
                      else flashSuccess('Secondary project disconnected safely.');
                      await loadData(true);
                    },
                  });
                }}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/35 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="bg-[#111B21] border border-[#22303A] rounded-2xl p-10 flex flex-col items-center justify-center space-y-3 min-h-[360px]">
        <Loader2 className="w-8 h-8 text-[#25D366] animate-spin" />
        <p className="text-sm text-[#8696A0]">Loading NEXUS Dual Firebase Control Center...</p>
      </div>
    );
  }

  const canManage = Boolean(overview?.canManageFirebase || overview?.canManageAllFirebase);
  const canAdd = overview?.callerLevel === 'main_super_admin' || overview?.callerLevel === 'vice_super_admin';
  const summary = overview?.diagnosticsSummary;
  const iam = overview?.iamDiagnostics;
  const mig = overview?.migrationState;
  const sync = overview?.syncState;
  const primaryProject = overview?.projects?.find((p) => p.isPrimary);
  const secondaryProjects = (overview?.projects || []).filter((p) => !p.isPrimary);
  const serviceAccountsReady = Boolean(iam?.primaryServiceAccountConfigured && iam?.secondaryServiceAccountConfigured);
  const activeCatMeta = HUB_CATEGORIES.find((c) => c.id === selectedCategory);

  return (
    <div ref={topRef} className="bg-[#111B21] border border-[#22303A] rounded-2xl p-5 sm:p-6 space-y-5 text-[#E9EDEF]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#22303A]">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center shrink-0">
            <Server className="w-5 h-5 text-[#25D366]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-white tracking-tight">NEXUS Dual Firebase Control Center</h2>
            <p className="text-xs text-[#8696A0] mt-0.5">
              {overview?.projects?.length || 1} project(s) · {HUB_CATEGORIES.length} control categories · Primary locked default
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openCategory('guide')}
            className="px-3 py-2 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] border border-[#22303A] text-xs font-semibold text-[#AEBAC1] hover:text-white inline-flex items-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#53BDEB]" />
            <span>Setup Guide</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunHealthCheck()}
            disabled={refreshing}
            className="px-3 py-2 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] border border-[#22303A] text-xs font-semibold text-white inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#25D366] ${refreshing ? 'animate-spin' : ''}`} />
            <span>Health Check</span>
          </button>
          {canAdd && canManage && (
            <button
              type="button"
              onClick={openAddModal}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-xs font-bold text-[#0B141A] inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Add Project</span>
            </button>
          )}
        </div>
      </div>

      {/* Back Button when inside a category */}
      {selectedCategory && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedCategory(null)}
            className="px-3.5 py-2 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] border border-[#22303A] text-xs font-semibold text-white inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4 text-[#25D366]" />
            <span>Back to Control Center</span>
          </button>
          <span className="text-xs font-bold text-[#25D366] uppercase tracking-wider">
            {selectedCategory === 'guide' ? 'Visual Setup Guide' : activeCatMeta?.title}
          </span>
        </div>
      )}

      {/* Alerts */}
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

      {/* Honest Server Credential Readiness Banner */}
      {!serviceAccountsReady && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3.5 flex items-start gap-2.5 text-xs text-amber-100">
          <KeyRound className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold text-amber-200">Server-Side Service Accounts Missing (Safe Guard Active)</p>
            <p className="text-amber-100/85">
              Primary SA: <strong>{iam?.primaryServiceAccountConfigured ? 'Configured' : 'Missing'}</strong> · Secondary SA:{' '}
              <strong>{iam?.secondaryServiceAccountConfigured ? 'Configured' : 'Missing'}</strong>. Full batch Firestore migration,
              UID-preserving Auth transfer, Storage mirroring, and live server sync stay locked (HTTP 412) until backend env vars are provided.
            </p>
          </div>
        </div>
      )}

      {/* 3-COLUMN CATEGORY HUB */}
      {!selectedCategory && (
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8696A0] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={categorySearch}
              onChange={(e) => setCategorySearch(e.target.value)}
              placeholder="Search Dual Firebase categories (e.g. migration, failover, backup, IAM)..."
              className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#0B141A] border border-[#22303A] text-xs text-white focus:outline-none focus:border-[#25D366]"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {filteredCategories.map((cat) => {
              const Icon = cat.icon;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => openCategory(cat.id)}
                  className="p-3.5 sm:p-4 rounded-2xl bg-[#0B141A] hover:bg-[#152028] border border-[#22303A] hover:border-[#25D366]/45 text-left transition-all flex flex-col gap-2.5 group"
                >
                  <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${cat.tone}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-[13px] font-bold text-white leading-snug group-hover:text-[#25D366] transition-colors">
                      {cat.title}
                    </p>
                    <p className="text-[11px] text-[#8696A0] mt-0.5 line-clamp-2">{cat.subtitle}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 1. OVERVIEW */}
      {selectedCategory === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4">
              <span className="text-[#8696A0] block">Connected Projects</span>
              <span className="text-xl font-bold font-mono tabular-nums text-white mt-1 block">
                {summary?.connectedCount ?? 0} / {summary?.totalProjects ?? 1}
              </span>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4">
              <span className="text-[#8696A0] block">Secondary Modules</span>
              <span className="text-xl font-bold font-mono tabular-nums text-[#53BDEB] mt-1 block">
                {summary?.activeSecondaryModules ?? 0} / 8
              </span>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4">
              <span className="text-[#8696A0] block">Migration Stage</span>
              <span className="text-sm font-bold text-amber-300 mt-1.5 block uppercase">
                {mig?.stage || 'idle'}
              </span>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4">
              <span className="text-[#8696A0] block">Failover Mode</span>
              <span className="text-sm font-bold text-[#25D366] mt-1.5 block">
                {overview?.failoverConfig?.mode || 'split_workload'}
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {(overview?.projects || []).map(renderProjectCard)}
          </div>
        </div>
      )}

      {/* 2. PRIMARY FIREBASE */}
      {selectedCategory === 'primary' && (
        <div className="space-y-4">
          {primaryProject ? renderProjectCard(primaryProject) : <p className="text-xs text-[#8696A0]">Primary project unavailable.</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleScanPrimary()}
              className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] disabled:opacity-50 text-xs font-bold text-[#0B141A]"
            >
              Scan Primary Collections
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleCreateBackup()}
              className="px-4 py-2 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] border border-[#22303A] text-xs font-semibold text-white"
            >
              Create Metadata Backup Snapshot
            </button>
          </div>
        </div>
      )}

      {/* 3. SECONDARY FIREBASE */}
      {selectedCategory === 'secondary' && (
        <div className="space-y-4">
          {canAdd && canManage && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={openAddModal}
                className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-xs font-bold text-[#0B141A] inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Add Secondary Firebase Project
              </button>
            </div>
          )}
          {secondaryProjects.length === 0 ? (
            <p className="text-xs text-[#8696A0] p-6 rounded-2xl bg-[#0B141A] border border-[#22303A]">
              No secondary Firebase projects connected yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">{secondaryProjects.map(renderProjectCard)}</div>
          )}
        </div>
      )}

      {/* 4. AUTHENTICATION */}
      {selectedCategory === 'auth' && (
        <div className="space-y-3 text-xs">
          <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-5 space-y-2">
            <h3 className="text-sm font-bold text-white">Authentication Domains &amp; UID Preservation</h3>
            <p className="text-[#8696A0]">
              Current routed project for Authentication: <strong className="font-mono text-[#25D366]">{overview?.routing?.authentication || 'primary'}</strong>.
              Exporting/importing Firebase Auth accounts while preserving exact UIDs requires server-side Firebase Admin SDK credentials for both projects.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              {(overview?.projects || []).map((p) => (
                <div key={p.id} className="p-3 rounded-xl bg-[#111B21] border border-[#1E2A32]">
                  <p className="font-bold text-white">{p.config.projectName}</p>
                  <p className="font-mono text-[11px] text-[#53BDEB]">{p.config.authDomain}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. DATABASE MANAGEMENT */}
      {selectedCategory === 'database' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[#8696A0]">
              Scanned collections: <strong className="text-white">{mig?.totalCollections ?? 0}</strong> · Sampled docs:{' '}
              <strong className="text-white">{mig?.totalDocumentsScanned ?? 0}</strong>
            </p>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleScanPrimary()}
              className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
            >
              {actionBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Run Live Primary Scan</span>
            </button>
          </div>
          <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-4 overflow-x-auto">
            {(mig?.manifest || []).length === 0 ? (
              <p className="text-xs text-[#8696A0]">No collections scanned yet. Click &ldquo;Run Live Primary Scan&rdquo; above.</p>
            ) : (
              <table className="w-full text-left text-xs min-w-[480px]">
                <thead>
                  <tr className="border-b border-[#22303A] text-[#8696A0]">
                    <th className="py-2 pr-3">Collection</th>
                    <th className="py-2 pr-3">Sampled</th>
                    <th className="py-2 pr-3">Migrated</th>
                    <th className="py-2 pr-3">Failed</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2A32]">
                  {(mig?.manifest || []).map((row) => (
                    <tr key={row.collectionId}>
                      <td className="py-2 pr-3 font-mono text-white">{row.collectionId}</td>
                      <td className="py-2 pr-3 font-mono tabular-nums">{row.sampledDocs}</td>
                      <td className="py-2 pr-3 font-mono tabular-nums text-[#25D366]">{row.migratedDocs}</td>
                      <td className="py-2 pr-3 font-mono tabular-nums text-rose-400">{row.failedDocs}</td>
                      <td className="py-2 text-[#AEBAC1]">{row.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* 6. STORAGE MANAGEMENT */}
      {selectedCategory === 'storage' && (
        <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-white">Storage Buckets &amp; Media Routing</h3>
          <p className="text-[#8696A0]">
            Active module target for <strong className="text-white">media_storage</strong>:{' '}
            <span className="font-mono text-[#25D366]">{overview?.routing?.media_storage || 'primary'}</span>.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(overview?.projects || []).map((p) => (
              <div key={p.id} className="p-3 rounded-xl bg-[#111B21] border border-[#1E2A32]">
                <p className="font-bold text-white">{p.config.projectName}</p>
                <p className="font-mono text-[11px] text-[#53BDEB] break-all">
                  {p.config.storageBucket || 'Not configured'}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7. FULL MIGRATION CENTER */}
      {selectedCategory === 'migration' && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3.5">
              <span className="text-[#8696A0] block">Stage</span>
              <span className="text-sm font-bold text-white uppercase mt-1 block">{mig?.stage || 'idle'}</span>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3.5">
              <span className="text-[#8696A0] block">Migrated Docs</span>
              <span className="text-sm font-mono font-bold text-[#25D366] mt-1 block">{mig?.migratedDocuments ?? 0}</span>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3.5">
              <span className="text-[#8696A0] block">Pending / Failed</span>
              <span className="text-sm font-mono font-bold text-amber-300 mt-1 block">
                {mig?.pendingDocuments ?? 0} / {mig?.failedDocuments ?? 0}
              </span>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-3.5">
              <span className="text-[#8696A0] block">Verification</span>
              <span className="text-sm font-mono font-bold text-[#53BDEB] mt-1 block">{mig?.verificationPercent ?? 0}%</span>
            </div>
          </div>

          {mig?.blockerReason && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-rose-200">
              <strong>Real Blocker:</strong> {mig.blockerReason}
            </div>
          )}

          <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={migrationTargetId}
                onChange={(e) => setMigrationTargetId(e.target.value)}
                className="h-9 px-3 rounded-xl bg-[#111B21] border border-[#22303A] text-white font-mono"
              >
                <option value="">Select Secondary Target...</option>
                {secondaryProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.config.projectName} ({p.config.projectId})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleScanPrimary()}
                className="px-3.5 py-2 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] text-white font-semibold"
              >
                1. Scan Primary
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleGeneratePlan()}
                className="px-3.5 py-2 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] text-[#53BDEB] font-semibold"
              >
                2. Generate Plan
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1E2A32]">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleMigrationControl('start')}
                className="px-3.5 py-2 rounded-xl bg-[#25D366] text-[#0B141A] font-bold inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" /> Start
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleMigrationControl('pause')}
                className="px-3.5 py-2 rounded-xl bg-[#1F2C34] text-amber-300 font-semibold inline-flex items-center gap-1.5"
              >
                <Pause className="w-3.5 h-3.5" /> Pause
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleMigrationControl('resume')}
                className="px-3.5 py-2 rounded-xl bg-[#1F2C34] text-white font-semibold"
              >
                Resume
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleMigrationControl('retry_failed')}
                className="px-3.5 py-2 rounded-xl bg-[#1F2C34] text-rose-300 font-semibold"
              >
                Retry Failed
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleMigrationControl('verify')}
                className="px-3.5 py-2 rounded-xl bg-[#1F2C34] text-[#25D366] font-semibold"
              >
                Verify
              </button>
              {overview?.callerLevel === 'main_super_admin' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleControlledCutover}
                  className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-bold"
                >
                  Controlled Cutover
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 8. LIVE SYNCHRONIZATION */}
      {selectedCategory === 'sync' && (
        <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white">Live Server-to-Server Synchronization</h3>
              <p className="text-[#8696A0] mt-0.5">
                Status: <strong className="text-white uppercase">{sync?.status || 'idle'}</strong> · Outbox:{' '}
                <strong className="font-mono">{sync?.pendingOutboxCount ?? 0}</strong> · Tombstones:{' '}
                <strong className="font-mono">{sync?.tombstoneCount ?? 0}</strong> · Conflicts:{' '}
                <strong className="font-mono">{sync?.conflictCount ?? 0}</strong>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleToggleLiveSync(true)}
                className="px-3.5 py-2 rounded-xl bg-[#25D366] text-[#0B141A] font-bold"
              >
                Enable Live Sync
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleFlushOutbox()}
                className="px-3.5 py-2 rounded-xl bg-[#1F2C34] text-[#53BDEB] font-semibold"
              >
                Flush Outbox
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleToggleLiveSync(false)}
                className="px-3.5 py-2 rounded-xl bg-[#1F2C34] text-white font-semibold"
              >
                Pause Sync
              </button>
            </div>
          </div>
          <p className="text-[11px] text-[#8696A0]">
            Live incremental sync requires both Primary and Secondary Service Accounts configured in backend environment variables so changes are never faked or silently lost.
          </p>
        </div>
      )}

      {/* 9. SMART WORKLOAD ROUTING */}
      {selectedCategory === 'workload' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {(Object.keys(MODULE_LABELS) as FirebaseWorkloadModule[]).map((mod) => {
              const info = MODULE_LABELS[mod];
              const currentVal = routingDraft[mod] || 'primary';
              return (
                <div key={mod} className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4 space-y-2.5">
                  <div>
                    <h4 className="text-sm font-semibold text-white">{info.label}</h4>
                    <p className="text-[11px] text-[#8696A0] mt-0.5">{info.desc}</p>
                  </div>
                  <select
                    value={currentVal}
                    disabled={!canManage}
                    onChange={(e) => setRoutingDraft({ ...routingDraft, [mod]: e.target.value })}
                    className="w-full rounded-xl bg-[#111B21] border border-[#22303A] disabled:opacity-60 text-xs text-white px-3 py-2 font-mono focus:outline-none focus:border-[#25D366]"
                  >
                    <option value="primary">Primary Firebase (Default)</option>
                    {secondaryProjects
                      .filter((p) => p.enabled && p.status === 'connected')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.config.projectName} ({p.config.projectId})
                        </option>
                      ))}
                  </select>
                </div>
              );
            })}
          </div>
          {canManage && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#22303A]">
              <button
                type="button"
                onClick={() => {
                  setConfirmModal({
                    title: 'Reset All Workloads to Primary?',
                    message: 'Routes all 8 modules back to Primary Firebase while saving a rollback snapshot first.',
                    confirmLabel: 'Reset to Primary',
                    tone: 'amber',
                    action: async () => {
                      const r = await rollbackWorkloadRouting(undefined, true, true);
                      if (!r.ok) setErrorMsg(r.error || 'Rollback failed.');
                      else flashSuccess('All modules rolled back safely to Primary Firebase.');
                      await loadData(true);
                    },
                  });
                }}
                className="px-4 py-2.5 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] text-xs font-semibold text-amber-300 border border-amber-500/30 inline-flex items-center gap-2"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset All to Primary
              </button>
              <button
                type="button"
                onClick={handleSaveWorkloadRouting}
                disabled={savingRouting}
                className="px-5 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] disabled:opacity-50 text-xs font-bold text-[#0B141A] inline-flex items-center gap-2"
              >
                {savingRouting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Workload Routing
              </button>
            </div>
          )}
        </div>
      )}

      {/* 10. AUTOMATIC FAILOVER */}
      {selectedCategory === 'failover' && (
        <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="space-y-1">
              <span className="text-[#8696A0] font-semibold block">Operating Mode</span>
              <select
                value={failoverMode}
                onChange={(e) => setFailoverMode(e.target.value as typeof failoverMode)}
                className="w-full h-10 px-3 rounded-xl bg-[#111B21] border border-[#22303A] text-white font-mono"
              >
                <option value="primary_only">primary_only</option>
                <option value="split_workload">split_workload</option>
                <option value="controlled_failover">controlled_failover</option>
                <option value="secondary_only">secondary_only</option>
              </select>
            </label>
            <label className="flex items-center gap-2.5 pt-5">
              <input
                type="checkbox"
                checked={autoFailoverEnabled}
                onChange={(e) => setAutoFailoverEnabled(e.target.checked)}
                className="accent-[#25D366]"
              />
              <span className="text-white font-semibold">Enable Controlled Auto-Failover</span>
            </label>
            <label className="space-y-1">
              <span className="text-[#8696A0] font-semibold block">Quota Warn Threshold (%)</span>
              <input
                type="number"
                min={50}
                max={95}
                value={warnPct}
                onChange={(e) => setWarnPct(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-[#111B21] border border-[#22303A] text-white font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#8696A0] font-semibold block">Quota Critical Threshold (%)</span>
              <input
                type="number"
                min={70}
                max={99}
                value={critPct}
                onChange={(e) => setCritPct(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-xl bg-[#111B21] border border-[#22303A] text-white font-mono"
              />
            </label>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={actionBusy || !canManage}
              onClick={() => void handleSaveFailover()}
              className="px-5 py-2 rounded-xl bg-[#25D366] disabled:opacity-50 text-[#0B141A] font-bold"
            >
              Save Failover Settings
            </button>
          </div>
        </div>
      )}

      {/* 11. QUOTA MONITORING */}
      {selectedCategory === 'quota' && (
        <div className="space-y-4">
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5 flex-1">
              <p className="font-semibold text-amber-200">Estimated Usage vs Authoritative Billing</p>
              <p className="text-amber-100/80">
                App counters reflect estimated probes observed by NEXUS. Official daily quota totals live inside Firebase &amp; Google Cloud Console.
              </p>
            </div>
            <a
              href={summary?.consoleBillingUrl || 'https://console.firebase.google.com/'}
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] border border-[#2A3942] text-white font-semibold inline-flex items-center gap-1.5"
            >
              <span>Open Firebase Usage</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#25D366]" />
            </a>
          </div>
          <FirebaseResilienceAdminCard />
        </div>
      )}

      {/* 12. CONNECTION DIAGNOSTICS */}
      {selectedCategory === 'diagnostics' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4">
              <span className="text-[#8696A0] block">Connected</span>
              <span className="text-xl font-bold font-mono text-white mt-1 block">
                {summary?.connectedCount ?? 0} / {summary?.totalProjects ?? 1}
              </span>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4">
              <span className="text-[#8696A0] block">Disabled</span>
              <span className="text-xl font-bold font-mono text-[#8696A0] mt-1 block">{summary?.disabledCount ?? 0}</span>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4">
              <span className="text-[#8696A0] block">Errors</span>
              <span className={`text-xl font-bold font-mono mt-1 block ${(summary?.errorCount ?? 0) > 0 ? 'text-rose-400' : 'text-[#25D366]'}`}>
                {summary?.errorCount ?? 0}
              </span>
            </div>
            <div className="rounded-xl bg-[#0B141A] border border-[#22303A] p-4">
              <span className="text-[#8696A0] block">Est. Probe Ops</span>
              <span className="text-xl font-bold font-mono text-white mt-1 block">
                {(summary?.totalRecordedReads ?? 0) + (summary?.totalRecordedWrites ?? 0)}
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">{(overview?.projects || []).map(renderProjectCard)}</div>
        </div>
      )}

      {/* 13. SECURITY & PERMISSIONS */}
      {selectedCategory === 'security' && (
        <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-5 space-y-4 text-xs">
          <h3 className="text-sm font-bold text-white">IAM &amp; Backend Credential Readiness</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-[#111B21] border border-[#1E2A32]">
              <p className="text-[#8696A0]">Caller Authority</p>
              <p className="font-mono text-white font-bold mt-0.5">{iam?.callerEmail || 'Unknown'} ({iam?.callerLevel || '—'})</p>
            </div>
            <div className="p-3 rounded-xl bg-[#111B21] border border-[#1E2A32]">
              <p className="text-[#8696A0]">Separate Owner Gmail Supported</p>
              <p className="font-bold text-[#25D366] mt-0.5">{iam?.separateOwnerGmailSupported ? 'Yes' : 'No'}</p>
            </div>
            <div className="p-3 rounded-xl bg-[#111B21] border border-[#1E2A32]">
              <p className="text-[#8696A0]">Primary Service Account Env</p>
              <p className={`font-bold mt-0.5 ${iam?.primaryServiceAccountConfigured ? 'text-[#25D366]' : 'text-amber-300'}`}>
                {iam?.primaryServiceAccountConfigured ? 'Configured' : 'Not Configured'}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-[#111B21] border border-[#1E2A32]">
              <p className="text-[#8696A0]">Secondary Service Account Env</p>
              <p className={`font-bold mt-0.5 ${iam?.secondaryServiceAccountConfigured ? 'text-[#25D366]' : 'text-amber-300'}`}>
                {iam?.secondaryServiceAccountConfigured ? 'Configured' : 'Not Configured'}
              </p>
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-white">Env Vars Needed for Full Server-Side Migration:</p>
            <p className="font-mono text-[11px] text-[#53BDEB] break-all">
              {(iam?.envVarsNeededForFullServerMigration || ['FIREBASE_SERVICE_ACCOUNT_JSON', 'SECONDARY_FIREBASE_SERVICE_ACCOUNT_JSON']).join(', ')}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <p className="font-semibold text-white mb-1">Required Primary IAM Roles</p>
              <ul className="list-disc pl-4 text-[#8696A0] space-y-0.5">
                {(iam?.requiredPrimaryIamRoles || []).map((r) => <li key={r} className="font-mono text-[11px]">{r}</li>)}
              </ul>
            </div>
            <div>
              <p className="font-semibold text-white mb-1">Required Secondary IAM Roles</p>
              <ul className="list-disc pl-4 text-[#8696A0] space-y-0.5">
                {(iam?.requiredSecondaryIamRoles || []).map((r) => <li key={r} className="font-mono text-[11px]">{r}</li>)}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* 14. BACKUP & RECOVERY */}
      {selectedCategory === 'backup' && (
        <div className="space-y-4 text-xs">
          <div className="flex justify-end">
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleCreateBackup()}
              className="px-4 py-2 rounded-xl bg-[#25D366] text-[#0B141A] font-bold"
            >
              Create Primary Snapshot
            </button>
          </div>
          <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-4 space-y-2.5">
            <h3 className="text-sm font-bold text-white">Backup Snapshots</h3>
            {(overview?.backupSnapshots || []).length === 0 ? (
              <p className="text-[#8696A0]">No backup snapshots created yet.</p>
            ) : (
              (overview?.backupSnapshots || []).map((b) => (
                <div key={b.id} className="p-3 rounded-xl bg-[#111B21] border border-[#1E2A32] space-y-0.5">
                  <p className="font-bold text-white">{b.projectId} · {b.status}</p>
                  <p className="text-[#8696A0]">{b.note}</p>
                  <p className="font-mono text-[11px] text-[#53BDEB]">
                    {new Date(b.createdAtMs).toLocaleString()} · {b.actorEmail} · {b.collectionsCount} collections
                  </p>
                </div>
              ))
            )}
          </div>
          <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-4 space-y-2.5">
            <h3 className="text-sm font-bold text-white">Routing Rollback Snapshots</h3>
            {(overview?.rollbackHistory || []).length === 0 ? (
              <p className="text-[#8696A0]">No routing rollback snapshots recorded yet.</p>
            ) : (
              (overview?.rollbackHistory || []).map((snap) => (
                <div key={snap.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2A32] last:border-b-0">
                  <div>
                    <p className="font-semibold text-white">{snap.reason}</p>
                    <p className="text-[11px] font-mono text-[#8696A0]">
                      {new Date(snap.createdAtMs).toLocaleString()} · {snap.actorEmail}
                    </p>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmModal({
                          title: 'Restore Routing Snapshot?',
                          message: `Restores module routing captured on ${new Date(snap.createdAtMs).toLocaleString()}.`,
                          confirmLabel: 'Restore Snapshot',
                          tone: 'amber',
                          action: async () => {
                            const r = await rollbackWorkloadRouting(snap.id, false, true);
                            if (!r.ok) setErrorMsg(r.error || 'Snapshot restore failed.');
                            else flashSuccess('Routing snapshot restored.');
                            await loadData(true);
                          },
                        })
                      }
                      className="px-3 py-1.5 rounded-lg bg-[#1F2C34] hover:bg-[#2A3942] text-[#53BDEB] font-semibold inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" /> Restore
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 15. MIGRATION HISTORY */}
      {selectedCategory === 'history' && (
        <div className="space-y-4 text-xs">
          <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-4 space-y-2.5">
            <h3 className="text-sm font-bold text-white">Migration Timeline</h3>
            {(mig?.history || []).length === 0 ? (
              <p className="text-[#8696A0]">No migration events recorded yet.</p>
            ) : (
              (mig?.history || []).map((h) => (
                <div key={h.id} className="p-3 rounded-xl bg-[#111B21] border border-[#1E2A32]">
                  <p className="font-bold text-white">{h.action} — <span className="text-[#53BDEB]">{h.status}</span></p>
                  <p className="text-[#AEBAC1]">{h.summary}</p>
                  <p className="font-mono text-[11px] text-[#8696A0]">{new Date(h.timestampMs).toLocaleString()} · {h.actorEmail}</p>
                </div>
              ))
            )}
          </div>
          <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-4 space-y-2.5">
            <h3 className="text-sm font-bold text-white">Configuration Audit Logs</h3>
            {(overview?.firebaseAuditLogs || []).length === 0 ? (
              <p className="text-[#8696A0]">No configuration changes logged yet.</p>
            ) : (
              (overview?.firebaseAuditLogs || []).map((log) => (
                <div key={log.id} className="py-2 border-b border-[#1E2A32] last:border-b-0">
                  <p className="text-white font-medium">{log.summary}</p>
                  <p className="text-[11px] font-mono text-[#8696A0]">
                    {new Date(log.timestampMs).toLocaleString()} · {log.actorEmail} ({log.actorLevel})
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 16. ERROR LOGS */}
      {selectedCategory === 'errors' && (
        <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-white">Classified Backend &amp; Probe Errors</h3>
          {(overview?.errorLogs || []).length === 0 ? (
            <p className="text-[#8696A0]">No backend errors recorded in the current registry.</p>
          ) : (
            (overview?.errorLogs || []).map((e) => (
              <div key={e.id} className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-100 space-y-0.5">
                <p className="font-bold">{e.source} · {e.kind}</p>
                <p>{e.message}</p>
                <p className="font-mono text-[11px] text-rose-300">{new Date(e.timestampMs).toLocaleString()}</p>
              </div>
            ))
          )}
        </div>
      )}

      {/* VISUAL SETUP GUIDE */}
      {selectedCategory === 'guide' && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white">
                  How to Add a New Firebase Project — Step {activeGuide.step} of {GUIDE_STEPS.length}
                </h3>
                <p className="text-xs text-[#25D366] font-medium mt-0.5">{activeGuide.title}</p>
              </div>
              <button
                type="button"
                onClick={handleCopyExample}
                className="px-3 py-1.5 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] text-xs font-semibold text-white inline-flex items-center gap-1.5"
              >
                {copiedExampleJson ? <Check className="w-3.5 h-3.5 text-[#25D366]" /> : <Clipboard className="w-3.5 h-3.5 text-[#25D366]" />}
                <span>{copiedExampleJson ? 'Copied Example' : 'Copy Example Config'}</span>
              </button>
            </div>
            <GuideIllustration kind={activeGuide.illustration} onCopyExample={handleCopyExample} copied={copiedExampleJson} />
            <p className="text-xs text-[#E9EDEF] leading-relaxed">{activeGuide.summary}</p>
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 flex items-start gap-2.5 text-xs text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{activeGuide.warning}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setGuideStep((prev) => Math.max(1, prev - 1))}
                disabled={guideStep === 1}
                className="px-4 py-2 rounded-xl bg-[#1F2C34] hover:bg-[#2A3942] disabled:opacity-40 text-xs font-semibold text-white"
              >
                Previous Step
              </button>
              <button
                type="button"
                onClick={() => {
                  if (guideStep < GUIDE_STEPS.length) setGuideStep((prev) => prev + 1);
                  else if (canAdd && canManage) {
                    openCategory('secondary');
                    openAddModal();
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#20ba5a] text-xs font-bold text-[#0B141A]"
              >
                {guideStep < GUIDE_STEPS.length ? 'Next Step' : 'Connect Firebase Project'}
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-[#0B141A] border border-[#22303A] p-5 space-y-3 overflow-x-auto">
            <h4 className="text-sm font-bold text-white">Required Configuration Fields Reference</h4>
            <table className="w-full text-left text-xs min-w-[520px]">
              <thead>
                <tr className="border-b border-[#22303A] text-[#8696A0]">
                  <th className="py-2 pr-3">Field</th>
                  <th className="py-2 pr-3">Required</th>
                  <th className="py-2">Example Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2A32]">
                {REQUIRED_FIELDS_REFERENCE.map((row) => (
                  <tr key={row.field}>
                    <td className="py-2 pr-3 font-mono text-white">{row.field}</td>
                    <td className="py-2 pr-3 text-[#AEBAC1]">{row.required}</td>
                    <td className="py-2 font-mono text-[#8696A0]">{row.example}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ADD / EDIT PROJECT MODAL */}
      {showProjectModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#111B21] border border-[#22303A] rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#22303A]">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Cloud className="w-5 h-5 text-[#25D366]" />
                <span>{modalMode === 'edit' ? 'Edit Secondary Firebase Configuration' : 'Connect Secondary Firebase Project'}</span>
              </h3>
              <button type="button" onClick={() => setShowProjectModal(false)} className="text-[#8696A0] hover:text-white p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2 bg-[#0B141A] rounded-xl p-4 border border-[#22303A]">
              <label className="text-xs font-semibold text-white block">Paste Firebase Web Config Snippet (JSON or JS Object):</label>
              <textarea
                value={rawSnippet}
                onChange={(e) => setRawSnippet(e.target.value)}
                rows={3}
                placeholder={'const firebaseConfig = {\n  apiKey: "AIza...",\n  projectId: "my-project",\n  ...\n};'}
                className="w-full rounded-xl bg-[#111B21] border border-[#22303A] text-xs text-white font-mono p-3"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleParseSnippet}
                  className="px-3.5 py-1.5 rounded-xl bg-[#25D366]/15 text-[#25D366] text-xs font-bold border border-[#25D366]/30"
                >
                  Parse &amp; Fill Fields
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <input value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="Project Name" className="rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5" />
              <input value={projectId} onChange={(e) => setProjectId(e.target.value)} placeholder="Project ID" className="rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5 font-mono" />
              <input value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="API Key (AIza...)" className="sm:col-span-2 rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5 font-mono" />
              <input value={authDomain} onChange={(e) => setAuthDomain(e.target.value)} placeholder="Auth Domain" className="rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5 font-mono" />
              <input value={storageBucket} onChange={(e) => setStorageBucket(e.target.value)} placeholder="Storage Bucket" className="rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5 font-mono" />
              <input value={messagingSenderId} onChange={(e) => setMessagingSenderId(e.target.value)} placeholder="Messaging Sender ID" className="rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5 font-mono" />
              <input value={appId} onChange={(e) => setAppId(e.target.value)} placeholder="Web App ID" className="rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5 font-mono" />
              <input value={databaseURL} onChange={(e) => setDatabaseURL(e.target.value)} placeholder="Database URL (Optional)" className="rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5 font-mono" />
              <input value={firestoreDatabaseId} onChange={(e) => setFirestoreDatabaseId(e.target.value)} placeholder="Firestore DB ID" className="rounded-xl bg-[#0B141A] border border-[#22303A] text-white px-3 py-2.5 font-mono" />
            </div>
            {testResult && (
              <div className={`rounded-xl p-3 text-xs border ${testResult.ok ? 'bg-[#25D366]/10 border-[#25D366]/35 text-emerald-200' : 'bg-rose-500/10 border-rose-500/35 text-rose-200'}`}>
                <strong>{testResult.ok ? 'Connection Test Passed' : 'Connection Test Failed'}:</strong> {testResult.detail || testResult.error}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#22303A]">
              <button
                type="button"
                onClick={() => void handleTestProject()}
                disabled={testingConnection || !projectId || !apiKey || apiKey.includes('•')}
                className="px-4 py-2 rounded-xl bg-[#1F2C34] disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-2"
              >
                {testingConnection && <Loader2 className="w-4 h-4 animate-spin text-[#25D366]" />} Test Connection
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setShowProjectModal(false)} className="px-4 py-2 rounded-xl bg-[#1F2C34] text-xs font-semibold text-white">Cancel</button>
                <button type="button" disabled={savingProject} onClick={() => void handleSaveProject()} className="px-5 py-2 rounded-xl bg-[#25D366] disabled:opacity-50 text-xs font-bold text-[#0B141A] inline-flex items-center gap-2">
                  {savingProject && <Loader2 className="w-4 h-4 animate-spin" />} {modalMode === 'edit' ? 'Save Changes' : 'Save & Connect'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#111B21] border border-[#22303A] rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-white">{confirmModal.title}</h3>
            <p className="text-xs text-[#8696A0] leading-relaxed">{confirmModal.message}</p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button type="button" onClick={() => setConfirmModal(null)} className="px-4 py-2 rounded-xl bg-[#1F2C34] text-xs font-semibold text-white">Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmModal.action;
                  setConfirmModal(null);
                  await fn();
                }}
                className={`px-4 py-2 rounded-xl text-xs font-bold ${confirmModal.tone === 'rose' ? 'bg-rose-500 text-white' : 'bg-amber-500 text-black'}`}
              >
                {confirmModal.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
