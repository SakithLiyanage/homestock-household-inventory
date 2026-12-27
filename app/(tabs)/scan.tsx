import { useLocalSearchParams, useRouter } from 'expo-router';
import { Scanner } from '@/features/scanner/Scanner';
import { useHousehold } from '@/hooks/useHousehold';

export default function Scan() {
  const router = useRouter();
  const { find } = useLocalSearchParams<{ find?: string }>();
  const { allowed } = useHousehold();
  // People who may only look can still search by barcode.
  const search = find === '1' || !allowed('inventory');
  return <Scanner key={search ? 'find' : 'add'} modes={search ? ['barcode'] : ['barcode', 'label', 'expiry', 'receipt']} initial="barcode" find={search} onClose={() => (router.canGoBack() ? router.back() : router.navigate('/'))} />;
}
