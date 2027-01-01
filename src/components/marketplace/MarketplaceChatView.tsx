import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Ban,
  Check,
  CheckCheck,
  ExternalLink,
  Flag,
  ImagePlus,
  Loader2,
  MessageCircle,
  MoreVertical,
  Package,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Store,
  X,
} from 'lucide-react';
import type {
  BlockedUserRecord,
  MarketplaceChatContextMeta,
  MarketplaceChatProductMeta,
  Message,
} from '../../types';
import type { MarketplaceCurrency, MarketplaceProduct } from '../../types/marketplace';
import {
  blockUserInFirestore,
  ensurePrivateChat,
  getPrivateChatId,
  markPrivateMessagesStatus,
  sendChatMessage,
  subscribeBlockedByOthers,
  subscribeBlockedUsers,
  subscribeLatestMessages,
  subscribePeerPresence,
  subscribePrivateChats,
  subscribeUserChatEntries,
  unblockUserInFirestore,
  upsertUserChatPreferences,
  type PeerPresenceDoc,
  type PrivateChatDoc,
  type UserChatEntryDoc,
} from '../../services/chatService';
import { submitReportToFirestore } from '../../services/firebaseUserService';
import { compressMarketplaceImage, formatMarketplacePrice } from '../../services/marketplaceService';

export interface MarketplaceChatLaunchTarget {
  peerUid: string;
  peerName: string;
  peerAvatar?: string;
  sellerId?: string;
  storeName?: string;
  verifiedSeller?: boolean;
  roleLabel?: 'Verified Seller' | 'Buyer' | 'Support';
  contextText?: string;
  product?: MarketplaceChatProductMeta | null;
  orderContext?: {
    orderId: string;
    groupId?: string;
    storeName?: string;
  } | null;
}

interface MarketplaceChatViewProps {
  currentUser: {
    uid: string;
    name: string;
    avatar?: string;
  };
  initialTarget?: MarketplaceChatLaunchTarget | null;
  catalogProducts: MarketplaceProduct[];
  currency: MarketplaceCurrency;
  exchangeRate: number;
  onBack: () => void;
  onOpenProduct: (productId: string) => void;
  onOpenStore: (sellerId: string) => void;
  onOpenInMessenger?: (target: { uid: string; name: string; contextText?: string }) => void;
  onToast: (msg: string) => void;
}

interface InboxConversationItem {
  chatId: string;
  peerUid: string;
  peerName: string;
  peerAvatar?: string;
  lastMessageText: string;
  lastMessageTimeMs: number;
  lastMessageIsMe: boolean;
  lastMessageStatus: 'sent' | 'delivered' | 'read';
  unreadCount: number;
  isMarketplace: boolean;
  marketplaceContext?: MarketplaceChatContextMeta | null;
}

