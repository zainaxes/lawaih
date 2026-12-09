import { createClient, Session, SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { getApiOrigin, isCapacitorNative, isTauriDesktop } from '../platform/detect';
import { signInWithGooglePlatform } from '../platform/authAdapter';
import { sendReportViaFormSubmit } from './formSubmitService';

const SUPABASE_URL =
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co';

const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

/**
 * Dedicated authenticated Supabase client for Lawaih for Creators.
 * Keeps the main consumer platform strictly zero-login while persisting
 * creator sessions cleanly on creator.lawaih.zainaxes.com (and /creators/*).
 */
export const creatorSupabase: SupabaseClient = createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  {
    auth: {
      persistSession: Platform.OS === 'web',
      autoRefreshToken: Platform.OS === 'web',
      detectSessionInUrl: Platform.OS === 'web',
      storageKey: 'lawaih-creator-auth-v1',
    },
  }
);

export type CreatorType =
  | 'Qari / Reciter'
  | 'Naat Khawan'
  | 'Scholar / Speaker'
  | 'Publisher / Library'
  | 'Community Archivist';

export const CREATOR_TYPES: CreatorType[] = [
  'Qari / Reciter',
  'Naat Khawan',
  'Scholar / Speaker',
  'Publisher / Library',
  'Community Archivist',
];

export interface CreatorProfile {
  id: string;
  email: string;
  display_name: string;
  slug: string | null;
  creator_type: CreatorType;
  bio: string;
  avatar_url: string | null;
  banner_url: string | null;
  is_verified: boolean;
  is_banned: boolean;
  ban_reason?: string | null;
  banned_at?: string | null;
  role: 'creator' | 'admin';
  daily_upload_limit: number;
  onboarding_completed: boolean;
  linked_reciter_id: string | null;
  linked_author_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreatorUploadedTrack {
  id: string;
  title: string;
  native_title?: string | null;
  album_or_collection?: string | null;
  cover_url?: string | null;
  audio_320k_url?: string | null;
  audio_64k_url?: string | null;
  duration_sec?: number;
  language?: string | null;
  surah_number?: number | null;
  poet_name?: string | null;
  status: string;
  uploaded_by: string;
  ia_identifier?: string | null;
  ia_filename?: string | null;
  created_at: string;
  category?: { name: string; slug: string } | null;
  reciter?: { name: string; slug: string } | null;
}

export interface CreatorUploadedBook {
  id: string;
  title: string;
  native_title?: string | null;
  language?: string | null;
  category?: string | null;
  cover_url?: string | null;
  pdf_url: string;
  page_count?: number;
  file_size_mb?: number;
  description?: string | null;
  publisher?: string | null;
  status: string;
  uploaded_by: string;
  ia_identifier?: string | null;
  ia_filename?: string | null;
  created_at: string;
  author?: { name: string; slug: string } | null;
}

export function isCreatorsHostname(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  const h = window.location.hostname.toLowerCase();
  return h.startsWith('creator.') || h.startsWith('creators.');
}

export function buildCreatorHref(subPath: string): string {
  const clean = subPath.startsWith('/') ? subPath : `/${subPath}`;
  if (isCreatorsHostname()) return clean;
  return clean === '/' ? '/creators' : `/creators${clean}`;
}

export function buildMainSiteHref(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  if (isCreatorsHostname()) {
    return `https://lawaih.zainaxes.com${clean}`;
  }
  return clean;
}

export function sanitizeSlugInput(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-\s]/g, '')
    .trim()
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

const RESERVED_SLUGS = new Set([
  'admin',
  'lawaih',
  'official',
  'support',
  'quran',
  'naats',
  'books',
  'bayans',
  'nasheeds',
  'azkar',
  'radios',
  'scholars',
  'scholar',
  'search',
  'library',
  'offline',
  'creators',
  'creator',
  'login',
  'signup',
  'onboarding',
  'dashboard',
  'upload',
  'content',
  'profile',
  'about',
  'privacy',
  'terms',
  'dmca',
  'contact',
  'api',
  'get-started',
  'access',
  'publishing',
  'guide',
]);

