import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';
import { useColors } from '@/theme/colors';

export type IllustrationName = 'shelf' | 'calendar' | 'wallet' | 'list' | 'leaf' | 'offline' | 'bell' | 'family' | 'warranty';

/** One drawing language: flat jars and boxes standing on the same shelf line. */
export function Illustration({ name, size = 200 }: { name: IllustrationName; size?: number }) {
  const c = useColors();
  const deep = c.dark ? '#5E9A78' : '#183D32';
  const paper = c.surface;
  const jar = (x: number, h: number, fill: string, lid: string, level = 0.6) => (
    <G>
      <Rect x={x + 4} y={148 - h} width={28} height={8} rx={3} fill={lid} />
      <Rect x={x} y={156 - h} width={36} height={h} rx={8} fill={paper} stroke={deep} strokeWidth={3} />
      <Rect x={x + 5} y={156 - h * level} width={26} height={h * level - 5} rx={4} fill={fill} />
    </G>
  );
  const shelf = <Line x1={18} y1={158} x2={182} y2={158} stroke={deep} strokeWidth={6} strokeLinecap="round" />;
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200" accessible={false}>
      <Circle cx={100} cy={100} r={92} fill={c.tint} />
      {name === 'shelf' && <G>{jar(36, 72, c.leaf, deep)}{jar(82, 54, c.warn, c.accent, 0.8)}{jar(128, 84, c.accent, deep, 0.4)}{shelf}</G>}
      {name === 'calendar' && (
        <G>
          <Rect x={48} y={50} width={104} height={98} rx={14} fill={paper} stroke={deep} strokeWidth={4} />
          <Path d="M48 64a14 14 0 0 1 14-14h76a14 14 0 0 1 14 14v12H48z" fill={deep} />
          <Line x1={74} y1={40} x2={74} y2={58} stroke={c.accent} strokeWidth={7} strokeLinecap="round" />
          <Line x1={126} y1={40} x2={126} y2={58} stroke={c.accent} strokeWidth={7} strokeLinecap="round" />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <Circle key={i} cx={68 + (i % 4) * 21} cy={96 + Math.floor(i / 4) * 24} r={7} fill={i === 5 ? c.warn : i < 5 ? c.leaf : c.line} />)}
          <Circle cx={89} cy={120} r={13} fill="none" stroke={c.warn} strokeWidth={4} />
          {shelf}
        </G>
      )}
      {name === 'wallet' && (
        <G>
          <Rect x={42} y={78} width={104} height={70} rx={14} fill={deep} />
          <Rect x={60} y={52} width={62} height={60} rx={6} fill={paper} stroke={deep} strokeWidth={3} />
          {[66, 77, 88].map((y, i) => <Line key={y} x1={70} y1={y} x2={i === 2 ? 96 : 112} y2={y} stroke={i === 2 ? c.accent : c.line} strokeWidth={5} strokeLinecap="round" />)}
          <Rect x={42} y={98} width={104} height={50} rx={14} fill={c.accent} />
          <Rect x={122} y={112} width={36} height={24} rx={12} fill={c.warn} />
          <Circle cx={136} cy={124} r={4} fill={deep} />
          {shelf}
        </G>
      )}
      {name === 'list' && (
        <G>
          <Rect x={56} y={44} width={88} height={108} rx={12} fill={paper} stroke={deep} strokeWidth={4} />
          {[72, 98, 124].map((y, i) => (
            <G key={y}>
              <Rect x={68} y={y - 8} width={16} height={16} rx={5} fill={i < 2 ? c.accent : c.sunken} />
              {i < 2 && <Path d={`M72 ${y}l3 4 6-7`} stroke={paper} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
              <Line x1={94} y1={y} x2={i === 1 ? 120 : 130} y2={y} stroke={i < 2 ? c.leaf : c.line} strokeWidth={6} strokeLinecap="round" />
            </G>
          ))}
          {shelf}
        </G>
      )}
      {name === 'leaf' && (
        <G>
          <Path d="M100 142C60 128 56 82 70 52c34 4 64 28 58 66-3 14-14 22-28 24z" fill={c.leaf} stroke={deep} strokeWidth={4} strokeLinejoin="round" />
          <Path d="M100 156c0-34-8-62-22-84M98 118l18-12M92 98l-16-3" stroke={deep} strokeWidth={4} fill="none" strokeLinecap="round" />
          {shelf}
        </G>
      )}
      {name === 'offline' && (
        <G>
          <Path d="M66 132a26 26 0 0 1 2-52 36 36 0 0 1 69 8 22 22 0 0 1-3 44z" fill={paper} stroke={deep} strokeWidth={4} strokeLinejoin="round" />
          <Line x1={62} y1={64} x2={140} y2={146} stroke={c.warn} strokeWidth={7} strokeLinecap="round" />
        </G>
      )}
      {name === 'bell' && (
        <G>
          <Path d="M64 128c10-8 10-22 10-36a26 26 0 0 1 52 0c0 14 0 28 10 36z" fill={c.leaf} stroke={deep} strokeWidth={4} strokeLinejoin="round" />
          <Path d="M90 138a10 10 0 0 0 20 0" stroke={deep} strokeWidth={5} fill="none" strokeLinecap="round" />
          <Circle cx={132} cy={66} r={11} fill={c.warn} />
        </G>
      )}
      {name === 'warranty' && (
        <G>
          <Rect x={48} y={50} width={92} height={100} rx={12} fill={paper} stroke={deep} strokeWidth={4} />
          {[74, 92, 110].map((y, i) => <Line key={y} x1={64} y1={y} x2={i === 0 ? 124 : i === 1 ? 108 : 90} y2={y} stroke={i === 0 ? c.accent : c.line} strokeWidth={6} strokeLinecap="round" />)}
          <Path d="M118 132l-8 26 16-8 16 8-8-26z" fill={c.warn} stroke={deep} strokeWidth={3} strokeLinejoin="round" />
          <Circle cx={126} cy={116} r={23} fill={c.leaf} stroke={deep} strokeWidth={4} />
          <Path d="M116 116l7 8 13-15" stroke={deep} strokeWidth={5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </G>
      )}
      {name === 'family' && (
        <G>
          <Path d="M100 40l58 46h-10v64H52V86H42z" fill={paper} stroke={deep} strokeWidth={4} strokeLinejoin="round" />
          {[[78, 112, c.accent], [122, 112, c.warn], [100, 124, c.leaf]].map(([x, y, fill]) => (
            <G key={String(x)}>
              <Circle cx={Number(x)} cy={Number(y) - 12} r={9} fill={String(fill)} />
              <Path d={`M${Number(x) - 14} 150a14 ${150 - Number(y)} 0 0 1 28 0z`} fill={String(fill)} />
            </G>
          ))}
          {shelf}
        </G>
      )}
    </Svg>
  );
}
