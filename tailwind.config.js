const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.tsx', './src/**/*.tsx'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    colors: {
      transparent: 'transparent', white: '#FFFFFF', black: '#000000',
      bg: v('bg'), surface: v('surface'), sunken: v('sunken'), line: v('line'), ink: v('ink'), muted: v('muted'), faint: v('faint'),
      primary: v('primary'), 'on-primary': v('on-primary'), accent: v('accent'), leaf: v('leaf'), tint: v('tint'),
      warn: v('warn'), 'warn-ink': v('warn-ink'), 'warn-tint': v('warn-tint'),
      danger: v('danger'), 'danger-ink': v('danger-ink'), 'danger-tint': v('danger-tint'), success: v('success'),
      forest: '#183D32', ivory: '#F4F4E9',
    },
    // One family per weight: React Native does not synthesise weights for custom fonts.
    fontFamily: { sans: ['Inter_400Regular'], medium: ['Inter_500Medium'], semibold: ['Inter_600SemiBold'], bold: ['Inter_700Bold'] },
    fontSize: {
      xs: ['13px', '18px'], sm: ['15px', '21px'], base: ['16px', '23px'], lg: ['18px', '25px'], xl: ['21px', '28px'],
      '2xl': ['26px', '33px'], '3xl': ['32px', '39px'], '4xl': ['40px', '47px'],
    },
    extend: { borderRadius: { card: '20px', field: '14px' } },
  },
};