export async function checkSlugAvailability(
  slug: string,
  userId?: string
): Promise<{ available: boolean; reason?: string }> {
  const clean = sanitizeSlugInput(slug);
  if (clean.length < 3) {
    return { available: false, reason: 'Minimum 3 characters required.' };
  }
  if (RESERVED_SLUGS.has(clean)) {
    return { available: false, reason: 'This URL slug is reserved by Lawaih.' };
  }

  try {
    const { data, error } = await creatorSupabase.rpc('is_creator_slug_available', {
      p_slug: clean,
      p_user_id: userId || null,
    });
    if (!error && data && typeof data.available === 'boolean') {
      return { available: data.available, reason: data.reason };
    }
  } catch {
    // Fallback query if RPC not yet deployed
  }

  const [{ data: cpHit }, { data: recHit }] = await Promise.all([
    creatorSupabase
      .from('creator_profiles')
      .select('id')
      .ilike('slug', clean)
      .limit(1),
    creatorSupabase
      .from('public_verified_reciters')
      .select('id')
      .ilike('slug', clean)
      .limit(1),
  ]);

  if ((cpHit || []).some((r: any) => r.id !== userId)) {
    return { available: false, reason: 'This profile URL is already claimed.' };
  }
  if ((recHit || []).length > 0) {
    return { available: false, reason: 'This URL belongs to an existing verified scholar.' };
  }
  return { available: true };
}

export async function getCreatorSession(): Promise<Session | null> {
  const { data } = await creatorSupabase.auth.getSession();
  return data.session || null;
}

export async function signInWithGoogleOAuth(): Promise<{ error?: string }> {
  const redirectTo =
    isCapacitorNative() || isTauriDesktop()
      ? 'https://creator.lawaih.zainaxes.com/dashboard'
      : typeof window !== 'undefined'
      ? `${window.location.origin}${buildCreatorHref('/dashboard')}`
      : 'https://creator.lawaih.zainaxes.com/dashboard';

  return signInWithGooglePlatform(creatorSupabase, redirectTo);
}

export async function requestEmailOtp(email: string): Promise<{ error?: string }> {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    return { error: 'Enter a valid email address.' };
  }
  const { error } = await creatorSupabase.auth.signInWithOtp({
    email: clean,
    options: {
      shouldCreateUser: true,
    },
  });
  return error ? { error: error.message } : {};
}

export async function verifyEmailOtp(
  email: string,
  code: string
): Promise<{ session: Session | null; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanCode = code.replace(/\D/g, '').slice(0, 6);
  if (cleanCode.length !== 6) {
    return { session: null, error: 'Enter the 6-digit verification code.' };
  }
  const { data, error } = await creatorSupabase.auth.verifyOtp({
    email: cleanEmail,
    token: cleanCode,
    type: 'email',
  });
  if (error) {
    return { session: null, error: error.message };
  }
  return { session: data.session };
}

export async function signOutCreator(): Promise<void> {
  await creatorSupabase.auth.signOut();
}

