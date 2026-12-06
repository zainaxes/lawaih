import React from 'react';
import { StyleSheet, View } from 'react-native';

export const LinearGradient: React.FC<{
  colors: string[];
  start?: { x: number; y: number };
  end?: { x: number; y: number };
  style?: any;
  children?: React.ReactNode;
}> = ({ colors, style, children }) => {
  const flat = StyleSheet.flatten(style) || {};
  const bg = colors && colors.length >= 2 ? `linear-gradient(135deg, ${colors[0]}, ${colors[colors.length - 1]})` : colors?.[0];
  return (
    <View style={[flat, bg ? ({ backgroundImage: bg } as any) : null]}>
      {children}
    </View>
  );
};
