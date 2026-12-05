import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { ENCORE } from '../constants/encoreTheme';

interface NativePdfViewProps {
  uri: string;
  page: number;
  theme: 'dark' | 'sepia' | 'light';
  zoom?: number;
  title: string;
  onLoadComplete: (numPages: number) => void;
  onPageChanged: (page: number, numPages: number) => void;
}

export const NativePdfView: React.FC<NativePdfViewProps> = ({
  uri,
  page,
  theme,
  zoom = 1,
  title,
}) => {
  const isBlobOrLocal = uri.startsWith('blob:') || uri.startsWith('/');
  const isExternalHttp = uri.startsWith('http://') || uri.startsWith('https://');
  const isMobileUa =
    typeof navigator !== 'undefined' &&
    /android|iphone|ipad|ipod/i.test(navigator.userAgent || '');

  // Desktop & modern browsers render same-origin /api/media PDFs natively with instant #page= jumping;
  // Mobile WebViews often lack inline PDF plugins, so offer Google Docs Viewer automatically on mobile if external.
  const [useGview, setUseGview] = useState<boolean>(!isBlobOrLocal && isMobileUa);
  const [loaded, setLoaded] = useState<boolean>(false);

  useEffect(() => {
    setUseGview(!isBlobOrLocal && isMobileUa);
    setLoaded(false);
  }, [uri, isBlobOrLocal, isMobileUa]);

  const filterStyle =
    theme === 'dark'
      ? 'invert(0.92) hue-rotate(180deg)'
      : theme === 'sepia'
      ? 'sepia(0.45) brightness(0.95)'
      : 'none';

  const proxiedPdfUrl = isExternalHttp
    ? `/api/media?url=${encodeURIComponent(uri)}`
    : uri;
  const nativeEmbedSrc = `${proxiedPdfUrl}#page=${page}&toolbar=0&navpanes=0`;
  const gviewSrc = `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(uri)}`;
  const activeSrc = useGview && !isBlobOrLocal ? gviewSrc : nativeEmbedSrc;

  if (Platform.OS !== 'web') {
    return <View style={styles.wrap} />;
  }

  return (
    <div
      style={{
        position: 'relative',
        flex: 1,
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        overflow: 'auto',
      }}
    >
      {/* Centered reading canvas (max-width 820px) */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: Math.round(820 * zoom),
          flex: 1,
          minHeight: '100%',
          backgroundColor:
            theme === 'dark' ? '#181818' : theme === 'sepia' ? '#EFE4C8' : '#FFFFFF',
          borderRadius: 6,
          overflow: 'hidden',
          transition: 'max-width 150ms ease',
        }}
      >
        {!loaded ? (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 4,
              backgroundColor: ENCORE.bgBase,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 14,
              padding: 24,
            }}
          >
            <div
              className="encore-skeleton"
              style={{ width: '82%', maxWidth: 520, height: 24, borderRadius: 4 }}
            />
            <div
              className="encore-skeleton"
              style={{ width: '82%', maxWidth: 520, height: 320, borderRadius: 6 }}
            />
            <div style={{ color: ENCORE.textSecondary, fontSize: 13 }}>
              Loading PDF canvas...
            </div>
          </div>
        ) : null}

        <iframe
          key={`${activeSrc}-${theme}`}
          src={activeSrc}
          title={title}
          onLoad={() => setLoaded(true)}
          onError={() => {
            if (!useGview && !isBlobOrLocal) {
              setUseGview(true);
            } else {
              setLoaded(true);
            }
          }}
          style={{
            width: '100%',
            height: '100%',
            minHeight: 'calc(100dvh - 180px)',
            border: 'none',
            filter: filterStyle,
            display: 'block',
          }}
        />
      </div>

      {/* Viewer switcher footer bar so users are never stuck on a blank embed */}
      {!isBlobOrLocal ? (
        <div
          style={{
            width: '100%',
            maxWidth: 820,
            padding: '8px 4px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={() => {
              setLoaded(false);
              setUseGview((v) => !v);
            }}
            style={{
              background: 'transparent',
              border: 'none',
              color: ENCORE.textSecondary,
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              padding: '4px 0',
            }}
          >
            {useGview ? 'Switch to native PDF viewer' : 'PDF blank? Switch to Google Docs Viewer'}
          </button>

          <a
            href={proxiedPdfUrl}
            download={`${title.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'lawaih-book'}.pdf`}
            style={{
              color: ENCORE.accentGreen,
              fontSize: 12,
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            Download PDF
          </a>
        </div>
      ) : null}
    </div>
  );
};

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
});
