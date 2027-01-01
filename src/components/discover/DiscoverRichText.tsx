import React, { useEffect, useRef, useState } from 'react';
import { ContactRecord } from '../../types';
import { MentionCandidate, searchMentionCandidates } from '../../services/discoverService';
import { VerifiedBadge } from '../VerifiedBadge';

interface RichDiscoverTextProps {
  text: string;
  onClickMention?: (usernameHandle: string) => void;
  onClickHashtag?: (hashtag: string) => void;
  className?: string;
  mentionClassName?: string;
  hashtagClassName?: string;
}

export const RichDiscoverText: React.FC<RichDiscoverTextProps> = ({
  text,
  onClickMention,
  onClickHashtag,
  className = '',
  mentionClassName = 'text-emerald-600 dark:text-[#00A884] font-medium hover:underline cursor-pointer',
  hashtagClassName = 'text-sky-600 dark:text-sky-400 font-medium hover:underline cursor-pointer',
}) => {
  if (!text) return null;
  const regex = /(@[a-zA-Z0-9._]{3,30}|#[a-zA-Z0-9_]{1,32})/g;
  const parts = text.split(regex);

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (part.startsWith('@') && part.length >= 4) {
          return (
            <button
              key={`${idx}-${part}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClickMention?.(part);
              }}
              className={mentionClassName}
            >
              {part}
            </button>
          );
        }
        if (part.startsWith('#') && part.length >= 2) {
          return (
            <button
              key={`${idx}-${part}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClickHashtag?.(part.toLowerCase());
              }}
              className={hashtagClassName}
            >
              {part}
            </button>
          );
        }
        return <React.Fragment key={`${idx}-txt`}>{part}</React.Fragment>;
      })}
    </span>
  );
};

interface MentionAutocompleteInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  currentUid: string;
  contacts?: ContactRecord[];
  blockedUids?: Set<string>;
  placeholder?: string;
  maxLength?: number;
  multiline?: boolean;
  rows?: number;
  disabled?: boolean;
  className?: string;
  dropdownPosition?: 'top' | 'bottom';
  onSubmitEnter?: () => void;
}

export const MentionAutocompleteInput: React.FC<MentionAutocompleteInputProps> = ({
  value,
  onChange,
  currentUid,
  contacts,
  blockedUids,
  placeholder,
  maxLength = 1500,
  multiline = false,
  rows = 3,
  disabled = false,
  className = '',
  dropdownPosition = 'bottom',
  onSubmitEnter,
}) => {
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [activeMention, setActiveMention] = useState<{
    query: string;
    startIdx: number;
    endIdx: number;
  } | null>(null);
  const [candidates, setCandidates] = useState<MentionCandidate[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const detectMentionTrigger = (text: string, caret: number) => {
    const beforeCaret = text.slice(0, caret);
    const match = beforeCaret.match(/(?:^|\s)@([a-zA-Z0-9._]{0,30})$/);
    if (!match) {
      setActiveMention(null);
      setCandidates([]);
      return;
    }
    const queryStr = match[1] || '';
    const atPos = beforeCaret.lastIndexOf(`@${queryStr}`);
    if (atPos < 0) {
      setActiveMention(null);
      return;
    }
    setActiveMention({ query: queryStr, startIdx: atPos, endIdx: caret });
    setSelectedIndex(0);
  };

  useEffect(() => {
    if (!activeMention || !currentUid) {
      setCandidates([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchMentionCandidates({
          queryPrefix: activeMention.query,
          currentUid,
          contacts,
          blockedUids,
        });
        if (!cancelled) {
          setCandidates(res);
          setSelectedIndex(0);
        }
      } catch {
        if (!cancelled) setCandidates([]);
      }
    }, 110);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeMention, currentUid, contacts, blockedUids]);

  const applyCandidate = (cand: MentionCandidate) => {
    if (!activeMention) return;
    const handle = cand.username.startsWith('@') ? cand.username : `@${cand.username}`;
    const prefix = value.slice(0, activeMention.startIdx);
    const suffix = value.slice(activeMention.endIdx);
    const insertText = `${handle} `;
    const nextValue = `${prefix}${insertText}${suffix}`.slice(0, maxLength);
    onChange(nextValue);
    setActiveMention(null);
    setCandidates([]);
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        const nextPos = Math.min(nextValue.length, prefix.length + insertText.length);
        el.focus();
        el.setSelectionRange?.(nextPos, nextPos);
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (candidates.length > 0 && activeMention) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % candidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + candidates.length) % candidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        applyCandidate(candidates[selectedIndex] || candidates[0]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setActiveMention(null);
        setCandidates([]);
        return;
      }
    }
    if (!multiline && e.key === 'Enter' && !e.shiftKey && onSubmitEnter) {
      e.preventDefault();
      onSubmitEnter();
    }
  };

  const dropdownEl =
    activeMention && candidates.length > 0 ? (
      <div
        className={`absolute left-0 right-0 z-40 rounded-xl border border-slate-200 dark:border-[#2A3942] bg-white dark:bg-[#111B21] shadow-xl overflow-hidden ${
          dropdownPosition === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
        }`}
      >
        <div className="px-3 py-1.5 border-b border-slate-100 dark:border-[#222E35] text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8696A0]">
          Mention user
        </div>
        <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-[#222E35]/70">
          {candidates.map((c, idx) => (
            <button
              key={c.uid}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                applyCandidate(c);
              }}
              className={`w-full px-3 py-2 flex items-center gap-2.5 text-left transition-colors ${
                idx === selectedIndex
                  ? 'bg-emerald-50 dark:bg-[#00A884]/15'
                  : 'hover:bg-slate-50 dark:hover:bg-[#202C33]'
              }`}
            >
              {c.avatarUrl ? (
                <img
                  src={c.avatarUrl}
                  alt={c.fullName}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover shrink-0"
                />
              ) : (
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-semibold shrink-0"
                  style={{ backgroundColor: c.avatarColor || '#00A884' }}
                >
                  {c.fullName.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span className="text-xs font-semibold text-slate-900 dark:text-[#E9EDEF] truncate">
                    {c.fullName}
                  </span>
                  {c.verified && <VerifiedBadge size="xs" className="shrink-0" />}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
                  {c.username}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    ) : null;

  return (
    <div className="relative w-full">
      {multiline ? (
        <textarea
          ref={(el) => {
            inputRef.current = el;
          }}
          rows={rows}
          value={value}
          maxLength={maxLength}
          disabled={disabled}
          onChange={(e) => {
            onChange(e.target.value);
            detectMentionTrigger(e.target.value, e.target.selectionStart ?? e.target.value.length);
          }}
          onClick={(e) => {
            const target = e.currentTarget;
            detectMentionTrigger(target.value, target.selectionStart ?? target.value.length);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={className}
        />
      ) : (
        <input
          ref={(el) => {
            inputRef.current = el;
          }}
          type="text"
          value={value}
          maxLength={maxLength}
          disabled={disabled}
          onChange={(e) => {
            onChange(e.target.value);
            detectMentionTrigger(e.target.value, e.target.selectionStart ?? e.target.value.length);
          }}
          onClick={(e) => {
            const target = e.currentTarget;
            detectMentionTrigger(target.value, target.selectionStart ?? target.value.length);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={className}
        />
      )}
      {dropdownEl}
    </div>
  );
};
