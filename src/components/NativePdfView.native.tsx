import React from 'react';
import { StyleSheet } from 'react-native';
import Pdf from 'react-native-pdf';
import { LAWAIH_TOKENS } from '../theme/tokens';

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
  onLoadComplete,
  onPageChanged,
}) => {
  return (
    <Pdf
      source={{ uri, cache: true }}
      page={page}
      trustAllCerts={false}
      style={[
        styles.nativePdf,
        theme === 'sepia' && { backgroundColor: '#F4ECD8' },
        theme === 'light' && { backgroundColor: '#FFFFFF' },
      ]}
      onLoadComplete={onLoadComplete}
      onPageChanged={onPageChanged}
    />
  );
};

const styles = StyleSheet.create({
  nativePdf: {
    flex: 1,
    backgroundColor: LAWAIH_TOKENS.bgBase,
  },
});
