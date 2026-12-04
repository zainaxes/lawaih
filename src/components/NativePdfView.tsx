import React from 'react';
import { StyleSheet, View } from 'react-native';

interface NativePdfViewProps {
  uri: string;
  page: number;
  theme: 'dark' | 'sepia' | 'light';
  title: string;
  onLoadComplete: (numPages: number) => void;
  onPageChanged: (page: number, numPages: number) => void;
}

export const NativePdfView: React.FC<NativePdfViewProps> = ({
  uri,
  page,
  theme,
  title,
}) => {
  const filterStyle =
    theme === 'dark'
      ? 'invert(0.92) hue-rotate(180deg)'
      : theme === 'sepia'
      ? 'sepia(0.45) brightness(0.95)'
      : 'none';

  const viewerSrc = `${uri}#page=${page}&toolbar=0`;

  return (
    <View style={styles.wrap}>
      <iframe
        key={`${viewerSrc}-${theme}`}
        src={viewerSrc}
        title={title}
        style={{
          width: '100%',
          height: '100%',
          border: 'none',
          filter: filterStyle,
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
});
