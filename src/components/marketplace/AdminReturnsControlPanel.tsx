import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Gavel,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Video,
} from 'lucide-react';
import type { MarketplaceSeller } from '../../types/marketplace';
import {
  createAdminSellerPenalty,
  decideAdminReturn,
  fetchAdminReturnsOverview,
  issueAdminExceptionalRefund,
  processAdminRefund,
  updateAdminReturnPolicy,
  waiveAdminSellerPenalty,
  type AdminReturnsOverviewResponse,
} from '../../services/marketplaceService';
import { ReturnStatusBadge } from './BuyerReturnComponents';

interface AdminReturnsControlPanelProps {
  sellers: MarketplaceSeller[];
  onFlash: (msg: string) => void;
  onError: (msg: string) => void;
  onParentRefresh?: () => void;
}

export const AdminReturnsControlPanel: React.FC<AdminReturnsControlPanelProps> = ({
  sellers,
  onFlash,
  onError,
  onParentRefresh,
}) => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AdminReturnsOverviewResponse | null>(null);
  const [subTab, setSubTab] = useState<'returns' | 'refunds' | 'policy' | 'penalties' | 'fraud'>('returns');

  // Policy form
  const [policy, setPolicy] = useState<AdminReturnsOverviewResponse['policy'] | null>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Per-return admin note & exceptional refund
  const [adminNote, setAdminNote] = useState<Record<string, string>>({});
  const [excAmount, setExcAmount] = useState<Record<string, string>>({});
  const [refundRef, setRefundRef] = useState<Record<string, string>>({});
  const [refundNote, setRefundNote] = useState<Record<string, string>>({});

  // Penalty form
  const [penSellerId, setPenSellerId] = useState('');
  const [penReturnId, setPenReturnId] = useState('');
  const [penAmount, setPenAmount] = useState('');
  const [penClause, setPenClause] = useState('Seller Quality & Return SLA');
  const [penReason, setPenReason] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchAdminReturnsOverview();
      setData(res);
      setPolicy(res.policy);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load returns governance overview.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading && !data) {
    return (
      <div className="rounded-2xl border border-[#2A3942] bg-[#111B21] p-8 text-center text-xs text-[#8696A0]">
        Loading Return &amp; Refund Governance Console...
      </div>
    );
  }

  return (
    <div className="space-y-4 text-xs">
      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Total Returns', value: data?.kpis.totalReturns || 0 },
          { label: 'Open Disputes', value: data?.kpis.openDisputes || 0, warn: (data?.kpis.openDisputes || 0) > 0 },
          { label: 'Exceptions', value: data?.kpis.exceptions || 0, warn: (data?.kpis.exceptions || 0) > 0 },
          { label: 'Pending Refunds', value: data?.kpis.pendingRefunds || 0 },
          { label: 'Failed Refunds', value: data?.kpis.failedRefunds || 0, warn: (data?.kpis.failedRefunds || 0) > 0 },
          { label: 'Completed BDT', value: `৳${(data?.kpis.completedRefundsBdt || 0).toLocaleString()}` },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-[#2A3942] bg-[#111B21] p-3">
            <p className="text-[10px] font-semibold uppercase text-[#8696A0]">{kpi.label}</p>
            <p className={`mt-1 text-base font-black tabular-nums ${kpi.warn ? 'text-rose-400' : 'text-white'}`}>
              {kpi.value}
            </p>
          </div>
        ))}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'returns', label: `Returns (${data?.returns.length || 0})` },
              { id: 'refunds', label: `Refund Ledger (${data?.refunds.length || 0})` },
              { id: 'policy', label: 'Return Policies' },
              { id: 'penalties', label: `Seller Penalties (${data?.penalties.length || 0})` },
              { id: 'fraud', label: `Fraud Signals (${data?.fraudSignals.length || 0})` },
            ] as const
          ).map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setSubTab(st.id)}
              className={`rounded-xl px-3 py-1.5 text-[11px] font-bold ${
                subTab === st.id ? 'bg-[#25D366] text-[#0B141A]' : 'border border-[#2A3942] bg-[#111B21] text-slate-300'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1 rounded-xl border border-[#2A3942] bg-[#111B21] px-3 py-1.5 text-[11px] font-bold text-slate-200"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* Returns Queue */}
      {subTab === 'returns' && (
        <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
            <RotateCcw className="h-4 w-4 text-amber-400" /> Return &amp; Dispute Review Queue
          </h3>
          {(data?.returns || []).length === 0 ? (
            <p className="text-[#8696A0]">No return requests recorded yet.</p>
          ) : (
            data?.returns.map((ret) => (
              <div key={ret.returnId} className="space-y-2.5 rounded-xl border border-[#202C33] bg-[#0B141A] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-white">{ret.returnId} · {ret.orderId}</span>
                    <p className="text-[11px] text-[#8696A0]">
                      {ret.buyerName} → {ret.sellerStoreName} · <strong>{ret.reason}</strong> · ৳{ret.requestedAmountBdt}
                    </p>
                  </div>
                  <ReturnStatusBadge status={ret.status} />
                </div>
                {ret.description && <p className="text-slate-300">{ret.description}</p>}
                {ret.inspectionReport && (
                  <p className="rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-[#25D366]">
                    Seller Inspection: {ret.inspectionReport.parcelCondition} / {ret.inspectionReport.productCondition.replace(/_/g, ' ')} → {ret.inspectionReport.decision.replace(/_/g, ' ')} ({ret.inspectionReport.notes})
                  </p>
                )}
                {(ret.evidenceImages.length > 0 || ret.evidenceVideoUrl) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {ret.evidenceImages.map((img, i) => (
                      <a key={i} href={img} target="_blank" rel="noopener noreferrer">
                        <img src={img} alt="Evidence" className="h-11 w-11 rounded-lg border border-[#2A3942] object-cover" />
                      </a>
                    ))}
                    {ret.evidenceVideoUrl && (
                      <a
                        href={ret.evidenceVideoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 px-2 py-1 text-[10px] font-bold text-amber-300"
                      >
                        <Video className="h-3 w-3" /> Video Evidence
                      </a>
                    )}
                  </div>
                )}

                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    value={adminNote[ret.returnId] || ''}
                    onChange={(e) => setAdminNote((prev) => ({ ...prev, [ret.returnId]: e.target.value }))}
                    placeholder="Admin reason / note (required for Reject & OTP override)"
                    className="rounded-lg border border-[#2A3942] bg-[#111B21] px-2.5 py-1.5 text-[11px] text-white sm:col-span-2"
                  />
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      value={excAmount[ret.returnId] || ''}
                      onChange={(e) => setExcAmount((prev) => ({ ...prev, [ret.returnId]: e.target.value }))}
                      placeholder="Exc. Refund ৳"
                      className="w-24 rounded-lg border border-[#2A3942] bg-[#111B21] px-2 py-1.5 text-[11px] text-white"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await issueAdminExceptionalRefund(ret.returnId, {
                            amountBdt: Number(excAmount[ret.returnId] || 0),
                            reason: adminNote[ret.returnId]?.trim() || 'Admin exceptional refund',
                          });
                          onFlash(`Exceptional refund created for ${ret.returnId}.`);
                          void load();
                          onParentRefresh?.();
                        } catch (err) {
                          onError(err instanceof Error ? err.message : 'Unable to issue exceptional refund.');
                        }
                      }}
                      className="rounded-lg border border-amber-500/40 px-2.5 py-1.5 text-[10px] font-bold text-amber-300"
                    >
                      Award
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['approve', 'Approve'],
                      ['mark_in_transit', 'In Transit'],
                      ['mark_returned', 'Returned'],
                      ['mark_lost', 'Lost Parcel'],
                      ['mark_damaged', 'Damaged'],
                      ['open_dispute', 'Open Dispute'],
                      ['otp_override', 'OTP Override'],
                      ['close', 'Close'],
                      ['reject', 'Reject'],
                    ] as const
                  ).map(([dec, label]) => (
                    <button
                      key={dec}
                      type="button"
                      onClick={async () => {
                        try {
                          await decideAdminReturn(ret.returnId, dec, adminNote[ret.returnId]?.trim() || undefined);
                          onFlash(`Return updated: ${label}.`);
                          void load();
                          onParentRefresh?.();
                        } catch (err) {
                          onError(err instanceof Error ? err.message : 'Decision failed.');
                        }
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold ${
                        ['reject', 'mark_lost', 'mark_damaged', 'otp_override'].includes(dec)
                          ? 'border-rose-500/40 text-rose-300'
                          : 'border-[#25D366]/40 text-[#25D366]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Refund Ledger */}
      {subTab === 'refunds' && (
        <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
            <ShieldCheck className="h-4 w-4 text-[#25D366]" /> COD-Guarded Refund Ledger
          </h3>
          <p className="text-[11px] text-[#8696A0]">
            Cash refunds are strictly blocked server-side when COD has not been collected. Automated payout webhook requires PAYOUT_GATEWAY_WEBHOOK_URL; otherwise provide a verified manual payout reference.
          </p>
          {(data?.refunds || []).length === 0 ? (
            <p className="text-[#8696A0]">No refund records yet.</p>
          ) : (
            data?.refunds.map((ref) => {
              const isTerminal = ['completed', 'refunded', 'rejected'].includes(ref.status);
              return (
                <div key={ref.refundId} className="space-y-2 rounded-xl border border-[#202C33] bg-[#0B141A] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold text-white">
                      {ref.refundId} · ৳{ref.amountBdt}
                    </span>
                    <ReturnStatusBadge status={ref.status} />
                  </div>
                  <p className="text-[11px] text-[#8696A0]">
                    {ref.buyerName} · {ref.paymentMethod} · Order {ref.orderId} ({ref.source})
                    {ref.refundDestinationMethod ? ` → ${ref.refundDestinationMethod}` : ''}
                    {ref.refundDestinationAccount ? ` (${ref.refundDestinationAccount})` : ''}
                  </p>
                  {ref.refundReference && (
                    <p className="font-mono text-[10px] text-[#25D366]">Verified Ref: {ref.refundReference}</p>
                  )}
                  {!isTerminal && (
                    <div className="space-y-2 pt-1">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          value={refundRef[ref.refundId] || ''}
                          onChange={(e) => setRefundRef((prev) => ({ ...prev, [ref.refundId]: e.target.value }))}
                          placeholder="Verified Payout TrxID / Manual Reference"
                          className="rounded-lg border border-[#2A3942] bg-[#111B21] px-2.5 py-1.5 font-mono text-[11px] text-white"
                        />
                        <input
                          value={refundNote[ref.refundId] || ''}
                          onChange={(e) => setRefundNote((prev) => ({ ...prev, [ref.refundId]: e.target.value }))}
                          placeholder="Admin payout / failure note"
                          className="rounded-lg border border-[#2A3942] bg-[#111B21] px-2.5 py-1.5 text-[11px] text-white"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await processAdminRefund(ref.refundId, {
                                action: 'approve',
                                note: refundNote[ref.refundId]?.trim() || undefined,
                              });
                              onFlash('Refund approved.');
                              void load();
                            } catch (err) {
                              onError(err instanceof Error ? err.message : 'Approve failed.');
                            }
                          }}
                          className="rounded-lg border border-amber-500/40 px-2.5 py-1 text-[10px] font-bold text-amber-300"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await processAdminRefund(ref.refundId, {
                                action: 'processing',
                                note: refundNote[ref.refundId]?.trim() || undefined,
                              });
                              onFlash('Refund marked processing.');
                              void load();
                            } catch (err) {
                              onError(err instanceof Error ? err.message : 'Update failed.');
                            }
                          }}
                          className="rounded-lg border border-sky-500/40 px-2.5 py-1 text-[10px] font-bold text-sky-300"
                        >
                          Mark Processing
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await processAdminRefund(ref.refundId, {
                                action: 'complete',
                                refundReference: refundRef[ref.refundId]?.trim() || undefined,
                                note: refundNote[ref.refundId]?.trim() || undefined,
                              });
                              onFlash(`Refund completed (${res.payoutMode || 'verified'}).`);
                              void load();
                              onParentRefresh?.();
                            } catch (err) {
                              onError(err instanceof Error ? err.message : 'Complete refund failed.');
                            }
                          }}
                          className="rounded-lg bg-[#25D366] px-3 py-1 text-[10px] font-extrabold text-[#0B141A]"
                        >
                          Complete Payout
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await processAdminRefund(ref.refundId, {
                                action: 'fail',
                                note: refundNote[ref.refundId]?.trim() || 'Provider failure',
                              });
                              onFlash('Refund marked failed.');
                              void load();
                            } catch (err) {
                              onError(err instanceof Error ? err.message : 'Action failed.');
                            }
                          }}
                          className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[10px] font-bold text-rose-300"
                        >
                          Mark Failed
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await processAdminRefund(ref.refundId, {
                                action: 'reject',
                                note: refundNote[ref.refundId]?.trim() || 'Rejected by admin',
                              });
                              onFlash('Refund rejected.');
                              void load();
                            } catch (err) {
                              onError(err instanceof Error ? err.message : 'Reject failed.');
                            }
                          }}
                          className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[10px] font-bold text-rose-300"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Policy Config */}
      {subTab === 'policy' && policy && (
        <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
          <h3 className="text-sm font-bold text-white">Global Return &amp; Refund Policy</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="flex items-center gap-2 rounded-xl bg-[#0B141A] p-3 font-semibold text-slate-200">
              <input
                type="checkbox"
                checked={policy.returnsEnabled}
                onChange={(e) => setPolicy({ ...policy, returnsEnabled: e.target.checked })}
              />
              Enable Buyer Returns
            </label>
            <label className="flex items-center gap-2 rounded-xl bg-[#0B141A] p-3 font-semibold text-slate-200">
              <input
                type="checkbox"
                checked={policy.allowSellerSelfPickup}
                onChange={(e) => setPolicy({ ...policy, allowSellerSelfPickup: e.target.checked })}
              />
              Allow Seller Self-Pickup
            </label>
            <label className="flex items-center gap-2 rounded-xl bg-[#0B141A] p-3 font-semibold text-slate-200">
              <input
                type="checkbox"
                checked={policy.refundTaxEnabled}
                onChange={(e) => setPolicy({ ...policy, refundTaxEnabled: e.target.checked })}
              />
              Refund Proportional Tax
            </label>
            <label className="space-y-1">
              <span className="text-[#8696A0]">Return Window (Days)</span>
              <input
                type="number"
                value={policy.returnWindowDays}
                onChange={(e) => setPolicy({ ...policy, returnWindowDays: Number(e.target.value) })}
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#8696A0]">Delivery Fee Refund Rule</span>
              <select
                value={policy.refundDeliveryFeeRule}
                onChange={(e) =>
                  setPolicy({
                    ...policy,
                    refundDeliveryFeeRule: e.target.value as AdminReturnsOverviewResponse['policy']['refundDeliveryFeeRule'],
                  })
                }
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
              >
                <option value="full_return_only">Full Return Only</option>
                <option value="seller_fault_only">Seller Fault Only</option>
                <option value="always">Always Refund</option>
                <option value="never">Never Refund</option>
              </select>
            </label>
            <div className="space-y-1">
              <label className="flex items-center gap-2 text-[#8696A0]">
                <input
                  type="checkbox"
                  checked={policy.deductReturnPickupFee}
                  onChange={(e) => setPolicy({ ...policy, deductReturnPickupFee: e.target.checked })}
                />
                Deduct Return Pickup Fee (৳)
              </label>
              <input
                type="number"
                value={policy.returnPickupFeeBdt}
                onChange={(e) => setPolicy({ ...policy, returnPickupFeeBdt: Number(e.target.value) })}
                className="w-full rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
              />
            </div>
          </div>
          <button
            type="button"
            disabled={savingPolicy}
            onClick={async () => {
              setSavingPolicy(true);
              try {
                await updateAdminReturnPolicy(policy);
                onFlash('Return & refund policy saved.');
                void load();
              } catch (err) {
                onError(err instanceof Error ? err.message : 'Unable to save policy.');
              } finally {
                setSavingPolicy(false);
              }
            }}
            className="rounded-xl bg-[#25D366] px-4 py-2 font-extrabold text-[#0B141A] disabled:opacity-50"
          >
            {savingPolicy ? 'Saving...' : 'Save Return Policy'}
          </button>
        </div>
      )}

      {/* Seller Penalties */}
      {subTab === 'penalties' && (
        <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
            <Gavel className="h-4 w-4 text-rose-400" /> Seller Return &amp; SLA Penalties
          </h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <select
              value={penSellerId}
              onChange={(e) => setPenSellerId(e.target.value)}
              className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
            >
              <option value="">Select Seller...</option>
              {sellers.map((s) => (
                <option key={s.sellerId} value={s.sellerId}>
                  {s.storeName}
                </option>
              ))}
            </select>
            <input
              value={penReturnId}
              onChange={(e) => setPenReturnId(e.target.value)}
              placeholder="Return ID (optional)"
              className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
            />
            <input
              type="number"
              value={penAmount}
              onChange={(e) => setPenAmount(e.target.value)}
              placeholder="Amount (BDT)"
              className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
            />
            <input
              value={penClause}
              onChange={(e) => setPenClause(e.target.value)}
              placeholder="Policy Clause"
              className="rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
            />
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={penReason}
              onChange={(e) => setPenReason(e.target.value)}
              placeholder="Penalty reason (min 5 chars)..."
              className="flex-1 rounded-xl border border-[#2A3942] bg-[#0B141A] px-3 py-2 text-white"
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  await createAdminSellerPenalty({
                    sellerId: penSellerId,
                    returnId: penReturnId.trim() || undefined,
                    amountBdt: Number(penAmount),
                    reason: penReason.trim(),
                    policyClause: penClause.trim() || undefined,
                  });
                  onFlash('Penalty applied and debited from seller ledger.');
                  setPenAmount('');
                  setPenReason('');
                  setPenReturnId('');
                  void load();
                } catch (err) {
                  onError(err instanceof Error ? err.message : 'Unable to apply penalty.');
                }
              }}
              className="rounded-xl bg-rose-500 px-4 py-2 font-extrabold text-white"
            >
              Apply Penalty
            </button>
          </div>
          <div className="space-y-2 pt-2">
            {(data?.penalties || []).length === 0 ? (
              <p className="text-[#8696A0]">No seller penalties recorded.</p>
            ) : (
              data?.penalties.map((p) => (
                <div key={p.penaltyId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0B141A] p-3">
                  <div>
                    <p className="font-bold text-white">
                      {p.sellerStoreName} · ৳{p.amountBdt} · <span className="text-[#8696A0]">{p.policyClause}</span>
                    </p>
                    <p className="text-[11px] text-[#8696A0]">{p.reason} {p.returnId ? `(${p.returnId})` : ''}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold uppercase ${p.status === 'waived' ? 'text-[#25D366]' : 'text-rose-400'}`}>
                      {p.status}
                    </span>
                    {p.status === 'applied' && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await waiveAdminSellerPenalty(p.penaltyId);
                            onFlash('Penalty waived and credited back.');
                            void load();
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Waive failed.');
                          }
                        }}
                        className="rounded-lg border border-[#25D366]/40 px-2.5 py-1 text-[10px] font-bold text-[#25D366]"
                      >
                        Waive
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Fraud Signals */}
      {subTab === 'fraud' && (
        <div className="space-y-3 rounded-2xl border border-[#2A3942] bg-[#111B21] p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
            <AlertTriangle className="h-4 w-4 text-amber-400" /> Return Fraud Monitoring (30-Day Signals)
          </h3>
          {(data?.fraudSignals || []).length === 0 ? (
            <p className="text-[#8696A0]">No elevated return frequency or dispute signals detected in the past 30 days.</p>
          ) : (
            data?.fraudSignals.map((sig) => (
              <div key={sig.buyerUid} className="flex items-center justify-between rounded-xl bg-[#0B141A] p-3">
                <div>
                  <p className="font-bold text-white">{sig.buyerName}</p>
                  <p className="font-mono text-[10px] text-[#8696A0]">{sig.buyerUid}</p>
                </div>
                <div className="text-right text-[11px]">
                  <p className="font-bold text-amber-400">{sig.returns30d} returns / 30d</p>
                  <p className="text-rose-400">{sig.disputes} disputes</p>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
