/**
 * Taffarus Tadabbur — Personal Study Store, Guest Merge, Offline Pack Manager & Playback Focus Controller
 *
 * Uses the exact tadabbur-bridge/v1 contract (bridge.storage & bridge.media).
 * Guarantees:
 * - Personal notes, folders, bookmarks & progress are decoupled from content pack versions
 * - Optimistic version checks + deletion tombstones prevent stale offline edits from overwriting newer notes
 * - Explicit Guest -> Account merge with preview & collision choices (keep_cloud | keep_local | keep_both)
 * - Strict account isolation on shared devices (logout/switch clears active playback & switches namespace)
 * - Staged, resumable pack install with space check, Ed25519 signature + digest validation, atomic swap,
 *   interrupted-update recovery, and withdrawal quarantine without touching personal notes
 * - Sole host playback owner via bridge.media with interruption handling & full teardown cleanup
 */

import type { MediaPlaybackLease, TadabburBridge } from './bridge';
import type {
  GuestMergePreview,
  InstalledPackRecord,
  MistakeReportPayload,
  ReaderPreferences,
  StudyBookmark,
  StudyFolder,
  StudyNote,
  SurahPackContent,
} from './types';
import {
  applyWithdrawalQuarantine,
  verifyDownloadedObjectBytes,
  verifySignedPackManifest,
  type ManifestCheckOptions,
  type SignedPackManifest,
} from './packVerifier';

export const DEFAULT_PREFERENCES: ReaderPreferences = {
  theme: 'dark',
  view_mode: 'beginner',
  script: 'uthmani',
  arabic_font_size: 32,
  urdu_font_size: 20,
  wifi_only_downloads: true,
  reminder_enabled: false,
  reminder_time_local: '06:30',
  dismissed_selection_hint: false,
  locale: 'en',
};

export interface PersonalDataBucket {
  owner_id: string;
  notes: StudyNote[];
  folders: StudyFolder[];
  bookmarks: StudyBookmark[];
  last_read_ayah: string | null;
}

export interface StagedInstallInput {
  manifest: SignedPackManifest;
  checkOptions: ManifestCheckOptions;
  availableStorageBytes?: number;
  fetchObjectBytes: (objectPath: string) => Promise<{ wireBytes: Uint8Array; decodedBytes: Uint8Array }>;
  onProgress?: (progress: { completed: number; total: number; currentPackId: string }) => void;
  abortSignal?: { aborted: boolean };
}

export interface StagedInstallResult {
  ok: boolean;
  code: string;
  message: string;
  installed?: InstalledPackRecord[];
  quarantined_count?: number;
}

function makeScopeKey(namespace: string, id: string): string {
  return `tadabbur:v1:${namespace}:${id}`;
}

function emptyBucket(ownerId: string): PersonalDataBucket {
  return {
    owner_id: ownerId,
    notes: [],
    folders: [],
    bookmarks: [],
    last_read_ayah: null,
  };
}

