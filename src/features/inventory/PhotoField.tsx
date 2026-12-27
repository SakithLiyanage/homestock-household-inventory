import { Image } from 'expo-image';
import { Camera, ImageUp, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { enterPop } from '@/animations/presets';
import { BottomSheet, ListRow, Press, ProductImage, Surface, Text } from '@/components';
import { useT } from '@/i18n';
import { pickPhoto, takePhoto } from '@/services/photos';
import { attempt } from '@/utils/attempt';

/** `url` is already stored; `uri` is a new photo on this phone, uploaded when the record is sent. */
export type Photo = { url: string } | { uri: string } | null;

export function PhotoField({ photo, onChange, icon, size = 96, label }: { label?: string; photo: Photo; onChange: (p: Photo) => void; icon?: string; size?: number }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const run = (get: () => Promise<string | null>) => {
    setOpen(false);
    void attempt(async () => { const uri = await get(); if (uri) onChange({ uri }); });
  };
  return (
    <>
      <Press onPress={() => setOpen(true)} accessibilityLabel={`${label ? `${label}: ` : ''}${photo ? t('Change photo') : t('Add a photo')}`} className="flex-row items-center gap-4">
        <Animated.View key={photo ? ('uri' in photo ? photo.uri : photo.url) : 'none'} entering={enterPop}>
          {photo && 'uri' in photo ? <Image source={{ uri: photo.uri }} style={{ width: size, height: size, borderRadius: 20 }} contentFit="cover" /> : <ProductImage url={photo?.url} icon={icon} size={size} radius={20} />}
        </Animated.View>
        <View className="flex-1 gap-0.5">
          {label ? <Text variant="label">{label}</Text> : null}
          <Text variant="strong" tone="accent">{photo ? t('Change photo') : t('Add a photo')}</Text>
        </View>
      </Press>
      <BottomSheet open={open} onClose={() => setOpen(false)} title={label ?? t('Photo')}>
        <Surface>
          <ListRow first icon={Camera} title={t('Take a photo')} onPress={() => run(takePhoto)} />
          <ListRow icon={ImageUp} title={t('Choose from gallery')} onPress={() => run(pickPhoto)} />
          {photo ? <ListRow icon={Trash2} tone="danger" title={t('Remove photo')} onPress={() => { onChange(null); setOpen(false); }} /> : null}
        </Surface>
      </BottomSheet>
    </>
  );
}
