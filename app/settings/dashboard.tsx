import { ArrowDown, ArrowUp } from 'lucide-react-native';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { listLayout } from '@/animations/presets';
import { IconButton, Screen, Section, Surface, Text, ToggleRow } from '@/components';
import { useT } from '@/i18n';
import { changeSettings, useSettings, WIDGETS, type Widget } from '@/stores/settings';

const LABEL: Record<Widget, string> = { budget: 'Spending and budget', overview: 'Number of products', expiring: 'Use soon', suggestions: 'Good to know', activity: 'Recent activity' };

export default function DashboardSettings() {
  const t = useT();
  const shown = useSettings((s) => s.widgets);
  const hidden = WIDGETS.filter((w) => !shown.includes(w));
  const move = (i: number, by: -1 | 1) => {
    const next = [...shown];
    const [w] = next.splice(i, 1);
    if (w) next.splice(i + by, 0, w);
    changeSettings({ widgets: next });
  };
  return (
    <Screen title={t('Home screen')}>
      <Text tone="muted">{t('Choose what you see first when you open the app.')}</Text>
      <Section title={t('Shown')}>
        {shown.map((w, i) => (
          <Animated.View key={w} layout={listLayout}>
            <Surface className="flex-row items-center pr-2">
              <View className="flex-1"><ToggleRow first title={t(LABEL[w])} value onChange={() => changeSettings({ widgets: shown.filter((x) => x !== w) })} /></View>
              <IconButton icon={ArrowUp} label={t('Move {name} up', { name: t(LABEL[w]) })} disabled={i === 0} onPress={() => move(i, -1)} />
              <IconButton icon={ArrowDown} label={t('Move {name} down', { name: t(LABEL[w]) })} disabled={i === shown.length - 1} onPress={() => move(i, 1)} />
            </Surface>
          </Animated.View>
        ))}
        {!shown.length ? <Text tone="muted">{t('Nothing is shown. Turn something on below.')}</Text> : null}
      </Section>
      {hidden.length ? <Section title={t('Hidden')}><Surface>{hidden.map((w, i) => <ToggleRow key={w} first={i === 0} title={t(LABEL[w])} value={false} onChange={() => changeSettings({ widgets: [...shown, w] })} />)}</Surface></Section> : null}
    </Screen>
  );
}
