export function isLamhatDuration(durationSeconds: number): boolean {
  return durationSeconds > 0 && durationSeconds < 45;
}

export function detectMediaDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve(0);
    const isVideo = file.type.startsWith('video/');
    const el = document.createElement(isVideo ? 'video' : 'audio');
    const url = URL.createObjectURL(file);
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      const dur = Number.isFinite(el.duration) ? Math.round(el.duration) : 0;
      URL.revokeObjectURL(url);
      resolve(dur);
    };
    el.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(0);
    };
    el.src = url;
  });
}

export async function compressThumbnailToWebP(
  source: File | Blob,
  maxBytes = 150 * 1024
): Promise<Blob> {
  const bitmap = await createImageBitmap(source);
  const size = Math.min(800, Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  // Center-crop square
  const minDim = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - minDim) / 2;
  const sy = (bitmap.height - minDim) / 2;
  ctx.drawImage(bitmap, sx, sy, minDim, minDim, 0, 0, size, size);
  bitmap.close();

  let quality = 0.85;
  while (quality >= 0.3) {
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), 'image/webp', quality)
    );
    if (blob && blob.size <= maxBytes) return blob;
    quality -= 0.12;
  }
  const fallback = await new Promise<Blob | null>((res) =>
    canvas.toBlob((b) => res(b), 'image/webp', 0.25)
  );
  if (!fallback) throw new Error('Failed to encode WebP thumbnail');
  return fallback;
}

export async function captureVideoFrameAsWebP(videoFile: File): Promise<Blob> {
  const video = document.createElement('video');
  const url = URL.createObjectURL(videoFile);
  video.muted = true;
  video.playsInline = true;
  video.src = url;

  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error('Could not load video frame'));
  });

  video.currentTime = Math.min(1, (video.duration || 2) * 0.2);
  await new Promise<void>((resolve) => {
    video.onseeked = () => resolve();
  });

  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth || 720;
  canvas.height = video.videoHeight || 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  URL.revokeObjectURL(url);

  const rawBlob = await new Promise<Blob | null>((res) =>
    canvas.toBlob((b) => res(b), 'image/webp', 0.85)
  );
  if (!rawBlob) throw new Error('Frame capture failed');
  return compressThumbnailToWebP(rawBlob);
}

export async function uploadThumbnailToR2(blob: Blob): Promise<string> {
  if (blob.size > 150 * 1024) {
    throw new Error('Thumbnail exceeds 150 KB limit');
  }
  const res = await fetch('/api/upload/thumbnail', {
    method: 'POST',
    headers: { 'Content-Type': 'image/webp' },
    body: blob,
  });
  const data = await res.json();
  if (!res.ok || !data?.url) {
    throw new Error(data?.error || 'Thumbnail upload to R2 failed');
  }
  return data.url;
}
