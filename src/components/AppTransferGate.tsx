import React, { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Flame } from 'lucide-react';
import {
  ACTIVE_FIREBASE_OVERRIDE_KEY,
  activeFirebaseConfig,
  auth,
  isUsingTransferredFirebaseOverride,
} from '../firebase';
import {
  fetchPublicTransferStatus,
  previewTransferClaim,
  type TransferClaimPreview,
} from '../services/appTransferService';
import { AppTransferSetupModal } from './AppTransferSetupModal';

const SYNC_RELOAD_GUARD_KEY = 'nexus_fb_sync_reloaded_for';

export const AppTransferGate: React.FC = () => {
  const [modalOpen, setModalOpen] = useState(false);
  const [claimToken, setClaimToken] = useState('');
  const [preview, setPreview] = useState<TransferClaimPreview | null>(null);
  const [showBanner, setShowBanner] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const runChecks = async () => {
      // 1) Sync active transferred Firebase override from server if another device activated it
      const pub = await fetchPublicTransferStatus();
      if (cancelled) return;

      if (pub?.isTransferred && pub.activeFirebaseOverride?.projectId) {
        const remoteId = pub.activeFirebaseOverride.projectId;
        if (remoteId !== activeFirebaseConfig.projectId) {
          try {
            const alreadyReloaded = window.sessionStorage.getItem(SYNC_RELOAD_GUARD_KEY);
            if (alreadyReloaded !== remoteId) {
              window.sessionStorage.setItem(SYNC_RELOAD_GUARD_KEY, remoteId);
              window.localStorage.setItem(
                ACTIVE_FIREBASE_OVERRIDE_KEY,
                JSON.stringify(pub.activeFirebaseOverride)
              );
              window.location.reload();
              return;
            }
          } catch {
            // Ignore storage restrictions
          }
        }
      } else if (pub && !pub.isTransferred && isUsingTransferredFirebaseOverride) {
        try {
          const alreadyReloaded = window.sessionStorage.getItem(SYNC_RELOAD_GUARD_KEY);
          if (alreadyReloaded !== '__default__') {
            window.sessionStorage.setItem(SYNC_RELOAD_GUARD_KEY, '__default__');
            window.localStorage.removeItem(ACTIVE_FIREBASE_OVERRIDE_KEY);
            window.location.reload();
            return;
          }
        } catch {
          // Ignore storage restrictions
        }
      }

      // 2) Check URL query param ?transferClaim=...
      const urlToken = new URLSearchParams(window.location.search).get('transferClaim')?.trim() || '';
      if (urlToken) {
        const claim = await previewTransferClaim(urlToken);
        if (cancelled) return;
        if (claim.ok && claim.valid) {
          setClaimToken(urlToken);
          setPreview(claim);
          setModalOpen(true);
          setShowBanner(true);
          return;
        }
      }

      // 3) Check if currently signed-in user matches pendingOwnerEmail
      if (pub?.isPendingTransfer && auth.currentUser) {
        const claim = await previewTransferClaim('');
        if (cancelled) return;
        if (claim.ok && claim.valid) {
          setClaimToken('');
          setPreview(claim);
          setModalOpen(true);
          setShowBanner(true);
        }
      }
    };

    void runChecks();

    // Also re-check when a user signs in after app boot
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user || cancelled) return;
      const pub = await fetchPublicTransferStatus();
      if (!pub?.isPendingTransfer || cancelled) return;
      const claim = await previewTransferClaim('');
      if (cancelled) return;
      if (claim.ok && claim.valid) {
        setClaimToken('');
        setPreview(claim);
        setModalOpen(true);
        setShowBanner(true);
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  if (!preview || !preview.valid) return null;

  return (
    <>
      {showBanner && !modalOpen && (
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="fixed bottom-20 right-4 z-[9980] inline-flex items-center gap-2 rounded-2xl border border-emerald-400/40 bg-emerald-950/95 px-4 py-2.5 text-xs font-bold text-emerald-100 shadow-2xl backdrop-blur transition hover:bg-emerald-900"
        >
          <Flame className="h-4 w-4 text-amber-300" />
          Set Up Your Firebase (App Transferred)
        </button>
      )}
      <AppTransferSetupModal
        open={modalOpen}
        claimToken={claimToken}
        preview={preview}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
};
