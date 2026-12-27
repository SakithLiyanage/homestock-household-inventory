import Svg, { Path } from 'react-native-svg';

/** The logo, also in assets/logo.svg: one line that is both a house and a G, with a fresh leaf above its shelf. */
export const HOUSE = 'M83 42 50 15 17 42V76a9 9 0 0 0 9 9H74a9 9 0 0 0 9-9V66H54';
export const LEAF = 'M39 58C32 44 41 33 60 34.5 62.5 51 54 61 39 58Z';

export function Logo({ size, house, leaf }: { size: number; house: string; leaf: string }) {
  return (
    <Svg width={size} height={size} viewBox="10 8 80 84">
      <Path d={HOUSE} stroke={house} strokeWidth={10.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Path d={LEAF} fill={leaf} />
    </Svg>
  );
}
