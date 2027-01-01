import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';
import {
  getOptionalServiceAccountAccessToken,
  getServerDataFilePath,
  isServerlessRuntime,
  readFirebaseAppletConfig,
  resolveServerDir,
} from './serverDataDir.ts';
import {
  buildAiAttemptChain,
  DEFAULT_GEMINI_MODEL,
  extractHumanReadableErrorMessage,
  loadRuntimeStore,
  sanitizeGeminiModel,
} from './serverAi.ts';

const execFileAsync = promisify(execFile);
const __dirname = resolveServerDir(typeof import.meta !== 'undefined' ? import.meta.url : undefined);

const REPAIR_HISTORY_FILE = getServerDataFilePath('.doctor-repair-history.json', __dirname);
const FILE_BACKUPS_FILE = getServerDataFilePath('.doctor-file-backups.json', __dirname);
const MAX_REPAIR_HISTORY = 100;
const MAX_FILE_BACKUPS = 25;
const MAX_SCAN_FILE_BYTES = 512 * 1024;
const MAX_SCAN_FILES = 600;
const MAX_FINDINGS = 120;

export type DoctorRepairMode = 'diagnostic_only' | 'manual_approval' | 'auto_repair';
export type DoctorFindingRisk = 'low' | 'medium' | 'high';
export type DoctorFindingSeverity = 'critical' | 'warning' | 'info';
export type DoctorRepairStatus =
  | 'proposed'
  | 'awaiting_approval'
  | 'verified_fixed'
  | 'failed'
  | 'rolled_back'
  | 'skipped';

export interface DoctorEngineCapabilities {
  isServerless: boolean;
  canReadSource: boolean;
  canModifySource: boolean;
  canRunBuildTools: boolean;
  projectRootLabel: string;
  hasTsc: boolean;
  hasVite: boolean;
  hasEsbuild: boolean;
  geminiConfigured: boolean;
  repairModes: DoctorRepairMode[];
  limitations: string[];
}

export interface DoctorCodeFinding {
  findingId: string;
  filePath: string;
  line: number;
  category:
    | 'typecheck'
    | 'security'
    | 'firebase_rules'
    | 'api'
    | 'ui_compatibility'
    | 'ai_config'
    | 'env'
    | 'pwa'
    | 'performance';
  severity: DoctorFindingSeverity;
  riskLevel: DoctorFindingRisk;
  requiresApproval: boolean;
  autoFixable: boolean;
  title: string;
  detail: string;
  suggestedFix: string;
  codeExcerpt?: string;
}

export interface DoctorEnvPresenceCheck {
  name: string;
  present: boolean;
  requiredFor: string;
}

export interface DoctorCodeScanResult {
  ok: boolean;
  scannedAtMs: number;
  isServerless: boolean;
  filesScanned: number;
  linesScanned: number;
  durationMs: number;
  typecheckRan: boolean;
  typecheckPassed: boolean | null;
  typecheckErrorCount: number;
  findings: DoctorCodeFinding[];
  envChecks: DoctorEnvPresenceCheck[];
  configChecks: Array<{
    file: string;
    exists: boolean;
    valid: boolean;
    note: string;
  }>;
  summary: string;
}

export interface DoctorCommandResult {
  ran: boolean;
  passed: boolean | null;
  durationMs: number;
  errorCount: number;
  summary: string;
  details: string[];
}

export interface DoctorEndpointCheck {
  path: string;
  status: number | null;
  ok: boolean;
  latencyMs: number;
  note: string;
}

export interface DoctorVerificationResult {
  passed: boolean;
  checkedAtMs: number;
  runtime: 'node' | 'serverless';
  typecheck: DoctorCommandResult;
  build: DoctorCommandResult;
  endpoints: DoctorEndpointCheck[];
  firestore: {
    reachable: boolean;
    status: number | null;
    latencyMs: number;
    note: string;
  };
  summary: string;
}

export interface DoctorRepairProposal {
  repairId: string;
  findingId?: string;
  createdAtMs: number;
  updatedAtMs: number;
  status: DoctorRepairStatus;
  modeUsed?: DoctorRepairMode;
  triggeredByUid?: string;
  filePath: string;
  line: number;
  title: string;
  rootCause: string;
  repairPlan: string[];
  explanation: string;
  verificationHint: string;
  find: string;
  replace: string;
  riskLevel: DoctorFindingRisk;
  requiresApproval: boolean;
  modelUsed: string;
  backupId?: string;
  beforeVerification?: DoctorVerificationResult;
  afterVerification?: DoctorVerificationResult;
  resultNote?: string;
}

export interface DoctorFileBackupRecord {
  backupId: string;
  repairId: string;
  filePath: string;
  title: string;
  createdAtMs: number;
  rolledBackAtMs?: number;
  originalSha256: string;
  patchedSha256: string;
  originalContent: string;
  triggeredByUid?: string;
}

export interface DoctorFileBackupSummary {
  backupId: string;
  repairId: string;
  filePath: string;
  title: string;
  createdAtMs: number;
  rolledBackAtMs?: number;
  originalSha256: string;
  patchedSha256: string;
  sizeBytes: number;
}

export interface DoctorCycleStage {
  stage: 'SCAN' | 'DIAGNOSE' | 'BACKUP' | 'FIX' | 'BUILD' | 'TEST' | 'VERIFY';
  status: 'completed' | 'skipped' | 'warning' | 'failed';
  detail: string;
}

export interface DoctorAutonomousCycleResult {
  ok: boolean;
  mode: DoctorRepairMode;
  ranAtMs: number;
  durationMs: number;
  capabilities: DoctorEngineCapabilities;
  stages: DoctorCycleStage[];
  scan: DoctorCodeScanResult;
  beforeVerification: DoctorVerificationResult | null;
  afterVerification: DoctorVerificationResult | null;
  repairsAttempted: DoctorRepairProposal[];
  modifiedFiles: string[];
  verifiedFixedCount: number;
  awaitingApprovalCount: number;
  rolledBackCount: number;
  summary: string;
}

const BLOCKED_PATH_SEGMENTS = new Set([
  'node_modules',
  '.git',
  'dist',
  '.netlify',
  '.cache',
  'coverage',
]);

const ALLOWED_SCAN_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.toml',
  '.rules',
]);

