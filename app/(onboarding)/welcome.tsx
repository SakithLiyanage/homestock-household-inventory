import { useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Animated, { interpolate, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Illustration, PrimaryButton, Text, TextButton, type IllustrationName } from '@/components';
import { LanguageSwitch } from '@/features/auth/LanguageSwitch';
import { useT } from '@/i18n';
import { changeSettings } from '@/stores/settings';

const PAGES: { art: IllustrationName; title: string; body: string }[] = [
  { art: 'shelf', title: 'Know everything at home', body: 'See what is in the fridge, pantry and store room before you go shopping.' },
  { art: 'calendar', title: 'Never miss an expiry date', body: 'Scan the packet once. We remind you while there is still time to use it.' },
  { art: 'wallet', title: 'Control your household expenses', body: 'Keep track of what the family spends and stay within your monthly budget.' },
];

function Page({ index, x, width, page }: { index: number; x: SharedValue<number>; width: number; page: (typeof PAGES)[number] }) {
  const t = useT();
  const art = useAnimatedStyle(() => {
    const p = x.get() / width - index;
    return { opacity: interpolate(Math.abs(p), [0, 1], [1, 0.2]), transform: [{ translateX: p * width * 0.25 }, { scale: interpolate(Math.abs(p), [0, 1], [1, 0.8], 'clamp') }] };
  });
  return (
    <View style={{ width }} className="flex-1 justify-center gap-10 px-8">
      <Animated.View style={art} className="items-center"><Illustration name={page.art} size={Math.min(270, width * 0.68)} /></Animated.View>
      <View className="gap-3">
        <Text variant="display">{t(page.title)}</Text>
        <Text tone="muted" className="text-lg">{t(page.body)}</Text>
      </View>
    </View>
  );
}
function Dot({ index, x, width }: { index: number; x: SharedValue<number>; width: number }) {
  const style = useAnimatedStyle(() => {
    const near = interpolate(Math.abs(x.get() / width - index), [0, 1], [1, 0], 'clamp');
    return { width: 10 + near * 22, opacity: 0.3 + near * 0.7 };
  });
  return <Animated.View style={style} className="h-2.5 rounded-full bg-accent" />;
}

export default function Welcome() {
  const t = useT();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const x = useSharedValue(0);
  const scroller = useAnimatedRef<Animated.ScrollView>();
  const [page, setPage] = useState(0);
  const current = useRef(0);
  const onScroll = useAnimatedScrollHandler((e) => { x.set(e.contentOffset.x); });
  const finish = () => changeSettings({ onboarded: true });
  const last = page === PAGES.length - 1;
  const settle = (offset: number) => { current.current = Math.round(offset / width); setPage(current.current); };
  return (
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 20 }}>
      <View className="h-12 flex-row items-center justify-between px-4"><LanguageSwitch />{last ? null : <TextButton compact label={t('Skip')} onPress={finish} />}</View>
      <Animated.ScrollView ref={scroller} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={16} onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.x)}>
        {PAGES.map((p, i) => <Page key={p.art} index={i} x={x} width={width} page={p} />)}
      </Animated.ScrollView>
      <View className="gap-7 px-6">
        <View className="flex-row justify-center gap-2" accessible accessibilityLabel={t('Page {n} of {total}', { n: page + 1, total: PAGES.length })}>{PAGES.map((p, i) => <Dot key={p.art} index={i} x={x} width={width} />)}</View>
        <PrimaryButton label={last ? t('Get started') : t('Continue')} onPress={() => {
          if (last) return finish();
          scroller.current?.scrollTo({ x: (page + 1) * width, animated: true });
          setPage(page + 1);
        }} />
      </View>
    </View>
  );
}
