import { scanFromURLAsync, CameraView, useCameraPermissions, type BarcodeType } from 'expo-camera';
import { useIsFocused, useRouter } from 'expo-router';
import { Flashlight, Images, Keyboard, SwitchCamera, X } from 'lucide-react-native';
import { useCallback, useEffect, useEffectEvent, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Linking, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { calm } from '@/animations/presets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatFlexible, type FlexibleDate } from '@shared/dates';
import { extractDates, mergeReadings, resolveDates, type DateCandidate, type DateResolution } from '@shared/ocr/dates';
import { parseProductLabel } from '@shared/ocr/product';
import { parseReceipt } from '@shared/ocr/receipt';
import { readPacket, recognizeText, type Region } from '@modules/text-recognition';
import { BottomSheet, DatePicker, EmptyState, FilterChips, IconButton, Press, PrimaryButton, SecondaryButton, Text, TextButton, TextField } from '@/components';
import { useCategories, useToday, useHousehold } from '@/hooks/useHousehold';
import { useT } from '@/i18n';
import { api, ApiError } from '@/services/api';
import { discard, keepPhoto, pickImage } from '@/services/photos';
import { useData } from '@/stores/data';
import { toast } from '@/stores/ui';
import { haptic } from '@/utils/haptics';
import { DateChoices } from './DateChoices';
import { applyLabel, draftFromProduct, editDraft, setDraft, sizeToStock, startDraft, useDraft } from './draft';
import { ScanFrame } from './Overlay';
import { frameInPhoto, sameBarcode, seenEnough, surelyRead } from './reading';

export type ScanMode = 'barcode' | 'label' | 'expiry' | 'receipt';
interface Lookup { source: 'household' | 'openfoodfacts' | 'none'; info?: { name: string; brand: string; size: { quantity: number; unit: string } | null; imageUrl: string | null; categoryKey: string | null } }

const CODES: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'itf14'];
const HELP: Record<ScanMode, string> = {
  barcode: 'Hold the barcode inside the frame', label: 'Fill the frame with the front of the packet', expiry: 'Keep the date inside the frame, a hand’s width away. It reads by itself', receipt: 'Lay the bill flat and fit all of it in the frame',
};
const STUCK: Record<ScanMode, string> = {
  barcode: 'Not reading? Hold the phone a hand’s width away, or type the number.', label: 'Hold still, then press the round button.',
  expiry: 'Not reading? Tilt the packet a little, turn on the light, or press the round button.', receipt: 'Long bill? Photograph the bottom half with the total.',
};

/** Tries to read a date by itself this many times, then waits for the button. */
const TRIES = 10;
const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

interface Props {
  modes: ScanMode[];
  initial: ScanMode;
  /** Only look a product up; do not start adding it. */
  find?: boolean;
  /** Return to the form that opened the scanner. */
  field?: boolean;
  onClose: () => void;
}