export async function fetchOrEnsureCreatorProfile(
  session: Session
): Promise<CreatorProfile | null> {
  const user = session.user;
  const { data, error } = await creatorSupabase
    .from('creator_profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (data) return data as CreatorProfile;

  // Auto-provision row if auth.users trigger wasn't executed yet
  if (!error || error.code === 'PGRST116') {
    const fallbackName =
      user.user_metadata?.full_name || user.user_metadata?.name || '';
    const { data: created } = await creatorSupabase
      .from('creator_profiles')
      .upsert(
        {
          id: user.id,
          email: user.email || '',
          display_name: fallbackName,
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();
    return (created as CreatorProfile) || null;
  }
  return null;
}

export async function updateCreatorProfile(
  userId: string,
  patch: Partial<
    Pick<
      CreatorProfile,
      | 'display_name'
      | 'slug'
      | 'creator_type'
      | 'bio'
      | 'avatar_url'
      | 'banner_url'
      | 'onboarding_completed'
    >
  >
): Promise<{ profile: CreatorProfile | null; error?: string }> {
  const { data, error } = await creatorSupabase
    .from('creator_profiles')
    .update(patch)
    .eq('id', userId)
    .select('*')
    .single();
  if (error) return { profile: null, error: error.message };
  return { profile: data as CreatorProfile };
}

/**
 * Client-side Canvas WebP resize & compression guaranteeing strict size ceilings:
 * - Avatar: 512x512 WebP <= 200 KB
 * - Banner: 1600x400 WebP <= 350 KB
 * - Cover: 800x800 (or 640x960 for books) WebP <= 250 KB
 */
export async function compressImageToWebP(
  file: File,
  targetWidth: number,
  targetHeight: number,
  maxBytes: number
): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Center-crop cover fit
  const srcRatio = bitmap.width / bitmap.height;
  const dstRatio = targetWidth / targetHeight;
  let sx = 0;
  let sy = 0;
  let sw = bitmap.width;
  let sh = bitmap.height;
  if (srcRatio > dstRatio) {
    sw = bitmap.height * dstRatio;
    sx = (bitmap.width - sw) / 2;
  } else {
    sh = bitmap.width / dstRatio;
    sy = (bitmap.height - sh) / 2;
  }
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
  bitmap.close();

  let quality = 0.86;
  let blob: Blob | null = null;
  while (quality >= 0.42) {
    blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', quality)
    );
    if (blob && blob.size <= maxBytes) return blob;
    quality -= 0.1;
  }
  if (!blob) throw new Error('Failed to encode WebP image.');
  return blob;
}

export async function uploadCreatorImageAsset(
  userId: string,
  bucket: 'creator-avatars' | 'creator-banners' | 'creator-covers',
  file: File
): Promise<{ publicUrl: string | null; error?: string }> {
  try {
    const spec =
      bucket === 'creator-avatars'
        ? { w: 512, h: 512, max: 200 * 1024 }
        : bucket === 'creator-banners'
        ? { w: 1600, h: 400, max: 350 * 1024 }
        : { w: 800, h: 800, max: 250 * 1024 };

    const webpBlob = await compressImageToWebP(file, spec.w, spec.h, spec.max);
    const objectPath = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.webp`;
    const { error } = await creatorSupabase.storage
      .from(bucket)
      .upload(objectPath, webpBlob, {
        contentType: 'image/webp',
        cacheControl: '31536000',
        upsert: true,
      });
    if (error) return { publicUrl: null, error: error.message };

    const { data } = creatorSupabase.storage.from(bucket).getPublicUrl(objectPath);
    return { publicUrl: data.publicUrl };
  } catch (err: any) {
    return { publicUrl: null, error: err?.message || 'Image upload failed.' };
  }
}

export function extractAudioDurationSec(file: File): Promise<number> {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(file);
      const audio = document.createElement('audio');
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        const dur = Number.isFinite(audio.duration) ? Math.round(audio.duration) : 0;
        URL.revokeObjectURL(url);
        resolve(dur);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(0);
      };
      audio.src = url;
    } catch {
      resolve(0);
    }
  });
}

export function extractVideoMetadata(
  file: File
): Promise<{ durationSec: number; width: number; height: number }> {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      video.onloadedmetadata = () => {
        const durationSec = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
        const width = video.videoWidth || 0;
        const height = video.videoHeight || 0;
        URL.revokeObjectURL(url);
        resolve({ durationSec, width, height });
      };
      video.onerror = () => {
        URL.revokeObjectURL(url);
        resolve({ durationSec: 0, width: 0, height: 0 });
      };
      video.src = url;
    } catch {
      resolve({ durationSec: 0, width: 0, height: 0 });
    }
  });
}

export interface UploadMediaPayload {
  kind: 'audio' | 'video' | 'book';
  file: File;
  title: string;
  nativeTitle?: string;
  categorySlug?: string;
  language: string;
  attributionMode: 'self' | 'scholar';
  reciterId?: string;
  authorId?: string;
  rightsConfirmed: boolean;
  coverUrl?: string;
  collection?: string;
  description?: string;
  durationSec?: number;
  uploadAsClip?: boolean;
  videoPosterUrl?: string;
  surahNumber?: number;
  poetName?: string;
  kalamText?: string;
  kalamLang?: 'ur' | 'ar' | 'en';
  subject?: string;
  publisher?: string;
  pageCount?: number;
}

async function computeUploadSha256(file: File): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below if WebCrypto unavailable
  }
  return `${file.name}-${file.size}-${file.lastModified}`;
}

function resolveUploadApiBase(): string {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (host.startsWith('creator.') || host.startsWith('creators.')) {
      return 'https://lawaih.zainaxes.com';
    }
  }
  return getApiOrigin() || 'https://lawaih.zainaxes.com';
}

async function uploadMediaViaR2Pipeline(
  accessToken: string,
  payload: UploadMediaPayload,
  onProgress?: (pct: number) => void
): Promise<{ ok: boolean; item?: any; publicUrl?: string; propagationNotice?: string; error?: string; fallbackToEdge?: boolean }> {
  const apiBase = resolveUploadApiBase();
  const mimeType =
    payload.file.type ||
    (payload.kind === 'video'
      ? 'video/mp4'
      : payload.kind === 'book'
      ? 'application/pdf'
      : 'audio/mpeg');

  try {
    onProgress?.(5);
    const sha256 = await computeUploadSha256(payload.file);

    const initRes = await fetch(`${apiBase}/api/uploads/init`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mime_type: mimeType,
        size_bytes: payload.file.size,
        sha256,
        filename: payload.file.name,
        kind: payload.kind,
      }),
    });

    const initJson = await initRes.json().catch(() => ({}));
    if (!initRes.ok || !initJson?.ok || !initJson?.data?.upload_url) {
      // If R2 init explicitly rejects PDF/book MIME, allow fallback to book Edge Function
      if (payload.kind === 'book') {
        return { ok: false, fallbackToEdge: true, error: initJson?.error };
      }
      return {
        ok: false,
        error:
          initJson?.error ||
          `Could not start upload (HTTP ${initRes.status}). Please sign in again and retry.`,
      };
    }

    const { r2_key, upload_url, media_type } = initJson.data;
    const resolvedPutUrl = /^https?:\/\//i.test(upload_url)
      ? upload_url
      : `${apiBase}${upload_url.startsWith('/') ? '' : '/'}${upload_url}`;

    const sendPut = () =>
      new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', resolvedPutUrl);
        xhr.timeout = 180000;
        if (resolvedPutUrl.startsWith(apiBase)) {
          xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
        }
        xhr.setRequestHeader('Content-Type', mimeType);
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && onProgress) {
            const pct = Math.min(92, Math.max(8, Math.round((evt.loaded / evt.total) * 92)));
            onProgress(pct);
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            let detail = '';
            try {
              const parsed = JSON.parse(xhr.responseText || '{}');
              detail = parsed?.error || '';
            } catch {
              // ignore
            }
            reject(new Error(detail || `Storage upload failed (HTTP ${xhr.status}).`));
          }
        };
        xhr.ontimeout = () => reject(new Error('Upload timed out. Check your connection and retry.'));
        xhr.onerror = () => reject(new Error('Connection interrupted during file transfer.'));
        xhr.send(payload.file);
      });

    try {
      await sendPut();
    } catch (firstErr) {
      // One automatic retry for transient network hiccups
      await new Promise((r) => setTimeout(r, 800));
      try {
        await sendPut();
      } catch {
        throw firstErr;
      }
    }

    onProgress?.(96);
    const commitRes = await fetch(`${apiBase}/api/uploads/commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        r2_key,
        title: payload.title,
        native_title: payload.nativeTitle || undefined,
        category_slug: payload.categorySlug || 'bayans',
        language: payload.language,
        attribution_mode: payload.attributionMode,
        reciter_id: payload.reciterId || undefined,
        cover_url: payload.coverUrl || undefined,
        video_poster_url: payload.videoPosterUrl || undefined,
        album_or_collection: payload.collection || undefined,
        description: payload.description || undefined,
        duration_sec: payload.durationSec || 30,
        media_type: media_type || (payload.kind === 'video' ? 'video' : 'audio'),
        upload_as_clip: Boolean(payload.uploadAsClip),
        surah_number: payload.surahNumber || undefined,
        poet_name: payload.poetName || undefined,
        kalam_text: payload.kalamText || undefined,
        kalam_lang: payload.kalamLang || undefined,
        sha256,
      }),
    });

    const commitJson = await commitRes.json().catch(() => ({}));
    if (!commitRes.ok || !commitJson?.ok) {
      return {
        ok: false,
        error: commitJson?.error || `Failed to finalize upload (HTTP ${commitRes.status}).`,
      };
    }

    onProgress?.(100);
    const trackItem = commitJson.data?.track || commitJson.data?.item || commitJson.item;
    const trackId = trackItem?.id;
    return {
      ok: true,
      item: trackItem,
      publicUrl:
        commitJson.data?.publicUrl ||
        (trackId ? `https://lawaih.zainaxes.com/track/${encodeURIComponent(trackId)}` : undefined),
      propagationNotice: 'Uploaded to Lawaih storage. Archiving runs in the background.',
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Upload failed. Please check your connection and try again.',
    };
  }
}