function redactEngineText(raw: unknown, maxLen = 400): string {
  let text = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : String(raw || '');
  text = text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z\-_]{16,}/g, '[REDACTED_API_KEY]')
    .replace(/\bsk-[A-Za-z0-9\-_]{12,}/g, '[REDACTED_SECRET_KEY]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
    .replace(
      /(password|passwd|secret|client_secret|private_key|apiKey|api_key|idToken|access_token|refresh_token)\s*[:=]\s*["']?[^\s,;}"']+/gi,
      '$1=[REDACTED]'
    )
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > maxLen ? `${text.slice(0, maxLen - 3)}...` : text;
}

function sha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function resolveProjectRoot(): string {
  const candidates = [process.cwd(), __dirname, path.resolve(__dirname, '..')];
  for (const dir of candidates) {
    try {
      if (fs.existsSync(path.join(dir, 'package.json'))) {
        return fs.realpathSync(dir);
      }
    } catch {
      // Try next
    }
  }
  return path.resolve(process.cwd());
}

function getToolBinPath(root: string, relParts: string[]): string | null {
  const candidate = path.join(root, ...relParts);
  try {
    return fs.existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function isBlockedFile(relNormalized: string): boolean {
  const lower = relNormalized.toLowerCase();
  const base = path.basename(lower);
  const parts = lower.split('/');
  if (parts.some((p) => BLOCKED_PATH_SEGMENTS.has(p))) return true;
  if (base === '.env' || base.startsWith('.env.')) {
    return base !== '.env.example';
  }
  if (base === 'firebase-applet-config.json' || base === 'package-lock.json') return true;
  if (base.endsWith('.pem') || base.endsWith('.key') || base.endsWith('.p12') || base.endsWith('.pfx')) {
    return true;
  }
  if (base.includes('serviceaccount') || base.includes('service-account')) return true;
  if (base.startsWith('.doctor-')) return true;
  return false;
}

export function isSensitiveProjectFile(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  const base = path.basename(norm);
  if (
    base === 'firestore.rules' ||
    base === 'storage.rules' ||
    base === 'firestore.indexes.json' ||
    base === 'firebase.json' ||
    base === 'package.json' ||
    base === 'netlify.toml' ||
    base === '.env.example' ||
    base === 'vite.config.ts' ||
    base === 'tsconfig.json'
  ) {
    return true;
  }
  if (
    /(auth|login|passkey|webauthn|payment|billing|checkout|bank|subscription|security|secret|token|oauth|spotify|adminaccess|serverapi|serverai|serverdoctor|serverpush)/i.test(
      norm
    )
  ) {
    return true;
  }
  if (norm === 'src/firebase.ts' || norm === 'src/firebase.tsx') return true;
  return false;
}

function resolveSafeProjectFile(
  relPath: string,
  opts?: { allowEnvExample?: boolean }
): { root: string; absPath: string; relNormalized: string } {
  const root = resolveProjectRoot();
  const rawStr = String(relPath || '').trim();
  const cleaned = rawStr.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0') || cleaned.includes('..') || path.win32.isAbsolute(rawStr)) {
    throw new Error('Invalid project file path.');
  }
  const absCandidate = path.resolve(root, cleaned);
  if (!absCandidate.startsWith(root + path.sep)) {
    throw new Error('Path escapes project workspace.');
  }
  const relFromRoot = path.relative(root, absCandidate).replace(/\\/g, '/');
  if (!relFromRoot || relFromRoot.startsWith('..')) {
    throw new Error('Path escapes project workspace.');
  }
  if (isBlockedFile(relFromRoot) && !(opts?.allowEnvExample && relFromRoot === '.env.example')) {
    throw new Error('Access to restricted or secret file is blocked.');
  }
  if (!fs.existsSync(absCandidate)) {
    throw new Error(`File not found: ${relFromRoot}`);
  }
  const realTarget = fs.realpathSync(absCandidate);
  if (!realTarget.startsWith(root + path.sep)) {
    throw new Error('Symlink target escapes project workspace.');
  }
  const stat = fs.statSync(realTarget);
  if (!stat.isFile()) {
    throw new Error('Target path is not a regular file.');
  }
  return { root, absPath: realTarget, relNormalized: relFromRoot };
}

export function getDoctorEngineCapabilities(): DoctorEngineCapabilities {
  const serverless = isServerlessRuntime();
  const root = resolveProjectRoot();
  const canReadSource = !serverless && fs.existsSync(path.join(root, 'package.json'));
  const tscBin = getToolBinPath(root, ['node_modules', 'typescript', 'bin', 'tsc']);
  const viteBin = getToolBinPath(root, ['node_modules', 'vite', 'bin', 'vite.js']);
  const esbuildBin = getToolBinPath(root, ['node_modules', '.bin', 'esbuild']);

  let writable = false;
  if (!serverless && canReadSource) {
    try {
      fs.accessSync(root, fs.constants.W_OK);
      writable = true;
    } catch {
      writable = false;
    }
  }

  const limitations: string[] = [];
  if (serverless) {
    limitations.push(
      'Running inside a read-only serverless environment (Netlify Functions). Source files cannot be modified and local build/typecheck commands cannot run here.'
    );
    limitations.push(
      'To enable autonomous source patching and real build verification, run NEXUS AI Doctor on your Node.js dev/self-hosted server or connect a CI/CD repair runner with repository write permissions.'
    );
  } else {
    if (!writable) {
      limitations.push('Workspace filesystem is mounted read-only; automated patches are disabled.');
    }
    if (!tscBin) {
      limitations.push('TypeScript compiler (tsc) binary was not found in node_modules.');
    }
    if (!viteBin) {
      limitations.push('Vite CLI binary was not found in node_modules; production build verification is disabled.');
    }
    if (!(process.env.GEMINI_API_KEY || '').trim()) {
      limitations.push('GEMINI_API_KEY is not configured in this server process; AI root-cause patch proposals are unavailable.');
    }
    limitations.push(
      'Sensitive files (Firestore/Storage rules, auth, passkeys, billing, bank, Spotify OAuth, package.json, netlify.toml) always require explicit Admin approval before modification.'
    );
  }

  return {
    isServerless: serverless,
    canReadSource,
    canModifySource: writable,
    canRunBuildTools: !serverless && Boolean(tscBin || viteBin),
    projectRootLabel: path.basename(root) || 'workspace',
    hasTsc: Boolean(tscBin),
    hasVite: Boolean(viteBin),
    hasEsbuild: Boolean(esbuildBin),
    geminiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
    repairModes: ['diagnostic_only', 'manual_approval', 'auto_repair'],
    limitations,
  };
}

let historyCache: DoctorRepairProposal[] | null = null;
function loadRepairHistory(): DoctorRepairProposal[] {
  if (historyCache) return historyCache;
  try {
    if (fs.existsSync(REPAIR_HISTORY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(REPAIR_HISTORY_FILE, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        historyCache = parsed.slice(0, MAX_REPAIR_HISTORY) as DoctorRepairProposal[];
        return historyCache;
      }
    }
  } catch {
    // Reset to empty
  }
  historyCache = [];
  return historyCache;
}

function saveRepairHistory(list: DoctorRepairProposal[]): void {
  historyCache = list.slice(0, MAX_REPAIR_HISTORY);
  try {
    fs.writeFileSync(REPAIR_HISTORY_FILE, JSON.stringify(historyCache), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Ignore read-only host
  }
}

function upsertRepairRecord(record: DoctorRepairProposal): void {
  const list = loadRepairHistory();
  const idx = list.findIndex((r) => r.repairId === record.repairId);
  if (idx >= 0) {
    list[idx] = record;
  } else {
    list.unshift(record);
  }
  saveRepairHistory(list);
}

let fileBackupsCache: DoctorFileBackupRecord[] | null = null;
function loadFileBackups(): DoctorFileBackupRecord[] {
  if (fileBackupsCache) return fileBackupsCache;
  try {
    if (fs.existsSync(FILE_BACKUPS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(FILE_BACKUPS_FILE, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        fileBackupsCache = parsed.slice(0, MAX_FILE_BACKUPS) as DoctorFileBackupRecord[];
        return fileBackupsCache;
      }
    }
  } catch {
    // Reset to empty
  }
  fileBackupsCache = [];
  return fileBackupsCache;
}

function saveFileBackups(list: DoctorFileBackupRecord[]): void {
  fileBackupsCache = list.slice(0, MAX_FILE_BACKUPS);
  try {
    fs.writeFileSync(FILE_BACKUPS_FILE, JSON.stringify(fileBackupsCache), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Ignore read-only host
  }
}

export function listDoctorRepairHistory(): DoctorRepairProposal[] {
  return loadRepairHistory().slice(0, 40);
}

export function listDoctorFileBackups(): DoctorFileBackupSummary[] {
  return loadFileBackups().map((b) => ({
    backupId: b.backupId,
    repairId: b.repairId,
    filePath: b.filePath,
    title: b.title,
    createdAtMs: b.createdAtMs,
    rolledBackAtMs: b.rolledBackAtMs,
    originalSha256: b.originalSha256,
    patchedSha256: b.patchedSha256,
    sizeBytes: Buffer.byteLength(b.originalContent, 'utf8'),
  }));
}

function collectProjectFiles(root: string): string[] {
  const results: string[] = [];

  const pushIfValid = (absFile: string) => {
    if (results.length >= MAX_SCAN_FILES) return;
    const rel = path.relative(root, absFile).replace(/\\/g, '/');
    if (isBlockedFile(rel)) return;
    const ext = path.extname(rel).toLowerCase();
    if (!ALLOWED_SCAN_EXTENSIONS.has(ext)) return;
    try {
      const st = fs.statSync(absFile);
      if (st.isFile() && st.size <= MAX_SCAN_FILE_BYTES) {
        results.push(rel);
      }
    } catch {
      // Skip unreadable file
    }
  };

  const walk = (dir: string, depth: number) => {
    if (depth > 8 || results.length >= MAX_SCAN_FILES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= MAX_SCAN_FILES) break;
      const name = entry.name;
      if (BLOCKED_PATH_SEGMENTS.has(name) || name.startsWith('.doctor-')) continue;
      if (name.startsWith('.') && name !== '.env.example') continue;
      const full = path.join(dir, name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        pushIfValid(full);
      }
    }
  };

  // Root server & config files
  try {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (
        /^server.*\.ts$/i.test(entry.name) ||
        entry.name === 'firestore.rules' ||
        entry.name === 'storage.rules' ||
        entry.name === 'firestore.indexes.json' ||
        entry.name === 'netlify.toml' ||
        entry.name === 'firebase.json' ||
        entry.name === 'package.json'
      ) {
        pushIfValid(path.join(root, entry.name));
      }
    }
  } catch {
    // Ignore
  }

  for (const sub of ['src', 'netlify/functions']) {
    const dir = path.join(root, sub);
    if (fs.existsSync(dir)) walk(dir, 0);
  }

  return Array.from(new Set(results)).sort();
}

async function runTypecheckCommand(root: string): Promise<DoctorCommandResult> {
  const tscBin = getToolBinPath(root, ['node_modules', 'typescript', 'bin', 'tsc']);
  if (isServerlessRuntime() || !tscBin) {
    return {
      ran: false,
      passed: null,
      durationMs: 0,
      errorCount: 0,
      summary: isServerlessRuntime()
        ? 'TypeScript check skipped (read-only serverless runtime).'
        : 'TypeScript compiler binary not installed.',
      details: [],
    };
  }
  const t0 = Date.now();
  try {
    await execFileAsync(process.execPath, [tscBin, '--noEmit', '--pretty', 'false'], {
      cwd: root,
      timeout: 60_000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return {
      ran: true,
      passed: true,
      durationMs: Date.now() - t0,
      errorCount: 0,
      summary: `TypeScript check passed cleanly (${Date.now() - t0}ms).`,
      details: [],
    };
  } catch (err: unknown) {
    const execErr = err as { stdout?: string; stderr?: string; message?: string };
    const combined = `${execErr.stdout || ''}\n${execErr.stderr || ''}`.trim();
    const lines = combined
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    const errorLines = lines.filter((l) => /error TS\d+:/i.test(l));
    return {
      ran: true,
      passed: false,
      durationMs: Date.now() - t0,
      errorCount: errorLines.length || 1,
      summary: `TypeScript check failed with ${errorLines.length || 1} error(s).`,
      details: (errorLines.length > 0 ? errorLines : lines)
        .slice(0, 20)
        .map((l) => redactEngineText(l, 240)),
    };
  }
}

async function runViteBuildCommand(root: string): Promise<DoctorCommandResult> {
  const viteBin = getToolBinPath(root, ['node_modules', 'vite', 'bin', 'vite.js']);
  if (isServerlessRuntime() || !viteBin) {
    return {
      ran: false,
      passed: null,
      durationMs: 0,
      errorCount: 0,
      summary: isServerlessRuntime()
        ? 'Production build skipped (read-only serverless runtime).'
        : 'Vite binary not installed.',
      details: [],
    };
  }
  const t0 = Date.now();
  try {
    await execFileAsync(process.execPath, [viteBin, 'build'], {
      cwd: root,
      timeout: 90_000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return {
      ran: true,
      passed: true,
      durationMs: Date.now() - t0,
      errorCount: 0,
      summary: `Production Vite build succeeded (${Date.now() - t0}ms).`,
      details: [],
    };
  } catch (err: unknown) {
    const execErr = err as { stdout?: string; stderr?: string; message?: string };
    const raw = `${execErr.stderr || ''}\n${execErr.stdout || ''}`.trim() || execErr.message || 'Build failed';
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(-12)
      .map((l) => redactEngineText(l, 240));
    return {
      ran: true,
      passed: false,
      durationMs: Date.now() - t0,
      errorCount: 1,
      summary: 'Production Vite build failed.',
      details: lines,
    };
  }
}

function parseEnvExampleChecks(root: string): DoctorEnvPresenceCheck[] {
  const expected: Array<{ name: string; requiredFor: string }> = [
    { name: 'GEMINI_API_KEY', requiredFor: 'AI Chat, 360 AI & AI Doctor' },
    { name: 'SPOTIFY_CLIENT_ID', requiredFor: 'Spotify Music Connect' },
    { name: 'SPOTIFY_CLIENT_SECRET', requiredFor: 'Spotify OAuth Token Exchange' },
    { name: 'SPOTIFY_REDIRECT_URI', requiredFor: 'Optional Spotify Callback Override' },
    { name: 'APP_URL', requiredFor: 'OAuth Callback & Origin Allowlist' },
    { name: 'VAPID_PUBLIC_KEY', requiredFor: 'Web Push Notifications' },
    { name: 'VAPID_PRIVATE_KEY', requiredFor: 'Web Push Server Signing' },
    { name: 'FIREBASE_SERVICE_ACCOUNT_JSON', requiredFor: 'Server-side Firestore Admin Access (Optional)' },
  ];

  // Include any keys documented in .env.example (boolean presence ONLY, never values)
  try {
    const envExPath = path.join(root, '.env.example');
    if (fs.existsSync(envExPath)) {
      const content = fs.readFileSync(envExPath, 'utf8');
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eq = trimmed.indexOf('=');
        if (eq > 0) {
          const key = trimmed.slice(0, eq).trim();
          if (/^[A-Z][A-Z0-9_]{2,64}$/.test(key) && !expected.some((e) => e.name === key)) {
            expected.push({ name: key, requiredFor: 'Documented in .env.example' });
          }
        }
      }
    }
  } catch {
    // Ignore
  }

  return expected.slice(0, 24).map((item) => ({
    name: item.name,
    present: Boolean((process.env[item.name] || '').trim()),
    requiredFor: item.requiredFor,
  }));
}

export async function runFullCodebaseScan(opts?: {
  runTypecheck?: boolean;
}): Promise<DoctorCodeScanResult> {
  const t0 = Date.now();
  const root = resolveProjectRoot();
  const serverless = isServerlessRuntime();
  const findings: DoctorCodeFinding[] = [];
  const configChecks: DoctorCodeScanResult['configChecks'] = [];
  let filesScanned = 0;
  let linesScanned = 0;

  const pushFinding = (f: Omit<DoctorCodeFinding, 'findingId'>) => {
    if (findings.length >= MAX_FINDINGS) return;
    findings.push({
      findingId: makeId('fnd'),
      ...f,
      detail: redactEngineText(f.detail, 280),
      ...(f.codeExcerpt ? { codeExcerpt: redactEngineText(f.codeExcerpt, 160) } : {}),
    });
  };

  // Config / PWA presence & validity checks
  const checkJsonFile = (rel: string, label: string) => {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) {
      configChecks.push({ file: rel, exists: false, valid: false, note: `${label} is missing.` });
      if (rel === 'firestore.indexes.json' || rel === 'public/manifest.webmanifest') {
        pushFinding({
          filePath: rel,
          line: 1,
          category: rel.includes('firestore') ? 'firebase_rules' : 'pwa',
          severity: 'warning',
          riskLevel: 'medium',
          requiresApproval: true,
          autoFixable: false,
          title: `Missing ${label}`,
          detail: `${rel} was not found in the project root.`,
          suggestedFix: `Restore or generate ${rel} to keep ${label} properly configured.`,
        });
      }
      return;
    }
    try {
      JSON.parse(fs.readFileSync(abs, 'utf8'));
      configChecks.push({ file: rel, exists: true, valid: true, note: `${label} is valid JSON.` });
    } catch (err) {
      configChecks.push({ file: rel, exists: true, valid: false, note: `Invalid JSON in ${rel}.` });
      pushFinding({
        filePath: rel,
        line: 1,
        category: rel.includes('firestore') ? 'firebase_rules' : 'pwa',
        severity: 'critical',
        riskLevel: 'high',
        requiresApproval: true,
        autoFixable: false,
        title: `Invalid JSON in ${rel}`,
        detail: err instanceof Error ? err.message : 'Unable to parse JSON configuration.',
        suggestedFix: `Fix JSON syntax errors in ${rel} before deploying.`,
      });
    }
  };

  if (!serverless) {
    checkJsonFile('firestore.indexes.json', 'Firestore Indexes');
    checkJsonFile('firebase.json', 'Firebase Config');
    checkJsonFile('public/manifest.webmanifest', 'PWA Web App Manifest');

    const swExists = fs.existsSync(path.join(root, 'public', 'sw.js'));
    configChecks.push({
      file: 'public/sw.js',
      exists: swExists,
      valid: swExists,
      note: swExists ? 'Service worker present.' : 'public/sw.js missing.',
    });
    if (!swExists) {
      pushFinding({
        filePath: 'public/sw.js',
        line: 1,
        category: 'pwa',
        severity: 'warning',
        riskLevel: 'medium',
        requiresApproval: false,
        autoFixable: false,
        title: 'Missing Service Worker (public/sw.js)',
        detail: 'Push notifications and offline PWA caching require public/sw.js.',
        suggestedFix: 'Restore public/sw.js for PWA and Web Push functionality.',
      });
    }

    const netlifyToml = path.join(root, 'netlify.toml');
    if (fs.existsSync(netlifyToml)) {
      const toml = fs.readFileSync(netlifyToml, 'utf8');
      const hasApiRedirect = toml.includes('/api/') && toml.includes('/.netlify/functions/api');
      configChecks.push({
        file: 'netlify.toml',
        exists: true,
        valid: hasApiRedirect,
        note: hasApiRedirect
          ? 'API redirect to Netlify Functions verified.'
          : 'Missing /api/* redirect to /.netlify/functions/api.',
      });
      if (!hasApiRedirect) {
        pushFinding({
          filePath: 'netlify.toml',
          line: 1,
          category: 'api',
          severity: 'warning',
          riskLevel: 'high',
          requiresApproval: true,
          autoFixable: false,
          title: 'Netlify API Redirect Missing',
          detail: 'netlify.toml does not appear to redirect /api/* requests to /.netlify/functions/api.',
          suggestedFix: 'Add the /api/* -> /.netlify/functions/api/:splat redirect rule in netlify.toml.',
        });
      }
    } else {
      configChecks.push({
        file: 'netlify.toml',
        exists: false,
        valid: false,
        note: 'netlify.toml not found.',
      });
    }

    // Source file scan
    const files = collectProjectFiles(root);
    for (const rel of files) {
      const abs = path.join(root, rel);
      let content: string;
      try {
        content = fs.readFileSync(abs, 'utf8');
      } catch {
        continue;
      }
      filesScanned += 1;
      const lines = content.split(/\r?\n/);
      linesScanned += lines.length;
      const sensitive = isSensitiveProjectFile(rel);
      const isRulesFile = rel === 'firestore.rules' || rel === 'storage.rules';
      const isCodeFile = /\.(ts|tsx|js|jsx|mjs|cjs)$/i.test(rel);
      const isDoctorEngineSelf = rel === 'serverDoctorEngine.ts';

      if (isRulesFile) {
        let openRuleCount = 0;
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i];
          if (/allow\s+(read,\s*write|write|read)\s*:\s*if\s+true\b/i.test(line)) {
            openRuleCount += 1;
            if (openRuleCount <= 5) {
              pushFinding({
                filePath: rel,
                line: i + 1,
                category: 'firebase_rules',
                severity: 'critical',
                riskLevel: 'high',
                requiresApproval: true,
                autoFixable: false,
                title: `Open Firebase Security Rule in ${rel}`,
                detail: 'Rule uses "if true" which allows unrestricted public access.',
                suggestedFix: 'Restrict access using request.auth and ownership/role checks after Admin review.',
                codeExcerpt: line.trim(),
              });
            }
          }
        }
        configChecks.push({
          file: rel,
          exists: true,
          valid: openRuleCount === 0,
          note: openRuleCount === 0 ? 'No "if true" open rules detected.' : `${openRuleCount} open "if true" rule(s) detected.`,
        });
        continue;
      }

      if (!isCodeFile || isDoctorEngineSelf) continue;

      let onSnapshotCount = 0;
      let hasUnsubscribeHint = false;

      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

        if (/\bwindow\.(alert|confirm|prompt)\s*\(/.test(line)) {
          pushFinding({
            filePath: rel,
            line: i + 1,
            category: 'ui_compatibility',
            severity: 'warning',
            riskLevel: 'low',
            requiresApproval: sensitive,
            autoFixable: !sensitive,
            title: 'Blocking browser dialog (alert/confirm/prompt)',
            detail: 'Blocking native dialogs break embedded iframes, WebViews, and Android APK UX.',
            suggestedFix: 'Replace with an in-app modal or toast notification.',
            codeExcerpt: trimmed,
          });
        }

        if (/dangerouslySetInnerHTML|\.innerHTML\s*=/.test(line)) {
          pushFinding({
            filePath: rel,
            line: i + 1,
            category: 'security',
            severity: 'warning',
            riskLevel: 'medium',
            requiresApproval: true,
            autoFixable: false,
            title: 'Unsafe raw HTML injection sink',
            detail: 'Direct HTML insertion risks script injection if untrusted content reaches this sink.',
            suggestedFix: 'Use safe JSX rendering or sanitize strictly with an allowlist before display.',
            codeExcerpt: trimmed,
          });
        }

        if (/\.postMessage\([^)]*,\s*['"]\*['"]\s*\)/.test(line)) {
          pushFinding({
            filePath: rel,
            line: i + 1,
            category: 'security',
            severity: 'warning',
            riskLevel: 'medium',
            requiresApproval: true,
            autoFixable: false,
            title: 'Wildcard postMessage targetOrigin ("*")',
            detail: 'Broadcasting messages with "*" allows untrusted frames/windows to receive them.',
            suggestedFix: 'Specify the exact verified origin instead of "*".',
            codeExcerpt: trimmed,
          });
        }

        if (rel.startsWith('src/') && line.includes('/api/music/search')) {
          pushFinding({
            filePath: rel,
            line: i + 1,
            category: 'api',
            severity: 'warning',
            riskLevel: 'low',
            requiresApproval: sensitive,
            autoFixable: !sensitive,
            title: 'Legacy /api/music/search endpoint reference',
            detail: 'Spotify catalog searches should route to /api/spotify/search.',
            suggestedFix: 'Update the request path to /api/spotify/search.',
            codeExcerpt: trimmed,
          });
        }

        if (
          rel.startsWith('src/') &&
          /['"`]gemini-(1\.0|1\.5|2\.0)-flash/.test(line)
        ) {
          pushFinding({
            filePath: rel,
            line: i + 1,
            category: 'ai_config',
            severity: 'warning',
            riskLevel: 'low',
            requiresApproval: sensitive,
            autoFixable: !sensitive,
            title: 'Deprecated Gemini model literal',
            detail: 'References an older Gemini model alias that may fail or respond slowly.',
            suggestedFix: `Use ${DEFAULT_GEMINI_MODEL} as the default Gemini model.`,
            codeExcerpt: trimmed,
          });
        }

        // Secret literal scan (NEVER echo matched value)
        if (
          /\bAIza[0-9A-Za-z\-_]{30,}\b/.test(line) &&
          !rel.includes('firebase') &&
          !rel.includes('appDoctorService') &&
          !rel.includes('serverDoctor')
        ) {
          pushFinding({
            filePath: rel,
            line: i + 1,
            category: 'security',
            severity: 'critical',
            riskLevel: 'high',
            requiresApproval: true,
            autoFixable: false,
            title: 'Potential hardcoded API key literal',
            detail: 'A key-like string literal was detected (value redacted for safety).',
            suggestedFix: 'Move private keys to server-side environment variables immediately.',
          });
        }

        if (/\bsk-[A-Za-z0-9\-_]{24,}\b/.test(line) && !rel.includes('serverDoctor')) {
          pushFinding({
            filePath: rel,
            line: i + 1,
            category: 'security',
            severity: 'critical',
            riskLevel: 'high',
            requiresApproval: true,
            autoFixable: false,
            title: 'Potential hardcoded secret token',
            detail: 'A secret token pattern was detected in source code (value redacted).',
            suggestedFix: 'Rotate the secret and move it to server-side environment variables.',
          });
        }

        if (/\bonSnapshot\s*\(/.test(line)) onSnapshotCount += 1;
        if (/\bunsub|\breturn\s*\(\)\s*=>|unsubscribe/i.test(line)) hasUnsubscribeHint = true;
      }

      if (rel.startsWith('src/') && onSnapshotCount > 0 && !hasUnsubscribeHint) {
        pushFinding({
          filePath: rel,
          line: 1,
          category: 'performance',
          severity: 'info',
          riskLevel: 'low',
          requiresApproval: false,
          autoFixable: false,
          title: 'Firestore listener cleanup check',
          detail: `File attaches ${onSnapshotCount} onSnapshot listener(s) without an obvious unsubscribe/cleanup call.`,
          suggestedFix: 'Verify the listener unsubscribe function is returned inside useEffect cleanup.',
        });
      }
    }
  }

  // Real TypeScript compilation check
  let typecheckRan = false;
  let typecheckPassed: boolean | null = null;
  let typecheckErrorCount = 0;

  if (opts?.runTypecheck !== false && !serverless) {
    const tc = await runTypecheckCommand(root);
    typecheckRan = tc.ran;
    typecheckPassed = tc.passed;
    typecheckErrorCount = tc.errorCount;
    if (tc.ran && tc.passed === false) {
      for (const detailLine of tc.details.slice(0, 15)) {
        const match = detailLine.match(/^([^(:\s]+)\((\d+),(\d+)\):\s*error\s+(TS\d+):\s*(.+)$/i);
        const filePath = match ? match[1].replace(/\\/g, '/') : 'tsconfig.json';
        const lineNum = match ? Number(match[2]) : 1;
        const code = match ? match[4] : 'TSC';
        const msg = match ? match[5] : detailLine;
        const sensitive = isSensitiveProjectFile(filePath);
        pushFinding({
          filePath,
          line: lineNum,
          category: 'typecheck',
          severity: 'critical',
          riskLevel: sensitive ? 'high' : 'low',
          requiresApproval: sensitive,
          autoFixable: !sensitive && Boolean(match),
          title: `TypeScript ${code} in ${filePath}:${lineNum}`,
          detail: msg,
          suggestedFix: 'Fix the TypeScript type/import error and re-verify with tsc --noEmit.',
        });
      }
    }
  }

  const envChecks = parseEnvExampleChecks(root);
  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const durationMs = Date.now() - t0;

  // Sort critical -> warning -> info
  const sevRank: Record<DoctorFindingSeverity, number> = { critical: 0, warning: 1, info: 2 };
  findings.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);

  const summary = serverless
    ? `Serverless runtime is read-only: static source scan and tsc are unavailable here (${envChecks.filter((e) => e.present).length}/${envChecks.length} env keys detected).`
    : `Scanned ${filesScanned} files (${linesScanned.toLocaleString()} lines) in ${durationMs}ms • ${criticalCount} critical, ${warningCount} warning(s)${
        typecheckRan ? ` • tsc ${typecheckPassed ? 'PASSED' : `FAILED (${typecheckErrorCount})`}` : ''
      }.`;

  return {
    ok: true,
    scannedAtMs: Date.now(),
    isServerless: serverless,
    filesScanned,
    linesScanned,
    durationMs,
    typecheckRan,
    typecheckPassed,
    typecheckErrorCount,
    findings,
    envChecks,
    configChecks,
    summary,
  };
}

async function probeLocalEndpoint(baseUrl: string, apiPath: string): Promise<DoctorEndpointCheck> {
  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetch(`${baseUrl}${apiPath}`, {
      method: 'GET',
      signal: controller.signal,
    });
    const latencyMs = Date.now() - t0;
    const ct = res.headers.get('content-type') || '';
    const isJson = ct.toLowerCase().includes('application/json');
    const ok = res.ok && isJson;
    return {
      path: apiPath,
      status: res.status,
      ok,
      latencyMs,
      note: ok ? `JSON ${res.status}` : isJson ? `HTTP ${res.status}` : `Non-JSON (${ct || 'unknown'})`,
    };
  } catch (err) {
    return {
      path: apiPath,
      status: null,
      ok: false,
      latencyMs: Date.now() - t0,
      note: redactEngineText(err, 90),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function probeFirestoreRest(root: string): Promise<DoctorVerificationResult['firestore']> {
  const t0 = Date.now();
  const cfg = readFirebaseAppletConfig(root);
  if (!cfg.projectId) {
    return {
      reachable: false,
      status: null,
      latencyMs: 0,
      note: 'Firebase projectId not configured.',
    };
  }
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/app_doctor_reports?pageSize=1`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const token = await getOptionalServiceAccountAccessToken().catch(() => '');
    const res = await fetch(url, {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      signal: controller.signal,
    });
    const latencyMs = Date.now() - t0;
    // 200 (authorized) or 401/403 (reachable & rules actively protecting collection) both confirm live connectivity
    const reachable = res.status === 200 || res.status === 401 || res.status === 403;
    return {
      reachable,
      status: res.status,
      latencyMs,
      note:
        res.status === 200
          ? `Connected to Firestore (${dbId}).`
          : res.status === 401 || res.status === 403
            ? `Firestore reachable & protected by security rules (HTTP ${res.status}).`
            : `Unexpected Firestore response (HTTP ${res.status}).`,
    };
  } catch (err) {
    return {
      reachable: false,
      status: null,
      latencyMs: Date.now() - t0,
      note: `Firestore check failed: ${redactEngineText(err, 90)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runDoctorVerificationSuite(opts?: {
  includeBuild?: boolean;
  port?: number;
}): Promise<DoctorVerificationResult> {
  const root = resolveProjectRoot();
  const serverless = isServerlessRuntime();
  const port = Number(opts?.port || process.env.PORT || 3000);
  const baseUrl = serverless
    ? (process.env.URL || process.env.DEPLOY_PRIME_URL || process.env.APP_URL || '').replace(/\/+$/, '')
    : `http://127.0.0.1:${port}`;

  const [typecheck, build, endpoints, firestore] = await Promise.all([
    runTypecheckCommand(root),
    opts?.includeBuild
      ? runViteBuildCommand(root)
      : Promise.resolve<DoctorCommandResult>({
          ran: false,
          passed: null,
          durationMs: 0,
          errorCount: 0,
          summary: 'Vite production build not requested for this check.',
          details: [],
        }),
    baseUrl
      ? Promise.all([
          probeLocalEndpoint(baseUrl, '/api/health'),
          probeLocalEndpoint(baseUrl, '/api/ai360/public-config'),
          probeLocalEndpoint(baseUrl, '/api/spotify/status'),
          probeLocalEndpoint(baseUrl, '/api/push/vapid-public-key'),
        ])
      : Promise.resolve<DoctorEndpointCheck[]>([]),
    probeFirestoreRest(root),
  ]);

  const endpointsPassed = endpoints.length === 0 || endpoints.every((e) => e.ok);
  const tscOk = !typecheck.ran || typecheck.passed === true;
  const buildOk = !build.ran || build.passed === true;
  const passed = tscOk && buildOk && endpointsPassed && firestore.reachable;

  const parts: string[] = [];
  if (typecheck.ran) parts.push(`tsc ${typecheck.passed ? 'PASS' : 'FAIL'}`);
  if (build.ran) parts.push(`build ${build.passed ? 'PASS' : 'FAIL'}`);
  if (endpoints.length > 0) {
    parts.push(`endpoints ${endpoints.filter((e) => e.ok).length}/${endpoints.length}`);
  }
  parts.push(`firestore ${firestore.reachable ? 'OK' : 'FAIL'}`);

  return {
    passed,
    checkedAtMs: Date.now(),
    runtime: serverless ? 'serverless' : 'node',
    typecheck,
    build,
    endpoints,
    firestore,
    summary: `${passed ? 'VERIFIED PASS' : 'VERIFICATION FAILED'}: ${parts.join(' • ')}`,
  };
}

const PATCH_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['rootCause', 'repairPlan', 'find', 'replace', 'riskLevel', 'explanation', 'verificationHint'],
  properties: {
    rootCause: { type: 'string' },
    repairPlan: { type: 'array', items: { type: 'string' } },
    find: { type: 'string' },
    replace: { type: 'string' },
    riskLevel: { type: 'string', enum: ['low', 'medium', 'high'] },
    explanation: { type: 'string' },
    verificationHint: { type: 'string' },
  },
};

function getEngineGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseJsonObject<T>(raw: string): T | null {
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function proposeSourceRepair(params: {
  finding: DoctorCodeFinding;
  triggeredByUid?: string;
}): Promise<DoctorRepairProposal> {
  const caps = getDoctorEngineCapabilities();
  if (!caps.canReadSource || !caps.canModifySource) {
    throw new Error(
      'Source repair proposals require a writable Node.js workspace runtime (unavailable on read-only serverless hosts).'
    );
  }

  const safe = resolveSafeProjectFile(params.finding.filePath);
  const fullContent = fs.readFileSync(safe.absPath, 'utf8');
  const lines = fullContent.split(/\r?\n/);
  const targetLineIdx = Math.max(0, Math.min(lines.length - 1, (params.finding.line || 1) - 1));
  const winStart = Math.max(0, targetLineIdx - 45);
  const winEnd = Math.min(lines.length, targetLineIdx + 45);
  const numberedExcerpt = lines
    .slice(winStart, winEnd)
    .map((l, idx) => `${winStart + idx + 1}: ${l}`)
    .join('\n');

  const safeExcerpt = redactEngineText(numberedExcerpt, 12_000)
    ? numberedExcerpt
        .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
        .replace(/AIza[0-9A-Za-z\-_]{16,}/g, '[REDACTED_API_KEY]')
        .replace(/\bsk-[A-Za-z0-9\-_]{12,}/g, '[REDACTED_SECRET_KEY]')
    : numberedExcerpt;

  const envKey = (process.env.GEMINI_API_KEY || '').trim();
  const runtimeGeminiTarget = !envKey
    ? buildAiAttemptChain({ ...loadRuntimeStore().settings, aiSupportEnabled: true }).find(
        (a) => a.provider === 'gemini' && a.apiKey
      )
    : undefined;
  const apiKey = envKey || String(runtimeGeminiTarget?.apiKey || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured; cannot generate an AI repair patch.');
  }

  const systemInstruction = `You are NEXUS AI DOCTOR, a careful Principal TypeScript & Security Engineer.
Generate the SMALLEST, SAFEST exact search/replace patch to resolve the reported issue in NEXUS CHAT PRO.
Rules:
1) "find" MUST be copied verbatim (exact whitespace, indentation, newlines, WITHOUT line number prefixes) from the provided file excerpt.
2) "find" MUST match a unique contiguous block inside the file.
3) Never weaken security rules, remove authentication, expose API keys, or rewrite unrelated code.
4) If fixing with window.alert/confirm/prompt, replace cleanly with non-blocking handling or console/state safe fallback matching surrounding code.
5) Respond strictly with valid JSON matching the schema.`;

  const promptText = `FILE: ${safe.relNormalized}
ISSUE TITLE: ${params.finding.title}
LINE: ${params.finding.line}
CATEGORY: ${params.finding.category}
DETAIL: ${params.finding.detail}
SUGGESTED FIX: ${params.finding.suggestedFix}

EXCERPT (line numbers are prefixes ONLY — do NOT include line numbers in "find" or "replace"):
${safeExcerpt}`;

  const ai = getEngineGeminiClient(apiKey);
  const models = [DEFAULT_GEMINI_MODEL, 'gemini-helium'];
  let rawText = '';
  let modelUsed = '';
  let lastErr = '';

  for (const m of models) {
    const safeModel = sanitizeGeminiModel(m);
    try {
      const interaction = await ai.interactions.create({
        model: safeModel,
        system_instruction: systemInstruction,
        input: promptText,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: PATCH_JSON_SCHEMA,
        },
      });
      if ((interaction.output_text || '').trim()) {
        rawText = interaction.output_text!.trim();
        modelUsed = safeModel;
        break;
      }
    } catch (err) {
      lastErr = extractHumanReadableErrorMessage(err instanceof Error ? err.message : String(err));
    }

    try {
      const response = await ai.models.generateContent({
        model: safeModel,
        contents: promptText,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          temperature: 0.1,
          maxOutputTokens: 2048,
        },
      });
      if ((response.text || '').trim()) {
        rawText = response.text!.trim();
        modelUsed = safeModel;
        break;
      }
    } catch (err) {
      lastErr = extractHumanReadableErrorMessage(err instanceof Error ? err.message : String(err));
    }
  }

  if (!rawText) {
    throw new Error(`AI patch proposal failed: ${redactEngineText(lastErr || 'No model response', 180)}`);
  }

  const parsed = parseJsonObject<{
    rootCause?: string;
    repairPlan?: string[];
    find?: string;
    replace?: string;
    riskLevel?: string;
    explanation?: string;
    verificationHint?: string;
  }>(rawText);

  if (!parsed || typeof parsed.find !== 'string' || typeof parsed.replace !== 'string') {
    throw new Error('AI returned an invalid patch payload (missing exact find/replace strings).');
  }

  const findStr = parsed.find;
  const replaceStr = parsed.replace;
  if (!findStr.trim() || findStr === replaceStr) {
    throw new Error('AI proposed an empty or no-op patch.');
  }

  // Strictly reject hallucinated or ambiguous patches
  const firstIdx = fullContent.indexOf(findStr);
  if (firstIdx < 0) {
    throw new Error('AI patch rejected: exact "find" snippet was not found in the live file.');
  }
  if (fullContent.indexOf(findStr, firstIdx + 1) >= 0) {
    throw new Error('AI patch rejected: "find" snippet matches multiple locations in the file.');
  }

  // Server-side risk & approval enforcement (never trust LLM alone)
  const modelRisk: DoctorFindingRisk =
    parsed.riskLevel === 'high' ? 'high' : parsed.riskLevel === 'medium' ? 'medium' : 'low';
  const effectiveRisk: DoctorFindingRisk =
    params.finding.riskLevel === 'high' || modelRisk === 'high'
      ? 'high'
      : params.finding.riskLevel === 'medium' || modelRisk === 'medium'
        ? 'medium'
        : 'low';
  const sensitive = isSensitiveProjectFile(safe.relNormalized);
  const requiresApproval = sensitive || params.finding.requiresApproval || effectiveRisk !== 'low';

  const now = Date.now();
  const proposal: DoctorRepairProposal = {
    repairId: makeId('rep'),
    findingId: params.finding.findingId,
    createdAtMs: now,
    updatedAtMs: now,
    status: 'awaiting_approval',
    triggeredByUid: params.triggeredByUid,
    filePath: safe.relNormalized,
    line: params.finding.line,
    title: params.finding.title,
    rootCause: redactEngineText(parsed.rootCause || params.finding.detail, 500),
    repairPlan: Array.isArray(parsed.repairPlan)
      ? parsed.repairPlan.slice(0, 8).map((s) => redactEngineText(s, 220))
      : [redactEngineText(params.finding.suggestedFix, 220)],
    explanation: redactEngineText(parsed.explanation || 'Minimal targeted patch.', 400),
    verificationHint: redactEngineText(parsed.verificationHint || 'Run tsc --noEmit and live endpoint checks.', 220),
    find: findStr,
    replace: replaceStr,
    riskLevel: effectiveRisk,
    requiresApproval,
    modelUsed,
  };

  upsertRepairRecord(proposal);
  return proposal;
}

export async function applySourceRepair(params: {
  repairId: string;
  mode: DoctorRepairMode;
  confirmed: boolean;
  autoRollbackOnFailure: boolean;
  runBuildAfter?: boolean;
  triggeredByUid?: string;
  port?: number;
}): Promise<DoctorRepairProposal> {
  const caps = getDoctorEngineCapabilities();
  if (!caps.canModifySource) {
    throw new Error('Cannot apply source patch: runtime filesystem is read-only or serverless.');
  }
  if (params.mode === 'diagnostic_only') {
    throw new Error('Diagnostic Only mode blocks all code modifications.');
  }

  const history = loadRepairHistory();
  const record = history.find((r) => r.repairId === params.repairId);
  if (!record) {
    throw new Error('Repair proposal not found.');
  }
  if (record.status === 'verified_fixed') {
    return record;
  }

  const sensitive = isSensitiveProjectFile(record.filePath);
  const mustApprove =
    params.mode === 'manual_approval' || record.requiresApproval || sensitive || record.riskLevel !== 'low';
  if (mustApprove && !params.confirmed) {
    throw new Error(
      'Explicit Admin approval is required before modifying this file in the current repair mode.'
    );
  }

  const safe = resolveSafeProjectFile(record.filePath);
  const originalContent = fs.readFileSync(safe.absPath, 'utf8');
  const firstIdx = originalContent.indexOf(record.find);
  if (firstIdx < 0 || originalContent.indexOf(record.find, firstIdx + 1) >= 0) {
    record.status = 'failed';
    record.updatedAtMs = Date.now();
    record.resultNote = 'File changed since proposal was generated; exact unique match no longer exists.';
    upsertRepairRecord(record);
    throw new Error(record.resultNote);
  }

  const patchedContent =
    originalContent.slice(0, firstIdx) + record.replace + originalContent.slice(firstIdx + record.find.length);
  const originalSha = sha256(originalContent);
  const patchedSha = sha256(patchedContent);

  // Capture BEFORE verification
  const beforeVerification = await runDoctorVerificationSuite({
    includeBuild: false,
    port: params.port,
  });

  // Save exact backup before touching disk
  const backupId = makeId('fbak');
  const backups = loadFileBackups();
  backups.unshift({
    backupId,
    repairId: record.repairId,
    filePath: safe.relNormalized,
    title: record.title,
    createdAtMs: Date.now(),
    originalSha256: originalSha,
    patchedSha256: patchedSha,
    originalContent,
    triggeredByUid: params.triggeredByUid,
  });
  saveFileBackups(backups);

  // Write patched content atomically via temp file in same directory
  const tmpFile = path.join(path.dirname(safe.absPath), `.${path.basename(safe.absPath)}.doctor-tmp-${Date.now()}`);
  try {
    fs.writeFileSync(tmpFile, patchedContent, 'utf8');
    fs.renameSync(tmpFile, safe.absPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // Ignore cleanup error
    }
    throw new Error(`Failed to write patch safely: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Run REAL AFTER verification (tsc + endpoints + Firestore + optional vite build)
  const afterVerification = await runDoctorVerificationSuite({
    includeBuild: Boolean(params.runBuildAfter),
    port: params.port,
  });

  record.backupId = backupId;
  record.modeUsed = params.mode;
  record.triggeredByUid = params.triggeredByUid;
  record.beforeVerification = beforeVerification;
  record.afterVerification = afterVerification;
  record.updatedAtMs = Date.now();

  if (afterVerification.passed) {
    record.status = 'verified_fixed';
    record.resultNote = `Patch applied, backed up (${backupId}), and verified: ${afterVerification.summary}`;
  } else if (params.autoRollbackOnFailure) {
    // Immediate automatic rollback on verification failure
    fs.writeFileSync(safe.absPath, originalContent, 'utf8');
    const latestBackups = loadFileBackups();
    const bIdx = latestBackups.findIndex((b) => b.backupId === backupId);
    if (bIdx >= 0) {
      latestBackups[bIdx].rolledBackAtMs = Date.now();
      saveFileBackups(latestBackups);
    }
    record.status = 'rolled_back';
    record.resultNote = `Verification failed (${afterVerification.summary}); automatically rolled back to backup ${backupId}.`;
  } else {
    record.status = 'failed';
    record.resultNote = `Patch applied (backup ${backupId}) but verification failed: ${afterVerification.summary}`;
  }

  upsertRepairRecord(record);
  return record;
}

export async function rollbackFileBackup(params: {
  backupId: string;
  confirmed: boolean;
  port?: number;
}): Promise<{ backupId: string; filePath: string; verification: DoctorVerificationResult; summary: string }> {
  const caps = getDoctorEngineCapabilities();
  if (!caps.canModifySource) {
    throw new Error('Cannot roll back source files in a read-only or serverless runtime.');
  }
  if (!params.confirmed) {
    throw new Error('Explicit Admin confirmation is required to roll back a file backup.');
  }

  const backups = loadFileBackups();
  const backup = backups.find((b) => b.backupId === params.backupId);
  if (!backup) {
    throw new Error('File backup snapshot not found.');
  }
  if (sha256(backup.originalContent) !== backup.originalSha256) {
    throw new Error('Backup integrity check failed (SHA-256 mismatch). Rollback aborted.');
  }

  const safe = resolveSafeProjectFile(backup.filePath);
  fs.writeFileSync(safe.absPath, backup.originalContent, 'utf8');

  backup.rolledBackAtMs = Date.now();
  saveFileBackups(backups);

  const history = loadRepairHistory();
  const rIdx = history.findIndex((r) => r.repairId === backup.repairId);
  if (rIdx >= 0) {
    history[rIdx].status = 'rolled_back';
    history[rIdx].updatedAtMs = Date.now();
    history[rIdx].resultNote = `Manually rolled back to backup ${backup.backupId}.`;
    saveRepairHistory(history);
  }

  const verification = await runDoctorVerificationSuite({
    includeBuild: false,
    port: params.port,
  });

  return {
    backupId: backup.backupId,
    filePath: safe.relNormalized,
    verification,
    summary: `Restored ${safe.relNormalized} from backup ${backup.backupId}. ${verification.summary}`,
  };
}

export async function runAutonomousRepairCycle(params: {
  mode: DoctorRepairMode;
  includeBuild?: boolean;
  autoRollbackOnFailure: boolean;
  maxAutoFixes?: number;
  triggeredByUid?: string;
  port?: number;
}): Promise<DoctorAutonomousCycleResult> {
  const startedAt = Date.now();
  const caps = getDoctorEngineCapabilities();
  const stages: DoctorCycleStage[] = [];
  const repairsAttempted: DoctorRepairProposal[] = [];
  const modifiedFiles: string[] = [];
  const maxFixes = Math.max(1, Math.min(3, Number(params.maxAutoFixes) || 2));

  // 1. SCAN
  const scan = await runFullCodebaseScan({ runTypecheck: caps.hasTsc && !caps.isServerless });
  stages.push({
    stage: 'SCAN',
    status: caps.isServerless ? 'warning' : 'completed',
    detail: scan.summary,
  });

  // Baseline verification
  const beforeVerification = await runDoctorVerificationSuite({
    includeBuild: false,
    port: params.port,
  });

  // Stop early if read-only or diagnostic_only
  if (!caps.canModifySource || params.mode === 'diagnostic_only') {
    stages.push({
      stage: 'DIAGNOSE',
      status: 'completed',
      detail: `${scan.findings.length} finding(s) reported without modifying source code.`,
    });
    stages.push({
      stage: 'BACKUP',
      status: 'skipped',
      detail: params.mode === 'diagnostic_only' ? 'Skipped in Diagnostic Only mode.' : 'Read-only runtime.',
    });
    stages.push({
      stage: 'FIX',
      status: 'skipped',
      detail: 'No source files modified.',
    });
    stages.push({
      stage: 'BUILD',
      status: beforeVerification.typecheck.ran ? (beforeVerification.typecheck.passed ? 'completed' : 'failed') : 'skipped',
      detail: beforeVerification.typecheck.summary,
    });
    stages.push({
      stage: 'TEST',
      status: beforeVerification.endpoints.every((e) => e.ok) ? 'completed' : 'warning',
      detail: `Endpoints ${beforeVerification.endpoints.filter((e) => e.ok).length}/${beforeVerification.endpoints.length} healthy • Firestore ${beforeVerification.firestore.reachable ? 'reachable' : 'unreachable'}.`,
    });
    stages.push({
      stage: 'VERIFY',
      status: beforeVerification.passed ? 'completed' : 'warning',
      detail: beforeVerification.summary,
    });

    return {
      ok: true,
      mode: params.mode,
      ranAtMs: Date.now(),
      durationMs: Date.now() - startedAt,
      capabilities: caps,
      stages,
      scan,
      beforeVerification,
      afterVerification: null,
      repairsAttempted: [],
      modifiedFiles: [],
      verifiedFixedCount: 0,
      awaitingApprovalCount: 0,
      rolledBackCount: 0,
      summary: `${params.mode === 'diagnostic_only' ? 'Diagnostic scan complete' : 'Read-only host scan complete'}: ${scan.findings.length} finding(s), 0 files modified.`,
    };
  }

  // 2. DIAGNOSE — pick top fixable findings
  const candidates = scan.findings
    .filter((f) => f.autoFixable && !isSensitiveProjectFile(f.filePath))
    .slice(0, maxFixes);

  if (candidates.length === 0) {
    stages.push({
      stage: 'DIAGNOSE',
      status: 'completed',
      detail: scan.findings.length === 0 ? 'No issues requiring patches were found.' : 'Remaining findings require manual Admin review (sensitive or architectural).',
    });
    stages.push({ stage: 'BACKUP', status: 'skipped', detail: 'No eligible auto-fixable patches.' });
    stages.push({ stage: 'FIX', status: 'skipped', detail: '0 files modified.' });
    stages.push({
      stage: 'BUILD',
      status: beforeVerification.typecheck.passed ? 'completed' : 'failed',
      detail: beforeVerification.typecheck.summary,
    });
    stages.push({
      stage: 'TEST',
      status: beforeVerification.endpoints.every((e) => e.ok) ? 'completed' : 'warning',
      detail: `Endpoints ${beforeVerification.endpoints.filter((e) => e.ok).length}/${beforeVerification.endpoints.length} healthy.`,
    });
    stages.push({
      stage: 'VERIFY',
      status: beforeVerification.passed ? 'completed' : 'warning',
      detail: beforeVerification.summary,
    });
    return {
      ok: true,
      mode: params.mode,
      ranAtMs: Date.now(),
      durationMs: Date.now() - startedAt,
      capabilities: caps,
      stages,
      scan,
      beforeVerification,
      afterVerification: beforeVerification,
      repairsAttempted: [],
      modifiedFiles: [],
      verifiedFixedCount: 0,
      awaitingApprovalCount: 0,
      rolledBackCount: 0,
      summary: `Scan complete: ${scan.findings.length} finding(s) found; none eligible for unattended low-risk patching.`,
    };
  }

  for (const finding of candidates) {
    try {
      const proposal = await proposeSourceRepair({
        finding,
        triggeredByUid: params.triggeredByUid,
      });
      repairsAttempted.push(proposal);
    } catch {
      // Skip individual patch proposal failure cleanly
    }
  }

  stages.push({
    stage: 'DIAGNOSE',
    status: repairsAttempted.length > 0 ? 'completed' : 'warning',
    detail: `Generated ${repairsAttempted.length} verified exact-match AI patch proposal(s) out of ${candidates.length} candidate(s).`,
  });

  // 3–5. BACKUP + FIX (auto_repair low-risk only; manual_approval queues for Admin)
  let verifiedFixedCount = 0;
  let awaitingApprovalCount = 0;
  let rolledBackCount = 0;
  let lastAfter: DoctorVerificationResult | null = null;

  for (let i = 0; i < repairsAttempted.length; i += 1) {
    const proposal = repairsAttempted[i];
    if (
      params.mode === 'manual_approval' ||
      proposal.requiresApproval ||
      proposal.riskLevel !== 'low' ||
      isSensitiveProjectFile(proposal.filePath)
    ) {
      awaitingApprovalCount += 1;
      continue;
    }

    try {
      const applied = await applySourceRepair({
        repairId: proposal.repairId,
        mode: 'auto_repair',
        confirmed: false,
        autoRollbackOnFailure: params.autoRollbackOnFailure,
        runBuildAfter: Boolean(params.includeBuild && i === repairsAttempted.length - 1),
        triggeredByUid: params.triggeredByUid,
        port: params.port,
      });
      repairsAttempted[i] = applied;
      lastAfter = applied.afterVerification || lastAfter;
      if (applied.status === 'verified_fixed') {
        verifiedFixedCount += 1;
        if (!modifiedFiles.includes(applied.filePath)) modifiedFiles.push(applied.filePath);
      } else if (applied.status === 'rolled_back') {
        rolledBackCount += 1;
      }
    } catch {
      // Keep record status honest
    }
  }

  stages.push({
    stage: 'BACKUP',
    status: verifiedFixedCount + rolledBackCount > 0 ? 'completed' : 'skipped',
    detail:
      verifiedFixedCount + rolledBackCount > 0
        ? `Created ${verifiedFixedCount + rolledBackCount} SHA-256 file backup(s) before patching.`
        : 'No backups required (awaiting Admin approval).',
  });
  stages.push({
    stage: 'FIX',
    status:
      verifiedFixedCount > 0
        ? 'completed'
        : rolledBackCount > 0
          ? 'warning'
          : awaitingApprovalCount > 0
            ? 'skipped'
            : 'warning',
    detail:
      params.mode === 'manual_approval'
        ? `Queued ${awaitingApprovalCount} patch(es) for Admin approval (0 files modified).`
        : `Applied ${verifiedFixedCount} verified fix(es), ${rolledBackCount} rolled back, ${awaitingApprovalCount} awaiting approval.`,
  });

  const finalVerify = lastAfter || beforeVerification;
  stages.push({
    stage: 'BUILD',
    status: finalVerify.typecheck.ran ? (finalVerify.typecheck.passed ? 'completed' : 'failed') : 'skipped',
    detail: `${finalVerify.typecheck.summary}${finalVerify.build.ran ? ` | ${finalVerify.build.summary}` : ''}`,
  });
  stages.push({
    stage: 'TEST',
    status: finalVerify.endpoints.every((e) => e.ok) ? 'completed' : 'warning',
    detail: `Endpoints ${finalVerify.endpoints.filter((e) => e.ok).length}/${finalVerify.endpoints.length} healthy • Firestore ${finalVerify.firestore.reachable ? 'OK' : 'FAIL'}.`,
  });
  stages.push({
    stage: 'VERIFY',
    status: finalVerify.passed ? 'completed' : 'failed',
    detail: finalVerify.summary,
  });

  return {
    ok: true,
    mode: params.mode,
    ranAtMs: Date.now(),
    durationMs: Date.now() - startedAt,
    capabilities: caps,
    stages,
    scan,
    beforeVerification,
    afterVerification: finalVerify,
    repairsAttempted,
    modifiedFiles,
    verifiedFixedCount,
    awaitingApprovalCount,
    rolledBackCount,
    summary: `Cycle complete (${params.mode}): ${verifiedFixedCount} verified fixed, ${awaitingApprovalCount} awaiting approval, ${rolledBackCount} rolled back.`,
  };
}
