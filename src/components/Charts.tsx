import { useEffect, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { TIMING } from '@/animations/presets';
import { useT } from '@/i18n';
import { haptic } from '@/utils/haptics';
import { ProgressIndicator } from './Progress';
import { Text } from './Text';

export interface BarPoint { key: string; value: number; /** Under the axis; empty to skip. */ tick: string; /** In the readout. */ name: string }

function Bar({ ratio, active, dimmed, index }: { ratio: number; active: boolean; dimmed: boolean; index: number }) {
  const height = useSharedValue(0);
  useEffect(() => { height.set(withDelay(Math.min(index * 12, 260), withTiming(ratio, TIMING))); }, [height, index, ratio]);
  const style = useAnimatedStyle(() => ({ height: `${height.get() * 100}%` }));
  return <View className="flex-1 items-center justify-end"><Animated.View style={style} className={`w-full max-w-[24px] rounded-t ${active ? 'bg-primary' : 'bg-accent'} ${dimmed ? 'opacity-40' : ''}`} /></View>;
}

/** One series, zero baseline. Tap or slide a finger across to read exact values. */
export function BarChart({ points, format, title, height = 150 }: { points: BarPoint[]; format: (v: number) => string; title: string; height?: number }) {
  const t = useT();
  const [selected, setSelected] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const max = Math.max(...points.map((p) => p.value), 0);
  const peak = points.reduce<BarPoint | null>((best, p) => (p.value > (best?.value ?? 0) ? p : best), null);
  const active = selected === null ? null : points[selected];

  const pick = (x: number) => {
    if (!width) return;
    const i = Math.max(0, Math.min(points.length - 1, Math.floor((x / width) * points.length)));
    if (i !== selected) { haptic.tap(); setSelected(i); }
  };
  const pan = usePanGesture({
    activeOffsetX: [-8, 8], failOffsetY: [-12, 12],
    onUpdate: (e) => { 'worklet'; scheduleOnRN(pick, e.x); },
  });
  const tap = useTapGesture({ maxDistance: 10, onDeactivate: (e) => { 'worklet'; if (!e.canceled) scheduleOnRN(pick, e.x); } });
  const gesture = useSimultaneousGestures(pan, tap);
  const gap = points.length > 16 ? 2 : points.length > 8 ? 5 : 10;

  return (
    <View className="gap-2">
      <View className="min-h-[44px] justify-end">
        {active ? (
          <><Text variant="caption" tone="muted">{active.name}</Text><Text variant="subheading">{format(active.value)}</Text></>
        ) : peak ? (
          <><Text variant="caption" tone="muted">{t('Highest: {name}', { name: peak.name })}</Text><Text variant="subheading">{format(peak.value)}</Text></>
        ) : <Text tone="muted">{t('Nothing recorded in this period')}</Text>}
      </View>
      <GestureDetector gesture={gesture}>
        <View
          accessible accessibilityRole="adjustable" accessibilityLabel={title} accessibilityValue={{ text: active ? `${active.name}: ${format(active.value)}` : peak ? `${peak.name}: ${format(peak.value)}` : '' }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => setSelected((s) => Math.max(0, Math.min(points.length - 1, (s ?? -1) + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))}
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        >
          <View style={{ height, gap }} className="flex-row border-b border-line">
            {points.map((p, i) => <Bar key={p.key} index={i} ratio={max ? p.value / max : 0} active={i === selected} dimmed={selected !== null && i !== selected} />)}
          </View>
          <View style={{ gap }} className="flex-row pt-1.5">
            {points.map((p) => <View key={p.key} className="h-5 flex-1 items-center overflow-visible">{p.tick ? <Text variant="caption" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.1} className="absolute w-14 text-center">{p.tick}</Text> : null}</View>)}
          </View>
        </View>
      </GestureDetector>
    </View>
  );
}

export interface ShareRow { key: string; label: string; value: number; share: number }
/** Ranked shares as labelled bars: easier to compare than a pie, and readable without colour. */
export function ShareBars({ rows, format, limit = 6 }: { rows: ShareRow[]; format: (v: number) => string; limit?: number }) {
  const t = useT();
  const top = rows.slice(0, limit);
  const rest = rows.slice(limit);
  const all = rest.length ? [...top, { key: '__rest', label: t('{n} others', { n: rest.length }), value: rest.reduce((s, r) => s + r.value, 0), share: rest.reduce((s, r) => s + r.share, 0) }] : top;
  return (
    <View className="gap-4">
      {all.map((r) => (
        <View key={r.key} className="gap-1.5" accessible accessibilityLabel={`${r.label}: ${format(r.value)}, ${Math.round(r.share * 100)}%`}>
          <View className="flex-row items-baseline justify-between gap-3">
            <Text variant="label" className="flex-1" numberOfLines={1}>{r.label}</Text>
            <Text variant="strong">{format(r.value)}</Text>
            <Text variant="caption" tone="muted" className="w-10 text-right">{Math.round(r.share * 100)}%</Text>
          </View>
          <ProgressIndicator ratio={r.share} label={r.label} height={8} />
        </View>
      ))}
    </View>
  );
}
