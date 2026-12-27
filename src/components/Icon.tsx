import {
  Apple, Archive, Baby, BadgeCheck, Bath, Carrot, Coffee, Cookie, CookingPot, Croissant, Fish, Milk, Package, Pill, ReceiptText, Refrigerator, Snowflake, Soup, SprayCan, Wheat, type LucideIcon,
} from 'lucide-react-native';

export type { LucideIcon };
const ICONS: Record<string, LucideIcon> = {
  wheat: Wheat, carrot: Carrot, apple: Apple, milk: Milk, fish: Fish, croissant: Croissant, soup: Soup, cookie: Cookie, coffee: Coffee, snowflake: Snowflake,
  spray: SprayCan, bath: Bath, pill: Pill, baby: Baby, package: Package, fridge: Refrigerator, pantry: Archive, cupboard: CookingPot,
  warranty: BadgeCheck, bill: ReceiptText,
};
/** Icon for a category or storage location, by the name stored with it. */
export const iconFor = (name: string | null | undefined): LucideIcon => ICONS[name ?? ''] ?? Package;
