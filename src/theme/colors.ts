import { useColorScheme } from 'nativewind';

/** The same tokens as global.css, for SVG, icons and native components that cannot take class names. */
const light = {
  bg: '#F4F4E9', surface: '#FFFFFF', sunken: '#EAECDE', line: '#DCE0D0', ink: '#1E2923', muted: '#5C6860', faint: '#78847B',
  primary: '#183D32', onPrimary: '#F4F4E9', accent: '#367B58', leaf: '#8FBF8A', tint: '#E2EEDE',
  warn: '#E6A23C', warnInk: '#86530C', danger: '#D85B55', dangerInk: '#A8342F', success: '#4B9668',
};
export type Palette = typeof light;
const dark: Palette = {
  bg: '#0F1814', surface: '#19251F', sunken: '#223029', line: '#304037', ink: '#EEF2EA', muted: '#A8B5AC', faint: '#829187',
  primary: '#8FBF8A', onPrimary: '#10221B', accent: '#8FBF8A', leaf: '#8FBF8A', tint: '#243C30',
  warn: '#ECB25C', warnInk: '#F3C98A', danger: '#E57872', dangerInk: '#F4A49F', success: '#6FB689',
};

export function useColors(): Palette & { dark: boolean } {
  const isDark = useColorScheme().colorScheme === 'dark';
  return { ...(isDark ? dark : light), dark: isDark };
}