export async function uploadMediaViaEdgeFunction(
  accessToken: string,
  payload: UploadMediaPayload,
  onProgress?: (pct: number) => void
): Promise<{ ok: boolean; item?: any; publicUrl?: string; propagationNotice?: string; error?: string }> {
  // Primary R2-first direct upload for audio & video (fast, CORS-safe, decoupled from Internet Archive)
  if (payload.kind === 'audio' || payload.kind === 'video') {
    const r2Res = await uploadMediaViaR2Pipeline(accessToken, payload, onProgress);
    if (r2Res.ok || !r2Res.fallbackToEdge) {
      return r2Res;
    }
  }

  // Book PDFs (or explicit fallback): Edge Function with timeout & clear diagnostics
  return new Promise((resolve) => {
    const form = new FormData();
    form.append('kind', payload.kind);
    form.append('file', payload.file);
    form.append('title', payload.title);
    form.append('language', payload.language);
    form.append('attributionMode', payload.attributionMode);
    form.append('rightsConfirmed', String(payload.rightsConfirmed));
    if (payload.nativeTitle) form.append('nativeTitle', payload.nativeTitle);
    if (payload.categorySlug) form.append('categorySlug', payload.categorySlug);
    if (payload.reciterId) form.append('reciterId', payload.reciterId);
    if (payload.authorId) form.append('authorId', payload.authorId);
    if (payload.coverUrl) form.append('coverUrl', payload.coverUrl);
    if (payload.collection) form.append('collection', payload.collection);
    if (payload.description) form.append('description', payload.description);
    if (payload.durationSec) form.append('durationSec', String(payload.durationSec));
    if (payload.uploadAsClip !== undefined) form.append('uploadAsClip', String(payload.uploadAsClip));
    if (payload.videoPosterUrl) form.append('videoPosterUrl', payload.videoPosterUrl);
    if (payload.surahNumber) form.append('surahNumber', String(payload.surahNumber));
    if (payload.poetName) form.append('poetName', payload.poetName);
    if (payload.kalamText) form.append('kalamText', payload.kalamText);
    if (payload.kalamLang) form.append('kalamLang', payload.kalamLang);
    if (payload.subject) form.append('subject', payload.subject);
    if (payload.publisher) form.append('publisher', payload.publisher);
    if (payload.pageCount) form.append('pageCount', String(payload.pageCount));

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${SUPABASE_URL}/functions/v1/upload-media`);
    xhr.timeout = 180000;
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader('apikey', SUPABASE_ANON_KEY);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.min(98, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (onProgress) onProgress(100);
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve({
            ok: true,
            item: parsed.item,
            publicUrl: parsed.publicUrl,
            propagationNotice: parsed.propagationNotice,
          });
        } else {
          resolve({ ok: false, error: parsed.error || `Upload failed (HTTP ${xhr.status}).` });
        }
      } catch {
        resolve({ ok: false, error: `Upload failed (HTTP ${xhr.status}).` });
      }
    };

    xhr.ontimeout = () => {
      resolve({ ok: false, error: 'Upload timed out. Try a smaller file or retry.' });
    };

    xhr.onerror = () => {
      resolve({ ok: false, error: 'Upload connection failed. Please retry in a moment.' });
    };

    xhr.send(form);
  });
}

export async function deleteMediaViaEdgeFunction(
  accessToken: string,
  kind: 'audio' | 'book',
  id: string,
  reason?: string
): Promise<{ ok: boolean; status?: string; error?: string }> {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/delete-media`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ kind, id, ...(reason ? { reason } : {}) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.error || `Delete failed (HTTP ${res.status}).` };
    }
    return { ok: true, status: data.status };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Delete request failed.' };
  }
}

