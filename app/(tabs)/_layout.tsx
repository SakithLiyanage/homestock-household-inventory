import { Tabs } from 'expo-router';
import { Fragment } from 'react';
import { TabBar } from '@/components/TabBar';
import { useSettings } from '@/stores/settings';
import { useColors } from '@/theme/colors';

export default function TabsLayout() {
  const c = useColors();
  const language = useSettings((s) => s.language);
  // Tabs stay in memory, so they are drawn afresh when the language changes; otherwise their dates keep the old month names.
  return (
    <Tabs screenLayout={({ children }) => <Fragment key={language}>{children}</Fragment>} tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, animation: 'fade', sceneStyle: { backgroundColor: c.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="inventory" />
      <Tabs.Screen name="scan" />
      <Tabs.Screen name="expenses" />
      <Tabs.Screen name="more" />
    </Tabs>
  );
}
