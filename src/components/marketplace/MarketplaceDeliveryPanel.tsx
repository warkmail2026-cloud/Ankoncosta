import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ExternalLink,
  MapPin,
  Navigation,
  Phone,
  Radio,
  ShieldCheck,
  StopCircle,
  Truck,
  X,
} from 'lucide-react';
import type {
  MarketplaceAddress,
  MarketplaceDeliveryPartner,
  MarketplaceFulfillmentGroup,
  MarketplaceOrderStatus,
} from '../../types/marketplace';
import {
  applyDeliveryPartner,
  compressMarketplaceImage,
  fetchDeliveryMy,
  pushDeliveryLiveLocation,
  respondDeliveryAssignment,
  stopDeliveryLiveLocation,
  updateDeliveryOrderStatus,
} from '../../services/marketplaceService';
import { CourierReturnsSection } from './CourierReturnsSection';

interface MarketplaceDeliveryPanelProps {
  defaultName: string;
  onBack: () => void;
  onToast: (msg: string) => void;
}

type AssignmentRow = MarketplaceFulfillmentGroup & {
  shippingAddress: MarketplaceAddress;
  buyerName: string;
  paymentMethod: string;
  grandCollectBdt: number;
};

type DashboardFilter =
  | 'new'
  | 'pickup'
  | 'transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed_returned'
  | 'returns'
  | 'earnings';

const STATUS_ACTIONS: Array<{ st: MarketplaceOrderStatus; label: string }> = [
  { st: 'pickup_scheduled', label: 'Pickup Scheduled' },
  { st: 'picked_up', label: 'Picked Up' },
  { st: 'in_transit', label: 'In Transit' },
  { st: 'arrived_sorting_center', label: 'At Sorting Center' },
  { st: 'departed_sorting_center', label: 'Departed Sorting' },
  { st: 'arrived_destination_hub', label: 'At Dest. Hub' },
  { st: 'out_for_delivery', label: 'Out for Delivery' },
  { st: 'customer_unavailable', label: 'Customer Unavailable' },
  { st: 'rescheduled', label: 'Rescheduled' },
  { st: 'failed_delivery', label: 'Failed Delivery' },
  { st: 'returned_to_seller', label: 'Returned to Seller' },
];