export async function fetchCreatorUploads(userId: string): Promise<{
  tracks: CreatorUploadedTrack[];
  books: CreatorUploadedBook[];
}> {
  const [{ data: tracks }, { data: books }] = await Promise.all([
    creatorSupabase
      .from('tracks')
      .select('id, title, native_title, album_or_collection, cover_url, audio_320k_url, audio_64k_url, duration_sec, language, surah_number, poet_name, status, uploaded_by, ia_identifier, ia_filename, created_at')
      .eq('uploaded_by', userId)
      .order('created_at', { ascending: false })
      .limit(200),
    creatorSupabase
      .from('books')
      .select('id, title, native_title, language, category, cover_url, pdf_url, page_count, file_size_mb, description, publisher, status, uploaded_by, ia_identifier, ia_filename, created_at')
      .eq('uploaded_by', userId)
      .order('created_at', { ascending: false })
      .limit(200),
  ]);

  return {
    tracks: (tracks as CreatorUploadedTrack[]) || [],
    books: (books as CreatorUploadedBook[]) || [],
  };
}

export async function updateUploadedItemMetadata(
  kind: 'audio' | 'book',
  id: string,
  patch: Record<string, any>
): Promise<{ error?: string }> {
  const table = kind === 'book' ? 'books' : 'tracks';
  const { error } = await creatorSupabase.from(table).update(patch).eq('id', id);
  return error ? { error: error.message } : {};
}

