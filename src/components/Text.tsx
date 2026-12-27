import { Text as RNText, type TextProps } from 'react-native';

const VARIANTS = {
  display: 'font-bold text-4xl', title: 'font-bold text-2xl', heading: 'font-semibold text-xl', subheading: 'font-semibold text-lg',
  body: 'font-sans text-base', strong: 'font-semibold text-base', label: 'font-medium text-sm', caption: 'font-sans text-xs', captionStrong: 'font-semibold text-xs',
} as const;
const TONES = {
  ink: 'text-ink', muted: 'text-muted', accent: 'text-accent', onPrimary: 'text-on-primary', danger: 'text-danger-ink', warn: 'text-warn-ink', ivory: 'text-ivory', none: '',
} as const;

interface Props extends TextProps { variant?: keyof typeof VARIANTS; tone?: keyof typeof TONES; /** One line that shrinks instead of breaking a word: for labels in narrow columns. */ fit?: boolean }

/** The only text component: sizes, weights and colours come from the design system. */
export function Text({ variant = 'body', tone = 'ink', className = '', fit, ...props }: Props) {
  const heading = variant === 'display' || variant === 'title' || variant === 'heading';
  return (
    <RNText
      // Large system font sizes are respected; huge headings are capped so that they still fit.
      maxFontSizeMultiplier={heading ? 1.4 : 1.8}
      accessibilityRole={heading ? 'header' : undefined}
      className={`${VARIANTS[variant]} ${TONES[tone]} ${className}`}
      {...(fit && { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.65 })}
      {...props}
    />
  );
}
