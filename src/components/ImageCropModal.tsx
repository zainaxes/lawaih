import React, { useCallback, useEffect, useRef, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LAWAIH_TOKENS } from '../theme/tokens';

export interface ImageCropModalProps {
  visible: boolean;
  file: File | null;
  aspect: number; // e.g. 1 for circular profile photo, 4 for wide 4:1 cover banner
  shape?: 'circle' | 'rect';
  outputWidth?: number;
  outputHeight?: number;
  title?: string;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  visible,
  file,
  aspect,
  shape = aspect === 1 ? 'circle' : 'rect',
  outputWidth = aspect === 1 ? 512 : 1600,
  outputHeight = aspect === 1 ? 512 : Math.round(1600 / aspect),
  title,
  onCancel,
  onConfirm,
}) => {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [exporting, setExporting] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 400
  );

  const imgRef = useRef<HTMLImageElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!visible || !file) {
      setImageUrl(null);
      setNaturalSize(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    setNaturalSize(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [visible, file]);

  // Compute responsive crop frame size
  const maxFrameWidth = Math.min(shape === 'circle' ? 300 : 540, Math.max(220, viewportWidth - 64));
  const cropW = maxFrameWidth;
  const cropH = Math.round(cropW / Math.max(0.25, aspect));

  const getBaseScale = useCallback(
    (nat: { w: number; h: number } | null) => {
      if (!nat || !nat.w || !nat.h) return 1;
      return Math.max(cropW / nat.w, cropH / nat.h);
    },
    [cropW, cropH]
  );

  const clampOffset = useCallback(
    (x: number, y: number, z: number, nat: { w: number; h: number } | null) => {
      if (!nat || !nat.w || !nat.h) return { x: 0, y: 0 };
      const base = getBaseScale(nat);
      const dispW = nat.w * base * z;
      const dispH = nat.h * base * z;
      const maxX = Math.max(0, (dispW - cropW) / 2);
      const maxY = Math.max(0, (dispH - cropH) / 2);
      return {
        x: clamp(x, -maxX, maxX),
        y: clamp(y, -maxY, maxY),
      };
    },
    [cropW, cropH, getBaseScale]
  );

  const handleZoomChange = useCallback(
    (nextZoom: number) => {
      const clampedZ = clamp(nextZoom, 1, 3);
      setZoom(clampedZ);
      setOffset((prev) => clampOffset(prev.x, prev.y, clampedZ, naturalSize));
    },
    [clampOffset, naturalSize]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartRef.current = { dist: Math.max(10, dist), zoom };
      dragStartRef.current = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const ratio = dist / pinchStartRef.current.dist;
      handleZoomChange(pinchStartRef.current.zoom * ratio);
      return;
    }

    if (pointersRef.current.size === 1 && dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      setOffset(clampOffset(dragStartRef.current.ox + dx, dragStartRef.current.oy + dy, zoom, naturalSize));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointersRef.current.size === 1) {
      const [remaining] = Array.from(pointersRef.current.values());
      dragStartRef.current = { x: remaining.x, y: remaining.y, ox: offset.x, oy: offset.y };
    } else {
      dragStartRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = -e.deltaY * 0.002;
    handleZoomChange(zoom + delta);
  };

  const handleConfirm = async () => {
    const img = imgRef.current;
    if (!img || !naturalSize || !file) return;
    setExporting(true);
    try {
      const baseScale = getBaseScale(naturalSize);
      const totalScale = baseScale * zoom;
      const dispW = naturalSize.w * totalScale;
      const dispH = naturalSize.h * totalScale;
      const imgLeft = (cropW - dispW) / 2 + offset.x;
      const imgTop = (cropH - dispH) / 2 + offset.y;

      const srcX = clamp(-imgLeft / totalScale, 0, naturalSize.w);
      const srcY = clamp(-imgTop / totalScale, 0, naturalSize.h);
      const srcW = clamp(cropW / totalScale, 1, naturalSize.w - srcX);
      const srcH = clamp(cropH / totalScale, 1, naturalSize.h - srcY);

      const canvas = document.createElement('canvas');
      canvas.width = outputWidth;
      canvas.height = outputHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        onConfirm(file);
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, outputWidth, outputHeight);

      let blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/webp', 0.88)
      );
      let ext = 'webp';
      if (!blob || blob.size > 2 * 1024 * 1024) {
        blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.86)
        );
        ext = 'jpg';
      }
      if (!blob) {
        onConfirm(file);
        return;
      }
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'cropped';
      const outFile = new File([blob], `${baseName}.${ext}`, {
        type: blob.type || (ext === 'webp' ? 'image/webp' : 'image/jpeg'),
      });
      onConfirm(outFile);
    } finally {
      setExporting(false);
    }
  };

  if (!visible || !file || !imageUrl) return null;

  const baseScale = getBaseScale(naturalSize);
  const dispW = naturalSize ? naturalSize.w * baseScale * zoom : cropW;
  const dispH = naturalSize ? naturalSize.h * baseScale * zoom : cropH;
  const imgLeft = (cropW - dispW) / 2 + offset.x;
  const imgTop = (cropH - dispH) / 2 + offset.y;

  const modalTitle = title || (shape === 'circle' ? 'Adjust Profile Photo' : 'Adjust Cover Banner');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10050,
        backgroundColor: 'rgba(10, 11, 12, 0.86)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: shape === 'circle' ? 400 : 600,
          backgroundColor: LAWAIH_TOKENS.bgBase,
          border: '1px solid rgba(255,255,255,0.12)',
          borderRadius: 16,
          padding: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          boxSizing: 'border-box',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 800, color: '#FFFFFF' }}>
            {modalTitle}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close cropper"
            style={{
              width: 34,
              height: 34,
              borderRadius: 9999,
              border: 'none',
              backgroundColor: 'rgba(255,255,255,0.08)',
              color: '#E5E5E7',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Ionicons name="close" size={18} color="#E5E5E7" />
          </button>
        </div>

        {/* Interactive Pan-and-Zoom Stage */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            backgroundColor: '#0A0B0C',
            borderRadius: 12,
            padding: 14,
            overflow: 'hidden',
          }}
        >
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            style={{
              position: 'relative',
              width: cropW,
              height: cropH,
              overflow: 'hidden',
              borderRadius: shape === 'circle' ? '50%' : 10,
              border: '1.5px solid rgba(255,255,255,0.68)',
              boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.56)',
              cursor: 'grab',
              touchAction: 'none',
              userSelect: 'none',
              WebkitUserSelect: 'none',
              backgroundColor: '#141416',
            }}
          >
            <img
              ref={imgRef}
              src={imageUrl}
              alt="Crop preview"
              draggable={false}
              onLoad={(e) => {
                const el = e.currentTarget;
                if (el.naturalWidth && el.naturalHeight) {
                  setNaturalSize({ w: el.naturalWidth, h: el.naturalHeight });
                }
              }}
              style={{
                position: 'absolute',
                left: imgLeft,
                top: imgTop,
                width: dispW,
                height: dispH,
                maxWidth: 'none',
                maxHeight: 'none',
                pointerEvents: 'none',
              }}
            />
          </div>
        </div>

        {/* Zoom Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Ionicons name="remove-outline" size={18} color="#8E9696" />
          <input
            type="range"
            min={1}
            max={3}
            step={0.02}
            value={zoom}
            aria-label="Zoom"
            onChange={(e) => handleZoomChange(Number(e.target.value))}
            style={{
              flex: 1,
              accentColor: LAWAIH_TOKENS.accentPrimary,
              cursor: 'pointer',
            }}
          />
          <Ionicons name="add-outline" size={18} color="#8E9696" />
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setOffset({ x: 0, y: 0 });
            }}
            style={{
              height: 32,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.14)',
              backgroundColor: 'transparent',
              color: '#A1A1AA',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Reset
          </button>
        </div>

        <div style={{ fontSize: 12, color: '#8E9696', textAlign: 'center' }}>
          Drag to position · Zoom {zoom.toFixed(1)}x
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button
            type="button"
            onClick={onCancel}
            disabled={exporting}
            style={{
              height: 40,
              padding: '0 18px',
              borderRadius: 9999,
              border: '1px solid rgba(255,255,255,0.16)',
              backgroundColor: 'transparent',
              color: '#E5E5E7',
              fontSize: 13.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={exporting || !naturalSize}
            style={{
              height: 40,
              padding: '0 22px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: LAWAIH_TOKENS.accentPrimary,
              color: '#FFFFFF',
              fontSize: 13.5,
              fontWeight: 700,
              cursor: exporting ? 'wait' : 'pointer',
              opacity: exporting || !naturalSize ? 0.6 : 1,
            }}
          >
            {exporting ? 'Saving...' : 'Apply'}
          </button>
        </div>
      </div>
    </div>
  );
};
