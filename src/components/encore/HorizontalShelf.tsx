import React, { useRef } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE } from '../../constants/encoreTheme';

interface HorizontalShelfProps {
  title: string;
  onShowAll?: () => void;
  children: React.ReactNode;
}

export const HorizontalShelf: React.FC<HorizontalShelfProps> = ({
  title,
  onShowAll,
  children,
}) => {
  const rowRef = useRef<HTMLDivElement | null>(null);

  const scrollByAmount = (delta: number) => {
    if (rowRef.current) {
      rowRef.current.scrollBy({ left: delta, behavior: 'smooth' });
    }
  };

  if (Platform.OS === 'web') {
    return (
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <h2
            style={{
              margin: 0,
              color: ENCORE.textPrimary,
              fontSize: 24,
              fontWeight: 700,
              letterSpacing: -0.4,
              lineHeight: 1.25,
            }}
          >
            {title}
          </h2>
          {onShowAll ? (
            <button
              type="button"
              className="encore-show-all"
              onClick={onShowAll}
              style={{
                background: 'transparent',
                border: 'none',
                color: ENCORE.textSecondary,
                fontSize: 14,
                fontWeight: 700,
                cursor: 'pointer',
                padding: '4px 0',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              Show all
            </button>
          ) : null}
        </div>

        <div className="encore-shelf-wrap" style={{ position: 'relative' }}>
          <button
            type="button"
            aria-label={`Scroll ${title} left`}
            className="encore-shelf-chevron"
            onClick={() => scrollByAmount(-560)}
            style={{
              position: 'absolute',
              left: 4,
              top: '38%',
              zIndex: 10,
              width: 36,
              height: 36,
              borderRadius: '50%',
              border: 'none',
              backgroundColor: 'rgba(18, 18, 18, 0.92)',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
            }}
          >
            <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
          </button>

          <div
            ref={rowRef}
            className="encore-no-scrollbar"
            style={{
              display: 'flex',
              flexDirection: 'row',
              gap: 8,
              overflowX: 'auto',
              scrollBehavior: 'smooth',
              marginLeft: -12,
              marginRight: -12,
              paddingLeft: 12,
              paddingRight: 12,
            }}
          >
            {children}
          </div>

          <button
            type="button"
            aria-label={`Scroll ${title} right`}
            className="encore-shelf-chevron"
            onClick={() => scrollByAmount(560)}
            style={{
              position: 'absolute',
              right: 4,
              top: '38%',
              zIndex: 10,
              width: 36,
              height: 36,
              borderRadius: '50%',
              border: 'none',
              backgroundColor: 'rgba(18, 18, 18, 0.92)',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
            }}
          >
            <Ionicons name="chevron-forward" size={20} color="#FFFFFF" />
          </button>
        </div>
      </section>
    );
  }

  return (
    <View style={styles.nativeSection}>
      <View style={styles.nativeHeader}>
        <Text style={styles.nativeTitle}>{title}</Text>
        {onShowAll ? (
          <TouchableOpacity onPress={onShowAll}>
            <Text style={styles.nativeShowAll}>Show all</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.nativeRow}
      >
        {children}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  nativeSection: {
    gap: 12,
  },
  nativeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  nativeTitle: {
    color: ENCORE.textPrimary,
    fontSize: 20,
    fontWeight: '700',
  },
  nativeShowAll: {
    color: ENCORE.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  nativeRow: {
    gap: 8,
  },
});
