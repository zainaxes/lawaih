import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { ENCORE } from '../../constants/encoreTheme';

export const EqualizerBars: React.FC<{ color?: string }> = ({
  color = ENCORE.accentGreen,
}) => {
  if (Platform.OS === 'web') {
    return (
      <div
        aria-label="Playing"
        style={{
          display: 'inline-flex',
          alignItems: 'flex-end',
          justifyContent: 'center',
          gap: 2,
          width: 14,
          height: 14,
        }}
      >
        <span
          className="encore-eq-bar-1"
          style={{ width: 3, borderRadius: 1, backgroundColor: color, height: 10 }}
        />
        <span
          className="encore-eq-bar-2"
          style={{ width: 3, borderRadius: 1, backgroundColor: color, height: 14 }}
        />
        <span
          className="encore-eq-bar-3"
          style={{ width: 3, borderRadius: 1, backgroundColor: color, height: 8 }}
        />
      </div>
    );
  }

  return (
    <View style={styles.wrap}>
      <View style={[styles.bar, { height: 10, backgroundColor: color }]} />
      <View style={[styles.bar, { height: 14, backgroundColor: color }]} />
      <View style={[styles.bar, { height: 8, backgroundColor: color }]} />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 2,
    width: 14,
    height: 14,
  },
  bar: {
    width: 3,
    borderRadius: 1,
  },
});
