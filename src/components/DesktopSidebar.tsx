import React from 'react';
import {
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../constants';
import { useLawaih } from '../context/LawaihContext';
import { CompanionRoute } from '../screens/LibraryScreen';
import { LAWAIH_TOKENS } from '../theme/tokens';

const LAWAIH_LOGO = require('../assets/images/lawaih-logo.png');

export type DesktopTab = 'Home' | 'Search' | 'Books' | 'Library' | 'Downloads';

interface DesktopSidebarProps {
  activeTab: DesktopTab;
  onSelectTab: (tab: DesktopTab) => void;
  onOpenCompanion: (route: CompanionRoute) => void;
}

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  activeTab,
  onSelectTab,
  onOpenCompanion,
}) => {
  const {
    catalog,
    selectedCategorySlug,
    setSelectedCategorySlug,
    isOnline,
    downloads,
    openSettings,
  } = useLawaih();

  const navItems: Array<{
    key: DesktopTab;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    iconActive: keyof typeof Ionicons.glyphMap;
  }> = [
    { key: 'Home', label: 'Home', icon: 'home-outline', iconActive: 'home' },
    {
      key: 'Search',
      label: 'Search',
      icon: 'search-outline',
      iconActive: 'search',
    },
    {
      key: 'Books',
      label: 'Sunni Kutub',
      icon: 'book-outline',
      iconActive: 'book',
    },
    {
      key: 'Library',
      label: 'Your Library',
      icon: 'library-outline',
      iconActive: 'library',
    },
    {
      key: 'Downloads',
      label: `Offline (${downloads.length})`,
      icon: 'arrow-down-circle-outline',
      iconActive: 'arrow-down-circle',
    },
  ];

  return (
    <View style={styles.sidebar}>
      {/* Brand Header */}
      <View style={styles.brandRow}>
        <View style={styles.logoFrame}>
          <Image
            source={LAWAIH_LOGO}
            style={styles.logoImg}
            resizeMode="contain"
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.brandTitle}>Taffarus</Text>
          <Text style={styles.brandSub}>100% Free · Halal</Text>
        </View>
        <TouchableOpacity onPress={openSettings} style={styles.settingsBtn}>
          <Ionicons name="settings-outline" size={19} color={colors.greyInactive} />
        </TouchableOpacity>
      </View>

      {/* Primary Navigation */}
      <View style={styles.navBlock}>
        {navItems.map((item) => {
          const active = activeTab === item.key;
          return (
            <TouchableOpacity
              key={item.key}
              style={[styles.navItem, active && styles.navItemActive]}
              onPress={() => onSelectTab(item.key)}
              activeOpacity={0.75}
            >
              <Ionicons
                name={active ? item.iconActive : item.icon}
                size={21}
                color={active ? colors.white : colors.greyInactive}
              />
              <Text style={[styles.navLabel, active && styles.navLabelActive]}>
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.divider} />

      <Text style={styles.sectionHeader}>COMPANION</Text>
      <View style={styles.navBlock}>
        <TouchableOpacity
          style={styles.compItem}
          onPress={() => onOpenCompanion('salah')}
        >
          <Ionicons name="compass-outline" size={17} color={colors.greyInactive} />
          <Text style={styles.compLabel}>Salah & Qibla</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.compItem}
          onPress={() => onOpenCompanion('tasbih')}
        >
          <Ionicons name="radio-button-on-outline" size={17} color={colors.greyInactive} />
          <Text style={styles.compLabel}>Digital Tasbih</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.compItem}
          onPress={() => onOpenCompanion('hijri')}
        >
          <Ionicons name="calendar-outline" size={17} color={colors.greyInactive} />
          <Text style={styles.compLabel}>Hijri Calendar</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.divider} />

      {/* Dynamic Categories */}
      <Text style={styles.sectionHeader}>CATEGORIES</Text>
      <ScrollView style={styles.catScroll} showsVerticalScrollIndicator={false}>
        <TouchableOpacity
          style={styles.catItem}
          onPress={() => {
            setSelectedCategorySlug('all');
            onSelectTab('Home');
          }}
        >
          <Text
            style={[
              styles.catText,
              selectedCategorySlug === 'all' && styles.catTextActive,
            ]}
          >
            All Reflections
          </Text>
        </TouchableOpacity>

        {(catalog?.categories || []).map((cat) => {
          const active = selectedCategorySlug === cat.slug;
          return (
            <TouchableOpacity
              key={cat.id}
              style={styles.catItem}
              onPress={() => {
                setSelectedCategorySlug(cat.slug);
                onSelectTab('Home');
              }}
            >
              <Text style={[styles.catText, active && styles.catTextActive]}>
                {cat.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Install Android App CTA */}
      <TouchableOpacity
        style={styles.downloadAppBtn}
        onPress={() => Linking.openURL('https://store.zainaxes.com/app/lawaih')}
      >
        <Ionicons name="phone-portrait-outline" size={16} color="#000" />
        <Text style={styles.downloadAppText}>Download Android APK</Text>
      </TouchableOpacity>

      {/* Connection Status Pill */}
      <View style={styles.statusPill}>
        <View
          style={[
            styles.statusDot,
            { backgroundColor: isOnline ? colors.brandPrimary : colors.goldAccent },
          ]}
        />
        <Text style={styles.statusText}>
          {isOnline ? 'Connected · Free Forever' : 'Offline Mode Active'}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  sidebar: {
    width: 256,
    backgroundColor: LAWAIH_TOKENS.bgVoid,
    paddingTop: 20,
    paddingHorizontal: 14,
    paddingBottom: 16,
    borderRightWidth: 1,
    borderRightColor: LAWAIH_TOKENS.borderSubtle,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 6,
    marginBottom: 18,
  },
  logoFrame: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#141414',
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoImg: {
    width: '100%',
    height: '100%',
  },
  brandTitle: {
    color: colors.white,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  brandSub: {
    color: colors.brandPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  settingsBtn: {
    padding: 6,
  },
  navBlock: {
    gap: 3,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  navItemActive: {
    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
  },
  navLabel: {
    color: colors.greyInactive,
    fontSize: 14,
    fontWeight: '600',
  },
  navLabelActive: {
    color: colors.white,
  },
  compItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 7,
    paddingHorizontal: 12,
  },
  compLabel: {
    color: colors.greyLight,
    fontSize: 13,
    fontWeight: '600',
  },
  divider: {
    height: 1,
    backgroundColor: LAWAIH_TOKENS.bgElevated,
    marginVertical: 12,
  },
  sectionHeader: {
    color: colors.greyInactive,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
    paddingHorizontal: 10,
    marginBottom: 6,
  },
  catScroll: {
    flex: 1,
  },
  catItem: {
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  catText: {
    color: colors.greyInactive,
    fontSize: 13,
    fontWeight: '500',
  },
  catTextActive: {
    color: colors.brandPrimary,
    fontWeight: '700',
  },
  downloadAppBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 9,
    borderRadius: 20,
    marginTop: 10,
  },
  downloadAppText: {
    color: '#000',
    fontSize: 12.5,
    fontWeight: '800',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#161616',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginTop: 10,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    color: colors.greyLight,
    fontSize: 12,
    fontWeight: '500',
  },
});
