import '@/theme/global.css';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import * as Notifications from 'expo-notifications';
import { Stack, useRouter, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AnimatedSplash } from '@/components/AnimatedSplash';
import { ConfirmationDialog, ToastNotification } from '@/components/Feedback';
import { t } from '@/i18n';
import { setSlowHandler, wakeServer } from '@/services/api';
import { registerPush } from '@/services/push';
import { scheduleReminders, setupChannels } from '@/services/reminders';
import { useData } from '@/stores/data';
import { restoreSession, useSession } from '@/stores/session';
import { loadSettings, useSettings } from '@/stores/settings';
import { toast } from '@/stores/ui';
import { useColors } from '@/theme/colors';

setSlowHandler(() => toast(t('The server is waking up. This can take a minute'), 'info'));
SplashScreen.preventAutoHideAsync().catch(() => undefined);
export { ErrorBoundary } from '@/components/ErrorBoundary';

/** Keeps the phone's reminders in step with the inventory. */
function useReminders() {
  const view = useData((s) => s.view);
  const ready = useData((s) => s.ready);
  const householdId = useData((s) => s.householdId);
  const preferences = useSession((s) => s.preferences);
  const language = useSettings((s) => s.language);
  useEffect(() => { void setupChannels().catch(() => undefined); }, [language]);
  useEffect(() => {
    if (!ready || !householdId) return;
    const timezone = view.households[householdId]?.timezone ?? 'Asia/Colombo';
    const timer = setTimeout(() => { scheduleReminders(view, preferences, timezone).catch(() => undefined); }, 1500);
    return () => clearTimeout(timer);
  }, [view.inventoryBatches, view.products, view.warranties, preferences, ready, householdId, language]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (householdId) void registerPush(householdId); }, [householdId]);
}

function useNotificationTaps(enabled: boolean) {
  const router = useRouter();
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const route = response?.notification.request.content.data?.['route'];
    if (!enabled || typeof route !== 'string' || !route.startsWith('/')) return;
    Notifications.clearLastNotificationResponse();
    router.push(route as Href);
  }, [response, enabled, router]);
}

function Navigator() {
  const c = useColors();
  const status = useSession((s) => s.status);
  const householdId = useSession((s) => s.householdId);
  const onboarded = useSettings((s) => s.onboarded);
  const signedIn = status === 'signedIn';
  const home = signedIn && !!householdId;
  useReminders();
  useNotificationTaps(home);
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: 'slide_from_right' }}>
      <Stack.Protected guard={!signedIn && !onboarded}><Stack.Screen name="(onboarding)/welcome" options={{ animation: 'fade' }} /></Stack.Protected>
      <Stack.Protected guard={!signedIn && onboarded}>
        <Stack.Screen name="(auth)/login" options={{ animation: 'fade' }} />
        <Stack.Screen name="(auth)/register" />
        <Stack.Screen name="(auth)/forgot" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !householdId}><Stack.Screen name="(setup)/setup" options={{ animation: 'fade' }} /></Stack.Protected>
      <Stack.Protected guard={home}>
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        {['capture', 'products/[id]', 'products/confirm', 'products/edit', 'products/batch', 'inventory/activity', 'inventory/groups', 'expiry/index', 'expenses/new', 'expenses/[id]', 'expenses/budget', 'expenses/stock', 'shopping/index', 'shopping/[id]', 'shopping/checkout',
          'analytics/waste', 'warranties/index', 'warranties/[id]', 'warranties/edit', 'household/index', 'household/invite', 'household/edit', 'household/add', 'notifications', 'voice', 'settings/profile', 'settings/notifications', 'settings/appearance', 'settings/dashboard',
          'settings/security', 'settings/privacy', 'settings/sync'].map((name) => <Stack.Screen key={name} name={name} />)}
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const c = useColors();
  const [fontsReady, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  const [settled, setSettled] = useState(false);
  const status = useSession((s) => s.status);
  useEffect(() => {
    wakeServer();
    loadSettings().catch(() => undefined).then(restoreSession).finally(() => setSettled(true));
  }, []);
  const ready = (fontsReady || !!fontError) && settled && status !== 'loading';
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <View className="flex-1 bg-bg">
          {ready ? <Navigator /> : null}
          <ToastNotification />
          <ConfirmationDialog />
          <AnimatedSplash ready={ready} />
          <StatusBar style={c.dark ? 'light' : 'dark'} />
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
