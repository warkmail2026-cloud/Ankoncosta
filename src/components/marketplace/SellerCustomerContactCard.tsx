import React from 'react';
import {
  FileText,
  Gift,
  MapPin,
  Navigation,
  Package,
  Tag,
  X,
} from 'lucide-react';
import type { MarketplaceChatProductMeta } from '../../types';
import type { MarketplaceCurrency } from '../../types/marketplace';
import { formatMarketplacePrice, type SellerOrderRow } from '../../services/marketplaceService';
import type { MarketplaceDocumentMode } from './MarketplaceInvoiceModal';
import { BrandIconSvg } from './SellerSocialContactBar';

function safeCustomerHttps(raw?: string | null, allowedHosts?: string[]): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    const host = u.hostname.toLowerCase();
    if (!host || !host.includes('.')) return '';
    if (allowedHosts && allowedHosts.length > 0) {
      const ok = allowedHosts.some((h) => host === h || host.endsWith(`.${h}`));
      if (!ok) return '';
    }
    u.protocol = 'https:';
    return u.toString();
  } catch {
    return '';
  }
}

export function buildCustomerContactLinks(order: SellerOrderRow) {
  const addr = order.shippingAddress;
  const phone = (order.buyerPhone || addr?.phone || '').trim();
  const safeTel = phone.replace(/[^\d+]/g, '').length >= 6 ? `tel:${phone.replace(/[^\d+]/g, '')}` : '';

  const waRaw = (order.buyerWhatsapp || addr?.whatsappNumber || '').trim();
  const waDigits = waRaw.replace(/\D/g, '');
  const waText = encodeURIComponent(
    `Hello ${order.buyerName}, contacting you regarding Order #${order.orderId} on NEXUS Marketplace.`
  );
  const safeWhatsapp = waDigits.length >= 7 ? `https://wa.me/${waDigits}?text=${waText}` : '';

  const email = (order.buyerEmail || addr?.email || '').trim();
  const safeEmail =
    email && email.includes('@')
      ? `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(
          `Update on Order #${order.orderId}`
        )}`
      : '';

  const messengerRaw = (order.buyerMessenger || addr?.messengerLink || '').trim();
  const safeMessenger = safeCustomerHttps(messengerRaw, [
    'm.me',
    'messenger.com',
    'facebook.com',
    'fb.me',
  ]);

  const rawSocials = Array.isArray(order.buyerSocialLinks)
    ? order.buyerSocialLinks
    : Array.isArray(addr?.socialLinks)
      ? addr.socialLinks
      : [];
  const safeSocialLinks = rawSocials
    .map((s) => ({ label: (s.label || '').trim(), safeUrl: safeCustomerHttps(s.url) }))
    .filter((s) => Boolean(s.label && s.safeUrl));

  return { phone, waRaw, email, messengerRaw, safeTel, safeWhatsapp, safeEmail, safeMessenger, safeSocialLinks };
}

export const SellerOrderQuickContactChips: React.FC<{
  order: SellerOrderRow;
  sellerId: string;
  sellerOwnerUid: string;
  sellerStoreName: string;
  onChatBuyer?: (
    buyerUid: string,
    buyerName: string,
    contextText?: string,
    meta?: { orderId?: string; groupId?: string; product?: MarketplaceChatProductMeta }
  ) => void;
}> = ({ order, sellerId, sellerOwnerUid, sellerStoreName, onChatBuyer }) => {
  const { safeTel, safeWhatsapp, safeEmail, safeMessenger } = buildCustomerContactLinks(order);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {onChatBuyer && order.buyerUid && (
        <button
          type="button"
          onClick={() =>
            onChatBuyer(order.buyerUid!, order.buyerName, `Regarding Order ${order.orderId}`, {
              orderId: order.orderId,
              groupId: order.groupId,
              product: order.items[0]
                ? {
                    productId: order.items[0].productId,
                    name: order.items[0].name,
                    priceBdt: order.items[0].unitPriceBdt,
                    image: order.items[0].image,
                    sellerId,
                    sellerUid: sellerOwnerUid,
                    storeName: sellerStoreName,
                    orderId: order.orderId,
                    groupId: order.groupId,
                  }
                : undefined,
            })
          }
          className="inline-flex items-center gap-1 rounded-lg bg-[#0B3E2E] px-2.5 py-1 text-[10.5px] font-bold text-white transition hover:bg-[#06281E]"
        >
          <BrandIconSvg platform="nexus" className="h-3 w-3 text-[#25D366]" /> Chat
        </button>
      )}
      {safeTel && (
        <a
          href={safeTel}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10.5px] font-bold text-slate-800 transition hover:border-emerald-500 hover:text-emerald-700 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-100"
        >
          <BrandIconSvg platform="phone" className="h-3 w-3 text-emerald-600" /> Call
        </a>
      )}
      {safeWhatsapp && (
        <a
          href={safeWhatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-lg bg-[#25D366] px-2.5 py-1 text-[10.5px] font-bold text-[#0B141A] transition hover:bg-[#1EBE5D]"
        >
          <BrandIconSvg platform="whatsapp" className="h-3 w-3" /> WhatsApp
        </a>
      )}
      {safeEmail && (
        <a
          href={safeEmail}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10.5px] font-bold text-slate-800 transition hover:border-sky-500 hover:text-sky-700 dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-slate-100"
        >
          <BrandIconSvg platform="email" className="h-3 w-3 text-sky-600" /> Email
        </a>
      )}
      {safeMessenger && (
        <a
          href={safeMessenger}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-lg bg-[#0084FF] px-2.5 py-1 text-[10.5px] font-bold text-white transition hover:bg-[#0073E6]"
        >
          <BrandIconSvg platform="messenger" className="h-3 w-3" /> Messenger
        </a>
      )}
    </div>
  );
};

interface SellerCustomerContactCardProps {
  order: SellerOrderRow;
  currency: MarketplaceCurrency;
  exchangeRate: number;
  sellerId: string;
  sellerOwnerUid: string;
  sellerStoreName: string;
  onClose: () => void;
  onChatBuyer?: (
    buyerUid: string,
    buyerName: string,
    contextText?: string,
    meta?: { orderId?: string; groupId?: string; product?: MarketplaceChatProductMeta }
  ) => void;
  onOpenTracker?: (orderId: string, groupId: string) => void;
  onOpenInvoice?: (orderId: string, groupId: string, mode: MarketplaceDocumentMode) => void;
}

export const SellerCustomerContactCard: React.FC<SellerCustomerContactCardProps> = ({
  order,
  currency,
  exchangeRate,
  sellerId,
  sellerOwnerUid,
  sellerStoreName,
  onClose,
  onChatBuyer,
  onOpenTracker,
  onOpenInvoice,
}) => {
  const addr = order.shippingAddress;
  const { phone, waRaw, email, messengerRaw, safeTel, safeWhatsapp, safeEmail, safeMessenger, safeSocialLinks } =
    buildCustomerContactLinks(order);

  const fullAddressParts = [
    addr?.streetAddress,
    addr?.area,
    addr?.upazilaThana,
    addr?.district,
    addr?.division,
    addr?.postalCode ? `Post: ${addr.postalCode}` : '',
    addr?.country,
  ].filter(Boolean);

  const paymentTypeLabel = order.paymentMethod === 'cod' ? 'Cash on Delivery (COD)' : 'Online / Digital Payment';
  const initials = (order.buyerName || 'C').slice(0, 2).toUpperCase();

  return (
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center overflow-y-auto ios-scroll bg-black/65 p-3 backdrop-blur-[2px] sm:p-5"
      onClick={onClose}
    >
      <div
        className="my-auto max-h-[92dvh] w-full max-w-3xl overflow-y-auto ios-scroll rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-[#24323B] dark:bg-[#111B21]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur dark:border-[#202C33] dark:bg-[#111B21]/95">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Order #{order.orderId}
              </h3>
              <span className="font-mono text-xs text-slate-500">Pkg {order.groupId}</span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#8696A0]">
              Placed on {new Date(order.orderCreatedAtMs).toLocaleString()} ·{' '}
              <strong className="uppercase text-emerald-700 dark:text-[#25D366]">
                {order.status.replace(/_/g, ' ')}
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order details"
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1B2730]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5 text-xs">
          {/* Customer Contact Card */}
          <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-[#24323B] dark:bg-[#0B141A]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {order.buyerAvatar ? (
                  <img
                    src={order.buyerAvatar}
                    alt={order.buyerName}
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 shrink-0 rounded-full object-cover border border-slate-200 dark:border-[#2A3942]"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-sm font-extrabold text-emerald-700 dark:text-[#25D366]">
                    {initials}
                  </div>
                )}
                <div>
                  <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {order.buyerName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                    Recipient: {addr?.recipientName || order.buyerName}
                    {phone ? ` · ${phone}` : ''}
                  </p>
                  {email && <p className="text-[11px] text-slate-500 dark:text-[#8696A0]">{email}</p>}
                </div>
              </div>
            </div>

            {/* 1-Click Official Customer Contact Buttons */}
            <div className="mt-3.5 flex flex-wrap gap-2">
              {safeTel && (
                <a
                  href={safeTel}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-bold text-slate-800 transition hover:border-emerald-500 hover:text-emerald-700 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-100"
                >
                  <BrandIconSvg platform="phone" className="h-3.5 w-3.5 text-emerald-600" />
                  Call Customer
                </a>
              )}
              {safeWhatsapp && (
                <a
                  href={safeWhatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3.5 py-2 font-bold text-[#0B141A] transition hover:bg-[#1EBE5D]"
                >
                  <BrandIconSvg platform="whatsapp" className="h-3.5 w-3.5" />
                  WhatsApp
                </a>
              )}
              {safeEmail && (
                <a
                  href={safeEmail}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-bold text-slate-800 transition hover:border-sky-500 hover:text-sky-700 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-100"
                >
                  <BrandIconSvg platform="email" className="h-3.5 w-3.5 text-sky-600" />
                  Email Customer
                </a>
              )}
              {safeMessenger && (
                <a
                  href={safeMessenger}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0084FF] px-3.5 py-2 font-bold text-white transition hover:bg-[#0073E6]"
                >
                  <BrandIconSvg platform="messenger" className="h-3.5 w-3.5" />
                  Messenger
                </a>
              )}
              {onChatBuyer && order.buyerUid && (
                <button
                  type="button"
                  onClick={() =>
                    onChatBuyer(order.buyerUid!, order.buyerName, `Regarding Order ${order.orderId}`, {
                      orderId: order.orderId,
                      groupId: order.groupId,
                      product: order.items[0]
                        ? {
                            productId: order.items[0].productId,
                            name: order.items[0].name,
                            priceBdt: order.items[0].unitPriceBdt,
                            image: order.items[0].image,
                            sellerId,
                            sellerUid: sellerOwnerUid,
                            storeName: sellerStoreName,
                            orderId: order.orderId,
                            groupId: order.groupId,
                          }
                        : undefined,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B3E2E] px-3.5 py-2 font-bold text-white transition hover:bg-[#06281E]"
                >
                  <BrandIconSvg platform="nexus" className="h-3.5 w-3.5 text-[#25D366]" />
                  NEXUS Chat
                </button>
              )}
              {safeSocialLinks.map((soc, i) => (
                <a
                  key={i}
                  href={soc.safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 font-bold text-slate-700 hover:border-[#F85606] dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200"
                >
                  {soc.label}
                </a>
              ))}
            </div>

            {/* Structured Delivery Address & Contact Details */}
            <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200/80 pt-3 sm:grid-cols-2 dark:border-[#202C33]">
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                  <MapPin className="h-3.5 w-3.5 text-[#F85606]" /> Delivery Address
                </p>
                <p className="leading-relaxed text-slate-600 dark:text-slate-300">
                  {fullAddressParts.join(', ') || 'No street address provided'}
                </p>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                  {addr?.division && <span>Division: {addr.division}</span>}
                  {addr?.district && <span>District: {addr.district}</span>}
                  {addr?.upazilaThana && <span>Upazila/Thana: {addr.upazilaThana}</span>}
                  {addr?.area && <span>Area: {addr.area}</span>}
                  {addr?.postalCode && <span>Postcode: {addr.postalCode}</span>}
                </div>
                {addr?.deliveryInstructions && (
                  <p className="mt-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                    <strong>Delivery Note:</strong> {addr.deliveryInstructions}
                  </p>
                )}
              </div>

              <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                <p className="font-bold text-slate-800 dark:text-slate-100">Provided Contact Channels</p>
                {phone && <p>Phone: <strong className="text-slate-900 dark:text-white">{phone}</strong></p>}
                {addr?.alternativePhone && <p>Alt Phone: {addr.alternativePhone}</p>}
                {waRaw && <p>WhatsApp: <strong className="text-emerald-700 dark:text-[#25D366]">{waRaw}</strong></p>}
                {email && <p>Email: {email}</p>}
                {messengerRaw && <p className="truncate">Messenger: {messengerRaw}</p>}
              </div>
            </div>
          </section>

          {/* Gift Info if Gift Order */}
          {order.isGift && order.giftDetails && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-pink-200 bg-pink-50/70 p-3.5 text-pink-800 dark:border-pink-500/30 dark:bg-pink-500/10 dark:text-pink-200">
              <Gift className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">
                  Gift Order · Recipient: {order.giftDetails.recipientName} ({order.giftDetails.recipientPhoneMasked || 'Protected'})
                </p>
                {order.giftDetails.giftMessage && (
                  <p className="mt-0.5 italic">&ldquo;{order.giftDetails.giftMessage}&rdquo;</p>
                )}
              </div>
            </div>
          )}

          {/* Ordered Items Breakdown */}
          <section className="space-y-2.5">
            <h4 className="flex items-center gap-1.5 font-extrabold text-slate-900 dark:text-white">
              <Package className="h-4 w-4 text-[#F85606]" /> Order Items ({order.items.length})
            </h4>
            <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 dark:divide-[#202C33] dark:border-[#24323B]">
              {order.items.map((item, idx) => {
                const vars = Object.entries(item.selectedVariants || {})
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(' · ');
                return (
                  <div key={`${item.productId}_${idx}`} className="flex items-center justify-between gap-3 p-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      {item.image ? (
                        <img
                          src={item.image}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="h-14 w-14 shrink-0 rounded-xl object-cover border border-slate-200 dark:border-[#2A3942]"
                        />
                      ) : (
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-[#0B141A]">
                          <Package className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-bold text-slate-900 dark:text-white">{item.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {item.categoryId ? `Category: ${item.categoryId}` : 'Marketplace Item'}
                          {item.sku ? ` · SKU: ${item.sku}` : ''}
                        </p>
                        {vars && (
                          <p className="text-[11px] font-medium text-emerald-700 dark:text-[#25D366]">{vars}</p>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="font-bold text-slate-900 dark:text-white">
                        {formatMarketplacePrice(item.unitPriceBdt, currency, exchangeRate)} × {item.quantity}
                      </p>
                      <p className="text-[11px] font-semibold text-slate-500">
                        Subtotal: {formatMarketplacePrice(item.lineSubtotalBdt, currency, exchangeRate)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Payment & Pricing Summary */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-[#24323B] dark:bg-[#0B141A]">
              <p className="font-extrabold text-slate-900 dark:text-white">Payment Breakdown</p>
              <p className="text-slate-600 dark:text-slate-300">
                Type: <strong className="text-slate-900 dark:text-white">{paymentTypeLabel}</strong>
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                Method: <strong className="uppercase">{order.paymentMethod.replace(/_/g, ' ')}</strong> · Status:{' '}
                <strong className="uppercase text-emerald-700 dark:text-[#25D366]">
                  {order.paymentStatus.replace(/_/g, ' ')}
                </strong>
              </p>
              {order.courierName && (
                <p className="text-slate-600 dark:text-slate-300">
                  Courier: <strong>{order.courierName}</strong>
                  {order.trackingNumber ? ` (${order.trackingNumber})` : ''}
                </p>
              )}
            </div>

            <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 tabular-nums dark:border-[#24323B] dark:bg-[#0B141A]">
              <p className="font-extrabold text-slate-900 dark:text-white">Order Totals</p>
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Items Subtotal</span>
                <span>{formatMarketplacePrice(order.subtotalBdt, currency, exchangeRate)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Delivery Charge</span>
                <span>{formatMarketplacePrice(order.deliveryFeeBdt, currency, exchangeRate)}</span>
              </div>
              {(order.couponDiscountBdt || 0) > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-[#25D366]">
                  <span>Voucher {order.couponCode ? `(${order.couponCode})` : ''}</span>
                  <span>-{formatMarketplacePrice(order.couponDiscountBdt || 0, currency, exchangeRate)}</span>
                </div>
              )}
              <div className="flex justify-between text-rose-600 dark:text-rose-400">
                <span>Platform Commission</span>
                <span>-{formatMarketplacePrice(order.commissionTotalBdt, currency, exchangeRate)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5 font-extrabold text-slate-900 dark:border-[#202C33] dark:text-white">
                <span>Customer Total / Seller Net</span>
                <span>
                  {formatMarketplacePrice(
                    order.grandTotalBdt ?? order.subtotalBdt + order.deliveryFeeBdt,
                    currency,
                    exchangeRate
                  )}{' '}
                  / Net {formatMarketplacePrice(order.sellerNetEarningsBdt, currency, exchangeRate)}
                </span>
              </div>
            </div>
          </section>

          {/* Status Timeline */}
          {((order.statusHistory?.length || 0) > 0 || (order.trackingEvents?.length || 0) > 0) && (
            <section className="space-y-2 rounded-2xl border border-slate-200 p-4 dark:border-[#24323B]">
              <p className="font-extrabold text-slate-900 dark:text-white">Order Status History</p>
              <div className="space-y-1.5">
                {(order.statusHistory || []).map((h, i) => (
                  <div key={i} className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <span>
                      <strong className="uppercase text-slate-900 dark:text-white">
                        {h.toStatus.replace(/_/g, ' ')}
                      </strong>
                      {h.note ? ` — ${h.note}` : ''}
                    </span>
                    <span className="text-slate-400">{new Date(h.atMs).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Quick Footer Documents */}
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3 dark:border-[#202C33]">
            {onOpenTracker && (
              <button
                type="button"
                onClick={() => onOpenTracker(order.orderId, order.groupId)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 font-bold text-slate-700 hover:border-emerald-500 dark:border-[#2A3942] dark:text-slate-200"
              >
                <Navigation className="h-3.5 w-3.5" /> Track Parcel
              </button>
            )}
            {onOpenInvoice && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenInvoice(order.orderId, order.groupId, 'invoice')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 font-bold text-slate-700 hover:border-[#F85606] dark:border-[#2A3942] dark:text-slate-200"
                >
                  <FileText className="h-3.5 w-3.5" /> Invoice (PDF)
                </button>
                <button
                  type="button"
                  onClick={() => onOpenInvoice(order.orderId, order.groupId, 'shipping_label')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 font-bold text-slate-700 hover:border-[#F85606] dark:border-[#2A3942] dark:text-slate-200"
                >
                  <Tag className="h-3.5 w-3.5" /> Shipping Label
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-[#0B3E2E] px-4 py-2 font-bold text-white"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
