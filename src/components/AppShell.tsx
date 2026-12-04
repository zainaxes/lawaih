import React, { useMemo, useState } from 'react';
import {
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';
import { useLawaih } from '../context/LawaihContext';
import { DesktopSidebar, DesktopTab } from './DesktopSidebar';
import { PlayerBar } from './PlayerBar';
import { QualityPickerSheet } from './QualityPickerSheet';
import { ReportModal } from './ReportModal';
import { SettingsModal } from './SettingsModal';
import { HomeScreen } from '../screens/HomeScreen';
import { SearchScreen } from '../screens/SearchScreen';
import { BooksScreen } from '../screens/BooksScreen';
import { BookReaderScreen } from '../screens/BookReaderScreen';
import { CompanionRoute, LibraryScreen } from '../screens/LibraryScreen';
import { ReciterScreen } from '../screens/ReciterScreen';
import { NowPlayingModal } from '../screens/NowPlayingModal';
import { SalahScreen } from '../screens/companion/SalahScreen';
import { TasbihScreen } from '../screens/companion/TasbihScreen';
import { HijriScreen } from '../screens/companion/HijriScreen';
import { Book, Reciter } from '../types/catalog';

export const AppShell: React.FC = () => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const {
    catalog,
    sharedPlaylist,
    dismissSharedPlaylist,
    playTrack,
    createPlaylist,
  } = useLawaih();

  const [activeTab, setActiveTab] = useState<DesktopTab>('Home');
  const [selectedReciter, setSelectedReciter] = useState<Reciter | null>(null);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [companionRoute, setCompanionRoute] = useState<CompanionRoute | null>(
    null
  );
  const [playerModalVisible, setPlayerModalVisible] = useState(false);

  const sharedTracks = useMemo(() => {
    if (!sharedPlaylist || !catalog) return [];
    const byId = new Map(catalog.tracks.map((t) => [t.id, t]));
    return sharedPlaylist.trackIds
      .map((id) => byId.get(id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));
  }, [sharedPlaylist, catalog]);

  const handleOpenReciter = (reciter: Reciter) => {
    setSelectedBook(null);
    setCompanionRoute(null);
    setSelectedReciter(reciter);
  };

  const handleOpenBook = (book: Book) => {
    setSelectedReciter(null);
    setCompanionRoute(null);
    setSelectedBook(book);
  };

  const handleSelectTab = (tab: DesktopTab) => {
    setSelectedReciter(null);
    setSelectedBook(null);
    setCompanionRoute(null);
    setActiveTab(tab);
  };

  const renderMainContent = () => {
    if (companionRoute === 'salah') {
      return <SalahScreen onBack={() => setCompanionRoute(null)} />;
    }
    if (companionRoute === 'tasbih') {
      return <TasbihScreen onBack={() => setCompanionRoute(null)} />;
    }
    if (companionRoute === 'hijri') {
      return <HijriScreen onBack={() => setCompanionRoute(null)} />;
    }

    if (selectedBook) {
      return (
        <BookReaderScreen
          book={selectedBook}
          onBack={() => setSelectedBook(null)}
        />
      );
    }

    if (selectedReciter) {
      return (
        <ReciterScreen
          reciter={selectedReciter}
          onBack={() => setSelectedReciter(null)}
        />
      );
    }

    switch (activeTab) {
      case 'Search':
        return <SearchScreen onOpenReciter={handleOpenReciter} />;
      case 'Books':
        return <BooksScreen onOpenBook={handleOpenBook} />;
      case 'Library':
        return (
          <LibraryScreen
            initialFilter="all"
            onOpenReciter={handleOpenReciter}
            onOpenCompanion={setCompanionRoute}
          />
        );
      case 'Downloads':
        return (
          <LibraryScreen
            initialFilter="downloaded"
            onOpenReciter={handleOpenReciter}
            onOpenCompanion={setCompanionRoute}
          />
        );
      case 'Home':
      default:
        return (
          <HomeScreen
            onOpenReciter={handleOpenReciter}
            onOpenDownloads={() => handleSelectTab('Downloads')}
            onOpenBook={handleOpenBook}
          />
        );
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      {sharedPlaylist && sharedTracks.length > 0 ? (
        <View style={styles.sharedBanner}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sharedTitle} numberOfLines={1}>
              Shared Playlist: {sharedPlaylist.name} ({sharedTracks.length})
            </Text>
          </View>
          <TouchableOpacity
            style={styles.sharedPlayBtn}
            onPress={() => {
              playTrack(sharedTracks[0], sharedTracks);
              dismissSharedPlaylist();
            }}
          >
            <Text style={styles.sharedPlayText}>Play</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.sharedSaveBtn}
            onPress={async () => {
              await createPlaylist(
                sharedPlaylist.name,
                undefined,
                sharedTracks.map((t) => t.id)
              );
              dismissSharedPlaylist();
              handleSelectTab('Library');
            }}
          >
            <Text style={styles.sharedSaveText}>Save</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={dismissSharedPlaylist}>
            <Ionicons name="close" size={18} color="#000" />
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.body}>
        {isDesktop ? (
          <DesktopSidebar
            activeTab={activeTab}
            onSelectTab={handleSelectTab}
            onOpenCompanion={(route) => {
              setSelectedBook(null);
              setSelectedReciter(null);
              setCompanionRoute(route);
            }}
          />
        ) : null}

        <View style={styles.main}>{renderMainContent()}</View>
      </View>

      <PlayerBar onOpenFullPlayer={() => setPlayerModalVisible(true)} />

      {!isDesktop ? (
        <View style={styles.mobileTabBar}>
          {(
            [
              {
                key: 'Home',
                label: 'Home',
                icon: 'home-outline',
                iconActive: 'home',
              },
              {
                key: 'Search',
                label: 'Search',
                icon: 'search-outline',
                iconActive: 'search',
              },
              {
                key: 'Books',
                label: 'Books',
                icon: 'book-outline',
                iconActive: 'book',
              },
              {
                key: 'Library',
                label: 'Library',
                icon: 'library-outline',
                iconActive: 'library',
              },
            ] as const
          ).map((tab) => {
            const active =
              activeTab === tab.key ||
              (tab.key === 'Library' && activeTab === 'Downloads');
            return (
              <TouchableOpacity
                key={tab.key}
                style={styles.mobileTabBtn}
                onPress={() => handleSelectTab(tab.key)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={active ? tab.iconActive : tab.icon}
                  size={22}
                  color={active ? colors.white : colors.greyInactive}
                />
                <Text
                  style={[
                    styles.mobileTabLabel,
                    active && styles.mobileTabLabelActive,
                  ]}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      <QualityPickerSheet />
      <ReportModal />
      <SettingsModal />

      <NowPlayingModal
        visible={playerModalVisible}
        onClose={() => setPlayerModalVisible(false)}
        onOpenBook={handleOpenBook}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.blackBg,
  },
  sharedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  sharedTitle: {
    color: '#000',
    fontSize: 12.5,
    fontWeight: '800',
  },
  sharedPlayBtn: {
    backgroundColor: '#000',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  sharedPlayText: {
    color: '#fff',
    fontSize: 11.5,
    fontWeight: '700',
  },
  sharedSaveBtn: {
    backgroundColor: 'rgba(0,0,0,0.18)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  sharedSaveText: {
    color: '#000',
    fontSize: 11.5,
    fontWeight: '800',
  },
  body: {
    flex: 1,
    flexDirection: 'row',
  },
  main: {
    flex: 1,
    backgroundColor: colors.blackBg,
  },
  mobileTabBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(18,18,18,0.97)',
    borderTopWidth: 1,
    borderTopColor: '#222222',
    paddingTop: 8,
    paddingBottom: 10,
  },
  mobileTabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  mobileTabLabel: {
    color: colors.greyInactive,
    fontSize: 10.5,
    fontWeight: '600',
  },
  mobileTabLabelActive: {
    color: colors.white,
  },
});
