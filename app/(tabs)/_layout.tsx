import { Tabs } from 'expo-router';
import { TabBar } from '@/components/TabBar';
import { useColors } from '@/theme/colors';

export default function TabsLayout() {
  const c = useColors();
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, animation: 'fade', sceneStyle: { backgroundColor: c.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="inventory" />
      <Tabs.Screen name="scan" />
      <Tabs.Screen name="expenses" />
      <Tabs.Screen name="more" />
    </Tabs>
  );
}
