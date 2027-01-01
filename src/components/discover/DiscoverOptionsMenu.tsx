import React, { useEffect, useState } from 'react';
import {
  Ban,
  Bookmark,
  Check,
  Copy,
  Edit3,
  EyeOff,
  Flag,
  Loader2,
  MessageSquareOff,
  Send,
  ThumbsDown,
  Trash2,
  VolumeX,
  X,
} from 'lucide-react';
import { ContactRecord } from '../../types';
import { MentionAutocompleteInput } from './DiscoverRichText';
import { useSafeBackdropDismiss } from '../../hooks/useSafeBackdropDismiss';

export interface DiscoverOptionsTarget {
  kind: 'post' | 'video';
  id: string;
  authorUid: string;
  authorName: string;
  authorUsername: string;
  caption: string;
  visibility: 'public' | 'followers';
  category?: string;
  tags: string[];
  isSaved: boolean;
  commentsDisabled?: boolean;
}

interface DiscoverOptionsMenuProps {
  target: DiscoverOptionsTarget | null;
  currentUid: string;
  isMutedAuthor: boolean;
  isBlockedAuthor: boolean;
  onClose: () => void;
  onToggleSave: () => void;
  onCopyLink: () => void;
  onShareToChat: () => void;
  onHide: () => void;
  onNotInterested: () => void;
  onToggleMuteAuthor: () => void;
  onBlockAuthor: () => void;
  onReport: () => void;
  onOpenEdit?: () => void;
  onToggleCommentsDisabled?: () => void;
  onDelete?: () => void;
}

export const DiscoverOptionsMenu: React.FC<DiscoverOptionsMenuProps> = ({
  target,
  currentUid,
  isMutedAuthor,
  isBlockedAuthor,
  onClose,
  onToggleSave,
  onCopyLink,
  onShareToChat,
  onHide,
  onNotInterested,
  onToggleMuteAuthor,
  onBlockAuthor,
  onReport,
  onOpenEdit,
  onToggleCommentsDisabled,
  onDelete,
}) => {
  const {
    onBackdropPointerDown,
    onBackdropPointerMove,
    onBackdropPointerCancel,
    onBackdropClick,
    onBackdropContextMenu,
  } = useSafeBackdropDismiss(Boolean(target), onClose, 280);
  if (!target) return null;
  const isOwner = target.authorUid === currentUid;
  const itemLabel = target.kind === 'video' ? 'Reel' : 'Post';

  return (
    <div
      data-no-ripple="true"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onPointerDown={onBackdropPointerDown}
      onPointerMove={onBackdropPointerMove}
      onPointerCancel={onBackdropPointerCancel}
      onClick={onBackdropClick}
      onContextMenu={onBackdropContextMenu}
    >
      <div
        data-no-ripple="true"
        data-no-sink="true"
        className="w-full sm:max-w-sm bg-white dark:bg-[#111B21] rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-[#222E35] shadow-2xl overflow-hidden"
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#222E35] flex items-center justify-between">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
              {itemLabel} options
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#8696A0] truncate">
              {target.authorName} · {target.authorUsername}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-slate-500 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33]"
            aria-label="Close options"
          >
            <X size={18} />
          </button>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-[#222E35]/80 text-sm">
          <button
            type="button"
            onClick={() => {
              onToggleSave();
              onClose();
            }}
            className="w-full px-4 py-3 flex items-center gap-3 text-left text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-50 dark:hover:bg-[#202C33]"
          >
            <Bookmark
              size={18}
              className={target.isSaved ? 'text-amber-500 fill-amber-500' : 'text-slate-500 dark:text-[#8696A0]'}
            />
            <span className="font-medium">
              {target.isSaved ? `Remove from Saved` : `Save ${itemLabel}`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onCopyLink();
              onClose();
            }}
            className="w-full px-4 py-3 flex items-center gap-3 text-left text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-50 dark:hover:bg-[#202C33]"
          >
            <Copy size={18} className="text-slate-500 dark:text-[#8696A0]" />
            <span className="font-medium">Copy link</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onShareToChat();
              onClose();
            }}
            className="w-full px-4 py-3 flex items-center gap-3 text-left text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-50 dark:hover:bg-[#202C33]"
          >
            <Send size={18} className="text-emerald-600 dark:text-[#00A884]" />
            <span className="font-medium">Send to Nexus Chat</span>
          </button>

          {isOwner ? (
            <>
              {onOpenEdit && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenEdit();
                  }}
                  className="w-full px-4 py-3 flex items-center gap-3 text-left text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-50 dark:hover:bg-[#202C33]"
                >
                  <Edit3 size={18} className="text-sky-600 dark:text-sky-400" />
                  <span className="font-medium">Edit {itemLabel}</span>
                </button>
              )}
              {onToggleCommentsDisabled && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleCommentsDisabled();
                    onClose();
                  }}
                  className="w-full px-4 py-3 flex items-center gap-3 text-left text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-50 dark:hover:bg-[#202C33]"
                >
                  <MessageSquareOff size={18} className="text-slate-500 dark:text-[#8696A0]" />
                  <span className="font-medium">
                    {target.commentsDisabled ? 'Turn on commenting' : 'Turn off commenting'}
                  </span>
                </button>
              )}
              {onDelete && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onDelete();
                  }}
                  className="w-full px-4 py-3 flex items-center gap-3 text-left text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                >
                  <Trash2 size={18} />
                  <span className="font-semibold">Delete {itemLabel}</span>
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  onNotInterested();
                  onClose();
                }}
                className="w-full px-4 py-3 flex items-center gap-3 text-left text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-50 dark:hover:bg-[#202C33]"
              >
                <ThumbsDown size={18} className="text-slate-500 dark:text-[#8696A0]" />
                <div>
                  <div className="font-medium">Not interested</div>
                  <div className="text-[11px] text-slate-500 dark:text-[#8696A0]">
                    Show fewer {itemLabel.toLowerCase()}s like this
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onHide();
                  onClose();
                }}
                className="w-full px-4 py-3 flex items-center gap-3 text-left text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-50 dark:hover:bg-[#202C33]"
              >
                <EyeOff size={18} className="text-slate-500 dark:text-[#8696A0]" />
                <span className="font-medium">Hide {itemLabel.toLowerCase()}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleMuteAuthor();
                  onClose();
                }}
                className="w-full px-4 py-3 flex items-center gap-3 text-left text-slate-800 dark:text-[#E9EDEF] hover:bg-slate-50 dark:hover:bg-[#202C33]"
              >
                <VolumeX size={18} className="text-amber-600 dark:text-amber-400" />
                <span className="font-medium">
                  {isMutedAuthor ? `Unmute ${target.authorUsername}` : `Mute ${target.authorUsername}`}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onReport();
                }}
                className="w-full px-4 py-3 flex items-center gap-3 text-left text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
              >
                <Flag size={18} />
                <span className="font-semibold">Report {itemLabel}</span>
              </button>

              {!isBlockedAuthor && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onBlockAuthor();
                  }}
                  className="w-full px-4 py-3 flex items-center gap-3 text-left text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                >
                  <Ban size={18} />
                  <span className="font-semibold">Block {target.authorName}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

