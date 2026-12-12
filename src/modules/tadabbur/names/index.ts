/**
 * Taffarus Tadabbur — Feature #4: Massive Baby Names Library Public Barrel (Phases 1–4)
 */

// Phase 1: Data contracts, Hanafi Audit Lock, IndexedDB, Offline Search, Hybrid Service & Registries
export * from './types/names.types';
export * from './validators/hanafiNameAuditLock';
export * from './storage/namesDb';
export * from './search/namesOfflineSearch';
export * from './services/namesHybridService';
export * from './data/ahkamAqiqahRegistry';
export * from './data/goldenSeedNames';

// Phase 2: Hybrid Browse Store, Names Shell, Browse Discovery/Results, Detail Sheet & Shortlist Vault
export * from './state/useNamesStore';
export * from './components/NamesShell';
export * from './components/browse/NamesSearchBar';
export * from './components/browse/TierDiscoverySection';
export * from './components/browse/NameRowCard';
export * from './components/browse/NamesResultsList';
export * from './components/detail/NameDetailSheet';
export * from './components/shortlist/ShortlistSheet';

// Phase 3: Dual-Script Alphabet Jump-Rail Directory (60fps Virtualized) & Ahkam/Aqiqah R2 Video Hub
export * from './constants/alphabets';
export * from './components/alphabet/AlphabetJumpRail';
export * from './components/alphabet/VirtualizedNameList';
export * from './components/alphabet/AlphabetDirectoryView';
export * from './components/ahkam/R2OfficialVideoDrawer';
export * from './components/ahkam/AhkamAqiqahView';

// Phase 4: Release Hardening & Shortlist-Safe Error Boundary
export * from './components/NamesErrorBoundary';
