import React, { useMemo, useState } from 'react';
import {
  Download,
  FileText,
  Printer,
  X,
} from 'lucide-react';
import {
  NexusBankAccount,
  NexusBankCard,
  NexusBankTransaction,
} from '../../types';
import {
  formatBankCurrency,
  formatBankDateTime,
} from '../../services/nexusBankService';
import { useBackOverlay } from '../../contexts/NavigationContext';

interface NexusBankStatementModalProps {
  isOpen: boolean;
  account: NexusBankAccount;
  activeCard: NexusBankCard | null;
  transactions: NexusBankTransaction[];
  currencyCode: string;
  currencySymbol: string;
  onClose: () => void;
  onDownloaded?: (message: string) => void;
}

export const NexusBankStatementModal: React.FC<NexusBankStatementModalProps> = ({
  isOpen,
  account,
  activeCard,
  transactions,
  currencyCode,
  currencySymbol,
  onClose,
  onDownloaded,
}) => {
  const [range, setRange] = useState<'all' | '30d' | '7d'>('30d');

  useBackOverlay(isOpen, onClose, 'nexus-bank-statement');

  const scopedTransactions = useMemo(() => {
    if (range === 'all') return transactions;
    const cutoff = Date.now() - (range === '7d' ? 7 : 30) * 86_400_000;
    return transactions.filter((t) => t.createdAtMs >= cutoff);
  }, [transactions, range]);

  if (!isOpen) return null;

  const buildPlainTextStatement = (): string => {
    const lines: string[] = [
      '==============================================================',
      'NEXUS BANK — OFFICIAL DIGITAL LEDGER STATEMENT',
      '==============================================================',
      `Generated At   : ${formatBankDateTime(Date.now())}`,
      `Account Holder : ${account.displayName}`,
      `Account UID    : ${account.uid}`,
      `Account Status : ${account.status.toUpperCase()}`,
      `Membership Lvl : Level ${account.level}`,
      activeCard
        ? `Primary Card   : ${activeCard.title} (${activeCard.cardIdCode}) [${activeCard.status.toUpperCase()}]`
        : 'Primary Card   : None issued',
      '--------------------------------------------------------------',
      `Current ${currencyCode} Balance : ${formatBankCurrency(account.balance, currencySymbol)}`,
      `Available XP Wallet  : ${account.xpAvailable.toLocaleString()} XP`,
      `Total Credited       : +${formatBankCurrency(account.totalCredited, currencySymbol)}`,
      `Total Debited        : -${formatBankCurrency(account.totalDebited, currencySymbol)}`,
      `Total XP Converted   : ${account.xpConvertedTotal.toLocaleString()} XP`,
      '--------------------------------------------------------------',
      `LEDGER ENTRIES (${range === 'all' ? 'ALL TIME' : range.toUpperCase()} — ${scopedTransactions.length} RECORDS)`,
      '--------------------------------------------------------------',
    ];

    if (scopedTransactions.length === 0) {
      lines.push('No transactions recorded in this statement period.');
    } else {
      scopedTransactions.forEach((tx, idx) => {
        const amtStr =
          tx.amount !== 0
            ? `${tx.amount > 0 ? '+' : ''}${formatBankCurrency(tx.amount, tx.currency)}`
            : `${tx.xpDelta > 0 ? '+' : ''}${tx.xpDelta} XP`;
        lines.push(
          `${idx + 1}. [${formatBankDateTime(tx.createdAtMs)}] ${tx.type.toUpperCase()} | ${amtStr} | ${tx.status.toUpperCase()} | Ref: ${tx.txId}`
        );
        lines.push(`   ${tx.description} (${tx.counterparty})`);
      });
    }

    lines.push('==============================================================');
    lines.push('NEXUS BANK is an in-app virtual ledger inside NEXUS CHAT PRO.');
    return lines.join('\n');
  };

  const handleDownloadStatement = (format: 'txt' | 'csv') => {
    let content = '';
    let mime = 'text/plain;charset=utf-8';
    const dateSlug = new Date().toISOString().slice(0, 10);
    const filename = `nexus-bank-statement-${dateSlug}.${format}`;

    if (format === 'txt') {
      content = buildPlainTextStatement();
    } else {
      mime = 'text/csv;charset=utf-8';
      const header = ['Date', 'Transaction ID', 'Type', 'Counterparty', 'Description', 'Status', 'Amount', 'Currency', 'XP Delta', 'Balance After'].join(',');
      const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
      const rows = scopedTransactions.map((tx) =>
        [
          esc(formatBankDateTime(tx.createdAtMs)),
          esc(tx.txId),
          esc(tx.type),
          esc(tx.counterparty),
          esc(tx.description),
          esc(tx.status),
          tx.amount,
          esc(tx.currency),
          tx.xpDelta,
          tx.updatedBalance,
        ].join(',')
      );
      content = [header, ...rows].join('\n');
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onDownloaded?.(`Statement downloaded (${filename}).`);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1230] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl bg-[#0B1118] border border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Digital Account Statement</h2>
              <p className="text-[11px] text-slate-400">
                Verified real-time ledger export for {account.displayName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close statement"
            className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 flex items-center justify-center text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 custom-scrollbar">
          {/* Period Filter & Export Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: '7d', label: 'Last 7 Days' },
                  { id: '30d', label: 'Last 30 Days' },
                  { id: 'all', label: 'All Time' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRange(opt.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    range === opt.id
                      ? 'bg-[#25D366] text-slate-950 border-[#25D366] font-bold'
                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadStatement('txt')}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#25D366] text-slate-950 text-xs font-bold hover:bg-emerald-400 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Statement (.TXT)
              </button>
              <button
                type="button"
                onClick={() => handleDownloadStatement('csv')}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 text-xs font-semibold hover:border-emerald-500/50 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="hidden sm:inline-flex min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 text-xs font-semibold hover:text-white items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
            </div>
          </div>

          {/* Account Summary Sheet */}
          <div className="p-4 rounded-2xl bg-[#0F1722] border border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <span className="text-[10px] uppercase text-slate-400 block">Card ID</span>
              <span className="font-mono font-bold text-white">{activeCard?.cardIdCode || 'N/A'}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase text-slate-400 block">Available XP</span>
              <span className="font-mono font-bold text-emerald-400 tabular-nums">
                {account.xpAvailable.toLocaleString()} XP
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase text-slate-400 block">{currencyCode} Balance</span>
              <span className="font-mono font-bold text-white tabular-nums">
                {formatBankCurrency(account.balance, currencySymbol)}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase text-slate-400 block">Entries</span>
              <span className="font-mono font-bold text-slate-200 tabular-nums">
                {scopedTransactions.length}
              </span>
            </div>
          </div>

          {/* Statement Ledger List */}
          {scopedTransactions.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No transactions found in the selected period.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/70 rounded-2xl border border-slate-800 bg-[#080D13] overflow-hidden">
              {scopedTransactions.map((tx) => (
                <div
                  key={tx.txId}
                  className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{tx.description}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {formatBankDateTime(tx.createdAtMs)} &bull; {tx.txId}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className={tx.amount >= 0 && tx.xpDelta >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-300 font-bold'}>
                      {tx.amount !== 0
                        ? `${tx.amount > 0 ? '+' : ''}${formatBankCurrency(tx.amount, tx.currency)}`
                        : `${tx.xpDelta > 0 ? '+' : ''}${tx.xpDelta} XP`}
                    </div>
                    <div className="text-[10px] text-slate-500 uppercase">{tx.status}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
