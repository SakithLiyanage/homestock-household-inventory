import { useLocalSearchParams, useRouter } from 'expo-router';
import { Scanner, type ScanMode } from '@/features/scanner/Scanner';

/** The scanner opened from a form, to fill in one thing. */
export default function Capture() {
  const router = useRouter();
  const { mode } = useLocalSearchParams<{ mode: ScanMode }>();
  return <Scanner modes={[mode]} initial={mode} field onClose={() => router.back()} />;
}
