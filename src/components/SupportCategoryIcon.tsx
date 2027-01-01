import React from 'react';
import {
  Activity,
  Bell,
  BookOpen,
  Bot,
  Bug,
  CreditCard,
  Download,
  Gamepad2,
  Globe,
  Headphones,
  HelpCircle,
  Landmark,
  Mail,
  MessageCircle,
  MessageSquare,
  PawPrint,
  PhoneCall,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Ticket,
  Trophy,
  UserRound,
} from 'lucide-react';

export const SUPPORT_CATEGORY_ICON_OPTIONS = [
  { key: 'bot', label: 'AI Assistant' },
  { key: 'headset', label: 'Headset / Live Support' },
  { key: 'ticket', label: 'Ticket' },
  { key: 'message', label: 'Chat Support' },
  { key: 'bug', label: 'Bug Report' },
  { key: 'book', label: 'Help Center Book' },
  { key: 'help_circle', label: 'FAQ Circle' },
  { key: 'user', label: 'Account & Login' },
  { key: 'chat', label: 'Chat & Messages' },
  { key: 'shield', label: 'Security & Privacy' },
  { key: 'credit_card', label: 'Payment & Subscription' },
  { key: 'bank_card', label: 'NEXUS Bank Card' },
  { key: 'trophy', label: 'XP & Rewards' },
  { key: 'paw', label: 'Pet System' },
  { key: 'gamepad', label: 'Games & Leaderboard' },
  { key: 'bell', label: 'Notifications' },
  { key: 'download', label: 'App Update & Download' },
  { key: 'activity', label: 'Service Status' },
  { key: 'star', label: 'Feedback & Ratings' },
  { key: 'contact', label: 'Contact Support' },
  { key: 'share', label: 'Social Channels' },
  { key: 'mail', label: 'Email' },
  { key: 'phone', label: 'Phone Call' },
  { key: 'globe', label: 'Website' },
  { key: 'sparkles', label: 'Custom Feature' },
] as const;

export type SupportCategoryIconKey = (typeof SUPPORT_CATEGORY_ICON_OPTIONS)[number]['key'];

export const SUPPORT_ACCENT_COLOR_OPTIONS = [
  { value: '#25D366', label: 'NEXUS Green' },
  { value: '#38BDF8', label: 'Sky Blue' },
  { value: '#818CF8', label: 'Indigo' },
  { value: '#A78BFA', label: 'Violet' },
  { value: '#34D399', label: 'Emerald' },
  { value: '#F59E0B', label: 'Amber' },
  { value: '#FB7185', label: 'Rose' },
  { value: '#22D3EE', label: 'Cyan' },
  { value: '#EAB308', label: 'Gold' },
  { value: '#F472B6', label: 'Pink' },
] as const;

export interface SupportCategoryIconProps {
  iconKey: SupportCategoryIconKey | string;
  className?: string;
}

export const SupportCategoryIcon: React.FC<SupportCategoryIconProps> = ({
  iconKey,
  className = 'w-5 h-5',
}) => {
  switch (iconKey) {
    case 'bot':
      return <Bot className={className} />;
    case 'headset':
    case 'contact':
      return <Headphones className={className} />;
    case 'ticket':
      return <Ticket className={className} />;
    case 'message':
      return <MessageCircle className={className} />;
    case 'bug':
      return <Bug className={className} />;
    case 'book':
      return <BookOpen className={className} />;
    case 'help_circle':
      return <HelpCircle className={className} />;
    case 'user':
      return <UserRound className={className} />;
    case 'chat':
      return <MessageSquare className={className} />;
    case 'shield':
      return <ShieldCheck className={className} />;
    case 'credit_card':
      return <CreditCard className={className} />;
    case 'bank_card':
      return <Landmark className={className} />;
    case 'trophy':
      return <Trophy className={className} />;
    case 'paw':
      return <PawPrint className={className} />;
    case 'gamepad':
      return <Gamepad2 className={className} />;
    case 'bell':
      return <Bell className={className} />;
    case 'download':
      return <Download className={className} />;
    case 'activity':
      return <Activity className={className} />;
    case 'star':
      return <Star className={className} />;
    case 'share':
      return <Share2 className={className} />;
    case 'mail':
      return <Mail className={className} />;
    case 'phone':
      return <PhoneCall className={className} />;
    case 'globe':
      return <Globe className={className} />;
    case 'sparkles':
    default:
      return <Sparkles className={className} />;
  }
};