export const MarketplaceDeliveryPanel: React.FC<MarketplaceDeliveryPanelProps> = ({
  defaultName,
  onBack,
  onToast,
}) => {
  const [loading, setLoading] = useState(true);
  const [partner, setPartner] = useState<MarketplaceDeliveryPartner | null>(null);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [dashFilter, setDashFilter] = useState<DashboardFilter>('new');

  // Complete Daraz-Style Delivery Partner Registration Form state
  const [fullName, setFullName] = useState(defaultName || '');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [profilePhotoUrl, setProfilePhotoUrl] = useState('');
  const [nidNumber, setNidNumber] = useState('');
  const [nidDocUrl, setNidDocUrl] = useState('');
  const [presentAddress, setPresentAddress] = useState('');
  const [permanentAddress, setPermanentAddress] = useState('');
  const [district, setDistrict] = useState('');
  const [upazila, setUpazila] = useState('');
  const [deliveryZone, setDeliveryZone] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [vehicle, setVehicle] = useState<MarketplaceDeliveryPartner['vehicleType']>('bike');
  const [vehicleRegNumber, setVehicleRegNumber] = useState('');
  const [payoutMethod, setPayoutMethod] = useState<'bkash' | 'nagad' | 'rocket' | 'bank_transfer'>('bkash');
  const [payoutAccount, setPayoutAccount] = useState('');
  const [areas, setAreas] = useState('Dhaka, Chattogram');
  const [submittingApp, setSubmittingApp] = useState(false);

  // Active trip state
  const [scanLocation, setScanLocation] = useState<Record<string, string>>({});
  const [sharingGroupId, setSharingGroupId] = useState<string | null>(null);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);

  // Delivery Confirmation Modal Form state
  const [confirmTarget, setConfirmTarget] = useState<AssignmentRow | null>(null);
  const [confirmCustomerChecked, setConfirmCustomerChecked] = useState(false);
  const [confirmCodCollected, setConfirmCodCollected] = useState(true);
  const [confirmNotes, setConfirmNotes] = useState('');
  const [confirmOtp, setConfirmOtp] = useState('');
  const [confirmProofPhoto, setConfirmProofPhoto] = useState('');
  const [confirmSubmitting, setConfirmSubmitting] = useState(false);

  const stopGpsWatcher = async (groupId?: string | null) => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    const targetId = groupId || sharingGroupId;
    setSharingGroupId(null);
    if (targetId) {
      try {
        await stopDeliveryLiveLocation(targetId);
      } catch {
        // Ignore cleanup failure
      }
    }
  };

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetchDeliveryMy();
      setPartner(res.partner);
      setAssignments(res.assignments);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load Delivery Panel.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleImageUpload = async (file: File, setter: (url: string) => void) => {
    try {
      const dataUrl = await compressMarketplaceImage(file, 960, 0.78);
      setter(dataUrl);
      onToast('Photo attached.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load image.');
    }
  };

  const startLiveGps = (groupId: string) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onToast('Live GPS is not supported on this device/browser.');
      return;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setSharingGroupId(groupId);
    setGpsNotice('Requesting device location permission to share real GPS with this active delivery...');
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        try {
          await pushDeliveryLiveLocation(groupId, {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy,
            locationName: scanLocation[groupId]?.trim() || undefined,
          });
          setGpsNotice(
            `Live GPS active for ${groupId} (±${Math.round(pos.coords.accuracy)}m). Stops automatically on delivery or cancel.`
          );
          setAssignments((prev) =>
            prev.map((a) =>
              a.groupId === groupId
                ? {
                    ...a,
                    latestLat: pos.coords.latitude,
                    latestLng: pos.coords.longitude,
                    latestAccuracyMeters: Math.round(pos.coords.accuracy),
                    latestLocationAtMs: Date.now(),
                    liveLocationSharingActive: true,
                  }
                : a
            )
          );
        } catch (err) {
          setGpsNotice(err instanceof Error ? err.message : 'Failed to push GPS update.');
        }
      },
      (geoErr) => {
        setGpsNotice(`Location permission unavailable (${geoErr.message}). Use manual scan updates instead.`);
        setSharingGroupId(null);
        if (watchIdRef.current !== null) {
          navigator.geolocation.clearWatch(watchIdRef.current);
          watchIdRef.current = null;
        }
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 }
    );
  };

  const filteredAssignments = useMemo(() => {
    return assignments.filter((a) => {
      if (dashFilter === 'new') return a.deliveryAccepted !== true && !['delivered', 'cancelled', 'returned', 'returned_to_seller'].includes(a.status);
      if (dashFilter === 'pickup') return ['ready_to_ship', 'pickup_scheduled', 'picked_up'].includes(a.status);
      if (dashFilter === 'transit') return ['shipped', 'in_transit', 'arrived_sorting_center', 'departed_sorting_center', 'arrived_destination_hub', 'rescheduled'].includes(a.status);
      if (dashFilter === 'out_for_delivery') return a.status === 'out_for_delivery';
      if (dashFilter === 'delivered') return a.status === 'delivered';
      if (dashFilter === 'failed_returned') return ['failed_delivery', 'customer_unavailable', 'return_in_transit', 'returned', 'returned_to_seller'].includes(a.status);
      return true;
    });
  }, [assignments, dashFilter]);

  const openConfirmModal = (row: AssignmentRow) => {
    setConfirmTarget(row);
    setConfirmCustomerChecked(false);
    setConfirmCodCollected(row.grandCollectBdt > 0);
    setConfirmNotes('');
    setConfirmOtp('');
    setConfirmProofPhoto('');
  };

  if (loading) {
    return (
      <div className="p-6">
        <div className="h-48 animate-pulse rounded-2xl bg-slate-200 dark:bg-[#111B21]" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 pb-28 md:p-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-200"
      >
        <ArrowLeft className="h-4 w-4" /> Back
      </button>

      {!partner ? (
        <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F85606]/15 text-[#F85606]">
              <Truck className="h-7 w-7" />
            </div>
            <div>
              <h1 className="font-[var(--font-display)] text-lg font-extrabold text-slate-900 dark:text-white">
                NEXUS Courier / Delivery Partner Registration
              </h1>
              <p className="text-xs text-slate-500">
                Complete your Daraz-style verification form. Admin approval is required before parcel assignments begin.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full Name *" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Mobile Number (01XXXXXXXXX) *" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email Address" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <input value={emergencyContact} onChange={(e) => setEmergencyContact(e.target.value)} placeholder="Emergency Contact Number *" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <input value={nidNumber} onChange={(e) => setNidNumber(e.target.value)} placeholder="NID Number *" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <input value={vehicleRegNumber} onChange={(e) => setVehicleRegNumber(e.target.value)} placeholder="Vehicle Registration # (if applicable)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <input value={presentAddress} onChange={(e) => setPresentAddress(e.target.value)} placeholder="Present Address *" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 sm:col-span-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <input value={permanentAddress} onChange={(e) => setPermanentAddress(e.target.value)} placeholder="Permanent Address" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 sm:col-span-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <input value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="District *" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <input value={upazila} onChange={(e) => setUpazila(e.target.value)} placeholder="Upazila / Thana *" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <input value={deliveryZone} onChange={(e) => setDeliveryZone(e.target.value)} placeholder="Primary Delivery Zone (e.g. Dhanmondi Hub)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <input value={areas} onChange={(e) => setAreas(e.target.value)} placeholder="Service areas (comma-separated)" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#2A3942] dark:bg-[#0B141A]" />
            <select value={vehicle} onChange={(e) => setVehicle(e.target.value as MarketplaceDeliveryPartner['vehicleType'])} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#2A3942] dark:bg-[#0B141A]">
              <option value="bike">Motorbike</option>
              <option value="bicycle">Bicycle</option>
              <option value="van">Delivery Van</option>
              <option value="car">Car</option>
              <option value="courier_hub">Courier Hub</option>
            </select>
            <select value={payoutMethod} onChange={(e) => setPayoutMethod(e.target.value as any)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#2A3942] dark:bg-[#0B141A]">
              <option value="bkash">bKash</option>
              <option value="nagad">Nagad</option>
              <option value="rocket">Rocket</option>
              <option value="bank_transfer">Bank Transfer</option>
            </select>
            <input value={payoutAccount} onChange={(e) => setPayoutAccount(e.target.value)} placeholder="Bank / Mobile Banking Payout Number *" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 sm:col-span-2 dark:border-[#2A3942] dark:bg-[#0B141A]" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 dark:border-[#2A3942] dark:bg-[#0B141A]">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
                <Camera className="h-4 w-4 text-[#F85606]" />
                {profilePhotoUrl ? 'Profile Photo Attached' : 'Upload Profile Photo'}
              </span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleImageUpload(f, setProfilePhotoUrl); }} />
              {profilePhotoUrl && <img src={profilePhotoUrl} alt="Profile preview" className="h-9 w-9 rounded-full object-cover" />}
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 dark:border-[#2A3942] dark:bg-[#0B141A]">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
                <ShieldCheck className="h-4 w-4 text-[#25D366]" />
                {nidDocUrl ? 'NID Document Attached' : 'Upload NID / ID Document'}
              </span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleImageUpload(f, setNidDocUrl); }} />
              {nidDocUrl && <img src={nidDocUrl} alt="NID preview" className="h-9 w-12 rounded object-cover" />}
            </label>
          </div>

          <button
            type="button"
            disabled={submittingApp || fullName.trim().length < 2 || phone.trim().length < 8}
            onClick={async () => {
              setSubmittingApp(true);
              try {
                await applyDeliveryPartner({
                  name: fullName.trim(),
                  phone: phone.trim(),
                  email: email.trim() || undefined,
                  profilePhotoUrl: profilePhotoUrl || undefined,
                  nidNumber: nidNumber.trim() || undefined,
                  nidDocUrl: nidDocUrl || undefined,
                  presentAddress: presentAddress.trim() || undefined,
                  permanentAddress: permanentAddress.trim() || undefined,
                  district: district.trim() || undefined,
                  upazila: upazila.trim() || undefined,
                  deliveryZone: deliveryZone.trim() || undefined,
                  emergencyContact: emergencyContact.trim() || undefined,
                  vehicleType: vehicle,
                  vehicleRegNumber: vehicleRegNumber.trim() || undefined,
                  payoutMethod,
                  payoutAccount: payoutAccount.trim() || undefined,
                  serviceAreas: areas.split(',').map((s) => s.trim()).filter(Boolean),
                });
                onToast('Courier registration submitted! Waiting for Admin approval.');
                void load();
              } catch (err) {
                onToast(err instanceof Error ? err.message : 'Failed to apply.');
              } finally {
                setSubmittingApp(false);
              }
            }}
            className="w-full rounded-2xl bg-[#F85606] px-4 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-[#E54500] disabled:opacity-50"
          >
            {submittingApp ? 'Submitting Application...' : 'Submit Delivery Partner Application'}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Partner Summary KPIs */}
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]">
              <p className="text-slate-500">Account Status</p>
              <p className="mt-1 font-extrabold uppercase text-emerald-700 dark:text-[#25D366]">{partner.status}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]">
              <p className="text-slate-500">Delivered</p>
              <p className="mt-1 text-lg font-extrabold tabular-nums">{partner.completedDeliveries}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]">
              <p className="text-slate-500">COD Pending</p>
              <p className="mt-1 text-lg font-extrabold text-amber-500 tabular-nums">৳{partner.codCollectedPendingBdt}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#24323B] dark:bg-[#111B21]">
              <p className="text-slate-500">Est. Earnings</p>
              <p className="mt-1 text-lg font-extrabold text-[#F85606] tabular-nums">
                ৳{partner.completedDeliveries * (partner.feePerParcelBdt || 60)}
              </p>
            </div>
          </div>

          {partner.status !== 'approved' && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
              Your courier application is currently <strong className="uppercase">{partner.status}</strong>. Admin must approve your profile and NID before parcels can be assigned.
            </div>
          )}

          {/* Dashboard Filter Tabs */}
          <div className="flex gap-1.5 overflow-x-auto pb-1 text-xs">
            {(
              [
                { id: 'new', label: 'New Assignments' },
                { id: 'pickup', label: 'Pickup' },
                { id: 'transit', label: 'In Transit' },
                { id: 'out_for_delivery', label: 'Out for Delivery' },
                { id: 'delivered', label: 'Delivered' },
                { id: 'failed_returned', label: 'Failed / Returned' },
                { id: 'returns', label: 'Return Pickups' },
                { id: 'earnings', label: 'Earnings & History' },
              ] as Array<{ id: DashboardFilter; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDashFilter(t.id)}
                className={`shrink-0 rounded-xl border px-3 py-1.5 font-bold transition ${
                  dashFilter === t.id
                    ? 'border-[#F85606] bg-[#F85606] text-white'
                    : 'border-slate-200 bg-white text-slate-600 dark:border-[#2A3942] dark:bg-[#111B21] dark:text-slate-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-[#25D366]/30 dark:bg-[#25D366]/10 dark:text-emerald-100">
            <p className="flex items-center gap-1.5 font-bold">
              <Navigation className="h-4 w-4 text-emerald-700 dark:text-[#25D366]" /> Opt-In Live GPS &amp; Privacy
            </p>
            <p className="mt-0.5 text-[11px] opacity-90">
              Your phone number is shown to the buyer ONLY when the order reaches <strong>Out for Delivery</strong>. Live GPS stops automatically on delivery or cancel.
            </p>
            {gpsNotice && <p className="mt-1 font-mono text-[11px] font-semibold">{gpsNotice}</p>}
          </div>

          {dashFilter === 'returns' ? (
            <CourierReturnsSection onToast={onToast} />
          ) : dashFilter === 'earnings' ? (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-[#24323B] dark:bg-[#111B21]">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Earnings &amp; COD Summary</h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B141A]">
                  <p className="text-slate-500">Fee Per Parcel</p>
                  <p className="mt-1 text-base font-extrabold">৳{partner.feePerParcelBdt || 60}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B141A]">
                  <p className="text-slate-500">COD Settled Total</p>
                  <p className="mt-1 text-base font-extrabold text-[#25D366]">৳{partner.codSettledTotalBdt}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#0B141A]">
                  <p className="text-slate-500">Failed / Attempts</p>
                  <p className="mt-1 text-base font-extrabold text-rose-500">{partner.failedDeliveries}</p>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Payout Account: <strong>{partner.payoutMethod?.toUpperCase() || 'Not set'}</strong> · {partner.payoutAccount || '—'}
              </p>
            </div>
          ) : filteredAssignments.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-500 dark:border-[#24323B] dark:bg-[#111B21]">
              No parcels in this section right now.
            </p>
          ) : (
            filteredAssignments.map((a) => {
              const isSharing = sharingGroupId === a.groupId;
              const isTerminal = ['delivered', 'cancelled', 'returned', 'returned_to_seller', 'refunded'].includes(a.status);
              const hasCoords = typeof a.latestLat === 'number' && typeof a.latestLng === 'number';
              const awaitingAccept = a.deliveryAccepted !== true && !isTerminal;

              return (
                <div
                  key={a.groupId}
                  className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-[#24323B] dark:bg-[#111B21]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">{a.groupId}</span>
                      <span className="ml-2 text-slate-500">Order {a.orderId}</span>
                    </div>
                    <span className="rounded-full bg-[#F85606]/10 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-[#F85606]">
                      {a.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                    <p>
                      Deliver to: <strong>{a.buyerName}</strong> · {a.shippingAddress.streetAddress}, {a.shippingAddress.area}, {a.shippingAddress.city}, {a.shippingAddress.division}
                    </p>
                    <a
                      href={`tel:${a.shippingAddress.phone}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:border-[#25D366]/40 dark:bg-[#25D366]/10 dark:text-[#25D366]"
                    >
                      <Phone className="h-3 w-3" /> {a.shippingAddress.phone}
                    </a>
                  </div>
                  {a.grandCollectBdt > 0 && (
                    <p className="font-extrabold text-amber-600 dark:text-amber-400">
                      Collect COD Cash: ৳{a.grandCollectBdt}
                    </p>
                  )}

                  {/* Accept / Reject new assignment */}
                  {awaitingAccept && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-orange-200 bg-orange-50/70 p-3 dark:border-[#F85606]/30 dark:bg-[#F85606]/10">
                      <span className="font-bold text-slate-800 dark:text-white">New Assignment — Accept to begin transit?</span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await respondDeliveryAssignment(a.groupId, 'accept');
                            onToast('Assignment accepted!');
                            void load();
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Unable to accept.');
                          }
                        }}
                        className="rounded-lg bg-[#25D366] px-3 py-1.5 font-bold text-[#0B141A]"
                      >
                        Accept Delivery
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await respondDeliveryAssignment(a.groupId, 'reject', 'Unavailable for zone');
                            onToast('Assignment rejected and returned to Admin queue.');
                            void load();
                          } catch (err) {
                            onToast(err instanceof Error ? err.message : 'Unable to reject.');
                          }
                        }}
                        className="rounded-lg border border-rose-300 px-3 py-1.5 font-semibold text-rose-600 dark:border-rose-500/40 dark:text-rose-300"
                      >
                        Reject
                      </button>
                    </div>
                  )}

                  {!isTerminal && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={scanLocation[a.groupId] || ''}
                        onChange={(e) => setScanLocation((prev) => ({ ...prev, [a.groupId]: e.target.value }))}
                        placeholder="Current hub / sorting center / area note"
                        className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] dark:border-[#2A3942] dark:bg-[#0B141A]"
                      />
                      {isSharing ? (
                        <button
                          type="button"
                          onClick={() => void stopGpsWatcher(a.groupId)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-[11px] font-bold text-white"
                        >
                          <StopCircle className="h-3.5 w-3.5" /> Stop GPS
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startLiveGps(a.groupId)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#25D366]/60 bg-[#25D366]/15 px-3 py-2 text-[11px] font-bold text-emerald-800 dark:text-[#25D366]"
                        >
                          <Radio className="h-3.5 w-3.5" /> Share Live GPS
                        </button>
                      )}
                    </div>
                  )}

                  {hasCoords && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] dark:bg-[#0B141A]">
                      <span className="inline-flex items-center gap-1 font-mono text-slate-600 dark:text-slate-300">
                        <MapPin className="h-3.5 w-3.5 text-[#25D366]" />
                        {a.latestLat?.toFixed(5)}, {a.latestLng?.toFixed(5)}
                      </span>
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${a.latestLat},${a.latestLng}`)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-emerald-700 underline dark:text-[#25D366]"
                      >
                        Open Maps <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}

                  {!isTerminal && (
                    <div className="flex flex-wrap gap-1.5">
                      {STATUS_ACTIONS.map(({ st, label }) => (
                        <button
                          key={st}
                          type="button"
                          onClick={async () => {
                            try {
                              await updateDeliveryOrderStatus(a.groupId, {
                                status: st,
                                locationName: scanLocation[a.groupId]?.trim() || undefined,
                                note: `Delivery partner marked ${label}.`,
                              });
                              if (['failed_delivery', 'returned_to_seller'].includes(st) && sharingGroupId === a.groupId) {
                                await stopGpsWatcher(a.groupId);
                              }
                              onToast(`Updated to ${label}.`);
                              void load();
                            } catch (err) {
                              onToast(err instanceof Error ? err.message : 'Unable to update status.');
                            }
                          }}
                          className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                            a.status === st
                              ? 'border-[#F85606] bg-[#F85606]/10 text-[#F85606]'
                              : 'border-slate-200 hover:border-[#F85606]/50 dark:border-[#2A3942]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => openConfirmModal(a)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#25D366] px-3 py-1.5 text-[11px] font-extrabold text-[#0B141A] shadow-sm"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Complete Delivery Form
                      </button>
                    </div>
                  )}

                  {a.deliveryConfirmation && (
                    <p className="rounded-xl bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-800 dark:bg-[#25D366]/10 dark:text-[#25D366]">
                      Delivered &amp; verified ({a.deliveryConfirmation.proofType.replace(/_/g, ' ')}) on{' '}
                      {new Date(a.deliveryConfirmation.deliveredAtMs).toLocaleString()}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Daraz-Style Delivery Confirmation Modal Form */}
      {confirmTarget && (
        <div className="fixed inset-0 z-[140] flex items-center justify-center overflow-y-auto ios-scroll bg-black/70 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[90dvh] w-full max-w-lg space-y-3 overflow-y-auto ios-scroll rounded-3xl border border-slate-200 bg-white p-5 text-xs shadow-2xl dark:border-[#24323B] dark:bg-[#111B21]">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Delivery Confirmation Form
                </h2>
                <p className="font-mono text-[11px] text-slate-500">
                  Order {confirmTarget.orderId} · {confirmTarget.groupId}
                </p>
              </div>
              <button type="button" onClick={() => setConfirmTarget(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#202C33]">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-slate-50 p-3 space-y-1 dark:bg-[#0B141A]">
              <p>Customer: <strong>{confirmTarget.buyerName}</strong> · {confirmTarget.shippingAddress.phone}</p>
              <p>Address: {confirmTarget.shippingAddress.streetAddress}, {confirmTarget.shippingAddress.area}, {confirmTarget.shippingAddress.city}, {confirmTarget.shippingAddress.division}</p>
              <p>Payment Method: <strong className="uppercase">{confirmTarget.paymentMethod.replace(/_/g, ' ')}</strong></p>
              {confirmTarget.grandCollectBdt > 0 && (
                <p className="font-extrabold text-[#F85606]">COD Amount Due: ৳{confirmTarget.grandCollectBdt}</p>
              )}
            </div>

            {confirmTarget.grandCollectBdt > 0 && (
              <label className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                <input
                  type="checkbox"
                  checked={confirmCodCollected}
                  onChange={(e) => setConfirmCodCollected(e.target.checked)}
                />
                I confirm COD cash of ৳{confirmTarget.grandCollectBdt} was collected from the customer.
              </label>
            )}

            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="font-bold text-slate-700 dark:text-slate-200">Customer Delivery OTP (4–8 digits)</span>
                <input
                  value={confirmOtp}
                  onChange={(e) => setConfirmOtp(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="Enter OTP given by customer (or upload photo below)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono dark:border-[#2A3942] dark:bg-[#0B141A]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 dark:border-[#2A3942] dark:bg-[#0B141A]">
                <span className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
                  <Camera className="h-4 w-4 text-[#F85606]" />
                  {confirmProofPhoto ? 'Proof Photo Attached' : 'Upload Delivery Proof Photo'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImageUpload(f, setConfirmProofPhoto);
                  }}
                />
                {confirmProofPhoto && (
                  <img src={confirmProofPhoto} alt="Proof preview" className="h-10 w-10 rounded-lg object-cover" />
                )}
              </label>

              <textarea
                rows={2}
                value={confirmNotes}
                onChange={(e) => setConfirmNotes(e.target.value)}
                placeholder="Delivery notes (e.g. Handed over directly to recipient)"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#2A3942] dark:bg-[#0B141A]"
              />

              <label className="flex items-start gap-2 font-semibold text-slate-800 dark:text-slate-100">
                <input
                  type="checkbox"
                  checked={confirmCustomerChecked}
                  onChange={(e) => setConfirmCustomerChecked(e.target.checked)}
                  className="mt-0.5"
                />
                <span>I confirm the parcel was delivered directly to the customer / authorized recipient.</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold dark:border-[#2A3942]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  confirmSubmitting ||
                  !confirmCustomerChecked ||
                  (!confirmProofPhoto && confirmOtp.length < 4)
                }
                onClick={async () => {
                  setConfirmSubmitting(true);
                  try {
                    await updateDeliveryOrderStatus(confirmTarget.groupId, {
                      status: 'delivered',
                      codCollected: confirmTarget.grandCollectBdt > 0 ? confirmCodCollected : false,
                      locationName: scanLocation[confirmTarget.groupId]?.trim() || undefined,
                      note: confirmNotes.trim() || 'Delivered & confirmed via delivery form.',
                      confirmation: {
                        customerConfirmed: confirmCustomerChecked,
                        codAmountBdt: confirmTarget.grandCollectBdt > 0 && confirmCodCollected ? confirmTarget.grandCollectBdt : 0,
                        deliveryNotes: confirmNotes.trim() || undefined,
                        proofPhotoUrl: confirmProofPhoto || undefined,
                        otpCode: confirmOtp || undefined,
                      },
                    });
                    if (sharingGroupId === confirmTarget.groupId) await stopGpsWatcher(confirmTarget.groupId);
                    onToast('Order marked DELIVERED with verified confirmation!');
                    setConfirmTarget(null);
                    void load();
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Delivery confirmation failed.');
                  } finally {
                    setConfirmSubmitting(false);
                  }
                }}
                className="rounded-xl bg-[#25D366] px-5 py-2 font-extrabold text-[#0B141A] disabled:opacity-50"
              >
                {confirmSubmitting ? 'Confirming...' : 'Confirm Delivered'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
