import { useRouter } from 'expo-router';
import { CloudOff, TriangleAlert } from 'lucide-react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { calm } from '@/animations/presets';
import { useT } from '@/i18n';
import { useData } from '@/stores/data';
import { useSync } from '@/stores/sync';
import { useColors } from '@/theme/colors';
import { Press } from './Press';
import { Text } from './Text';

/** Shown only when there is something to know: offline, or a change the server refused. */
export function SyncBanner() {
  const t = useT();
  const c = useColors();
  const router = useRouter();
  const online = useSync((s) => s.online);
  const failed = useData((s) => s.pending.filter((e) => e.status === 'failed').length);
  const waiting = useData((s) => s.pending.filter((e) => e.status === 'pending').length);
  if (online && !failed) return null;
  const message = failed ? t('{n} changes need your attention', { n: failed }) : waiting ? t('Offline. {n} changes will be sent later', { n: waiting }) : t('Offline. You can keep working');
  const Icon = failed ? TriangleAlert : CloudOff;
  return (
    <Animated.View entering={calm(FadeInUp.duration(220))} exiting={calm(FadeOutUp.duration(160))}>
      <Press onPress={() => router.push('/settings/sync')} accessibilityLabel={message} className={`mx-5 mb-1 mt-1 min-h-[40px] flex-row items-center gap-2 rounded-field px-4 py-2 ${failed ? 'bg-danger-tint' : 'bg-warn-tint'}`}>
        <Icon size={18} color={failed ? c.dangerInk : c.warnInk} />
        <Text variant="label" tone={failed ? 'danger' : 'warn'} className="flex-1">{message}</Text>
      </Press>
    </Animated.View>
  );
}
