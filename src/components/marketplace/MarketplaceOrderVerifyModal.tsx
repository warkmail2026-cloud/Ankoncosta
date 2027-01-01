import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Package,
  QrCode,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  verifyMarketplaceOrder,
  type MarketplaceOrderVerifyResponse,
} from '../../services/marketplaceService';

interface MarketplaceOrderVerifyModalProps {
  initialToken?: string;
  initialCode?: string;
  onClose: () => void;
  onOpenInvoice?: (orderId: string) => void;
}

export const MarketplaceOrderVerifyModal: React.FC<MarketplaceOrderVerifyModalProps> = ({
  initialToken = '',
  initialCode = '',
  onClose,
  onOpenInvoice,
}) => {
  const [codeInput, setCodeInput] = useState(initialCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MarketplaceOrderVerifyResponse | null>(null);

  const runVerify = async (params: { token?: string; code?: string }) => {
    setLoading(true);
    setError(null);
    try {
      const res = await verifyMarketplaceOrder(params);
      setResult(res);
      if (res.orderCode) setCodeInput(res.orderCode);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Unable to verify order.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialToken) {
      void runVerify({ token: initialToken });
    } else if (initialCode) {
      void runVerify({ code: initialCode });
    }
  }, [initialToken, initialCode]);

  const isPrivileged = result && result.authorizedRole !== 'public';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Verify NEXUS Order Code or QR"
      className="fixed inset-0 z-[155] flex items-center justify-center overflow-y-auto ios-scroll bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="my-auto w-full max-w-lg overflow-hidden rounded-2xl border border-[#D4AF37]/35 bg-[#062219] text-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#D4AF37]/15 text-[#F5D67B]">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-[var(--font-display)] text-sm font-extrabold text-white">
                Verify Order &amp; QR Waybill
              </h3>
              <p className="text-[11px] text-emerald-100/70">
                Public scans protect customer privacy with zero PII exposure.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order verifier"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 text-emerald-100/80 hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Manual Order Code Search */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!codeInput.trim()) return;
              void runVerify({ code: codeInput.trim() });
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-200/50" />
              <input
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="Enter order code (e.g. NX-20261231-000001)"
                className="min-h-[42px] w-full rounded-xl border border-white/15 bg-[#041A12] pl-9 pr-3 font-mono text-xs text-white placeholder:text-emerald-100/35 outline-none focus:border-[#D4AF37]"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !codeInput.trim()}
              className="min-h-[42px] shrink-0 rounded-xl bg-[#D4AF37] px-4 text-xs font-extrabold text-[#041A12] transition hover:bg-[#F5D67B] disabled:opacity-50"
            >
              {loading ? 'Checking...' : 'Verify'}
            </button>
          </form>

          {error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-400/40 bg-rose-500/15 p-3.5 text-xs text-rose-100">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div className="space-y-4 rounded-xl border border-[#D4AF37]/30 bg-[#041A12] p-4 text-xs">
              <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#32E36E]" />
                  <div>
                    <p className="font-bold text-white">Authentic NEXUS Order</p>
                    <p className="mt-0.5 font-mono text-sm font-black tracking-wide text-[#F5D67B]">
                      {result.orderCode}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-semibold uppercase text-emerald-200/80">
                  {result.authorizedRole === 'public' ? 'Public Check' : result.authorizedRole}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-[11.5px]">
                <div>
                  <p className="text-emerald-100/55">Order Status</p>
                  <p className="mt-0.5 font-bold capitalize text-white">
                    {result.status.replace(/_/g, ' ')}
                  </p>
                </div>
                <div>
                  <p className="text-emerald-100/55">Payment Status</p>
                  <p className="mt-0.5 font-bold capitalize text-emerald-300">
                    {result.paymentStatus.replace(/_/g, ' ')}
                  </p>
                </div>
                <div>
                  <p className="text-emerald-100/55">Order Date</p>
                  <p className="mt-0.5 font-semibold text-white">
                    {new Date(result.issuedAtMs).toLocaleDateString()}
                  </p>
                </div>
                {typeof result.grandTotalBdt === 'number' ? (
                  <div>
                    <p className="text-emerald-100/55">Order Total</p>
                    <p className="mt-0.5 font-mono font-bold text-[#F5D67B]">
                      ৳{result.grandTotalBdt.toLocaleString()}
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-emerald-100/55">Parcels · Items</p>
                    <p className="mt-0.5 font-semibold text-white">
                      {result.parcelCount || 0} · {result.itemCount || 0}
                    </p>
                  </div>
                )}
              </div>

              {!isPrivileged ? (
                <div className="flex items-start gap-2 rounded-lg border border-white/10 bg-white/5 p-3 text-[11px] text-emerald-100/80">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" />
                  <p>
                    {result.message ||
                      'Sign in as the buyer, seller, assigned courier, or admin to view private delivery details.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3 border-t border-white/10 pt-3">
                  <div className="space-y-0.5 text-[11.5px]">
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#D4AF37]">
                      Authorized Delivery Summary
                    </p>
                    <p className="font-bold text-white">{result.recipientName}</p>
                    <p className="font-mono text-emerald-100/85">{result.recipientPhone}</p>
                    {result.deliveryStreet && <p className="text-emerald-100/80">{result.deliveryStreet}</p>}
                    <p className="text-emerald-100/75">{result.deliveryArea}</p>
                  </div>

                  {result.parcels && result.parcels.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#D4AF37]">
                        Parcels ({result.parcels.length})
                      </p>
                      {result.parcels.map((p) => (
                        <div
                          key={p.groupId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 p-2.5 text-[11px]"
                        >
                          <div className="flex items-center gap-2">
                            <Package className="h-3.5 w-3.5 text-[#F5D67B]" />
                            <div>
                              <p className="font-bold text-white">{p.sellerStoreName}</p>
                              <p className="text-emerald-100/65">
                                {p.courierName || 'Courier pending'} · {p.trackingNumber || p.groupId}
                              </p>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="font-semibold capitalize text-emerald-300">
                              {p.status.replace(/_/g, ' ')}
                            </p>
                            {p.codCollectBdt > 0 && (
                              <p className="font-mono font-bold text-[#F5D67B]">
                                COD ৳{p.codCollectBdt.toLocaleString()}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {onOpenInvoice && result.orderId && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenInvoice(result.orderId!);
                      }}
                      className="w-full min-h-[40px] rounded-xl bg-[#D4AF37] text-xs font-extrabold text-[#041A12] transition hover:bg-[#F5D67B]"
                    >
                      Open Official Invoice &amp; Waybill
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