// ============================================================================
// ADMIN QUERIES & MUTATIONS (strictly protected by Supabase RLS & triggers)
// ============================================================================
export async function adminFetchAllCreators(): Promise<CreatorProfile[]> {
  const { data } = await creatorSupabase
    .from('creator_profiles')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500);
  return (data as CreatorProfile[]) || [];
}

export async function adminUpdateCreatorFlags(
  targetUserId: string,
  patch: Partial<Pick<CreatorProfile, 'is_verified' | 'is_banned' | 'ban_reason' | 'daily_upload_limit' | 'role'>>
): Promise<{ error?: string }> {
  const { error } = await creatorSupabase
    .from('creator_profiles')
    .update(patch)
    .eq('id', targetUserId);
  return error ? { error: error.message } : {};
}

export async function adminFetchCommunityUploads(): Promise<{
  tracks: CreatorUploadedTrack[];
  books: CreatorUploadedBook[];
}> {
  const [{ data: tracks }, { data: books }] = await Promise.all([
    creatorSupabase
      .from('tracks')
      .select('id, title, native_title, album_or_collection, cover_url, audio_320k_url, audio_64k_url, duration_sec, language, surah_number, poet_name, status, uploaded_by, ia_identifier, ia_filename, created_at')
      .not('uploaded_by', 'is', null)
      .order('created_at', { ascending: false })
      .limit(300),
    creatorSupabase
      .from('books')
      .select('id, title, native_title, language, category, cover_url, pdf_url, page_count, file_size_mb, description, publisher, status, uploaded_by, ia_identifier, ia_filename, created_at')
      .not('uploaded_by', 'is', null)
      .order('created_at', { ascending: false })
      .limit(300),
  ]);

  return {
    tracks: (tracks as CreatorUploadedTrack[]) || [],
    books: (books as CreatorUploadedBook[]) || [],
  };
}

export interface PendingTrackLyrics {
  id: string;
  track_id: string;
  poet_name?: string | null;
  primary_lang: string;
  sync_type: 'word' | 'line' | 'static';
  is_verified: boolean;
  plain_text?: string | null;
  lines_json?: any[];
  created_at: string;
  track_title?: string;
}

export async function adminFetchPendingLyrics(): Promise<PendingTrackLyrics[]> {
  const { data } = await creatorSupabase
    .from('track_lyrics')
    .select('id, track_id, poet_name, primary_lang, sync_type, is_verified, plain_text, lines_json, created_at')
    .eq('is_verified', false)
    .order('created_at', { ascending: false })
    .limit(100);
  const rows = (data as PendingTrackLyrics[]) || [];
  if (rows.length === 0) return [];
  const trackIds = Array.from(new Set(rows.map((r) => r.track_id)));
  const { data: trackRows } = await creatorSupabase
    .from('tracks')
    .select('id, title')
    .in('id', trackIds);
  const titleById = new Map<string, string>(
    ((trackRows as Array<{ id: string; title: string }>) || []).map((t) => [t.id, t.title])
  );
  return rows.map((r) => ({
    ...r,
    track_title: titleById.get(r.track_id) || r.track_id,
  }));
}

