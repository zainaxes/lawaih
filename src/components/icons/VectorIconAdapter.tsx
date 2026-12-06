import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Svg, {
  Circle,
  Ellipse,
  Line,
  Path,
  Polygon,
  Polyline,
  Rect,
} from 'react-native-svg';
import { ICON_PATHS, SvgShape } from './iconPaths.generated';

const ICON_ALIASES: Record<string, string> = {
  // Legacy FontAwesome / Feather / Material / MaterialCommunity mappings
  'bluetooth-b': 'bluetooth',
  'chevron-left': 'chevron-back',
  'chevron-right': 'chevron-forward',
  'heart-o': 'heart-outline',
  microphone: 'mic',
  'more-horizontal': 'ellipsis-horizontal',
  'playlist-play': 'list',
  speaker: 'volume-high-outline',
  'step-backward': 'play-skip-back',
  'step-forward': 'play-skip-forward',
  gear: 'settings-outline',
  cog: 'settings-outline',
  'devices': 'phone-portrait-outline',
  'library-music': 'library-outline',
  'account-music': 'person-outline',
  // Safe Ionicon variations
  'play-outline': 'play',
  'pause-outline': 'pause',
  'musical-note': 'musical-notes',
  'musical-note-outline': 'musical-notes-outline',
};

function resolveIconShapes(name: string): SvgShape[] | null {
  const key = ICON_ALIASES[name] || name;
  return ICON_PATHS[key] || ICON_PATHS['ellipse-outline'] || null;
}

export interface VectorIconProps {
  name: string;
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessible?: boolean;
}

function renderShape(shape: SvgShape, idx: number, color: string) {
  const common: Record<string, unknown> = {
    key: idx,
    fill: shape.fill === 'none' ? 'none' : shape.fill || color,
    stroke: shape.stroke === 'currentColor' ? color : shape.stroke,
    strokeWidth: shape.strokeWidth ? Number(shape.strokeWidth) : undefined,
    strokeLinecap: shape.strokeLinecap as 'round' | 'butt' | 'square' | undefined,
    strokeLinejoin: shape.strokeLinejoin as 'round' | 'bevel' | 'miter' | undefined,
    strokeMiterlimit: shape.strokeMiterlimit ? Number(shape.strokeMiterlimit) : undefined,
    fillRule: shape.fillRule as 'evenodd' | 'nonzero' | undefined,
  };

  switch (shape.tag) {
    case 'path':
      return <Path {...(common as any)} d={shape.d} />;
    case 'circle':
      return <Circle {...(common as any)} cx={shape.cx} cy={shape.cy} r={shape.r} />;
    case 'rect':
      return (
        <Rect
          {...(common as any)}
          x={shape.x}
          y={shape.y}
          rx={shape.rx}
          ry={shape.ry}
          width={shape.width}
          height={shape.height}
        />
      );
    case 'line':
      return (
        <Line
          {...(common as any)}
          x1={shape.x1}
          y1={shape.y1}
          x2={shape.x2}
          y2={shape.y2}
        />
      );
    case 'polyline':
      return <Polyline {...(common as any)} points={shape.points} />;
    case 'polygon':
      return <Polygon {...(common as any)} points={shape.points} />;
    case 'ellipse':
      return (
        <Ellipse
          {...(common as any)}
          cx={shape.cx}
          cy={shape.cy}
          rx={shape.rx}
          ry={shape.ry}
        />
      );
    default:
      return null;
  }
}

export const BaseVectorIcon: React.FC<VectorIconProps> = ({
  name,
  size = 20,
  color = '#FFFFFF',
  style,
  accessibilityLabel,
}) => {
  const shapes = resolveIconShapes(String(name || '')) || ICON_PATHS.play || [];

  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      style={style as any}
      accessibilityLabel={accessibilityLabel}
      accessible={Boolean(accessibilityLabel)}
    >
      {shapes.map((s, idx) => renderShape(s, idx, color))}
    </Svg>
  );
};

// Build glyphMap proxy so `keyof typeof Ionicons.glyphMap` and runtime checks keep full parity
const GLYPH_MAP: Record<string, boolean> = Object.keys(ICON_PATHS).reduce(
  (acc, k) => {
    acc[k] = true;
    return acc;
  },
  {} as Record<string, boolean>
);
for (const k of Object.keys(ICON_ALIASES)) {
  GLYPH_MAP[k] = true;
}

type IconComponent = React.FC<VectorIconProps> & {
  glyphMap: Record<string, boolean>;
  font: Record<string, never>;
};

function makeIconFamily(): IconComponent {
  const Comp = ((props: VectorIconProps) => <BaseVectorIcon {...props} />) as IconComponent;
  Comp.glyphMap = GLYPH_MAP;
  Comp.font = {};
  return Comp;
}

export const Ionicons = makeIconFamily();
export const Feather = makeIconFamily();
export const FontAwesome = makeIconFamily();
export const MaterialIcons = makeIconFamily();
export const MaterialCommunityIcons = makeIconFamily();
export const Entypo = makeIconFamily();
export type IoniconName = keyof typeof GLYPH_MAP | string;
export default Ionicons;
