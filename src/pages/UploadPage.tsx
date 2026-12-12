import React, { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import Ionicons from '@expo/vector-icons/Ionicons';
import { creatorSupabase } from '../services/creatorService';
import { signInWithGooglePlatform } from '../platform/authAdapter';
import { getApiOrigin } from '../platform/detect';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface UploadPageProps {
  onNavigate: (path: string) => void;
}

const CATEGORIES = [
  { slug: 'quran', label: 'Quran Tilawat' },
  { slug: 'naat', label: 'Naat Sharif' },
  { slug: 'bayans', label: 'Bayans & Lectures' },
  { slug: 'dua', label: 'Dua & Azkar' },
  { slug: 'nasheeds', label: 'Nasheeds' },
];

async function computeFileSha256(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function probeMediaDuration(file: File, isVideo: boolean): Promise<number> {
  if (typeof document === 'undefined') return 30;
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<number>((resolve) => {
      const el = document.createElement(isVideo ? 'video' : 'audio');
      el.preload = 'metadata';
      const timer = window.setTimeout(() => resolve(30), 4000);
      el.onloadedmetadata = () => {
        window.clearTimeout(timer);
        const d = Number(el.duration || 30);
        resolve(Number.isFinite(d) && d > 0 ? Math.round(d) : 30);
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        resolve(30);
      };
      el.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const UploadPage: React.FC<UploadPageProps> = ({ onNavigate }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [isVideo, setIsVideo] = useState(false);
  const [durationSec, setDurationSec] = useState<number>(0);
  const [title, setTitle] = useState('');
  const [categorySlug, setCategorySlug] = useState('naat');
  const [progress, setProgress] = useState<number>(0);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [committedTrack, setCommittedTrack] = useState<{
    id: string;
    moderation_status: string;
    moderation_reason: string | null;
  } | null>(null);

  useEffect(() => {
    creatorSupabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = creatorSupabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!committedTrack?.id || committedTrack.moderation_status !== 'scanning') return;
    const channel = creatorSupabase
      .channel(`upload-scan-${committedTrack.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'tracks',
          filter: `id=eq.${committedTrack.id}`,
        },
        (payload) => {
          const next = payload.new as {
            id: string;
            moderation_status: string;
            moderation_reason: string | null;
          };
          if (next?.id) setCommittedTrack(next);
        }
      )
      .subscribe();

    const timer = window.setInterval(async () => {
      const { data } = await creatorSupabase
        .from('tracks')
        .select('id,moderation_status,moderation_reason')
        .eq('id', committedTrack.id)
        .maybeSingle();
      if (data) setCommittedTrack(data);
    }, 4500);

    return () => {
      creatorSupabase.removeChannel(channel);
      window.clearInterval(timer);
    };
  }, [committedTrack]);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    setErrorMsg(null);
    setCommittedTrack(null);
    const mime = (picked.type || '').toLowerCase();
    const videoFile = mime.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(picked.name);
    setFile(picked);
    setIsVideo(videoFile);
    if (!title.trim()) {
      setTitle(picked.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 120));
    }
    const dur = await probeMediaDuration(picked, videoFile);
    setDurationSec(dur);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !file) return;
    setErrorMsg(null);
    setUploading(true);
    setProgress(2);

    try {
      const sha256 = await computeFileSha256(file);
      const mimeType =
        file.type || (isVideo ? 'video/mp4' : 'audio/mpeg');

      const apiOrigin = getApiOrigin();
      const initRes = await fetch(`${apiOrigin}/api/uploads/init`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mime_type: mimeType,
          size_bytes: file.size,
          sha256,
        }),
      });
      const initJson = await initRes.json();
      if (!initRes.ok || !initJson?.ok) {
        throw new Error(initJson?.error || 'Could not initialize upload');
      }

      const { r2_key, upload_url, media_type } = initJson.data;
      const resolvedUploadUrl = /^https?:\/\//i.test(String(upload_url || ''))
        ? upload_url
        : `${apiOrigin}${upload_url}`;

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', resolvedUploadUrl);
        xhr.setRequestHeader('Authorization', `Bearer ${session.access_token}`);
        xhr.setRequestHeader('Content-Type', mimeType);
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            setProgress(Math.min(95, Math.max(5, Math.round((ev.loaded / ev.total) * 95))));
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`Upload failed (HTTP ${xhr.status})`));
        };
        xhr.onerror = () => reject(new Error('Network upload error'));
        xhr.send(file);
      });

      setProgress(98);
      const commitRes = await fetch(`${apiOrigin}/api/uploads/commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          r2_key,
          title: title.trim(),
          category_slug: categorySlug,
          duration_sec: durationSec || 30,
          media_type,
          sha256,
        }),
      });
      const commitJson = await commitRes.json();
      if (!commitRes.ok || !commitJson?.ok) {
        throw new Error(commitJson?.error || 'Could not commit upload');
      }

      setProgress(100);
      setCommittedTrack(commitJson.data.track);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const isShortClip = isVideo && durationSec > 0 && durationSec <= 45;

  return (
    <div
      style={{
        minHeight: '100%',
        backgroundColor: LAWAIH_TOKENS.bgVoid,
        color: '#E5E5E7',
        padding: '28px 18px 120px',
      }}
    >
      <div style={{ maxWidth: 640, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: '#FFFFFF' }}>
            Upload to Taffarus
          </h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => onNavigate('/creator-guidelines')}
              style={{
                height: 36,
                padding: '0 14px',
                borderRadius: 9999,
                border: '1px solid rgba(111,179,179,0.3)',
                backgroundColor: 'rgba(52,136,136,0.14)',
                color: '#6FB3B3',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Creator Guidelines
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/profile')}
              style={{
                height: 36,
                padding: '0 14px',
                borderRadius: 9999,
                border: '1px solid rgba(255,255,255,0.14)',
                backgroundColor: '#141416',
                color: '#E5E5E7',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              My Uploads
            </button>
          </div>
        </div>

        {!session ? (
          <div
            style={{
              backgroundColor: '#141416',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: 16,
              padding: 24,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <p style={{ margin: 0, color: '#8E9696', fontSize: 14 }}>
              Sign in with Google to upload vocals-only audio or short Clips.
            </p>
            <button
              type="button"
              onClick={() => signInWithGooglePlatform(creatorSupabase, `${window.location.origin}/upload`)}
              style={{
                height: 44,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: '#348888',
                color: '#FFFFFF',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Continue with Google
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleUploadSubmit}
            style={{
              backgroundColor: '#141416',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: 16,
              padding: 22,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <label
              style={{
                border: '1px dashed rgba(52,136,136,0.5)',
                borderRadius: 14,
                padding: 22,
                backgroundColor: '#1C1D20',
                textAlign: 'center',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Ionicons name="cloud-upload-outline" size={28} color="#348888" />
              <span style={{ fontSize: 14, fontWeight: 700, color: '#FFFFFF' }}>
                {file ? file.name : 'Choose Audio or Video'}
              </span>
              <span style={{ fontSize: 12, color: '#8E9696' }}>
                MP3, M4A, OGG, WAV, MP4, MOV, WebM · Max 50 MB
              </span>
              <input
                type="file"
                accept=".mp3,.m4a,.ogg,.wav,.mp4,.mov,.webm,audio/*,video/*"
                onChange={handleFileSelected}
                style={{ display: 'none' }}
              />
            </label>

            {isShortClip ? (
              <div
                style={{
                  backgroundColor: 'rgba(52,136,136,0.16)',
                  border: '1px solid rgba(52,136,136,0.45)',
                  color: '#6FB3B3',
                  borderRadius: 10,
                  padding: '10px 14px',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                Short video (≤45s) · Publishes to Clips
              </div>
            ) : null}

            <input
              type="text"
              placeholder="Title (e.g., Surah Al-Mulk or Naat)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              style={{
                height: 42,
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.12)',
                backgroundColor: '#1C1D20',
                color: '#FFFFFF',
                padding: '0 12px',
              }}
            />

            <select
              value={categorySlug}
              onChange={(e) => setCategorySlug(e.target.value)}
              style={{
                height: 42,
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.12)',
                backgroundColor: '#1C1D20',
                color: '#FFFFFF',
                padding: '0 12px',
              }}
            >
              {CATEGORIES.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))}
            </select>

            {uploading || progress > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ height: 6, borderRadius: 9999, backgroundColor: '#1C1D20', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${progress}%`,
                      height: '100%',
                      backgroundColor: '#348888',
                      transition: 'width 160ms ease',
                    }}
                  />
                </div>
                <span style={{ fontSize: 12, color: '#8E9696' }}>{progress}% uploaded</span>
              </div>
            ) : null}

            {errorMsg ? (
              <div
                style={{
                  backgroundColor: 'rgba(220,38,38,0.16)',
                  border: '1px solid rgba(220,38,38,0.4)',
                  color: '#FCA5A5',
                  padding: '10px 12px',
                  borderRadius: 10,
                  fontSize: 13,
                }}
              >
                {errorMsg}
              </div>
            ) : null}

            {committedTrack ? (
              <div
                style={{
                  backgroundColor: '#1C1D20',
                  border: '1px solid rgba(52,136,136,0.45)',
                  borderRadius: 12,
                  padding: 14,
                  fontSize: 13.5,
                  color: '#FFFFFF',
                }}
              >
                {committedTrack.moderation_status === 'published'
                  ? 'Live on Taffarus'
                  : committedTrack.moderation_status === 'rejected'
                  ? `Rejected: ${committedTrack.moderation_reason || 'Policy check failed'}`
                  : 'Review in progress…'}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={!file || !title.trim() || uploading}
              style={{
                height: 44,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: '#348888',
                color: '#FFFFFF',
                fontSize: 14,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {uploading ? 'Uploading...' : 'Publish'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