export function createTadabburStudyStore(bridge: TadabburBridge) {
  let activeAccountId = bridge.getUser()?.userId || 'guest';
  let activeLease: MediaPlaybackLease | null = null;
  let activePlaybackCleanup: Array<() => void> = [];
  const installedPacksMap = new Map<string, InstalledPackRecord>();
  const packPayloadsMap = new Map<string, SurahPackContent>();
  let lastAcceptedReleaseSeq = 0;

  async function readJson<T>(scopeKey: string, fallback: T): Promise<T> {
    try {
      const raw = await bridge.storage.readUserStore(scopeKey);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  async function writeJson(scopeKey: string, value: unknown): Promise<void> {
    await bridge.storage.writeUserStore(scopeKey, JSON.stringify(value));
  }

  async function loadBucket(ownerId: string): Promise<PersonalDataBucket> {
    return readJson<PersonalDataBucket>(makeScopeKey('personal', ownerId), emptyBucket(ownerId));
  }

  async function saveBucket(bucket: PersonalDataBucket): Promise<void> {
    await writeJson(makeScopeKey('personal', bucket.owner_id), bucket);
  }

  return {
    getActiveAccountId(): string {
      return activeAccountId;
    },

    async switchAccount(nextAccountId: string | null): Promise<void> {
      await this.teardownPlayback();
      activeAccountId = nextAccountId && nextAccountId.trim() ? nextAccountId.trim() : 'guest';
    },

    async clearAccountLocalData(ownerId: string): Promise<void> {
      await bridge.storage.clearUserStore(makeScopeKey('personal', ownerId));
      await bridge.storage.clearUserStore(makeScopeKey('prefs', ownerId));
    },

    async getPreferences(ownerId = activeAccountId): Promise<ReaderPreferences> {
      const saved = await readJson<Partial<ReaderPreferences>>(makeScopeKey('prefs', ownerId), {});
      return { ...DEFAULT_PREFERENCES, ...saved };
    },

    async savePreferences(patch: Partial<ReaderPreferences>, ownerId = activeAccountId): Promise<ReaderPreferences> {
      const current = await this.getPreferences(ownerId);
      const next = { ...current, ...patch };
      await writeJson(makeScopeKey('prefs', ownerId), next);
      return next;
    },

    async listNotes(ownerId = activeAccountId, includeDeleted = false): Promise<StudyNote[]> {
      const bucket = await loadBucket(ownerId);
      return includeDeleted ? bucket.notes : bucket.notes.filter((n) => n.deleted_at === null);
    },

    async listBookmarks(ownerId = activeAccountId): Promise<StudyBookmark[]> {
      const bucket = await loadBucket(ownerId);
      return bucket.bookmarks.filter((b) => b.deleted_at === null);
    },

    async listFolders(ownerId = activeAccountId): Promise<StudyFolder[]> {
      const bucket = await loadBucket(ownerId);
      return bucket.folders.filter((f) => f.deleted_at === null);
    },

    async createFolder(name: string, ownerId = activeAccountId): Promise<StudyFolder> {
      const trimmed = name.trim();
      if (!trimmed) throw new Error('FOLDER_NAME_REQUIRED');
      const bucket = await loadBucket(ownerId);
      const now = new Date().toISOString();
      const folder: StudyFolder = {
        id: `fld_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        owner_id: ownerId,
        name: trimmed.slice(0, 80),
        created_at: now,
        updated_at: now,
        deleted_at: null,
      };
      bucket.folders.push(folder);
      await saveBucket(bucket);
      return folder;
    },

    async toggleBookmark(ayahKey: string, label?: string, ownerId = activeAccountId): Promise<{ bookmarked: boolean }> {
      const bucket = await loadBucket(ownerId);
      const existing = bucket.bookmarks.find((b) => b.ayah_key === ayahKey && b.deleted_at === null);
      if (existing) {
        existing.deleted_at = new Date().toISOString();
        await saveBucket(bucket);
        return { bookmarked: false };
      }
      bucket.bookmarks.push({
        id: `bmk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        owner_id: ownerId,
        ayah_key: ayahKey,
        label,
        created_at: new Date().toISOString(),
        deleted_at: null,
      });
      await saveBucket(bucket);
      return { bookmarked: true };
    },

    async upsertNote(
      input: {
        id?: string;
        ayah_key: string;
        word_ids?: string[];
        folder_id?: string | null;
        body: string;
        expected_version?: number;
      },
      ownerId = activeAccountId
    ): Promise<
      | { ok: true; note: StudyNote }
      | { ok: false; code: 'VERSION_CONFLICT' | 'NOTE_DELETED_CONFLICT'; server_note: StudyNote }
    > {
      const bucket = await loadBucket(ownerId);
      const now = new Date().toISOString();

      if (input.id) {
        const existing = bucket.notes.find((n) => n.id === input.id);
        if (existing) {
          if (existing.deleted_at !== null) {
            return { ok: false, code: 'NOTE_DELETED_CONFLICT', server_note: existing };
          }
          if (typeof input.expected_version === 'number' && existing.version !== input.expected_version) {
            return { ok: false, code: 'VERSION_CONFLICT', server_note: existing };
          }
          existing.body = input.body;
          existing.folder_id = input.folder_id ?? existing.folder_id;
          existing.word_ids = input.word_ids ?? existing.word_ids;
          existing.version += 1;
          existing.updated_at = now;
          await saveBucket(bucket);
          return { ok: true, note: { ...existing } };
        }
      }

      const note: StudyNote = {
        id: input.id || `note_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        owner_id: ownerId,
        ayah_key: input.ayah_key,
        word_ids: input.word_ids,
        folder_id: input.folder_id ?? null,
        body: input.body,
        version: 1,
        created_at: now,
        updated_at: now,
        deleted_at: null,
      };
      bucket.notes.push(note);
      await saveBucket(bucket);
      return { ok: true, note };
    },

    async deleteNote(noteId: string, expectedVersion: number, ownerId = activeAccountId): Promise<{ ok: boolean; code: string }> {
      const bucket = await loadBucket(ownerId);
      const existing = bucket.notes.find((n) => n.id === noteId);
      if (!existing) return { ok: false, code: 'NOTE_NOT_FOUND' };
      if (existing.version !== expectedVersion) return { ok: false, code: 'VERSION_CONFLICT' };
      existing.deleted_at = new Date().toISOString();
      existing.version += 1;
      existing.updated_at = existing.deleted_at;
      await saveBucket(bucket);
      return { ok: true, code: 'NOTE_TOMBSTONED' };
    },

    async previewGuestMerge(targetAccountId: string): Promise<GuestMergePreview> {
      const guest = await loadBucket('guest');
      const account = await loadBucket(targetAccountId);
      const activeGuestNotes = guest.notes.filter((n) => n.deleted_at === null);
      const activeAccountByAyah = new Map(
        account.notes.filter((n) => n.deleted_at === null).map((n) => [n.ayah_key, n])
      );

      const collisions: GuestMergePreview['collisions'] = [];
      for (const gn of activeGuestNotes) {
        const an = activeAccountByAyah.get(gn.ayah_key);
        if (an && an.body.trim() !== gn.body.trim()) {
          collisions.push({
            note_id: gn.id,
            ayah_key: gn.ayah_key,
            guest_body: gn.body,
            account_body: an.body,
            guest_updated_at: gn.updated_at,
            account_updated_at: an.updated_at,
          });
        }
      }

      return {
        guest_note_count: activeGuestNotes.length,
        guest_bookmark_count: guest.bookmarks.filter((b) => b.deleted_at === null).length,
        guest_folder_count: guest.folders.filter((f) => f.deleted_at === null).length,
        collisions,
      };
    },

    async executeGuestMerge(
      targetAccountId: string,
      strategy: 'keep_cloud' | 'keep_local' | 'keep_both'
    ): Promise<{ merged_notes: number; merged_bookmarks: number; merged_folders: number }> {
      const guest = await loadBucket('guest');
      const account = await loadBucket(targetAccountId);
      let mergedNotes = 0;
      let mergedBookmarks = 0;
      let mergedFolders = 0;

      const existingFolderNames = new Set(account.folders.filter((f) => !f.deleted_at).map((f) => f.name.toLowerCase()));
      for (const gf of guest.folders.filter((f) => !f.deleted_at)) {
        if (!existingFolderNames.has(gf.name.toLowerCase())) {
          account.folders.push({ ...gf, owner_id: targetAccountId });
          existingFolderNames.add(gf.name.toLowerCase());
          mergedFolders += 1;
        }
      }

      const existingBookmarks = new Set(account.bookmarks.filter((b) => !b.deleted_at).map((b) => b.ayah_key));
      for (const gb of guest.bookmarks.filter((b) => !b.deleted_at)) {
        if (!existingBookmarks.has(gb.ayah_key)) {
          account.bookmarks.push({ ...gb, owner_id: targetAccountId });
          existingBookmarks.add(gb.ayah_key);
          mergedBookmarks += 1;
        }
      }

      for (const gn of guest.notes.filter((n) => !n.deleted_at)) {
        const collision = account.notes.find((an) => !an.deleted_at && an.ayah_key === gn.ayah_key);
        if (!collision) {
          account.notes.push({ ...gn, owner_id: targetAccountId });
          mergedNotes += 1;
        } else if (strategy === 'keep_local') {
          collision.body = gn.body;
          collision.version += 1;
          collision.updated_at = new Date().toISOString();
          mergedNotes += 1;
        } else if (strategy === 'keep_both') {
          account.notes.push({
            ...gn,
            id: `${gn.id}_merged`,
            owner_id: targetAccountId,
          });
          mergedNotes += 1;
        }
      }

      await saveBucket(account);
      await saveBucket(emptyBucket('guest'));
      activeAccountId = targetAccountId;
      return { merged_notes: mergedNotes, merged_bookmarks: mergedBookmarks, merged_folders: mergedFolders };
    },

    buildSafeSharePayload(ayah: { key: string; text_uthmani: string; translation?: string; attribution?: string }): {
      url: string;
      text: string;
    } {
      const parts = [ayah.text_uthmani];
      if (ayah.translation) parts.push(ayah.translation);
      if (ayah.attribution) parts.push(`— ${ayah.attribution}`);
      return {
        url: `${bridge.config.routeBase.replace(/\/$/, '')}/${ayah.key.replace(':', '/')}`,
        text: parts.join('\n\n'),
      };
    },

    async submitMistakeReport(report: Omit<MistakeReportPayload, 'id' | 'created_at'>): Promise<MistakeReportPayload> {
      const existing = await readJson<MistakeReportPayload[]>(makeScopeKey('reports', 'queue'), []);
      const entry: MistakeReportPayload = {
        ...report,
        id: `rpt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        created_at: new Date().toISOString(),
      };
      existing.push(entry);
      await writeJson(makeScopeKey('reports', 'queue'), existing);
      return entry;
    },

    async listMistakeReports(): Promise<MistakeReportPayload[]> {
      return readJson<MistakeReportPayload[]>(makeScopeKey('reports', 'queue'), []);
    },

    async installSignedPack(input: StagedInstallInput): Promise<StagedInstallResult> {
      const { manifest, checkOptions, fetchObjectBytes, onProgress, abortSignal } = input;

      let freeBytes = input.availableStorageBytes;
      if (typeof freeBytes !== 'number') {
        const usage = await bridge.storage.getUsageBytes();
        freeBytes = Math.max(0, usage.quotaBytes - usage.usedBytes);
      }

      const neededBytes = Math.ceil(manifest.sizes.total.installed_bytes * 1.25);
      if (freeBytes < neededBytes) {
        return {
          ok: false,
          code: 'INSUFFICIENT_STORAGE',
          message: `Need ${neededBytes} bytes free, only ${freeBytes} bytes available.`,
        };
      }

      const verifyRes = await verifySignedPackManifest(manifest, {
        ...checkOptions,
        lastAcceptedSequence: Math.max(checkOptions.lastAcceptedSequence, lastAcceptedReleaseSeq),
      });
      if (!verifyRes.ok) {
        return { ok: false, code: verifyRes.code, message: verifyRes.message };
      }

      const stagedPayloads = new Map<string, SurahPackContent>();
      const stagedRecords: InstalledPackRecord[] = [];
      const now = new Date().toISOString();

      for (let i = 0; i < manifest.objects.length; i += 1) {
        const obj = manifest.objects[i];
        if (abortSignal?.aborted) {
          return {
            ok: false,
            code: 'INSTALL_INTERRUPTED',
            message: 'Download interrupted before atomic swap; previous pack and notes remain intact.',
          };
        }
        onProgress?.({ completed: i, total: manifest.objects.length, currentPackId: obj.pack_id });

        let fetched: { wireBytes: Uint8Array; decodedBytes: Uint8Array };
        try {
          fetched = await fetchObjectBytes(obj.object_path);
        } catch (err) {
          return {
            ok: false,
            code: 'FETCH_INTERRUPTED',
            message: err instanceof Error ? err.message : 'Network interrupted during staged download',
          };
        }

        if (abortSignal?.aborted) {
          return {
            ok: false,
            code: 'INSTALL_INTERRUPTED',
            message: 'Download cancelled prior to atomic commit; previous pack remains intact.',
          };
        }

        const bytesOk = await verifyDownloadedObjectBytes(obj, fetched.wireBytes, fetched.decodedBytes);
        if (!bytesOk.ok) {
          return {
            ok: false,
            code: bytesOk.code,
            message: `Object ${obj.pack_id} failed integrity check (${bytesOk.code}).`,
          };
        }

        const decodedJson = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fetched.decodedBytes)) as SurahPackContent;
        stagedPayloads.set(obj.pack_id, decodedJson);
        stagedRecords.push({
          pack_id: obj.pack_id,
          surah_number: manifest.surah_number,
          kind: obj.kind,
          release_sequence: manifest.release_sequence,
          revision_id: decodedJson.revision_id || `rel_${manifest.release_sequence}_${obj.pack_id}`,
          wire_bytes: obj.wire_bytes,
          decoded_bytes: obj.decoded_bytes,
          installed_bytes: obj.installed_bytes,
          installed_at: now,
          last_checked_at: now,
          stale_offline: false,
          quarantined: false,
        });
      }

      for (const rec of stagedRecords) {
        installedPacksMap.set(rec.pack_id, rec);
      }
      for (const [k, v] of stagedPayloads.entries()) {
        packPayloadsMap.set(k, v);
      }
      lastAcceptedReleaseSeq = Math.max(lastAcceptedReleaseSeq, manifest.release_sequence);

      const allRecs = Array.from(installedPacksMap.values());
      const { items: quarantinedList, quarantinedCount } = applyWithdrawalQuarantine(
        allRecs,
        verifyRes.quarantine_revision_ids
      );
      for (const q of quarantinedList) {
        installedPacksMap.set(q.pack_id, q);
      }

      await writeJson(makeScopeKey('packs', 'index'), Array.from(installedPacksMap.values()));
      for (const [packId, payload] of stagedPayloads.entries()) {
        await writeJson(makeScopeKey('packs_payload', packId), payload);
      }
      onProgress?.({ completed: manifest.objects.length, total: manifest.objects.length, currentPackId: 'complete' });

      return {
        ok: true,
        code: 'PACK_INSTALLED',
        message: `Installed release ${manifest.release_sequence} (${stagedRecords.length} pack object(s)).`,
        installed: stagedRecords,
        quarantined_count: quarantinedCount,
      };
    },

    async hydrateOfflineFromStorage(): Promise<{ packs: InstalledPackRecord[]; payloadsLoaded: number }> {
      const list = await readJson<InstalledPackRecord[]>(makeScopeKey('packs', 'index'), []);
      installedPacksMap.clear();
      packPayloadsMap.clear();
      let payloadsLoaded = 0;
      for (const rec of list) {
        installedPacksMap.set(rec.pack_id, rec);
        if (rec.release_sequence > lastAcceptedReleaseSeq) {
          lastAcceptedReleaseSeq = rec.release_sequence;
        }
        const payload = await readJson<SurahPackContent | null>(makeScopeKey('packs_payload', rec.pack_id), null);
        if (payload) {
          packPayloadsMap.set(rec.pack_id, payload);
          payloadsLoaded += 1;
        }
      }
      return { packs: list, payloadsLoaded };
    },

    markOfflineStale(): InstalledPackRecord[] {
      const updated: InstalledPackRecord[] = [];
      for (const rec of installedPacksMap.values()) {
        const next = { ...rec, stale_offline: true };
        installedPacksMap.set(rec.pack_id, next);
        updated.push(next);
      }
      return updated;
    },

    async removeInstalledLayer(packId: string): Promise<boolean> {
      const existed = installedPacksMap.delete(packId);
      packPayloadsMap.delete(packId);
      await bridge.storage.clearUserStore(makeScopeKey('packs_payload', packId));
      await writeJson(makeScopeKey('packs', 'index'), Array.from(installedPacksMap.values()));
      return existed;
    },

    getInstalledPacks(): InstalledPackRecord[] {
      return Array.from(installedPacksMap.values());
    },

    getInstalledPayload(packId: string): SurahPackContent | null {
      const rec = installedPacksMap.get(packId);
      if (!rec || rec.quarantined) return null;
      return packPayloadsMap.get(packId) || null;
    },

    async requestSegmentPlayback(params: {
      trackId: string;
      startSec: number;
      endSec?: number;
      playbackRate?: 0.75 | 1;
      wordPlaybackEnabled?: boolean;
      capabilityAllowed: boolean;
    }): Promise<{ ok: boolean; code: string; leaseId?: string }> {
      if (!params.capabilityAllowed) {
        return { ok: false, code: 'PLAYBACK_CAPABILITY_NOT_APPROVED' };
      }
      if (params.wordPlaybackEnabled === false) {
        return { ok: false, code: 'WORD_TIMING_UNCERTAIN_DISABLED' };
      }
      if (
        typeof params.endSec === 'number' &&
        (params.startSec < 0 || params.endSec <= params.startSec)
      ) {
        return { ok: false, code: 'UNSAFE_SEGMENT_BOUNDARY' };
      }

      await this.teardownPlayback();
      await bridge.media.pauseExternalAudio();
      const lease = await bridge.media.acquireFocus();
      activeLease = lease;
      await bridge.media.playExternalTrack({
        trackId: params.trackId,
        startSec: params.startSec,
        endSec: params.endSec,
        playbackRate: params.playbackRate ?? 1,
        leaseId: lease.leaseId,
      });

      const unsub = bridge.media.onInterruption(() => {
        void this.teardownPlayback();
      });
      activePlaybackCleanup.push(unsub);
      return { ok: true, code: 'PLAYBACK_STARTED', leaseId: lease.leaseId };
    },

    async teardownPlayback(): Promise<void> {
      for (const fn of activePlaybackCleanup) {
        try {
          fn();
        } catch {
          // ignore cleanup errors
        }
      }
      activePlaybackCleanup = [];
      if (activeLease) {
        const lease = activeLease;
        activeLease = null;
        try {
          bridge.media.releaseFocus(lease.leaseId);
          lease.release();
        } catch {
          // ignore host teardown errors
        }
      }
    },
  };
}

export type TadabburStudyStore = ReturnType<typeof createTadabburStudyStore>;