interface EditDiscoverContentModalProps {
  open: boolean;
  kind: 'post' | 'video';
  initialCaption: string;
  initialVisibility: 'public' | 'followers';
  initialCommentsDisabled: boolean;
  initialCategory?: string;
  categories?: string[];
  currentUid: string;
  contacts?: ContactRecord[];
  blockedUids?: Set<string>;
  onClose: () => void;
  onSave: (patch: {
    caption: string;
    visibility: 'public' | 'followers';
    commentsDisabled: boolean;
    category?: string;
  }) => Promise<void>;
}

export const EditDiscoverContentModal: React.FC<EditDiscoverContentModalProps> = ({
  open,
  kind,
  initialCaption,
  initialVisibility,
  initialCommentsDisabled,
  initialCategory,
  categories,
  currentUid,
  contacts,
  blockedUids,
  onClose,
  onSave,
}) => {
  const [caption, setCaption] = useState(initialCaption);
  const [visibility, setVisibility] = useState<'public' | 'followers'>(initialVisibility);
  const [commentsDisabled, setCommentsDisabled] = useState(initialCommentsDisabled);
  const [category, setCategory] = useState(initialCategory || 'Entertainment');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setCaption(initialCaption);
      setVisibility(initialVisibility);
      setCommentsDisabled(initialCommentsDisabled);
      setCategory(initialCategory || 'Entertainment');
      setError('');
    }
  }, [open, initialCaption, initialVisibility, initialCommentsDisabled, initialCategory]);

  if (!open) return null;

  const handleSubmit = async () => {
    setSaving(true);
    setError('');
    try {
      await onSave({
        caption: caption.trim(),
        visibility,
        commentsDisabled,
        category: kind === 'video' ? category : undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#111B21] border border-slate-200 dark:border-[#222E35] rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#222E35] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-[#E9EDEF]">
            Edit {kind === 'video' ? 'Reel' : 'Post'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-500 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {error && (
            <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-[#8696A0] mb-1">
              Caption (type @ to mention, # for hashtags)
            </label>
            <MentionAutocompleteInput
              multiline
              rows={4}
              maxLength={1500}
              value={caption}
              onChange={setCaption}
              currentUid={currentUid}
              contacts={contacts}
              blockedUids={blockedUids}
              placeholder="Write a caption..."
              className="w-full rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] px-3 py-2 text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none focus:border-emerald-500 dark:focus:border-[#00A884] resize-none"
            />
          </div>

          {kind === 'video' && categories && categories.length > 0 && (
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-[#8696A0] mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] px-3 py-2 text-sm text-slate-900 dark:text-[#E9EDEF] focus:outline-none"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-[#8696A0] mb-1">
                Visibility
              </label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'public' | 'followers')}
                className="w-full rounded-xl bg-slate-100 dark:bg-[#202C33] border border-slate-200 dark:border-[#2A3942] px-3 py-2 text-xs text-slate-900 dark:text-[#E9EDEF]"
              >
                <option value="public">Public (Explore)</option>
                <option value="followers">Followers only</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 dark:text-[#8696A0] mb-1">
                Comments
              </label>
              <button
                type="button"
                onClick={() => setCommentsDisabled((prev) => !prev)}
                className={`w-full rounded-xl border px-3 py-2 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  commentsDisabled
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
                    : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-[#00A884]'
                }`}
              >
                <MessageSquareOff size={14} />
                {commentsDisabled ? 'Comments Off' : 'Comments On'}
              </button>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-[#8696A0] hover:bg-slate-100 dark:hover:bg-[#202C33]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSubmit}
              className="px-4 py-2 rounded-xl bg-emerald-600 dark:bg-[#00A884] text-white dark:text-[#111B21] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              Save Changes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
