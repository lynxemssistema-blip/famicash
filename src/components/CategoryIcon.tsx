import {
  Beer,
  Briefcase,
  Cake,
  Car,
  CreditCard,
  Flame,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Laptop,
  Music,
  PartyPopper,
  PiggyBank,
  Plane,
  PlusCircle,
  Shirt,
  ShoppingCart,
  Tag,
  Ticket,
  TrendingUp,
  Trophy,
  Utensils,
  Zap,
} from 'lucide-react';

export const CATEGORY_ICON_OPTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'tag', label: 'Geral' },
  { id: 'utensils', label: 'Comida' },
  { id: 'shopping-cart', label: 'Mercado' },
  { id: 'flame', label: 'Churrasco' },
  { id: 'beer', label: 'Bebidas' },
  { id: 'cake', label: 'Festas' },
  { id: 'party-popper', label: 'Eventos' },
  { id: 'music', label: 'Música' },
  { id: 'ticket', label: 'Ingressos' },
  { id: 'plane', label: 'Viagem' },
  { id: 'trophy', label: 'Esportes' },
  { id: 'home', label: 'Casa' },
  { id: 'car', label: 'Transporte' },
  { id: 'heart-pulse', label: 'Saúde' },
  { id: 'graduation-cap', label: 'Educação' },
  { id: 'gamepad-2', label: 'Lazer' },
  { id: 'zap', label: 'Contas Fixas' },
  { id: 'shirt', label: 'Vestuário' },
  { id: 'credit-card', label: 'Cartão' },
  { id: 'briefcase', label: 'Trabalho' },
  { id: 'laptop', label: 'Freelance' },
  { id: 'trending-up', label: 'Investimentos' },
  { id: 'piggy-bank', label: 'Reserva' },
  { id: 'gift', label: 'Presentes' },
];

interface CategoryIconProps {
  name?: string | null;
  className?: string;
}

export function CategoryIcon({ name, className = 'w-5 h-5' }: CategoryIconProps) {
  switch (name) {
    case 'utensils':
      return <Utensils className={className} />;
    case 'shopping-cart':
      return <ShoppingCart className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'beer':
      return <Beer className={className} />;
    case 'cake':
      return <Cake className={className} />;
    case 'party-popper':
      return <PartyPopper className={className} />;
    case 'music':
      return <Music className={className} />;
    case 'ticket':
      return <Ticket className={className} />;
    case 'plane':
      return <Plane className={className} />;
    case 'trophy':
      return <Trophy className={className} />;
    case 'home':
      return <Home className={className} />;
    case 'car':
      return <Car className={className} />;
    case 'heart-pulse':
      return <HeartPulse className={className} />;
    case 'graduation-cap':
      return <GraduationCap className={className} />;
    case 'gamepad-2':
      return <Gamepad2 className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'shirt':
      return <Shirt className={className} />;
    case 'credit-card':
      return <CreditCard className={className} />;
    case 'briefcase':
      return <Briefcase className={className} />;
    case 'laptop':
      return <Laptop className={className} />;
    case 'trending-up':
      return <TrendingUp className={className} />;
    case 'piggy-bank':
      return <PiggyBank className={className} />;
    case 'gift':
      return <Gift className={className} />;
    case 'plus-circle':
      return <PlusCircle className={className} />;
    default:
      return <Tag className={className} />;
  }
}
