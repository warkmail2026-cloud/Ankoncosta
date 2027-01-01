import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  LogOut,
  Phone,
  Upload,
  User,
  AtSign,
  Info,
  AlertCircle,
} from 'lucide-react';
import {
  checkUsernameAvailable,
  completeUserRegistration,
  compressAvatarImage,
  COUNTRY_OPTIONS,
  CountryOption,
  validateLocalPhone,
  validateUsernameInput,
} from '../services/firebaseUserService';
import { Avatar } from './Avatar';
import { BrandLogo } from './BrandLogo';

interface ProfileSetupViewProps {
  uid: string;
  phoneNumber: string;
  email?: string;
  initialFullName?: string;
  initialUsername?: string;
  initialAbout?: string;
  initialAvatarUrl?: string;
  initialAvatarColor?: string;
  appName?: string;
  logoUrl?: string;
  onProfileCompleted: () => Promise<void>;
  onLogout: () => Promise<void>;
}

const AVATAR_COLORS = ['#00A884', '#2563EB', '#7C3AED', '#D97706', '#DB2777', '#059669'];

export const ProfileSetupView: React.FC<ProfileSetupViewProps> = ({
  uid,
  phoneNumber,
  email,
  initialFullName,
  initialUsername,
  initialAbout,
  initialAvatarUrl,
  initialAvatarColor,
  appName,
  logoUrl,
  onProfileCompleted,
  onLogout,
}) => {
  const [fullName, setFullName] = useState((initialFullName || '').trim());
  const [username, setUsername] = useState((initialUsername || '').replace(/^@/, '').trim());
  const [about, setAbout] = useState(
    (initialAbout || '').trim() || `Hey there! I am using ${appName || 'NEXUS CHAT PRO'}.`
  );
  const [selectedCountry, setSelectedCountry] = useState<CountryOption>(COUNTRY_OPTIONS[0]);
  const [localPhone, setLocalPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(initialAvatarUrl || undefined);
  const [avatarColor, setAvatarColor] = useState(initialAvatarColor || AVATAR_COLORS[0]);
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasVerifiedPhone = Boolean(phoneNumber && phoneNumber.trim().length >= 6);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressAvatarImage(file);
      setAvatarUrl(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process profile photo.');
    }
  };

  const handleCheckUsername = async (value: string) => {
    const { valid, clean } = validateUsernameInput(value);
    if (!valid || !clean) {
      setUsernameStatus('idle');
      return;
    }
    setUsernameStatus('checking');
    try {
      const ok = await checkUsernameAvailable(clean, uid);
      setUsernameStatus(ok ? 'available' : 'taken');
    } catch {
      setUsernameStatus('idle');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    const { valid, error: usernameErr } = validateUsernameInput(username);
    if (!valid) {
      setError(usernameErr || 'Please choose a valid username.');
      return;
    }

    let finalPhone = phoneNumber.trim();
    if (!hasVerifiedPhone) {
      const phoneCheck = validateLocalPhone(selectedCountry, localPhone);
      if (!phoneCheck.valid) {
        setError(phoneCheck.error || 'Please enter a valid phone number.');
        return;
      }
      finalPhone = phoneCheck.e164;
    }

    if (!avatarUrl) {
      setError('Please upload a profile photo to complete your registration.');
      return;
    }
    if (!about.trim()) {
      setError('Please enter a short About / Bio.');
      return;
    }

    setSubmitting(true);
    try {
      await completeUserRegistration({
        uid,
        phone: finalPhone,
        email,
        fullName,
        username,
        about,
        avatarUrl,
        avatarColor,
      });
      await onProfileCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save your profile.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-dvh max-h-dvh w-full max-w-full overflow-y-auto overflow-x-hidden ios-scroll safe-x safe-bottom-bar bg-[#0B141A] text-[#E9EDEF] flex flex-col">
      <header className="safe-header-60 px-3 sm:px-6 pb-2 flex items-center justify-between gap-2 border-b border-[#202C33] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <BrandLogo src={logoUrl} alt={appName || 'NEXUS CHAT PRO'} size={26} className="shrink-0" />
          <span className="text-[15px] sm:text-base font-display font-bold truncate">Profile info</span>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8696A0] hover:text-rose-400 px-2.5 py-2 min-h-[40px] rounded-lg whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>Sign out</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-3.5 sm:p-6 min-w-0">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-md rounded-3xl bg-[#111B21] border border-[#222E35] p-4 sm:p-8 space-y-5 shadow-2xl min-w-0"
        >
          <div className="text-center">
            <h1 className="text-xl font-display font-bold">Set up your profile</h1>
            {email && (
              <p className="text-xs text-[#8696A0] mt-1 break-all">
                Verified email: <span className="text-[#25D366] font-medium">{email}</span>
              </p>
            )}
            {hasVerifiedPhone && (
              <p className="text-xs text-[#8696A0] mt-0.5 break-all">
                Phone number: <span className="font-mono text-[#25D366]">{phoneNumber}</span>
              </p>
            )}
          </div>

          {/* Profile Photo Upload */}
          <div className="flex flex-col items-center">
            <div className="relative">
              <Avatar
                name={fullName || 'Friend'}
                src={avatarUrl}
                color={avatarColor}
                size="xl"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Upload profile photo"
                className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-[#25D366] text-[#0B141A] border-2 border-[#111B21] flex items-center justify-center shadow-md hover:bg-[#1ebe5d]"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoUpload}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#202C33] hover:bg-[#2A3942] text-xs font-medium text-[#E9EDEF]"
            >
              <Upload className="w-3.5 h-3.5 text-[#25D366]" />
              <span>{avatarUrl ? 'Change profile photo' : 'Upload profile photo *'}</span>
            </button>

            <div className="flex items-center gap-2 mt-3">
              {AVATAR_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setAvatarColor(c)}
                  aria-label={`Accent ${c}`}
                  className={`w-5 h-5 rounded-full ${
                    avatarColor === c ? 'ring-2 ring-white scale-110' : 'opacity-75'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          {/* Required Fields */}
          <div className="space-y-3.5">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#8696A0] mb-1.5">
                <User className="w-3.5 h-3.5 text-[#25D366]" />
                <span>Full name *</span>
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Type your full name"
                className="w-full h-11 px-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder:text-[#8696A0]/50 focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-[#8696A0]">
                  <AtSign className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Username *</span>
                </label>
                {usernameStatus === 'available' && (
                  <span className="text-[11px] font-medium text-[#25D366] flex items-center gap-1">
                    <Check className="w-3 h-3" /> Available
                  </span>
                )}
                {usernameStatus === 'taken' && (
                  <span className="text-[11px] font-medium text-rose-400">Already taken</span>
                )}
                {usernameStatus === 'checking' && (
                  <span className="text-[11px] text-[#8696A0]">Checking...</span>
                )}
              </div>
              <input
                type="text"
                required
                minLength={3}
                maxLength={30}
                value={username}
                onChange={(e) => {
                  const val = e.target.value.replace(/\s+/g, '');
                  setUsername(val);
                  void handleCheckUsername(val);
                }}
                placeholder="e.g. ankon.costa"
                className="w-full h-11 px-4 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder:text-[#8696A0]/50 focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>

            {!hasVerifiedPhone && (
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-[#8696A0] mb-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>Phone number *</span>
                </label>
                <div className="space-y-2">
                  <div className="relative">
                    <select
                      value={selectedCountry.code}
                      onChange={(e) => {
                        const found = COUNTRY_OPTIONS.find((c) => c.code === e.target.value);
                        if (found) setSelectedCountry(found);
                      }}
                      className="w-full min-w-0 h-11 pl-3.5 pr-9 rounded-xl bg-[#202C33] border border-[#2A3942] text-xs font-medium text-[#E9EDEF] appearance-none truncate focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    >
                      {COUNTRY_OPTIONS.map((c) => (
                        <option key={`${c.code}-${c.dial}`} value={c.code}>
                          {c.name} ({c.dial})
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#8696A0] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="h-11 px-2.5 sm:px-3 rounded-xl bg-[#202C33] border border-[#2A3942] flex items-center justify-center text-xs font-mono font-semibold text-[#25D366] shrink-0 tabular-nums">
                      {selectedCountry.dial}
                    </div>
                    <input
                      type="tel"
                      inputMode="tel"
                      required
                      value={localPhone}
                      onChange={(e) => setLocalPhone(e.target.value)}
                      placeholder={selectedCountry.example}
                      className="flex-1 min-w-0 w-full h-11 px-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm font-mono tabular-nums text-[#E9EDEF] placeholder:text-[#8696A0]/50 focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                    />
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#8696A0] mb-1.5">
                <Info className="w-3.5 h-3.5 text-[#25D366]" />
                <span>About / Bio *</span>
              </label>
              <textarea
                rows={2}
                required
                maxLength={160}
                value={about}
                onChange={(e) => setAbout(e.target.value)}
                placeholder="Share a quick bio..."
                className="w-full p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] text-sm text-[#E9EDEF] placeholder:text-[#8696A0]/50 focus:outline-none focus:ring-2 focus:ring-[#25D366] resize-none"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 flex items-start gap-2 text-xs text-rose-300"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || usernameStatus === 'taken'}
            className="w-full h-12 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] disabled:opacity-50 text-[#0B141A] text-sm font-semibold transition-colors"
          >
            {submitting ? 'Creating profile...' : 'Save & Continue to Chats'}
          </button>
        </form>
      </main>
    </div>
  );
};

