import React, { useRef, useState } from 'react';
import { Camera, X, Send, Image as ImageIcon, Clock, Shield } from 'lucide-react';
import { Conversation, StoryExpirationHours, StoryPrivacyOption } from '../types';

interface CameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  conversations: Conversation[];
  onShareToStatus: (
    caption: string,
    bgColor: string,
    file?: File,
    options?: {
      durationHours: StoryExpirationHours;
      privacy: StoryPrivacyOption;
    }
  ) => Promise<void> | void;
  onShareToChat: (conversationId: string, caption: string, file?: File) => Promise<void> | void;
}

const CAMERA_SCENES = [
  { id: 'scene1', label: 'Evening Street', bg: 'from-amber-700 via-slate-900 to-emerald-950' },
  { id: 'scene2', label: 'Studio Emerald', bg: 'from-[#005C4B] via-[#0B141A] to-[#111B21]' },
  { id: 'scene3', label: 'Golden Hour', bg: 'from-orange-600 via-rose-900 to-slate-950' },
];

export const CameraModal: React.FC<CameraModalProps> = ({
  isOpen,
  onClose,
  conversations,
  onShareToStatus,
  onShareToChat,
}) => {
  const [selectedScene, setSelectedScene] = useState(CAMERA_SCENES[0]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [captured, setCaptured] = useState(false);
  const [caption, setCaption] = useState('');
  const [target, setTarget] = useState<'status' | string>('status');
  const [durationHours, setDurationHours] = useState<StoryExpirationHours>(24);
  const [privacy, setPrivacy] = useState<StoryPrivacyOption>('Everyone');
  const [sending, setSending] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const isVideo = Boolean(selectedFile?.type.startsWith('video/'));

  const resetModal = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setCaptured(false);
    setCaption('');
    setDurationHours(24);
    setPrivacy('Everyone');
    setSending(false);
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setCaptured(true);
  };

  const handleSend = async () => {
    if (sending) return;
    setSending(true);
    try {
      const finalCaption = caption.trim() || (selectedFile ? '' : `Shared ${selectedScene.label}`);
      if (target === 'status') {
        await onShareToStatus(
          finalCaption || (selectedFile ? '' : 'New status update'),
          '#005C4B',
          selectedFile || undefined,
          { durationHours, privacy }
        );
      } else {
        await onShareToChat(target, finalCaption, selectedFile || undefined);
      }
      resetModal();
      onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between text-white">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={handleFilePicked}
        className="hidden"
      />

      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-3 safe-x bg-black/40 shrink-0">
        <button
          type="button"
          onClick={() => {
            resetModal();
            onClose();
          }}
          aria-label="Close camera"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-white/10 transition-colors"
        >
          <X className="w-6 h-6" />
        </button>
        <span className="text-sm font-medium tracking-wide text-white/90">
          {captured ? 'Add a caption' : 'Camera & Gallery'}
        </span>
        <div className="w-11" />
      </div>

      {/* Viewfinder */}
      <div className="relative flex-1 mx-4 my-2 rounded-3xl overflow-hidden border border-white/10 flex items-center justify-center">
        {previewUrl ? (
          isVideo ? (
            <video
              src={previewUrl}
              controls
              playsInline
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <img
              src={previewUrl}
              alt="Selected capture"
              className="w-full h-full object-contain bg-black"
            />
          )
        ) : (
          <>
            <div className={`absolute inset-0 bg-gradient-to-br ${selectedScene.bg} transition-all duration-300`} />
            <div className="relative z-10 text-center px-6">
              <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/20">
                {captured ? <ImageIcon className="w-9 h-9 text-[#25D366]" /> : <Camera className="w-9 h-9 text-white/90" />}
              </div>
              <p className="text-lg font-display font-semibold">{selectedScene.label}</p>
              <p className="text-sm text-white/70 mt-1">
                {captured
                  ? 'Ready to post to Updates or Chats'
                  : 'Choose Gallery to upload a real photo or video'}
              </p>
            </div>
          </>
        )}

        {/* Scene Switcher */}
        {!captured && (
          <div className="absolute bottom-4 left-0 right-0 flex justify-center gap-2 px-4">
            {CAMERA_SCENES.map((scene) => (
              <button
                key={scene.id}
                type="button"
                onClick={() => setSelectedScene(scene)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                  selectedScene.id === scene.id
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-black/50 text-white/80 hover:bg-black/70'
                }`}
              >
                {scene.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="p-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] safe-x bg-black/60 shrink-0">
        {!captured ? (
          <div className="flex items-center justify-center gap-4 sm:gap-8">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-w-[44px] min-h-[44px] px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium flex items-center gap-2"
            >
              <ImageIcon className="w-4 h-4 text-[#25D366]" />
              Gallery
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Capture photo or video"
              className="w-16 h-16 rounded-full border-4 border-white flex items-center justify-center active:scale-95 transition-transform"
            >
              <span className="w-12 h-12 rounded-full bg-white" />
            </button>
            <button
              type="button"
              onClick={() => {
                setTarget('status');
                setCaptured(true);
              }}
              className="min-w-[44px] min-h-[44px] px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium"
            >
              Text Note
            </button>
          </div>
        ) : (
          <div className="max-w-lg mx-auto space-y-3">
            {target === 'status' && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#25D366]" />
                  {([24, 48, 72] as const).map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      onClick={() => setDurationHours(hrs)}
                      className={`px-2.5 py-1 rounded-full font-semibold ${
                        durationHours === hrs
                          ? 'bg-[#25D366] text-[#0B141A]'
                          : 'bg-white/10 text-white/80'
                      }`}
                    >
                      {hrs}h
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-[#25D366]" />
                  <select
                    value={privacy}
                    onChange={(e) => setPrivacy(e.target.value as StoryPrivacyOption)}
                    className="px-2.5 py-1 rounded-full bg-[#202C33] text-white border border-white/15 focus:outline-none"
                  >
                    <option value="Everyone">Everyone</option>
                    <option value="My contacts">My contacts</option>
                  </select>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setTarget('status')}
                className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  target === 'status'
                    ? 'bg-[#25D366] text-[#0B141A]'
                    : 'bg-white/10 text-white/80'
                }`}
              >
                My Status
              </button>
              {conversations.slice(0, 8).map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setTarget(conv.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    target === conv.id
                      ? 'bg-[#25D366] text-[#0B141A]'
                      : 'bg-white/10 text-white/80'
                  }`}
                >
                  {conv.name}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Add a caption..."
                className="flex-1 min-w-0 h-11 px-4 rounded-full bg-[#202C33] text-sm text-white placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#25D366]"
              />
              <button
                type="button"
                disabled={sending}
                onClick={handleSend}
                aria-label="Send capture"
                className="w-11 h-11 rounded-full bg-[#25D366] text-[#0B141A] flex items-center justify-center hover:bg-[#1ebe5d] transition-colors shrink-0 disabled:opacity-50"
              >
                <Send className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