export function Scanner({ modes, initial, find, field, onClose }: Props) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const focused = useIsFocused();
  const today = useToday();
  const categories = useCategories();
  const canAdd = useHousehold().allowed('inventory');
  const [permission, ask] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const locked = useRef(false);
  const frameView = useRef<ComponentRef<typeof View>>(null);
  const screen = useRef({ width: 0, height: 0 });
  /** What the last few pictures of this packet said. */
  const seen = useRef<DateCandidate[][]>([]);
  const shooting = useRef<Promise<unknown>>(Promise.resolve());
  const lastCode = useRef('');

  const [mode, setMode] = useState(initial);
  const [torch, setTorch] = useState(false);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState(false);
  const [stuck, setStuck] = useState(false);
  const [dates, setDates] = useState<DateResolution | null>(null);
  const [typing, setTyping] = useState(false);
  const [code, setCode] = useState('');
  const [tired, setTired] = useState(false);
  const [picking, setPicking] = useState(false);

  const release = useCallback(() => { locked.current = false; seen.current = []; lastCode.current = ''; setBusy(false); setFound(false); setTired(false); }, []);
  useEffect(() => { if (focused) release(); else { setTorch(false); setReady(false); } }, [focused, release]);
  useEffect(() => {
    setStuck(false);
    const timer = setTimeout(() => setStuck(true), 7000);
    return () => clearTimeout(timer);
  }, [mode, focused]);

  const toForm = () => { if (field) onClose(); else router.push('/products/confirm'); };

  const gotBarcode = async (value: string) => {
    if (locked.current) return;
    locked.current = true;
    setFound(true);
    setBusy(true);
    haptic.success();
    if (field) { editDraft({ barcode: value }); onClose(); return; }
    const own = Object.values(useData.getState().view.products).find((p) => !!p.barcode && sameBarcode(p.barcode, value));
    if (own) {
      if (find) { router.push(`/products/${own._id}`); return; }
      startDraft(draftFromProduct(own));
      toForm();
      return;
    }
    if (!canAdd) {
      toast(t('This product is not in your home'), 'info');
      setTimeout(release, 2500);
      return;
    }
    if (find) toast(t('You do not have this product yet. You can add it now'), 'info');
    startDraft({ barcode: value });
    try {
      const { info } = await api<Lookup>(`/products/lookup/${encodeURIComponent(value)}`, { householdId: useData.getState().householdId });
      if (info) {
        setDraft({
          ...sizeToStock(info.size, info.name), brand: info.brand, categoryId: categories.byKey(info.categoryKey), photo: info.imageUrl ? { url: info.imageUrl } : null,
          // Community data: usually right, but worth a look.
          confidence: { name: 0.85, brand: 0.85 },
        });
      } else toast(t('New barcode. Type the name once and we remember it'), 'info');
    } catch (error) {
      toast(error instanceof ApiError && error.code === 'NETWORK' ? t('No internet, so we could not look this up. Please type the name') : t('We could not look this up. Please type the name'), 'info');
    }
    toForm();
  };

  /** Where the frame is in a picture just taken. Null reads the whole picture. */
  const frameRegion = (photo: { width: number; height: number }): Promise<Region | null> => new Promise((done) => {
    if (!frameView.current) { done(null); return; }
    frameView.current.measureInWindow((x, y, width, height) => done(frameInPhoto({ x, y, width, height }, screen.current, photo)));
  });
  const readDate = async (uri: string, region: Region | null, quick = false): Promise<DateResolution> => {
    const readings = await readPacket(uri, region, quick);
    seen.current = [...seen.current, ...readings.map((r) => extractDates(r.lines))].slice(-9);
    return resolveDates(mergeReadings(seen.current), today);
  };
  const showDate = (result: DateResolution) => {
    if (result.status !== 'none') haptic.success(); else haptic.warning();
    setFound(result.status !== 'none');
    setDates(result);
  };

  const read = async (uri: string, region: Region | null = null) => {
    setBusy(true);
    try {
      if (mode === 'barcode') {
        const [hit] = await scanFromURLAsync(uri, CODES);
        if (hit?.data) { await gotBarcode(hit.data); return; }
        toast(t('No barcode found in this picture'), 'error');
        return;
      }
      if (mode === 'expiry') {
        let result = await readDate(uri, region);
        // Outside the frame, or a sideways packet: look at everything.
        if (region && result.status !== 'confident') result = await readDate(uri, null);
        showDate(result);
        return;
      }
      const { lines } = await recognizeText(uri);
      if (!lines.length) { toast(t('No text found. Move closer and hold still'), 'error'); return; }
      const kept = await keepPhoto(uri);
      if (mode === 'receipt') {
        useDraft.setState({ receipt: { scan: parseReceipt(lines), uri: kept } });
        haptic.success();
        if (field) onClose(); else router.push('/expenses/new?receipt=1');
        return;
      }
      if (!field) startDraft();
      const readings = await readPacket(uri);
      applyLabel(parseProductLabel(lines, readings.map((r) => r.lines), today), kept);
      setFound(true);
      haptic.success();
      toForm();
    } catch {
      toast(t('This picture could not be read. Please try again'), 'error');
    } finally {
      if (mode !== 'barcode' || !locked.current) setBusy(false);
    }
  };
  const capture = async () => {
    if (busy || !ready) return;
    haptic.press();
    setBusy(true);
    try {
      await shooting.current;
      if (mode === 'expiry') seen.current = [];
      const photo = await camera.current?.takePictureAsync({ quality: 0.9, shutterSound: false });
      if (photo) { await read(photo.uri, mode === 'expiry' ? await frameRegion(photo) : null); discard(photo.uri); } else setBusy(false);
    } catch {
      setBusy(false);
      toast(t('The camera did not take the picture. Please try again'), 'error');
    }
  };
  const gallery = async () => {
    setPicking(true);
    try { const uri = await pickImage(); if (uri) { await shooting.current; seen.current = []; await read(uri); } } catch { toast(t('This picture could not be opened'), 'error'); }
    setPicking(false);
  };
  const searching = mode === 'expiry' && ready && focused && !busy && !dates && !typing && !tired && !picking;
  const tryOnce = useEffectEvent(async (current: () => boolean): Promise<'found' | 'nothing' | 'failed'> => {
    try {
      const photo = await camera.current?.takePictureAsync({ quality: 0.8, shutterSound: false });
      if (!photo) return 'failed';
      const result = current() ? await readDate(photo.uri, await frameRegion(photo), true) : null;
      discard(photo.uri);
      if (!result || !current() || !seenEnough(result)) return 'nothing';
      showDate(result);
      return 'found';
    } catch { return 'failed'; }
  });
  useEffect(() => {
    if (!searching) return;
    let live = true;
    void (async () => {
      let failed = 0;
      await wait(600);
      for (let n = 0; live && n < TRIES && failed < 2; n++) {
        const attempt = tryOnce(() => live);
        shooting.current = attempt;
        const outcome = await attempt;
        if (outcome === 'found') return;
        if (outcome === 'failed') failed++;
        await wait(300);
      }
      if (live) setTired(true);
    })();
    return () => { live = false; };
  }, [searching]);
  const chooseDate = (expiry: FlexibleDate, confidence?: number) => {
    if (!field) startDraft();
    editDraft({ expiry, dateOptions: [] });
    if (dates?.manufacture && !useDraft.getState().draft.manufactureDate) setDraft({ manufactureDate: dates.manufacture.date });
    if (confidence) setDraft({ confidence: { ...useDraft.getState().draft.confidence, expiry: confidence } });
    setDates(null);
    toForm();
  };
  const typeInstead = () => {
    if (mode === 'barcode') { setTyping(true); return; }
    if (mode === 'receipt') { if (field) onClose(); else router.push('/expenses/new'); return; }
    if (mode === 'expiry') { setDates({ status: 'none', expiry: null, manufacture: null, options: [] }); return; }
    if (!field) startDraft();
    toForm();
  };

  if (!permission) return <View className="flex-1 bg-black" />;
  if (!permission.granted) {
    return (
      <View className="flex-1 justify-center bg-bg px-5" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <EmptyState illustration="shelf" title={t('Let Gedara use the camera')} message={t('It reads barcodes, dates and bills. Text is read on this phone. A photo is only saved if you save the product or bill.')}
          action={(
            <View className="gap-2">
              <PrimaryButton label={permission.canAskAgain ? t('Allow camera') : t('Open settings')} onPress={() => void (permission.canAskAgain ? ask() : Linking.openSettings())} />
              {canAdd ? <SecondaryButton label={t('Type it in')} onPress={() => { if (field) onClose(); else router.push('/products/confirm?manual=1'); }} /> : null}
              <TextButton label={t('Back')} onPress={onClose} />
            </View>
          )} />
      </View>
    );
  }

  const wide = Math.min(window.width - 56, 420);
  const frame = { barcode: { w: wide, h: 170 }, label: { w: wide, h: Math.min(360, window.height * 0.42) }, expiry: { w: Math.round(wide * 0.75), h: 116 }, receipt: { w: wide, h: window.height * 0.5 } }[mode];
  const labels: Record<ScanMode, string> = { barcode: t('Barcode'), label: t('Packet'), expiry: t('Expiry date'), receipt: t('Bill') };
  const sheetOpen = !!dates || typing;

  return (
    <View className="flex-1 bg-black" onLayout={(e) => { screen.current = e.nativeEvent.layout; }}>
      {focused ? (
        <CameraView ref={camera} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} facing={facing} enableTorch={torch} autofocus="off" animateShutter={false} onCameraReady={() => setReady(true)}
          barcodeScannerSettings={{ barcodeTypes: CODES }} onBarcodeScanned={mode === 'barcode' && !busy && !sheetOpen ? ({ data, type }) => {
            // Some kinds have no check digit, so they must read the same twice.
            if (surelyRead(type, data) || lastCode.current === data) void gotBarcode(data); else lastCode.current = data;
          } : undefined} />
      ) : null}

      <View className="flex-row items-center justify-between px-5" style={{ paddingTop: insets.top + 8 }}>
        <IconButton onDark icon={X} label={t('Close scanner')} onPress={onClose} />
        <View className="flex-row gap-3">
          <IconButton onDark icon={Flashlight} label={torch ? t('Turn off light') : t('Turn on light')} active={torch} onPress={() => setTorch(!torch)} />
          <IconButton onDark icon={SwitchCamera} label={t('Switch camera')} onPress={() => { setTorch(false); setFacing(facing === 'back' ? 'front' : 'back'); }} />
        </View>
      </View>

      <View className="flex-1 items-center justify-center gap-6" pointerEvents="none">
        <View ref={frameView} collapsable={false}><ScanFrame width={frame.w} height={frame.h} searching={mode === 'expiry' ? searching : mode === 'barcode' && ready && !busy && !sheetOpen} found={found} /></View>
        <Animated.View key={`${mode}${stuck}${tired}`} entering={calm(FadeIn)} exiting={calm(FadeOut)} className="mx-8 rounded-2xl bg-black/60 px-4 py-2.5">
          <Text variant="label" tone="ivory" className="text-center" accessibilityLiveRegion="polite">{busy ? t('Reading…') : t(stuck || tired ? STUCK[mode] : HELP[mode])}</Text>
        </Animated.View>
      </View>

      <View className="gap-5 rounded-t-[28px] bg-bg pt-5" style={{ paddingBottom: insets.bottom + 16 }}>
        {modes.length > 1 ? <View className="px-5"><FilterChips value={mode} onChange={(m) => { setMode(m); release(); }} options={modes.map((m) => ({ value: m, label: labels[m] }))} /></View> : null}
        <View className="flex-row items-center justify-around px-6">
          <Side icon={Images} label={t('Gallery')} onPress={() => void gallery()} disabled={busy} />
          <Press onPress={() => void capture()} disabled={busy || !ready} scale={0.9} accessibilityLabel={t('Take picture')} className={`h-[76px] w-[76px] items-center justify-center rounded-full border-4 border-accent ${mode === 'barcode' ? 'opacity-40' : ''}`}>
            {busy ? <ActivityIndicator size="large" /> : <View className="h-[58px] w-[58px] rounded-full bg-primary" />}
          </Press>
          <Side icon={Keyboard} label={t('Type it')} onPress={typeInstead} disabled={busy} />
        </View>
      </View>

      <BottomSheet open={!!dates} onClose={() => { setDates(null); release(); }} title={dates?.status === 'confident' ? t('Is this the expiry date?') : dates?.status === 'choose' && dates.options.length > 1 ? t('Which one is the expiry date?') : dates?.status === 'choose' ? t('Is this the expiry date?') : t('Expiry date')}>
        {dates?.status === 'confident' && dates.expiry ? (
          <View className="gap-3">
            <View className="items-center gap-1 rounded-card bg-surface py-6"><Text variant="display">{formatFlexible(dates.expiry.date)}</Text><Text variant="caption" tone="muted">{t('Read from “{text}”', { text: dates.expiry.raw.trim() })}</Text></View>
            <PrimaryButton label={t('Yes, use this date')} onPress={() => chooseDate(dates.expiry!.date, dates.expiry!.confidence)} />
          </View>
        ) : dates?.status === 'choose' ? (
          <View className="gap-3"><Text tone="muted">{t('We are not sure, so please check the packet.')}</Text><DateChoices options={dates.options} onChoose={(d) => chooseDate(d)} /></View>
        ) : <Text tone="muted">{t('Choose the date printed on the packet, or close this and scan again.')}</Text>}
        <DatePicker label={dates?.status === 'none' ? t('Expiry date') : t('None of these? Choose it yourself')} value={null} today={today} onChange={(d) => { if (d) chooseDate(d); }} />
        <SecondaryButton label={t('Scan again')} onPress={() => { setDates(null); release(); }} />
      </BottomSheet>

      <BottomSheet open={typing} onClose={() => setTyping(false)} title={t('Type the barcode')} footer={(
        <View className="gap-2">
          <PrimaryButton label={t('Look it up')} disabled={!/^[A-Za-z0-9-]{4,48}$/.test(code.trim())} onPress={() => { setTyping(false); void gotBarcode(code.trim()); setCode(''); }} />
          {field || find ? null : <TextButton label={t('There is no barcode')} onPress={() => { setTyping(false); startDraft(); toForm(); }} />}
        </View>
      )}>
        <TextField label={t('Number under the bars')} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={48} />
      </BottomSheet>
    </View>
  );
}

function Side({ icon: Icon, label, onPress, disabled }: { icon: typeof X; label: string; onPress: () => void; disabled: boolean }) {
  return (
    <View className="w-20 items-center gap-1.5">
      <IconButton icon={Icon} label={label} onPress={onPress} disabled={disabled} />
      <Text variant="caption" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.2}>{label}</Text>
    </View>
  );
}
