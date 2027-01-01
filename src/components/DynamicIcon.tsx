import React from 'react';
import {
  Bell,
  BookOpen,
  Compass,
  Flame,
  Gift,
  Globe,
  Headphones,
  Heart,
  HelpCircle,
  Layers,
  Link2,
  Megaphone,
  MessageCircle,
  Rocket,
  Shield,
  Sparkles,
  Star,
  Zap,
} from 'lucide-react';
import { DynamicIconName } from '../types';

const ICON_COMPONENTS: Record<DynamicIconName, React.ComponentType<{ className?: string }>> = {
  Sparkles,
  Zap,
  Compass,
  Bell,
  Gift,
  Shield,
  Globe,
  Star,
  Rocket,
  MessageCircle,
  BookOpen,
  HelpCircle,
  Headphones,
  Layers,
  Heart,
  Megaphone,
  Link2,
  Flame,
};

export const DynamicIcon: React.FC<{
  name?: DynamicIconName | string;
  className?: string;
}> = ({ name, className = 'w-4 h-4' }) => {
  const Icon = (name && ICON_COMPONENTS[name as DynamicIconName]) || Sparkles;
  return <Icon className={className} />;
};
