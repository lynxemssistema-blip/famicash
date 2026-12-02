import {
  Briefcase,
  Car,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Laptop,
  PlusCircle,
  Shirt,
  ShoppingCart,
  Tag,
  TrendingUp,
  Utensils,
  Zap,
} from 'lucide-react';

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
    case 'briefcase':
      return <Briefcase className={className} />;
    case 'laptop':
      return <Laptop className={className} />;
    case 'trending-up':
      return <TrendingUp className={className} />;
    case 'gift':
      return <Gift className={className} />;
    case 'plus-circle':
      return <PlusCircle className={className} />;
    default:
      return <Tag className={className} />;
  }
}
