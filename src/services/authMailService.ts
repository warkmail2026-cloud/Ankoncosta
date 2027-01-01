import { sendPasswordResetEmail } from 'firebase/auth';
import { auth, buildSafeActionCodeSettings } from '../firebase';
import { apiFetch } from './apiClient';

export interface AuthMailStatusResponse {
  ok: boolean;
  appName: string;
  emailSenderName: string;
  emailTransportConfigured: boolean;
  provider: 'gmail_smtp' | 'custom_smtp' | 'resend' | 'none';
  fromAddressMasked: string | null;
  firebaseAdminReady: boolean;
  brandedResetReady: boolean;
}

export interface BrandedPasswordResetResult {
  deliveredBy: 'server_branded' | 'firebase_client';
  appName: string;
  purpose: string;
  provider?: string;
}

export async function fetchAuthMailStatus(): Promise<AuthMailStatusResponse | null> {
  try {
    const res = await apiFetch('/api/auth/mail-status', {
      method: 'GET',
      withAuth: false,
      silent: true,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as AuthMailStatusResponse;
    return data.ok ? data : null;
  } catch {
    return null;
  }
}

export async function sendBrandedPasswordReset(
  emailRaw: string,
  fallbackBrand = 'NEXUS CHAT PRO'
): Promise<BrandedPasswordResetResult> {
  const cleanEmail = emailRaw.trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    throw new Error('Please enter a valid Gmail or email address.');
  }

  let serverAppName = fallbackBrand.trim() || 'NEXUS CHAT PRO';
  let serverPurpose = 'Account Password Reset';

  try {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const res = await apiFetch('/api/auth/forgot-password', {
      method: 'POST',
      withAuth: false,
      silent: true,
      body: JSON.stringify({
        email: cleanEmail,
        origin,
      }),
    });

    const payload = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      mode?: 'server_branded' | 'firebase_client';
      appName?: string;
      purpose?: string;
      provider?: string;
      error?: string;
    };

    if (res.status === 400 || res.status === 429) {
      throw new Error(payload.error || 'Unable to send password reset link right now.');
    }

    if (payload.appName) serverAppName = payload.appName;
    if (payload.purpose) serverPurpose = payload.purpose;

    if (res.ok && payload.mode === 'server_branded') {
      return {
        deliveredBy: 'server_branded',
        appName: serverAppName,
        purpose: serverPurpose,
        provider: payload.provider,
      };
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Too many password reset') ||
        err.message.includes('valid Gmail'))
    ) {
      throw err;
    }
    // Fall through to Firebase Client SDK sendPasswordResetEmail
  }

  auth.useDeviceLanguage();
  await sendPasswordResetEmail(auth, cleanEmail, buildSafeActionCodeSettings());
  return {
    deliveredBy: 'firebase_client',
    appName: serverAppName,
    purpose: serverPurpose,
  };
}
