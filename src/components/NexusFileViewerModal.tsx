import React, { useState } from 'react';
import { 
  FileText, 
  Image as ImageIcon, 
  Film, 
  Music, 
  Download, 
  Eye, 
  AlertCircle, 
  CheckCircle2, 
  Loader2, 
  X,
  ExternalLink
} from 'lucide-react';
import { uploadChatMediaFile } from '../services/chatMediaService';

export interface NexusFileItem {
  name: string;
  url: string;
  size?: number;
  type?: 'image' | 'video' | 'audio' | 'document' | 'other';
  contentType?: string;
  createdAtMs?: number;
}

interface NexusFileViewerModalProps {
  open: boolean;
  file: NexusFileItem | null;
  onClose: () => void;
}

export const NexusFileViewerModal: React.FC<NexusFileViewerModalProps> = ({ open, file, onClose }) => {
  if (!open || !file) return null;

  const fileType = file.type || determineFileType(file.name, file.contentType);
  const isImage = fileType === 'image';
  const isVideo = fileType === 'video';
  const isAudio = fileType === 'audio';
  const isPdf = file.name.toLowerCase().endsWith('.pdf') || file.contentType === 'application/pdf';

  return (
    <div className="fixed inset-0 z-[1700] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-fade-in" onClick={onClose}>
      <div 
        className="relative w-full max-w-4xl max-h-[90vh] bg-[#111B21] border border-[#2A3942] rounded-3xl shadow-2xl overflow-hidden flex flex-col text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2A3942] bg-[#1F2C34]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-[#2A3942] text-[#25D366]">
              {isImage ? <ImageIcon className="w-5 h-5" /> :
               isVideo ? <Film className="w-5 h-5" /> :
               isAudio ? <Music className="w-5 h-5" /> : <FileText className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">{file.name}</h3>
              <p className="text-[11px] text-slate-400 font-mono">
                {file.size ? `${(file.size / (1024 * 1024)).toFixed(2)} MB` : 'Secure Cloud Storage'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={file.url}
              target="_blank"
              rel="noopener noreferrer"
              download={file.name}
              className="px-3 py-2 bg-[#25D366] hover:bg-[#22bf5b] text-slate-950 font-bold text-xs rounded-xl flex items-center gap-2 transition-all shadow-md"
            >
              <Download className="w-4 h-4" /> Download
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white rounded-xl bg-[#2A3942]/50 hover:bg-[#2A3942] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-black/40 min-h-[350px]">
          {isImage && (
            <img
              src={file.url}
              alt={file.name}
              className="max-w-full max-h-[65vh] object-contain rounded-2xl shadow-xl"
              referrerPolicy="no-referrer"
            />
          )}

          {isVideo && (
            <video
              src={file.url}
              controls
              autoPlay
              className="max-w-full max-h-[65vh] rounded-2xl shadow-xl"
            />
          )}

          {isAudio && (
            <div className="p-8 bg-[#1F2C34] rounded-2xl border border-[#2A3942] text-center space-y-4 w-full max-w-md">
              <Music className="w-12 h-12 text-[#25D366] mx-auto animate-bounce" />
              <div className="text-sm font-medium">{file.name}</div>
              <audio src={file.url} controls className="w-full" />
            </div>
          )}

          {!isImage && !isVideo && !isAudio && (
            <div className="p-8 bg-[#1F2C34] rounded-2xl border border-[#2A3942] text-center space-y-4 w-full max-w-md">
              <FileText className="w-16 h-16 text-[#25D366] mx-auto" />
              <div className="text-sm font-bold">{file.name}</div>
              <p className="text-xs text-slate-400">
                Ready for secure preview or download from Firebase Storage.
              </p>
              <a
                href={file.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#25D366] text-slate-950 font-bold text-xs rounded-xl shadow-lg hover:bg-[#22bf5b] transition-colors"
              >
                <ExternalLink className="w-4 h-4" /> Open / Download File
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export function determineFileType(filename: string, contentType?: string): 'image' | 'video' | 'audio' | 'document' | 'other' {
  const name = filename.toLowerCase();
  if (contentType?.startsWith('image/') || /\.(png|jpg|jpeg|gif|webp|svg|bmp)$/.test(name)) return 'image';
  if (contentType?.startsWith('video/') || /\.(mp4|webm|mov|avi|mkv)$/.test(name)) return 'video';
  if (contentType?.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|oga)$/.test(name)) return 'audio';
  if (contentType?.includes('pdf') || contentType?.includes('word') || contentType?.includes('sheet') || /\.(pdf|doc|docx|txt|xls|xlsx|ppt|pptx)$/.test(name)) return 'document';
  return 'other';
}