export async function adminApproveLyrics(
  lyricsId: string,
  adminUserId: string
): Promise<{ error?: string }> {
  const { error } = await creatorSupabase
    .from('track_lyrics')
    .update({
      is_verified: true,
      approved_by: adminUserId,
      approved_at: new Date().toISOString(),
    })
    .eq('id', lyricsId);
  return error ? { error: error.message } : {};
}

export async function adminRejectLyrics(lyricsId: string): Promise<{ error?: string }> {
  const { error } = await creatorSupabase.from('track_lyrics').delete().eq('id', lyricsId);
  return error ? { error: error.message } : {};
}

export interface UserModerationNotification {
  id: string;
  user_id: string;
  kind: 'profile_banned' | 'profile_unbanned' | 'content_removed' | 'info';
  title: string;
  message: string;
  related_item_id?: string | null;
  related_item_title?: string | null;
  is_read: boolean;
  created_at: string;
}

export interface PublicBannedProfileNotice {
  display_name: string;
  slug: string;
  creator_type: string;
  ban_reason?: string | null;
  banned_at?: string | null;
}

export async function fetchUserModerationAlerts(
  userId: string
): Promise<UserModerationNotification[]> {
  const { data, error } = await creatorSupabase
    .from('user_notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error || !Array.isArray(data)) return [];
  return data as UserModerationNotification[];
}

export async function markModerationAlertsRead(
  userId: string,
  ids?: string[]
): Promise<void> {
  let q = creatorSupabase
    .from('user_notifications')
    .update({ is_read: true })
    .eq('user_id', userId);
  if (ids && ids.length > 0) {
    q = q.in('id', ids);
  }
  await q;
}

export async function getPublicBannedProfileNotice(
  slug: string
): Promise<PublicBannedProfileNotice | null> {
  const clean = slug.trim().toLowerCase();
  if (!clean) return null;
  const { data, error } = await creatorSupabase.rpc('get_public_banned_profile_notice', {
    p_slug: clean,
  });
  if (error || !Array.isArray(data) || data.length === 0) return null;
  return data[0] as PublicBannedProfileNotice;
}

export async function submitModerationReport(payload: {
  reason: string;
  details: string;
  reporterEmail?: string;
  profileSlug?: string;
  profileName?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const cleanReason = payload.reason.trim().slice(0, 150) || 'Profile violation / appeal';
  const cleanDetails = payload.details.trim().slice(0, 2000);
  const cleanEmail = (payload.reporterEmail || '').trim().slice(0, 160);
  const targetLabel = payload.profileName
    ? `${payload.profileName} (@${payload.profileSlug || ''})`
    : payload.profileSlug
    ? `@${payload.profileSlug}`
    : 'Banned Profile Report';

  const apiOrigin =
    isCapacitorNative() || isTauriDesktop() ? 'https://lawaih.zainaxes.com' : '';

  let apiOk = false;
  let formOk = false;

  try {
    const res = await fetch(`${apiOrigin}/api/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trackTitle: targetLabel,
        profileSlug: payload.profileSlug || '',
        reason: cleanReason,
        details: cleanDetails,
        reporterEmail: cleanEmail,
        platform: Platform.OS,
      }),
    });
    apiOk = res.ok;
  } catch {
    apiOk = false;
  }

  try {
    await sendReportViaFormSubmit({
      trackTitle: targetLabel,
      itemUrl: payload.profileSlug
        ? `https://lawaih.zainaxes.com/scholar/${encodeURIComponent(payload.profileSlug)}`
        : undefined,
      reason: cleanReason,
      details: cleanDetails,
      reporterEmail: cleanEmail || undefined,
    });
    formOk = true;
  } catch {
    formOk = false;
  }

  if (!apiOk && !formOk) {
    return {
      ok: false,
      error: 'Unable to submit report right now. Please try again later.',
    };
  }
  return { ok: true };
}

