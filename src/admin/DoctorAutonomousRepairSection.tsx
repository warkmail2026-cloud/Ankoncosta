import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ClipboardCopy,
  Code2,
  FileCode2,
  FlaskConical,
  History,
  Loader2,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  applyDoctorSourceRepair,
  DoctorAutonomousCycleResult,
  DoctorCodeFinding,
  DoctorCodeScanResult,
  DoctorCycleStage,
  DoctorEngineCapabilities,
  DoctorFileBackupSummary,
  DoctorRepairMode,
  DoctorRepairProposal,
  DoctorVerificationResult,
  fetchDoctorEngineCapabilities,
  fetchDoctorRepairHistory,
  proposeDoctorSourceRepair,
  rollbackDoctorFileBackup,
  runDoctorAutonomousCycle,
  runDoctorCodeScan,
  runDoctorVerification,
} from '../services/appDoctorService';

interface DoctorAutonomousRepairSectionProps {
  canManageConfig: boolean;
  repairMode: DoctorRepairMode;
  autoRollbackOnFailure: boolean;
  onChangeRepairMode: (mode: DoctorRepairMode) => void;
  onChangeAutoRollback: (enabled: boolean) => void;
  onCopyText: (text: string, label: string) => void;
  onShowToast: (text: string, isError?: boolean) => void;
  onAuditLog: (action: string, target: string, details: string) => Promise<void>;
}

const MODE_OPTIONS: Array<{ id: DoctorRepairMode; label: string; hint: string }> = [
  {
    id: 'diagnostic_only',
    label: 'Diagnostic Only',
    hint: 'Scan and report issues without modifying any source files.',
  },
  {
    id: 'manual_approval',
    label: 'Manual Approval',
    hint: 'Propose verified AI patches and wait for explicit Admin approval before applying.',
  },
  {
    id: 'auto_repair',
    label: 'Auto Repair (Low-Risk)',
    hint: 'Auto-fix low-risk non-sensitive issues only. Rules, auth, payments & env always ask first.',
  },
];