function formatClock(ms?: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export const MarketplaceChatView: React.FC<MarketplaceChatViewProps> = ({
  currentUser,
  initialTarget,
  catalogProducts,
  currency,
  exchangeRate,
  onBack,
  onOpenProduct,
  onOpenStore,
  onOpenInMessenger,
  onToast,
}) => {
  const [privateChats, setPrivateChats] = useState<PrivateChatDoc[]>([]);
  const [userEntries, setUserEntries] = useState<Record<string, UserChatEntryDoc>>({});
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserRecord[]>([]);
  const [blockedByOthers, setBlockedByOthers] = useState<Set<string>>(new Set());

  const [selectedPeer, setSelectedPeer] = useState<{
    uid: string;
    name: string;
    avatar?: string;
    sellerId?: string;
    storeName?: string;
    verifiedSeller?: boolean;
    roleLabel?: string;
    orderContext?: { orderId: string; groupId?: string; storeName?: string } | null;
    product?: MarketplaceChatProductMeta | null;
  } | null>(() =>
    initialTarget
      ? {
          uid: initialTarget.peerUid,
          name: initialTarget.storeName || initialTarget.peerName,
          avatar: initialTarget.peerAvatar,
          sellerId: initialTarget.sellerId,
          storeName: initialTarget.storeName,
          verifiedSeller: initialTarget.verifiedSeller,
          roleLabel: initialTarget.roleLabel,
          orderContext: initialTarget.orderContext || null,
          product: initialTarget.product || null,
        }
      : null
  );

  // Sync if initialTarget changes while mounted (keyed by primitive values to prevent unnecessary resets)
  const initialTargetKey = initialTarget
    ? `${initialTarget.peerUid}::${initialTarget.product?.productId || ''}::${initialTarget.orderContext?.orderId || ''}`
    : '';
  useEffect(() => {
    if (!initialTarget) return;
    setSelectedPeer({
      uid: initialTarget.peerUid,
      name: initialTarget.storeName || initialTarget.peerName,
      avatar: initialTarget.peerAvatar,
      sellerId: initialTarget.sellerId,
      storeName: initialTarget.storeName,
      verifiedSeller: initialTarget.verifiedSeller,
      roleLabel: initialTarget.roleLabel,
      orderContext: initialTarget.orderContext || null,
      product: initialTarget.product || null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTargetKey]);

  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [peerPresence, setPeerPresence] = useState<PeerPresenceDoc | null>(null);
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [inboxFilter, setInboxFilter] = useState<'all' | 'marketplace'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Suspicious activity or misleading item');
  const [submittingReport, setSubmittingReport] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const autoSharedKeyRef = useRef<string>('');
  const ensuredChatIdsRef = useRef<Set<string>>(new Set());

  // Subscribe to real NEXUS CHAT PRO private conversations & unread metadata
  useEffect(() => {
    if (!currentUser.uid) return;
    const unsubChats = subscribePrivateChats(currentUser.uid, setPrivateChats);
    const unsubEntries = subscribeUserChatEntries(currentUser.uid, setUserEntries);
    const unsubBlocked = subscribeBlockedUsers(currentUser.uid, setBlockedUsers);
    const unsubBlockedBy = subscribeBlockedByOthers(currentUser.uid, setBlockedByOthers);
    return () => {
      unsubChats();
      unsubEntries();
      unsubBlocked();
      unsubBlockedBy();
    };
  }, [currentUser.uid]);

  const blockedUidSet = useMemo(
    () => new Set(blockedUsers.map((b) => b.blockedUid)),
    [blockedUsers]
  );

  const inboxItems = useMemo<InboxConversationItem[]>(() => {
    const list: InboxConversationItem[] = [];
    for (const chat of privateChats) {
      const otherUid = chat.participantIds.find((p) => p !== currentUser.uid);
      if (!otherUid) continue;
      const entry = userEntries[chat.id];
      if (entry?.deletedAtMs && entry.deletedAtMs >= (chat.lastMessageAtMs || 0)) {
        continue;
      }
      const peerName =
        chat.marketplaceContext?.storeName ||
        chat.participantNames?.[otherUid] ||
        'NEXUS User';
      const peerAvatar = chat.participantAvatars?.[otherUid] || undefined;
      const unreadCount = Math.max(0, entry?.unreadCount || 0);
      const isMarketplace = Boolean(
        chat.marketplaceContext?.isMarketplace ||
          chat.lastMessageType === 'product_share' ||
          chat.lastMessageText?.startsWith('Product:')
      );
      list.push({
        chatId: chat.id,
        peerUid: otherUid,
        peerName,
        peerAvatar,
        lastMessageText: chat.lastMessageText || 'Conversation started',
        lastMessageTimeMs: chat.lastMessageAtMs || 0,
        lastMessageIsMe: chat.lastMessageSenderId === currentUser.uid,
        lastMessageStatus: chat.lastMessageStatus || 'sent',
        unreadCount,
        isMarketplace,
        marketplaceContext: chat.marketplaceContext || null,
      });
    }
    return list.sort((a, b) => b.lastMessageTimeMs - a.lastMessageTimeMs);
  }, [privateChats, userEntries, currentUser.uid]);

  const filteredInbox = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return inboxItems.filter((item) => {
      if (inboxFilter === 'marketplace' && !item.isMarketplace) return false;
      if (!q) return true;
      return (
        item.peerName.toLowerCase().includes(q) ||
        item.lastMessageText.toLowerCase().includes(q) ||
        (item.marketplaceContext?.lastProductName || '').toLowerCase().includes(q)
      );
    });
  }, [inboxItems, inboxFilter, searchTerm]);

  const activeChatId = useMemo(() => {
    if (!selectedPeer || !currentUser.uid || selectedPeer.uid === currentUser.uid) return '';
    return getPrivateChatId(currentUser.uid, selectedPeer.uid);
  }, [selectedPeer, currentUser.uid]);

  const activeChatDoc = useMemo(
    () => privateChats.find((c) => c.id === activeChatId) || null,
    [privateChats, activeChatId]
  );

  const isSelfPeer = Boolean(selectedPeer && selectedPeer.uid === currentUser.uid);
  const isBlockedByMe = Boolean(selectedPeer && blockedUidSet.has(selectedPeer.uid));
  const isBlockedByPeer = Boolean(selectedPeer && blockedByOthers.has(selectedPeer.uid));

  const activeClearedAtMs = activeChatId ? userEntries[activeChatId]?.clearedAtMs || 0 : 0;
  const activeUnreadCount = activeChatId ? userEntries[activeChatId]?.unreadCount || 0 : 0;
  const activeManualUnread = activeChatId ? Boolean(userEntries[activeChatId]?.manualUnread) : false;
  const activeUnreadRef = useRef<{ count: number; manual: boolean }>({ count: 0, manual: false });
  useEffect(() => {
    activeUnreadRef.current = { count: activeUnreadCount, manual: activeManualUnread };
  }, [activeUnreadCount, activeManualUnread]);

  // Ensure private chat doc + subscribe to live messages & presence
  useEffect(() => {
    if (!selectedPeer || !activeChatId || isSelfPeer) {
      setMessages([]);
      setPeerPresence(null);
      setLoadingMessages(false);
      return;
    }

    setLoadingMessages(true);
    let cancelled = false;

    const cleanHandle =
      selectedPeer.name
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 20) || 'user';

    if (!ensuredChatIdsRef.current.has(activeChatId)) {
      ensuredChatIdsRef.current.add(activeChatId);
      void ensurePrivateChat(
        {
          id: currentUser.uid,
          uid: currentUser.uid,
          name: currentUser.name || 'Nexus User',
          username: `@${(currentUser.name || 'user').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'user'}`,
          avatar: currentUser.avatar || '',
          avatarColor: '#25D366',
          about: 'NEXUS Marketplace Member',
          phone: '',
          email: '',
        },
        {
          uid: selectedPeer.uid,
          fullName: selectedPeer.name,
          username: `@${cleanHandle}`,
          usernameLower: cleanHandle,
          avatarUrl: selectedPeer.avatar,
          avatarColor: '#F85606',
          about: selectedPeer.storeName ? `${selectedPeer.storeName} · NEXUS Seller` : 'NEXUS Marketplace User',
          online: false,
          profileComplete: true,
          lastSeenText: '',
          createdAtText: '',
        },
        'Off'
      ).catch(() => {
        ensuredChatIdsRef.current.delete(activeChatId);
      });
    }

    const unsubMsgs = subscribeLatestMessages({
      chatId: activeChatId,
      isGroup: false,
      currentUid: currentUser.uid,
      clearedAtMs: activeClearedAtMs,
      pageSize: 60,
      onData: (res) => {
        if (cancelled) return;
        setMessages(res.messages);
        setLoadingMessages(false);
        const hasUnreadIncoming = res.messages.some(
          (m) => !m.isMe && m.status !== 'read'
        );
        if (hasUnreadIncoming) {
          void markPrivateMessagesStatus({
            chatId: activeChatId,
            currentUid: currentUser.uid,
            participantIds: [currentUser.uid, selectedPeer.uid],
            messages: res.messages,
            targetStatus: 'read',
          }).catch(() => {});
        }
        if (activeUnreadRef.current.count > 0 || activeUnreadRef.current.manual) {
          void upsertUserChatPreferences(currentUser.uid, activeChatId, false, {
            unreadCount: 0,
            manualUnread: false,
            lastReadAtMs: Date.now(),
          }).catch(() => {});
        }
      },
    });

    const unsubPresence = subscribePeerPresence(selectedPeer.uid, (pres) => {
      if (!cancelled) setPeerPresence(pres);
    });

    return () => {
      cancelled = true;
      unsubMsgs();
      unsubPresence();
    };
  }, [
    selectedPeer?.uid,
    selectedPeer?.name,
    selectedPeer?.avatar,
    selectedPeer?.storeName,
    activeChatId,
    activeClearedAtMs,
    isSelfPeer,
    currentUser.uid,
    currentUser.name,
    currentUser.avatar,
  ]);

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeChatId]);

  // Automatic Product Attachment when entering chat from a Product Page
  useEffect(() => {
    if (
      !selectedPeer?.product ||
      !activeChatId ||
      isSelfPeer ||
      isBlockedByMe ||
      isBlockedByPeer ||
      loadingMessages
    ) {
      return;
    }
    const product = selectedPeer.product;
    const guardKey = `${activeChatId}::${product.productId}`;
    if (autoSharedKeyRef.current === guardKey) return;

    const alreadySharedRecently = messages
      .slice(-12)
      .some((m) => m.marketplaceProduct?.productId === product.productId);

    autoSharedKeyRef.current = guardKey;
    if (alreadySharedRecently) return;

    void sendChatMessage({
      chatId: activeChatId,
      isGroup: false,
      senderUid: currentUser.uid,
      senderName: currentUser.name || 'Nexus Buyer',
      senderAvatarUrl: currentUser.avatar || '',
      peerAvatarUrl: selectedPeer.avatar || '',
      chatName: selectedPeer.name,
      recipientUid: selectedPeer.uid,
      participantIds: [currentUser.uid, selectedPeer.uid],
      text: `Hi! I'm interested in ${product.name}.`,
      type: 'product_share',
      marketplaceProduct: product,
      marketplaceContext: {
        isMarketplace: true,
        sellerId: product.sellerId || selectedPeer.sellerId,
        sellerUid: product.sellerUid || selectedPeer.uid,
        storeName: product.storeName || selectedPeer.storeName || selectedPeer.name,
        lastProductId: product.productId,
        lastProductName: product.name,
        lastProductPriceBdt: product.priceBdt,
        lastProductImage: product.image,
      },
    }).catch((err) => {
      if (autoSharedKeyRef.current === guardKey) {
        autoSharedKeyRef.current = '';
      }
      onToast(err instanceof Error ? err.message : 'Unable to send product inquiry.');
    });
  }, [
    selectedPeer,
    activeChatId,
    isSelfPeer,
    isBlockedByMe,
    isBlockedByPeer,
    loadingMessages,
    messages,
    currentUser.uid,
    currentUser.name,
    currentUser.avatar,
    onToast,
  ]);

  const activeContext = useMemo<MarketplaceChatContextMeta | null>(() => {
    if (selectedPeer?.product) {
      return {
        isMarketplace: true,
        sellerId: selectedPeer.sellerId || selectedPeer.product.sellerId,
        sellerUid: selectedPeer.uid,
        storeName: selectedPeer.storeName || selectedPeer.product.storeName || selectedPeer.name,
        lastProductId: selectedPeer.product.productId,
        lastProductName: selectedPeer.product.name,
        lastProductPriceBdt: selectedPeer.product.priceBdt,
        lastProductImage: selectedPeer.product.image,
        lastOrderId: selectedPeer.orderContext?.orderId,
      };
    }
    if (selectedPeer?.orderContext) {
      return {
        isMarketplace: true,
        sellerId: selectedPeer.sellerId,
        sellerUid: selectedPeer.uid,
        storeName: selectedPeer.orderContext.storeName || selectedPeer.storeName || selectedPeer.name,
        lastOrderId: selectedPeer.orderContext.orderId,
      };
    }
    return activeChatDoc?.marketplaceContext || null;
  }, [selectedPeer, activeChatDoc]);

  const handleSendText = useCallback(async (overrideText?: string) => {
    const clean = (overrideText ?? draftText).trim();
    if (!clean || !selectedPeer || !activeChatId || sending || isSelfPeer) return;
    if (isBlockedByMe || isBlockedByPeer) {
      onToast(isBlockedByMe ? 'Unblock this user to send messages.' : 'You cannot message this user.');
      return;
    }
    setSending(true);
    if (overrideText === undefined) setDraftText('');
    try {
      await sendChatMessage({
        chatId: activeChatId,
        isGroup: false,
        senderUid: currentUser.uid,
        senderName: currentUser.name || 'Nexus User',
        senderAvatarUrl: currentUser.avatar || '',
        peerAvatarUrl: selectedPeer.avatar || '',
        chatName: selectedPeer.name,
        recipientUid: selectedPeer.uid,
        participantIds: [currentUser.uid, selectedPeer.uid],
        text: clean,
        type: 'text',
        marketplaceContext: activeContext || {
          isMarketplace: true,
          sellerId: selectedPeer.sellerId,
          sellerUid: selectedPeer.uid,
          storeName: selectedPeer.storeName || selectedPeer.name,
        },
      });
    } catch (err) {
      if (overrideText === undefined) setDraftText(clean);
      onToast(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  }, [
    draftText,
    selectedPeer,
    activeChatId,
    sending,
    isSelfPeer,
    isBlockedByMe,
    isBlockedByPeer,
    currentUser.uid,
    currentUser.name,
    currentUser.avatar,
    activeContext,
    onToast,
  ]);

  const handleSendImageFile = async (file: File) => {
    if (!selectedPeer || !activeChatId || sending || isSelfPeer) return;
    if (isBlockedByMe || isBlockedByPeer) {
      onToast('Conversation is blocked.');
      return;
    }
    setSending(true);
    try {
      const compressedDataUrl = await compressMarketplaceImage(file, 960, 0.8);
      await sendChatMessage({
        chatId: activeChatId,
        isGroup: false,
        senderUid: currentUser.uid,
        senderName: currentUser.name || 'Nexus User',
        senderAvatarUrl: currentUser.avatar || '',
        peerAvatarUrl: selectedPeer.avatar || '',
        chatName: selectedPeer.name,
        recipientUid: selectedPeer.uid,
        participantIds: [currentUser.uid, selectedPeer.uid],
        text: 'Photo',
        type: 'image',
        mediaUrl: compressedDataUrl,
        fileName: file.name,
        mimeType: 'image/jpeg',
        marketplaceContext: activeContext || {
          isMarketplace: true,
          sellerId: selectedPeer.sellerId,
          sellerUid: selectedPeer.uid,
          storeName: selectedPeer.storeName || selectedPeer.name,
        },
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to send image.');
    } finally {
      setSending(false);
    }
  };

  const handleShareCatalogProduct = async (product: MarketplaceProduct) => {
    if (!selectedPeer || !activeChatId || sending || isSelfPeer) return;
    setProductPickerOpen(false);
    setSending(true);
    try {
      const meta: MarketplaceChatProductMeta = {
        productId: product.id,
        name: product.name,
        priceBdt: product.sellingPriceBdt,
        originalPriceBdt: product.originalPriceBdt,
        image: product.images?.[0],
        sellerId: product.sellerId,
        sellerUid: product.sellerOwnerUid,
        storeName: product.sellerStoreName,
      };
      await sendChatMessage({
        chatId: activeChatId,
        isGroup: false,
        senderUid: currentUser.uid,
        senderName: currentUser.name || 'Nexus User',
        senderAvatarUrl: currentUser.avatar || '',
        peerAvatarUrl: selectedPeer.avatar || '',
        chatName: selectedPeer.name,
        recipientUid: selectedPeer.uid,
        participantIds: [currentUser.uid, selectedPeer.uid],
        text: `Shared product: ${product.name}`,
        type: 'product_share',
        marketplaceProduct: meta,
        marketplaceContext: {
          isMarketplace: true,
          sellerId: product.sellerId,
          sellerUid: product.sellerOwnerUid,
          storeName: product.sellerStoreName,
          lastProductId: product.id,
          lastProductName: product.name,
          lastProductPriceBdt: product.sellingPriceBdt,
          lastProductImage: product.images?.[0],
        },
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to share product.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleBlock = async () => {
    if (!selectedPeer || isSelfPeer) return;
    setMenuOpen(false);
    try {
      if (isBlockedByMe) {
        await unblockUserInFirestore(currentUser.uid, selectedPeer.uid);
        onToast(`${selectedPeer.name} unblocked.`);
      } else {
        await blockUserInFirestore({
          blockerUid: currentUser.uid,
          blockedUid: selectedPeer.uid,
          blockedName: selectedPeer.name,
          blockedUsername: `@${selectedPeer.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'user'}`,
        });
        onToast(`${selectedPeer.name} blocked.`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update block state.');
    }
  };

  const handleSubmitReport = async () => {
    if (!selectedPeer || submittingReport) return;
    setSubmittingReport(true);
    try {
      await submitReportToFirestore({
        targetType: 'User',
        targetId: selectedPeer.uid,
        targetName: selectedPeer.name,
        targetAuthorUid: selectedPeer.uid,
        targetPreview: activeContext?.lastProductName || activeContext?.lastOrderId || 'Marketplace Chat',
        reason: reportReason,
        severity: 'High',
        reporterUid: currentUser.uid,
        reporterHandle: `@${(currentUser.name || 'user').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'user'}`,
      });
      setReportModalOpen(false);
      onToast('Report submitted to NEXUS Trust & Safety.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleHeaderBack = () => {
    if (productPickerOpen) {
      setProductPickerOpen(false);
      return;
    }
    if (reportModalOpen) {
      setReportModalOpen(false);
      return;
    }
    if (lightboxImage) {
      setLightboxImage(null);
      return;
    }
    // Mobile single-pane step back: if user opened inbox first, step back from thread to inbox list
    if (selectedPeer && !initialTarget) {
      setSelectedPeer(null);
      return;
    }
    onBack();
  };

  const filteredCatalog = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return catalogProducts
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.sellerStoreName.toLowerCase().includes(q))
      .slice(0, 24);
  }, [catalogProducts, productSearch]);

  const effectiveStoreId =
    selectedPeer?.sellerId || activeContext?.sellerId || selectedPeer?.product?.sellerId || '';

  return (
    <div className="mx-auto flex h-full min-h-0 max-w-7xl flex-col overflow-hidden bg-white dark:bg-[#0B141A] md:flex-row">
      {/* Left Pane: Marketplace & NEXUS Synced Conversation Inbox */}
      <aside
        className={`flex h-full w-full flex-col border-r border-slate-200 bg-white dark:border-[#202C33] dark:bg-[#111B21] md:w-80 lg:w-96 ${
          selectedPeer ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="border-b border-slate-100 bg-[#061812] px-4 py-3 text-white dark:border-[#202C33]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onBack}
                aria-label="Back"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <div>
                <h2 className="font-[var(--font-display)] text-base font-extrabold text-white">
                  Marketplace Chat
                </h2>
                <p className="text-[11px] text-emerald-200/90">
                  Synced with NEXUS Messenger
                </p>
              </div>
            </div>
            <ShieldCheck className="h-5 w-5 text-[#25D366]" aria-hidden="true" />
          </div>

          <div className="mt-3 flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-emerald-200/70" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search sellers, buyers or products..."
                className="w-full rounded-xl bg-white/10 py-2 pl-8 pr-3 text-xs text-white placeholder:text-emerald-100/60 outline-none focus:ring-2 focus:ring-[#25D366]"
              />
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-1.5 rounded-xl bg-black/25 p-1 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setInboxFilter('all')}
              className={`rounded-lg py-1.5 transition ${
                inboxFilter === 'all' ? 'bg-[#25D366] text-[#061812]' : 'text-emerald-100 hover:bg-white/10'
              }`}
            >
              All Chats ({inboxItems.length})
            </button>
            <button
              type="button"
              onClick={() => setInboxFilter('marketplace')}
              className={`rounded-lg py-1.5 transition ${
                inboxFilter === 'marketplace'
                  ? 'bg-[#25D366] text-[#061812]'
                  : 'text-emerald-100 hover:bg-white/10'
              }`}
            >
              Store Chats ({inboxItems.filter((i) => i.isMarketplace).length})
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto ios-scroll divide-y divide-slate-100 dark:divide-[#202C33]">
          {filteredInbox.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-[#00A884] dark:text-[#25D366]">
                <MessageCircle className="h-6 w-6" />
              </div>
              <p className="mt-3 text-xs font-bold text-slate-800 dark:text-white">
                No conversations yet
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-[#8696A0]">
                Tap &ldquo;Chat Seller&rdquo; on any product, store, or order to start a live chat.
              </p>
            </div>
          ) : (
            filteredInbox.map((item) => {
              const active = selectedPeer?.uid === item.peerUid;
              return (
                <button
                  key={item.chatId}
                  type="button"
                  onClick={() =>
                    setSelectedPeer({
                      uid: item.peerUid,
                      name: item.peerName,
                      avatar: item.peerAvatar,
                      sellerId: item.marketplaceContext?.sellerId,
                      storeName: item.marketplaceContext?.storeName,
                      roleLabel: item.isMarketplace ? 'Store Chat' : undefined,
                      orderContext: item.marketplaceContext?.lastOrderId
                        ? {
                            orderId: item.marketplaceContext.lastOrderId,
                            storeName: item.marketplaceContext.storeName,
                          }
                        : null,
                    })
                  }
                  className={`flex w-full items-center gap-3 px-4 py-3 text-left transition ${
                    active
                      ? 'bg-emerald-50/80 dark:bg-[#202C33]'
                      : 'hover:bg-slate-50 dark:hover:bg-[#18242C]'
                  }`}
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-600/15 text-sm font-extrabold text-emerald-700 dark:text-[#25D366]">
                    {item.peerAvatar ? (
                      <img
                        src={item.peerAvatar}
                        alt={item.peerName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      item.peerName.slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                        {item.peerName}
                      </p>
                      <span className="shrink-0 text-[10px] text-slate-400 tabular-nums">
                        {formatClock(item.lastMessageTimeMs)}
                      </span>
                    </div>
                    {item.marketplaceContext?.lastProductName && (
                      <p className="mt-0.5 truncate text-[10px] font-semibold text-[#F85606]">
                        {item.marketplaceContext.lastProductName}
                      </p>
                    )}
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p className="flex min-w-0 items-center gap-1 truncate text-[11px] text-slate-500 dark:text-[#8696A0]">
                        {item.lastMessageIsMe && (
                          item.lastMessageStatus === 'read' ? (
                            <CheckCheck className="h-3.5 w-3.5 shrink-0 text-[#53BDEB]" />
                          ) : item.lastMessageStatus === 'delivered' ? (
                            <CheckCheck className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          ) : (
                            <Check className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )
                        )}
                        <span className="truncate">{item.lastMessageText}</span>
                      </p>
                      {item.unreadCount > 0 && (
                        <span className="flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-full bg-[#25D366] px-1.5 text-[10px] font-extrabold text-[#061812] tabular-nums">
                          {item.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Pane: Real-Time Buyer / Seller Conversation Thread */}
      <section
        className={`relative flex h-full flex-1 flex-col bg-[#EFEAE2] dark:bg-[#0B141A] ${
          selectedPeer ? 'flex' : 'hidden md:flex'
        }`}
      >
        {!selectedPeer ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-white text-[#25D366] shadow-sm dark:bg-[#111B21]">
              <MessageCircle className="h-8 w-8" />
            </div>
            <h3 className="mt-4 font-[var(--font-display)] text-lg font-extrabold text-slate-900 dark:text-white">
              NEXUS Marketplace Messenger
            </h3>
            <p className="mt-1.5 max-w-sm text-xs text-slate-600 dark:text-[#8696A0]">
              Select a conversation on the left or click &ldquo;Chat Seller&rdquo; on any product, store, or order to ask questions in real time.
            </p>
          </div>
        ) : (
          <>
            {/* Conversation Header (NO private email or phone shown) */}
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2.5 shadow-xs dark:border-[#202C33] dark:bg-[#111B21]">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleHeaderBack}
                  aria-label="Back"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#202C33]"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-600/15 text-sm font-extrabold text-emerald-700 dark:text-[#25D366]">
                  {selectedPeer.avatar ? (
                    <img
                      src={selectedPeer.avatar}
                      alt={selectedPeer.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    selectedPeer.name.slice(0, 2).toUpperCase()
                  )}
                  {peerPresence?.online && (
                    <span
                      title="Online"
                      className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-[#25D366] dark:border-[#111B21]"
                    />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                      {selectedPeer.name}
                    </h3>
                    {selectedPeer.verifiedSeller && (
                      <BadgeCheck className="h-4 w-4 shrink-0 text-[#25D366]" />
                    )}
                  </div>
                  <p className="truncate text-[11px] text-slate-500 dark:text-[#8696A0]">
                    {isSelfPeer
                      ? 'Your Store Account'
                      : peerPresence?.online
                        ? 'Online'
                        : peerPresence?.lastSeenText
                          ? peerPresence.lastSeenText
                          : 'Offline'}
                    {selectedPeer.roleLabel ? ` · ${selectedPeer.roleLabel}` : ''}
                  </p>
                </div>
              </div>

              <div className="relative flex shrink-0 items-center gap-1">
                {effectiveStoreId && (
                  <button
                    type="button"
                    onClick={() => onOpenStore(effectiveStoreId)}
                    className="hidden items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 transition hover:border-[#F85606] hover:text-[#F85606] sm:inline-flex dark:border-[#2A3942] dark:text-slate-200"
                  >
                    <Store className="h-3.5 w-3.5" /> Store
                  </button>
                )}
                {onOpenInMessenger && !isSelfPeer && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenInMessenger({
                        uid: selectedPeer.uid,
                        name: selectedPeer.name,
                        contextText: selectedPeer.product?.name || selectedPeer.orderContext?.orderId,
                      })
                    }
                    title="Open in main NEXUS Messenger"
                    className="hidden items-center gap-1 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-700 transition hover:bg-emerald-500/25 md:inline-flex dark:text-[#25D366]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Messenger
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-label="Conversation Actions"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#202C33]"
                >
                  <MoreVertical className="h-5 w-5" />
                </button>

                {menuOpen && (
                  <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-48 overflow-hidden rounded-2xl border border-slate-200 bg-white py-1 text-xs shadow-xl dark:border-[#2A3942] dark:bg-[#111B21]">
                    {effectiveStoreId && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenStore(effectiveStoreId);
                        }}
                        className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-[#18242C]"
                      >
                        <Store className="h-4 w-4 text-[#F85606]" /> View Store
                      </button>
                    )}
                    {onOpenInMessenger && !isSelfPeer && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenInMessenger({
                            uid: selectedPeer.uid,
                            name: selectedPeer.name,
                            contextText: selectedPeer.product?.name,
                          });
                        }}
                        className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-[#18242C]"
                      >
                        <ExternalLink className="h-4 w-4 text-[#25D366]" /> Open in Messenger
                      </button>
                    )}
                    {!isSelfPeer && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleToggleBlock()}
                          className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left font-semibold text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-500/10"
                        >
                          <Ban className="h-4 w-4" />
                          {isBlockedByMe ? 'Unblock User' : 'Block User'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setReportModalOpen(true);
                          }}
                          className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                        >
                          <Flag className="h-4 w-4" /> Report User
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </header>

            {/* Context Product / Order Bar */}
            {(activeContext?.lastProductId || activeContext?.lastOrderId) && (
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-2 dark:border-[#202C33] dark:bg-[#15222A]">
                <div className="flex min-w-0 items-center gap-2.5">
                  {activeContext.lastProductImage ? (
                    <img
                      src={activeContext.lastProductImage}
                      alt={activeContext.lastProductName || 'Product'}
                      referrerPolicy="no-referrer"
                      className="h-10 w-10 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F85606]/10 text-[#F85606]">
                      <Package className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                      {activeContext.lastProductName || `Order ${activeContext.lastOrderId}`}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 tabular-nums dark:text-[#8696A0]">
                      {activeContext.lastProductPriceBdt
                        ? `${formatMarketplacePrice(activeContext.lastProductPriceBdt, currency, exchangeRate)} · `
                        : ''}
                      {activeContext.lastOrderId
                        ? `Order #${activeContext.lastOrderId}`
                        : `ID: ${activeContext.lastProductId}`}
                    </p>
                  </div>
                </div>
                {activeContext.lastProductId && (
                  <button
                    type="button"
                    onClick={() => onOpenProduct(activeContext.lastProductId!)}
                    className="shrink-0 rounded-xl bg-[#F85606] px-3 py-2 text-[11px] font-bold text-white transition hover:bg-[#E54500]"
                  >
                    View Product
                  </button>
                )}
              </div>
            )}

            {/* Safety Notice if self or blocked */}
            {isSelfPeer && (
              <div className="m-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                <p className="font-bold">This listing belongs to your own Seller account.</p>
                <p className="mt-1">Switch to Seller Center → Customer Messages to reply to buyers.</p>
              </div>
            )}

            {(isBlockedByMe || isBlockedByPeer) && (
              <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
                <span className="flex items-center gap-2 font-semibold">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  {isBlockedByMe
                    ? 'You blocked this account.'
                    : 'Messaging is disabled for this conversation.'}
                </span>
                {isBlockedByMe && (
                  <button
                    type="button"
                    onClick={() => void handleToggleBlock()}
                    className="rounded-lg bg-rose-600 px-3 py-1 text-[11px] font-bold text-white"
                  >
                    Unblock
                  </button>
                )}
              </div>
            )}

            {/* Message Feed */}
            <div className="flex-1 space-y-2.5 overflow-y-auto px-3 py-4 sm:px-5">
              {loadingMessages ? (
                <div className="flex items-center justify-center py-12 text-xs text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading conversation...
                </div>
              ) : messages.length === 0 ? (
                <div className="mx-auto max-w-sm rounded-2xl bg-white/90 p-5 text-center text-xs text-slate-600 shadow-xs dark:bg-[#111B21] dark:text-[#8696A0]">
                  Start chatting with <strong>{selectedPeer.name}</strong> about product specs, stock, or delivery options.
                </div>
              ) : (
                messages.map((msg) => {
                  const isMe = msg.isMe;
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs shadow-xs sm:max-w-[68%] ${
                          isMe
                            ? 'rounded-tr-sm bg-[#D9FDD3] text-slate-900 dark:bg-[#005C4B] dark:text-white'
                            : 'rounded-tl-sm bg-white text-slate-900 dark:bg-[#202C33] dark:text-slate-100'
                        }`}
                      >
                        {msg.marketplaceProduct && (
                          <div className="mb-2 overflow-hidden rounded-xl border border-black/10 bg-white/90 dark:border-white/10 dark:bg-[#111B21]">
                            <div className="flex items-center gap-2.5 p-2.5">
                              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-orange-50 dark:bg-[#1F2C33]">
                                {msg.marketplaceProduct.image ? (
                                  <img
                                    src={msg.marketplaceProduct.image}
                                    alt={msg.marketplaceProduct.name}
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <ShoppingBag className="h-5 w-5 text-[#F85606]" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="line-clamp-2 text-xs font-bold text-slate-900 dark:text-white">
                                  {msg.marketplaceProduct.name}
                                </p>
                                <p className="mt-0.5 text-xs font-extrabold text-[#F85606] tabular-nums">
                                  {formatMarketplacePrice(
                                    msg.marketplaceProduct.priceBdt || 0,
                                    currency,
                                    exchangeRate
                                  )}
                                </p>
                                <p className="font-mono text-[9.5px] text-slate-400 truncate">
                                  ID: {msg.marketplaceProduct.productId}
                                </p>
                              </div>
                            </div>
                            {msg.marketplaceProduct.productId && (
                              <button
                                type="button"
                                onClick={() => onOpenProduct(msg.marketplaceProduct!.productId)}
                                className="w-full border-t border-black/5 bg-[#F85606]/10 px-3 py-2 text-[11px] font-bold text-[#F85606] transition hover:bg-[#F85606]/20 dark:border-white/10"
                              >
                                View Product
                              </button>
                            )}
                          </div>
                        )}

                        {msg.type === 'image' && msg.mediaUrl && (
                          <button
                            type="button"
                            onClick={() => setLightboxImage(msg.mediaUrl!)}
                            className="mb-1.5 block overflow-hidden rounded-xl"
                          >
                            <img
                              src={msg.mediaUrl}
                              alt={msg.fileName || 'Shared image'}
                              referrerPolicy="no-referrer"
                              className="max-h-60 w-auto rounded-xl object-cover"
                            />
                          </button>
                        )}

                        {msg.text && (
                          <p className="whitespace-pre-wrap break-words leading-relaxed text-[13px]">
                            {msg.text}
                          </p>
                        )}

                        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] opacity-75 tabular-nums">
                          <span>{msg.timestamp}</span>
                          {isMe && (
                            msg.status === 'read' ? (
                              <CheckCheck className="h-3.5 w-3.5 text-[#53BDEB]" aria-label="Read" />
                            ) : msg.status === 'delivered' ? (
                              <CheckCheck className="h-3.5 w-3.5" aria-label="Delivered" />
                            ) : (
                              <Check className="h-3.5 w-3.5" aria-label="Sent" />
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer */}
            {!isSelfPeer && !isBlockedByMe && !isBlockedByPeer && (
              <div className="shrink-0 border-t border-slate-200 bg-white px-3 py-2 dark:border-[#202C33] dark:bg-[#111B21]">
                <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
                  {[
                    'Is this product in stock?',
                    'How many days for delivery?',
                    'Is it 100% original?',
                    'Any discount or voucher?',
                  ].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      disabled={sending}
                      onClick={() => void handleSendText(chip)}
                      className="shrink-0 rounded-full border border-orange-200 bg-orange-50/70 px-3 py-1 text-[11px] font-semibold text-[#F85606] transition hover:bg-[#F85606] hover:text-white disabled:opacity-50 dark:border-[#F85606]/30 dark:bg-[#F85606]/10"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSendText();
                  }}
                  className="flex items-center gap-1.5 sm:gap-2"
                >
                  <label
                    title="Send Photo"
                    className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-slate-100 text-slate-600 transition hover:bg-slate-200 dark:bg-[#202C33] dark:text-slate-300"
                  >
                    <ImagePlus className="h-5 w-5" />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleSendImageFile(f);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => setProductPickerOpen(true)}
                    title="Share Product"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-[#F85606] transition hover:bg-orange-100 dark:bg-[#202C33]"
                  >
                    <ShoppingBag className="h-5 w-5" />
                  </button>

                  <input
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder={`Message ${selectedPeer.name}...`}
                    className="h-11 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-[13px] text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#25D366] dark:border-[#2A3942] dark:bg-[#0B141A] dark:text-white"
                  />

                  <button
                    type="submit"
                    disabled={sending || !draftText.trim()}
                    aria-label="Send message"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#25D366] text-[#061812] shadow-sm transition hover:bg-[#1EC058] disabled:opacity-50"
                  >
                    {sending ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Send className="h-5 w-5" />
                    )}
                  </button>
                </form>
              </div>
            )}
          </>
        )}
      </section>

      {/* Product Picker Modal inside Chat */}
      {productPickerOpen && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/65 p-4">
          <div className="flex max-h-[82vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-[#2A3942] dark:bg-[#111B21]">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-[#202C33]">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Share a Product in Chat
              </h3>
              <button
                type="button"
                onClick={() => setProductPickerOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-[#202C33]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="border-b border-slate-100 p-3 dark:border-[#202C33]">
              <input
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search products..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-[#2A3942] dark:bg-[#0B141A]"
              />
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {filteredCatalog.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  No matching marketplace products found.
                </p>
              ) : (
                filteredCatalog.map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => void handleShareCatalogProduct(prod)}
                    className="flex w-full items-center gap-3 rounded-2xl border border-slate-100 p-2.5 text-left transition hover:border-[#25D366] hover:bg-emerald-50/40 dark:border-[#202C33] dark:hover:bg-[#18242C]"
                  >
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 dark:bg-[#0B141A]">
                      {prod.images?.[0] ? (
                        <img
                          src={prod.images[0]}
                          alt={prod.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <ShoppingBag className="h-5 w-5 text-[#F85606]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                        {prod.name}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {prod.sellerStoreName} ·{' '}
                        <strong className="text-[#F85606] tabular-nums">
                          {formatMarketplacePrice(prod.sellingPriceBdt, currency, exchangeRate)}
                        </strong>
                      </p>
                    </div>
                    <span className="rounded-lg bg-[#25D366]/15 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:text-[#25D366]">
                      Share
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportModalOpen && selectedPeer && (
        <div className="fixed inset-0 z-[135] flex items-center justify-center overflow-y-auto ios-scroll bg-black/65 p-4">
          <div className="my-auto max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto ios-scroll rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#2A3942] dark:bg-[#111B21]">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Report {selectedPeer.name}
              </h3>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="rounded-lg p-1 text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-[#8696A0]">
              Reports are reviewed privately by NEXUS Marketplace &amp; Safety moderators.
            </p>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-[#2A3942] dark:bg-[#0B141A]"
            >
              <option value="Suspicious activity or misleading item">Suspicious activity or misleading item</option>
              <option value="Off-platform payment request / scam attempt">Off-platform payment request / scam attempt</option>
              <option value="Abusive or harassing messages">Abusive or harassing messages</option>
              <option value="Counterfeit or prohibited goods">Counterfeit or prohibited goods</option>
            </select>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-500"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingReport}
                onClick={() => void handleSubmitReport()}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {submittingReport ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Image Preview */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/85 p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Close preview"
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxImage}
            alt="Full preview"
            referrerPolicy="no-referrer"
            className="max-h-[88vh] max-w-full rounded-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
