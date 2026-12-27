import { Image } from 'expo-image';
import { View } from 'react-native';
import { API_URL } from '@/services/config';
import { tokens } from '@/services/tokens';
import { useColors } from '@/theme/colors';
import { iconFor } from './Icon';

/** Household photos need our access token; the cache key leaves it out so a refreshed token does not download them again. */
function sourceOf(url: string) {
  if (!url.startsWith('/')) return { uri: url };
  return { uri: `${API_URL}${url}`, cacheKey: url, headers: { Authorization: `Bearer ${tokens.peek()?.accessToken ?? ''}` } };
}

export function ProductImage({ url, icon, size, radius = 14 }: { url: string | null | undefined; icon?: string | null; size: number; radius?: number }) {
  const c = useColors();
  const Icon = iconFor(icon);
  return (
    <View style={{ width: size, height: size, borderRadius: radius }} className="items-center justify-center overflow-hidden bg-tint">
      <Icon size={size * 0.44} color={c.accent} strokeWidth={1.8} />
      {url ? <Image source={sourceOf(url)} style={{ position: 'absolute', width: size, height: size }} contentFit="cover" transition={160} recyclingKey={url} accessibilityIgnoresInvertColors /> : null}
    </View>
  );
}

export function FullImage({ url, height }: { url: string; height: number }) {
  return <Image source={sourceOf(url)} style={{ width: '100%', height, borderRadius: 20 }} contentFit="contain" transition={160} accessibilityIgnoresInvertColors />;
}