const REPAIR_STATUS_BADGE: Record<string, { cls: string; label: string }> = {
  verified_fixed: { cls: 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/35', label: 'Verified Fixed' },
  awaiting_approval: { cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35', label: 'Awaiting Approval' },
  rolled_back: { cls: 'bg-orange-500/15 text-orange-300 border-orange-500/35', label: 'Rolled Back' },
  failed: { cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35', label: 'Failed' },
  proposed: { cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35', label: 'Proposed' },
  skipped: { cls: 'bg-slate-500/15 text-slate-300 border-slate-500/35', label: 'Skipped' },
};

const STAGE_STYLE: Record<DoctorCycleStage['status'], string> = {
  completed: 'bg-[#25D366]/15 border-[#25D366]/40 text-[#25D366]',
  warning: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
  failed: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
  skipped: 'bg-[#202C33] border-[#2A3942] text-[#8696A0]',
};

function formatTime(ms?: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return String(ms);
  }
}

export const DoctorAutonomousRepairSection: React.FC<DoctorAutonomousRepairSectionProps> = ({
  canManageConfig,
  repairMode,
  autoRollbackOnFailure,
  onChangeRepairMode,
  onChangeAutoRollback,
  onCopyText,
  onShowToast,
  onAuditLog,
}) => {
  const [capabilities, setCapabilities] = useState<DoctorEngineCapabilities | null>(null);
  const [codeScan, setCodeScan] = useState<DoctorCodeScanResult | null>(null);
  const [verification, setVerification] = useState<DoctorVerificationResult | null>(null);
  const [beforeVerification, setBeforeVerification] = useState<DoctorVerificationResult | null>(null);
  const [cycleResult, setCycleResult] = useState<DoctorAutonomousCycleResult | null>(null);
  const [repairs, setRepairs] = useState<DoctorRepairProposal[]>([]);
  const [fileBackups, setFileBackups] = useState<DoctorFileBackupSummary[]>([]);

  const [loadingInit, setLoadingInit] = useState(true);
  const [scanningCode, setScanningCode] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [includeBuild, setIncludeBuild] = useState(false);
  const [runningCycle, setRunningCycle] = useState(false);
  const [proposingId, setProposingId] = useState<string | null>(null);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [pendingProposal, setPendingProposal] = useState<DoctorRepairProposal | null>(null);
  const [pendingBackup, setPendingBackup] = useState<DoctorFileBackupSummary | null>(null);
  const [rollingBack, setRollingBack] = useState(false);
  const [findingFilter, setFindingFilter] = useState<'all' | 'critical' | 'warning' | 'fixable'>('all');

  const refreshEngineState = useCallback(async () => {
    try {
      const [caps, hist] = await Promise.all([
        fetchDoctorEngineCapabilities(),
        fetchDoctorRepairHistory(),
      ]);
      setCapabilities(caps);
      setRepairs(hist.repairs);
      setFileBackups(hist.fileBackups);
    } catch {
      // Errors surface on explicit actions
    } finally {
      setLoadingInit(false);
    }
  }, []);

  useEffect(() => {
    void refreshEngineState();
  }, [refreshEngineState]);

  const handleCodeScan = async () => {
    setScanningCode(true);
    try {
      const res = await runDoctorCodeScan({ runTypecheck: true });
      setCodeScan(res);
      onShowToast(res.summary);
      await onAuditLog('doctor_code_scan', 'codebase', res.summary);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Codebase scan failed.', true);
    } finally {
      setScanningCode(false);
    }
  };

  const handleVerify = async () => {
    setVerifying(true);
    try {
      const res = await runDoctorVerification({ includeBuild });
      setBeforeVerification(verification);
      setVerification(res);
      onShowToast(res.summary, !res.passed);
      await onAuditLog('doctor_verify', 'runtime', res.summary);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Verification failed.', true);
    } finally {
      setVerifying(false);
    }
  };

  const handleAutonomousCycle = async () => {
    setRunningCycle(true);
    try {
      const res = await runDoctorAutonomousCycle({
        mode: repairMode,
        includeBuild,
        autoRollbackOnFailure,
        maxAutoFixes: 2,
      });
      setCycleResult(res);
      setCodeScan(res.scan);
      setBeforeVerification(res.beforeVerification);
      setVerification(res.afterVerification || res.beforeVerification);
      setCapabilities(res.capabilities);
      const hist = await fetchDoctorRepairHistory().catch(() => null);
      if (hist) {
        setRepairs(hist.repairs);
        setFileBackups(hist.fileBackups);
      }
      onShowToast(res.summary);
      await onAuditLog('doctor_autonomous_cycle', repairMode, res.summary);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Autonomous cycle failed.', true);
    } finally {
      setRunningCycle(false);
    }
  };

  const handleProposePatch = async (finding: DoctorCodeFinding) => {
    setProposingId(finding.findingId);
    try {
      const proposal = await proposeDoctorSourceRepair(finding);
      setRepairs((prev) => [proposal, ...prev.filter((r) => r.repairId !== proposal.repairId)]);
      setPendingProposal(proposal);
      onShowToast(`AI generated exact-match patch for ${proposal.filePath}.`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Unable to generate AI patch.', true);
    } finally {
      setProposingId(null);
    }
  };

  const handleConfirmApplyProposal = async () => {
    if (!pendingProposal) return;
    if (!canManageConfig) {
      onShowToast('Configuration permission is required to modify source files.', true);
      setPendingProposal(null);
      return;
    }
    setApplyingId(pendingProposal.repairId);
    try {
      const updated = await applyDoctorSourceRepair({
        repairId: pendingProposal.repairId,
        mode: repairMode,
        confirmed: true,
        autoRollbackOnFailure,
        runBuildAfter: includeBuild,
      });
      setRepairs((prev) => [updated, ...prev.filter((r) => r.repairId !== updated.repairId)]);
      if (updated.beforeVerification) setBeforeVerification(updated.beforeVerification);
      if (updated.afterVerification) setVerification(updated.afterVerification);
      const hist = await fetchDoctorRepairHistory().catch(() => null);
      if (hist) setFileBackups(hist.fileBackups);
      setPendingProposal(null);
      onShowToast(
        updated.resultNote || `Repair status: ${updated.status}`,
        updated.status === 'failed'
      );
      await onAuditLog('doctor_apply_patch', updated.filePath, `${updated.status}: ${updated.title}`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to apply source patch.', true);
    } finally {
      setApplyingId(null);
    }
  };

  const handleConfirmRollbackFile = async () => {
    if (!pendingBackup) return;
    if (!canManageConfig) {
      onShowToast('Configuration permission is required to roll back files.', true);
      setPendingBackup(null);
      return;
    }
    setRollingBack(true);
    try {
      const res = await rollbackDoctorFileBackup(pendingBackup.backupId);
      setVerification(res.verification);
      const hist = await fetchDoctorRepairHistory().catch(() => null);
      if (hist) {
        setRepairs(hist.repairs);
        setFileBackups(hist.fileBackups);
      }
      setPendingBackup(null);
      onShowToast(res.summary);
      await onAuditLog('doctor_file_rollback', res.filePath, res.summary);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'File rollback failed.', true);
    } finally {
      setRollingBack(false);
    }
  };

  const handleCopyRepairPlan = () => {
    const lines: string[] = [
      'NEXUS AI DOCTOR — REPAIR PLAN',
      `Mode: ${repairMode} | Auto-Rollback: ${autoRollbackOnFailure ? 'ON' : 'OFF'}`,
      capabilities
        ? `Host: ${capabilities.isServerless ? 'Read-Only Serverless' : 'Writable Node.js'} | tsc=${capabilities.hasTsc} | vite=${capabilities.hasVite}`
        : '',
      codeScan ? `Scan: ${codeScan.summary}` : 'Scan: Not run yet',
      verification ? `Verification: ${verification.summary}` : '',
      '',
    ];
    const items = (codeScan?.findings || []).slice(0, 20);
    if (items.length > 0) {
      lines.push('FINDINGS:');
      items.forEach((f, idx) => {
        lines.push(
          `${idx + 1}. [${f.severity.toUpperCase()} / ${f.riskLevel}-risk${
            f.requiresApproval ? ' / approval-required' : ''
          }] ${f.filePath}:${f.line} — ${f.title}`
        );
        lines.push(`   Cause: ${f.detail}`);
        lines.push(`   Fix: ${f.suggestedFix}`);
      });
    }
    if (repairs.length > 0) {
      lines.push('', 'REPAIR PROPOSALS & HISTORY:');
      repairs.slice(0, 10).forEach((r) => {
        lines.push(`- [${r.status.toUpperCase()}] ${r.filePath}:${r.line} — ${r.title}`);
        if (r.resultNote) lines.push(`  Result: ${r.resultNote}`);
      });
    }
    onCopyText(lines.filter(Boolean).join('\n'), 'Repair plan');
  };

  const visibleFindings = (codeScan?.findings || []).filter((f) => {
    if (findingFilter === 'critical') return f.severity === 'critical';
    if (findingFilter === 'warning') return f.severity === 'warning';
    if (findingFilter === 'fixable') return f.autoFixable;
    return true;
  });

  const activeModeMeta = MODE_OPTIONS.find((m) => m.id === repairMode) || MODE_OPTIONS[1];
  const modifiedCount = repairs.filter((r) => r.status === 'verified_fixed').length;
  const awaitingCount = repairs.filter((r) => r.status === 'awaiting_approval').length;

  return (
    <div className="bg-[#111B21] border border-[#2A3942] rounded-2xl p-5 space-y-5">
      {/* Header & Honest Capability Indicator */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#25D366]/15 border border-[#25D366]/35 flex items-center justify-center shrink-0">
            <Code2 className="w-4 h-4 text-[#25D366]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-white">Autonomous Source Repair Engine</h3>
              {loadingInit ? (
                <span className="text-[10px] text-[#8696A0]">Checking host…</span>
              ) : capabilities?.canModifySource ? (
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#25D366]/15 border border-[#25D366]/35 text-[#25D366]">
                  Live Workspace Writable
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 border border-amber-500/35 text-amber-300">
                  Read-Only Serverless Host
                </span>
              )}
              {capabilities && (
                <span className="text-[10px] font-mono text-[#8696A0] bg-[#0B141A] border border-[#2A3942] px-2 py-0.5 rounded">
                  tsc:{capabilities.hasTsc ? 'yes' : 'no'} • vite:{capabilities.hasVite ? 'yes' : 'no'} • ai:{capabilities.geminiConfigured ? 'ready' : 'missing'}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#8696A0] mt-0.5">
              Scans real source files, proposes verified exact-match AI patches, creates SHA-256 backups, and runs TypeScript/build/endpoint checks before marking fixes verified.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyRepairPlan}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF]"
          >
            <ClipboardCopy className="w-3.5 h-3.5" />
            Copy Repair Plan
          </button>
          <button
            type="button"
            onClick={() =>
              onCopyText(
                JSON.stringify({ capabilities, codeScan, beforeVerification, verification, repairs }, null, 2),
                'Engine JSON'
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-[#E9EDEF]"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            Copy JSON
          </button>
        </div>
      </div>

      {/* Honest Runtime Limitations Callout */}
      {capabilities && capabilities.isServerless && (
        <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-amber-200">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
          <div className="space-y-1">
            <div className="font-semibold text-amber-300">Direct File Modification Disabled on Serverless Host</div>
            {capabilities.limitations.map((lim, i) => (
              <p key={i} className="text-[11px] leading-relaxed text-amber-200/90">
                {lim}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Mode Selector + Auto-Rollback + Action Buttons */}
      <div className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-4 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8696A0]">
              Repair Control Mode
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MODE_OPTIONS.map((opt) => {
                const active = repairMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!canManageConfig}
                    onClick={() => onChangeRepairMode(opt.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition disabled:opacity-50 ${
                      active
                        ? opt.id === 'auto_repair'
                          ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                          : opt.id === 'manual_approval'
                            ? 'bg-[#25D366]/20 border-[#25D366]/50 text-[#25D366]'
                            : 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                        : 'bg-[#111B21] border-[#2A3942] text-[#AEBAC1] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#8696A0]">{activeModeMeta.hint}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[#AEBAC1] cursor-pointer">
              <input
                type="checkbox"
                checked={autoRollbackOnFailure}
                disabled={!canManageConfig}
                onChange={(e) => onChangeAutoRollback(e.target.checked)}
                className="accent-[#25D366]"
              />
              Auto-rollback if tests fail
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-[#AEBAC1] cursor-pointer">
              <input
                type="checkbox"
                checked={includeBuild}
                onChange={(e) => setIncludeBuild(e.target.checked)}
                className="accent-[#25D366]"
              />
              Include Vite build check
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#202C33]">
          <button
            type="button"
            disabled={scanningCode || runningCycle}
            onClick={() => void handleCodeScan()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-white disabled:opacity-50"
          >
            {scanningCode ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Code2 className="w-3.5 h-3.5 text-[#25D366]" />}
            Full Codebase Scan (+ tsc)
          </button>
          <button
            type="button"
            disabled={verifying || runningCycle}
            onClick={() => void handleVerify()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-white disabled:opacity-50"
          >
            {verifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FlaskConical className="w-3.5 h-3.5 text-sky-300" />}
            Run Verification Suite
          </button>
          <button
            type="button"
            disabled={runningCycle || scanningCode || verifying || !canManageConfig}
            onClick={() => void handleAutonomousCycle()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#25D366] hover:bg-[#1fb858] text-[#0B141A] disabled:opacity-50"
          >
            {runningCycle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            Run Autonomous Repair Cycle
          </button>

          <div className="ml-auto flex flex-wrap items-center gap-2 text-[11px] text-[#8696A0]">
            <span>Verified Fixes: <strong className="text-[#25D366]">{modifiedCount}</strong></span>
            <span>•</span>
            <span>Awaiting Approval: <strong className="text-amber-300">{awaitingCount}</strong></span>
            <span>•</span>
            <span>Backups: <strong className="text-white">{fileBackups.length}</strong></span>
          </div>
        </div>
      </div>

      {/* Auto-Repair Progress Stepper */}
      {cycleResult && (
        <div className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Sparkles className="w-3.5 h-3.5 text-[#25D366]" />
              Autonomous Cycle Progress ({cycleResult.mode})
            </div>
            <span className="text-[11px] text-[#8696A0]">
              {formatTime(cycleResult.ranAtMs)} • {cycleResult.durationMs}ms
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {cycleResult.stages.map((st) => (
              <div
                key={st.stage}
                title={st.detail}
                className={`rounded-lg border px-2.5 py-2 text-center ${STAGE_STYLE[st.status]}`}
              >
                <div className="text-[10px] font-bold tracking-wide">{st.stage}</div>
                <div className="text-[10px] capitalize opacity-90 mt-0.5">{st.status}</div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-[#AEBAC1]">{cycleResult.summary}</p>
        </div>
      )}

      {/* Before / After Verification Comparison */}
      {(beforeVerification || verification) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {[
            { label: 'Before / Baseline Verification', data: beforeVerification },
            { label: 'Latest / After Verification', data: verification },
          ].map(
            ({ label, data }) =>
              data && (
                <div
                  key={label}
                  className={`bg-[#0B141A] border rounded-xl p-3.5 space-y-2 ${
                    data.passed ? 'border-[#25D366]/35' : 'border-rose-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">{label}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                        data.passed
                          ? 'bg-[#25D366]/15 text-[#25D366] border-[#25D366]/35'
                          : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                      }`}
                    >
                      {data.passed ? 'VERIFIED PASS' : 'FAILED'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="bg-[#111B21] rounded-lg px-2.5 py-1.5">
                      <span className="text-[#8696A0]">TypeScript:</span>{' '}
                      <span
                        className={
                          data.typecheck.passed === true
                            ? 'text-[#25D366] font-semibold'
                            : data.typecheck.passed === false
                              ? 'text-rose-300 font-semibold'
                              : 'text-[#AEBAC1]'
                        }
                      >
                        {data.typecheck.ran
                          ? data.typecheck.passed
                            ? `PASS (${data.typecheck.durationMs}ms)`
                            : `FAIL (${data.typecheck.errorCount})`
                          : 'Skipped'}
                      </span>
                    </div>
                    <div className="bg-[#111B21] rounded-lg px-2.5 py-1.5">
                      <span className="text-[#8696A0]">Vite Build:</span>{' '}
                      <span
                        className={
                          data.build.passed === true
                            ? 'text-[#25D366] font-semibold'
                            : data.build.passed === false
                              ? 'text-rose-300 font-semibold'
                              : 'text-[#AEBAC1]'
                        }
                      >
                        {data.build.ran
                          ? data.build.passed
                            ? `PASS (${data.build.durationMs}ms)`
                            : 'FAIL'
                          : 'Not run'}
                      </span>
                    </div>
                    <div className="bg-[#111B21] rounded-lg px-2.5 py-1.5">
                      <span className="text-[#8696A0]">Endpoints:</span>{' '}
                      <span className="text-white font-semibold">
                        {data.endpoints.filter((e) => e.ok).length}/{data.endpoints.length} JSON OK
                      </span>
                    </div>
                    <div className="bg-[#111B21] rounded-lg px-2.5 py-1.5">
                      <span className="text-[#8696A0]">Firestore:</span>{' '}
                      <span
                        className={
                          data.firestore.reachable ? 'text-[#25D366] font-semibold' : 'text-rose-300 font-semibold'
                        }
                      >
                        {data.firestore.reachable ? `Reachable (${data.firestore.latencyMs}ms)` : 'Unreachable'}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-[#8696A0]">{data.firestore.note}</p>
                </div>
              )
          )}
        </div>
      )}

      {/* Codebase Scan Results */}
      {codeScan && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-white">
                Codebase Scan Findings ({visibleFindings.length})
              </div>
              <p className="text-[11px] text-[#8696A0]">{codeScan.summary}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1 bg-[#0B141A] border border-[#2A3942] rounded-lg p-1">
              {(['all', 'critical', 'warning', 'fixable'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFindingFilter(tab)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold capitalize ${
                    findingFilter === tab ? 'bg-[#2A3942] text-white' : 'text-[#8696A0] hover:text-white'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {visibleFindings.length === 0 ? (
            <div className="bg-[#0B141A] border border-[#25D366]/25 rounded-xl p-4 flex items-center gap-2 text-xs text-[#25D366]">
              <ShieldCheck className="w-4 h-4" />
              No matching static or TypeScript issues found in this filter.
            </div>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {visibleFindings.map((f) => (
                <div
                  key={f.findingId}
                  className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase border ${
                          f.severity === 'critical'
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                            : f.severity === 'warning'
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                              : 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                        }`}
                      >
                        {f.severity}
                      </span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#202C33] text-[#AEBAC1] border border-[#2A3942]">
                        {f.riskLevel} risk
                      </span>
                      {f.requiresApproval && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-orange-500/15 text-orange-300 border border-orange-500/35">
                          Approval Required
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-[#25D366] truncate">
                        {f.filePath}:{f.line}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-white">{f.title}</div>
                    <p className="text-[11px] text-[#AEBAC1]">{f.detail}</p>
                    <p className="text-[11px] text-[#8696A0]">Fix: {f.suggestedFix}</p>
                    {f.codeExcerpt && (
                      <pre className="text-[10px] font-mono bg-[#111B21] border border-[#202C33] rounded px-2 py-1 text-[#AEBAC1] overflow-x-auto">
                        {f.codeExcerpt}
                      </pre>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={
                      !capabilities?.canModifySource ||
                      proposingId === f.findingId ||
                      !capabilities?.geminiConfigured
                    }
                    onClick={() => void handleProposePatch(f)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-[#202C33] hover:bg-[#2A3942] border border-[#25D366]/35 text-[#25D366] disabled:opacity-45 shrink-0"
                  >
                    {proposingId === f.findingId ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Bot className="w-3 h-3" />
                    )}
                    Propose AI Patch
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Config & Env Presence Summary (booleans only) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-3 space-y-2">
              <div className="text-[11px] font-semibold text-white">Config & Security Rules Checks</div>
              <div className="space-y-1.5">
                {codeScan.configChecks.map((cc) => (
                  <div key={cc.file} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-[#AEBAC1] truncate">{cc.file}</span>
                    <span className={cc.valid ? 'text-[#25D366] shrink-0' : 'text-amber-300 shrink-0'}>
                      {cc.valid ? 'OK' : 'Check'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-3 space-y-2">
              <div className="text-[11px] font-semibold text-white">Environment Key Presence (Values Never Exposed)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {codeScan.envChecks.map((ev) => (
                  <div key={ev.name} className="flex items-center justify-between gap-2 text-[10px] bg-[#111B21] px-2 py-1 rounded">
                    <span className="font-mono text-[#AEBAC1] truncate">{ev.name}</span>
                    <span className={ev.present ? 'text-[#25D366] font-semibold' : 'text-[#8696A0]'}>
                      {ev.present ? 'SET' : 'MISSING'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Repair History & Modified Files + File Backup Rollback */}
      {(repairs.length > 0 || fileBackups.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-[#202C33]">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
              <History className="w-3.5 h-3.5 text-[#25D366]" />
              Repair History & Proposals ({repairs.length})
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {repairs.slice(0, 12).map((r) => {
                const st = REPAIR_STATUS_BADGE[r.status] || REPAIR_STATUS_BADGE.proposed;
                return (
                  <div key={r.repairId} className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-3 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{r.title}</div>
                        <div className="text-[10px] font-mono text-[#8696A0] truncate">
                          {r.filePath}:{r.line} • {r.modelUsed}
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${st.cls}`}>
                        {st.label}
                      </span>
                    </div>
                    {r.resultNote && <p className="text-[11px] text-[#AEBAC1]">{r.resultNote}</p>}
                    {r.status === 'awaiting_approval' && (
                      <button
                        type="button"
                        disabled={!capabilities?.canModifySource || !canManageConfig}
                        onClick={() => setPendingProposal(r)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/35 text-[#25D366] disabled:opacity-45"
                      >
                        <Wrench className="w-3 h-3" />
                        Review Diff & Approve
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
              <RotateCcw className="w-3.5 h-3.5 text-amber-300" />
              Source File Backups & Rollback ({fileBackups.length})
            </div>
            {fileBackups.length === 0 ? (
              <div className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-4 text-[11px] text-[#8696A0]">
                Exact SHA-256 backups are created automatically before any source file is modified.
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {fileBackups.slice(0, 12).map((b) => (
                  <div
                    key={b.backupId}
                    className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono text-white truncate">{b.filePath}</div>
                      <div className="text-[10px] text-[#8696A0]">
                        {formatTime(b.createdAtMs)} • sha:{b.originalSha256.slice(0, 8)}
                        {b.rolledBackAtMs ? ' • Rolled back' : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!capabilities?.canModifySource || !canManageConfig || Boolean(b.rolledBackAtMs)}
                      onClick={() => setPendingBackup(b)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#202C33] hover:bg-[#2A3942] border border-amber-500/35 text-amber-300 disabled:opacity-45 shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {b.rolledBackAtMs ? 'Restored' : 'Rollback'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Patch Diff Preview & Approval Modal (No window.confirm) */}
      {pendingProposal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#111B21] border border-[#2A3942] rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-[#25D366]" />
                  Approve Source Repair Patch
                </h4>
                <p className="text-[11px] font-mono text-[#25D366] mt-0.5">
                  {pendingProposal.filePath}:{pendingProposal.line} • {pendingProposal.riskLevel} risk
                  {pendingProposal.requiresApproval ? ' • explicit approval required' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingProposal(null)}
                className="text-[#8696A0] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-[#0B141A] border border-[#2A3942] rounded-xl p-3 space-y-1.5 text-xs">
              <div className="font-semibold text-white">{pendingProposal.title}</div>
              <p className="text-[#AEBAC1]">{pendingProposal.rootCause}</p>
              <p className="text-[#8696A0]">{pendingProposal.explanation}</p>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <div>
                <div className="text-[10px] font-semibold uppercase text-rose-300 mb-1 flex items-center gap-1">
                  <XCircle className="w-3 h-3" /> Original Block (Exact Match Verified)
                </div>
                <pre className="text-[11px] font-mono bg-rose-950/30 border border-rose-500/30 rounded-lg p-3 text-rose-100 overflow-x-auto whitespace-pre-wrap">
                  {pendingProposal.find}
                </pre>
              </div>
              <div>
                <div className="text-[10px] font-semibold uppercase text-[#25D366] mb-1 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> Proposed Replacement
                </div>
                <pre className="text-[11px] font-mono bg-[#0B141A] border border-[#25D366]/35 rounded-lg p-3 text-[#d9fdd3] overflow-x-auto whitespace-pre-wrap">
                  {pendingProposal.replace}
                </pre>
              </div>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-300" />
              A SHA-256 backup is created before writing, and real verification checks run immediately after.
              {autoRollbackOnFailure ? ' If verification fails, the original file is restored automatically.' : ''}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={applyingId === pendingProposal.repairId}
                onClick={() => setPendingProposal(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={applyingId === pendingProposal.repairId || repairMode === 'diagnostic_only'}
                onClick={() => void handleConfirmApplyProposal()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#25D366] hover:bg-[#1fb858] text-[#0B141A] disabled:opacity-50"
              >
                {applyingId === pendingProposal.repairId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Approve, Backup & Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Source File Backup Rollback Modal */}
      {pendingBackup && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111B21] border border-[#2A3942] rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-white">Confirm File Rollback</h4>
                <p className="text-[11px] font-mono text-amber-300">{pendingBackup.filePath}</p>
              </div>
              <button type="button" onClick={() => setPendingBackup(null)} className="text-[#8696A0] hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#AEBAC1] bg-[#0B141A] border border-[#2A3942] rounded-xl p-3">
              Restore exact file backup captured at {formatTime(pendingBackup.createdAtMs)} (SHA-256 verified) and re-run system verification.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={rollingBack}
                onClick={() => setPendingBackup(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={rollingBack}
                onClick={() => void handleConfirmRollbackFile()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-400 hover:bg-amber-300 text-[#0B141A] disabled:opacity-50"
              >
                {rollingBack && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Restore File Backup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
