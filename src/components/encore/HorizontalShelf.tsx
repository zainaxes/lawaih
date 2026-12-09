import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, Z_INDEX } from '../../constants/encoreTheme';
import { LAWAIH_TOKENS } from '../../theme/tokens';

interface HorizontalShelfProps {
  title: string;
  subtitle?: string;
  onShowAll?: () => void;
  children: React.ReactNode;
}

export const HorizontalShelf: React.FC<HorizontalShelfProps> = ({
  title,
  subtitle,
  onShowAll,
  children,
}) => {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const rafId = requestAnimationFrame(updateScrollState);
    const el = rowRef.current;
    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateScrollState);
      observer.observe(el);
    }
    window.addEventListener('resize', updateScrollState);
    return () => {
      cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [children, updateScrollState]);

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
          <div style={{ minWidth: 0 }}>
            <h2
              style={{
                margin: 0,
                color: LAWAIH_TOKENS.textHeading,
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: '-0.02em',
                lineHeight: 1.25,
              }}
            >
              {title}
            </h2>
            {subtitle ? (
              <div
                style={{
                  color: LAWAIH_TOKENS.textSubdued,
                  fontSize: 13,
                  marginTop: 2,
                }}
              >
                {subtitle}
              </div>
            ) : null}
          </div>
          {onShowAll ? (
            <button
              type="button"
              className="encore-show-all"
              onClick={onShowAll}
              style={{
                background: 'transparent',
                border: 'none',
                color: LAWAIH_TOKENS.textSubdued,
                fontSize: 13,
                fontWeight: 600,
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
          {canScrollLeft ? (
            <>
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: -12,
                  top: 0,
                  bottom: 0,
                  width: 48,
                  zIndex: Z_INDEX.BASE + 4,
                  pointerEvents: 'none',
                  background: 'linear-gradient(to right, #141416, transparent)',
                }}
              />
              <button
                type="button"
                aria-label={`Scroll ${title} left`}
                className="encore-shelf-chevron is-visible"
                onClick={() => scrollByAmount(-560)}
                style={{
                  position: 'absolute',
                  left: 4,
                  top: '38%',
                  zIndex: Z_INDEX.BASE + 5,
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  border: '1px solid rgba(229, 229, 231, 0.10)',
                  backgroundColor: LAWAIH_TOKENS.bgSurface,
                  color: ENCORE.textPrimary,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                }}
              >
                <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
              </button>
            </>
          ) : null}

          <div
            ref={rowRef}
            onScroll={updateScrollState}
            className="encore-no-scrollbar"
            style={{
              display: 'flex',
              flexDirection: 'row',
              gap: 12,
              overflowX: 'auto',
              scrollBehavior: 'smooth',
              marginLeft: -12,
              marginRight: -12,
              paddingLeft: 12,
              paddingRight: 28,
            }}
          >
            {children}
          </div>

          {canScrollRight ? (
            <>
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  right: -12,
                  top: 0,
                  bottom: 0,
                  width: 48,
                  zIndex: Z_INDEX.BASE + 4,
                  pointerEvents: 'none',
                  background: 'linear-gradient(to left, #141416, transparent)',
                }}
              />
              <button
                type="button"
                aria-label={`Scroll ${title} right`}
                className="encore-shelf-chevron is-visible"
                onClick={() => scrollByAmount(560)}
                style={{
                  position: 'absolute',
                  right: 4,
                  top: '38%',
                  zIndex: Z_INDEX.BASE + 5,
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  border: '1px solid rgba(229, 229, 231, 0.10)',
                  backgroundColor: LAWAIH_TOKENS.bgSurface,
                  color: ENCORE.textPrimary,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                }}
              >
                <Ionicons name="chevron-forward" size={20} color="#FFFFFF" />
              </button>
            </>
          ) : null}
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
