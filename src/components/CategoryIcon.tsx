import React from 'react';
import {
  Banknote,
  BookOpen,
  Briefcase,
  Car,
  Coffee,
  CreditCard,
  Film,
  Gift,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  MoreHorizontal,
  PiggyBank,
  Plane,
  PlusCircle,
  Repeat,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  Zap,
} from 'lucide-react-native';

interface CategoryIconProps {
  name: string;
  size?: number;
  color?: string;
}

export function CategoryIcon({ name, size = 18, color = '#64748B' }: CategoryIconProps) {
  switch (name) {
    case 'utensils':
      return <Utensils size={size} color={color} />;
    case 'coffee':
      return <Coffee size={size} color={color} />;
    case 'shopping-basket':
      return <ShoppingBasket size={size} color={color} />;
    case 'car':
      return <Car size={size} color={color} />;
    case 'shopping-bag':
      return <ShoppingBag size={size} color={color} />;
    case 'zap':
      return <Zap size={size} color={color} />;
    case 'home':
      return <Home size={size} color={color} />;
    case 'heart-pulse':
      return <HeartPulse size={size} color={color} />;
    case 'film':
      return <Film size={size} color={color} />;
    case 'plane':
      return <Plane size={size} color={color} />;
    case 'repeat':
      return <Repeat size={size} color={color} />;
    case 'briefcase':
      return <Briefcase size={size} color={color} />;
    case 'laptop':
      return <Laptop size={size} color={color} />;
    case 'trending-up':
      return <TrendingUp size={size} color={color} />;
    case 'gift':
      return <Gift size={size} color={color} />;
    case 'plus-circle':
      return <PlusCircle size={size} color={color} />;
    case 'banknote':
      return <Banknote size={size} color={color} />;
    case 'landmark':
      return <Landmark size={size} color={color} />;
    case 'smartphone':
      return <Smartphone size={size} color={color} />;
    case 'credit-card':
      return <CreditCard size={size} color={color} />;
    case 'piggy-bank':
      return <PiggyBank size={size} color={color} />;
    case 'wallet':
      return <Wallet size={size} color={color} />;
    case 'book-open':
      return <BookOpen size={size} color={color} />;
    case 'more-horizontal':
      return <MoreHorizontal size={size} color={color} />;
    default:
      return <Tag size={size} color={color} />;
  }
}
