import { View } from 'react-native';
import { Text } from './Text';

const TINTS = ['#367B58', '#8A6A2F', '#3F6E8C', '#8C4F5B', '#5F5A93', '#4D7A35'];
const hash = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

/** Initials on a colour that stays the same for the same person. */
export function Avatar({ name, id, size = 44 }: { name: string; id: string; size?: number }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] ?? '').join('').toUpperCase();
  return (
    <View accessibilityLabel={name} accessible style={{ width: size, height: size, backgroundColor: TINTS[hash(id) % TINTS.length] }} className="items-center justify-center rounded-full">
      <Text variant="strong" tone="none" maxFontSizeMultiplier={1} className="text-white" style={{ fontSize: size * 0.38, lineHeight: size * 0.5 }}>{initials || '?'}</Text>
    </View>
  );
}
