const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range',
};

function jsonResponse(data, status = 200, cacheSeconds = 60) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${cacheSeconds}`,
      ...CORS_HEADERS,
    },
  });
}

async function readR2Json(env, key, fallback) {
  if (!env.LAWAIH_R2) return fallback;
  try {
    const obj = await env.LAWAIH_R2.get(key);
    if (!obj) return fallback;
    return await obj.json();
  } catch {
    return fallback;
  }
}

// Pure-JS CRC32 + PNG generator for unique per-track/book Islamic geometric covers
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  dv.setUint32(8 + data.length, crc, false);
  return out;
}

function hashSeed(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const ART_PALETTES = [
  [[13, 110, 76], [6, 36, 25], [212, 175, 55]],
  [[24, 92, 116], [9, 32, 44], [29, 185, 84]],
  [[122, 82, 22], [32, 20, 6], [235, 195, 85]],
  [[38, 74, 58], [14, 24, 19], [29, 215, 96]],
  [[88, 52, 34], [24, 14, 10], [212, 175, 55]],
  [[20, 82, 88], [8, 28, 32], [112, 224, 168]],
];

async function generateUniquePng(seed) {
  const size = 128;
  const h = hashSeed(seed);
  const pal = ART_PALETTES[h % ART_PALETTES.length];
  const [c1, c2, accent] = pal;
  const variant = (h >>> 4) % 4;
  const ringR = 26 + ((h >>> 8) % 18);

  // Raw scanlines: 1 filter byte (0) + size * 4 RGBA bytes
  const raw = new Uint8Array(size * (1 + size * 4));
  const half = size / 2;

  for (let y = 0; y < size; y += 1) {
    const rowOff = y * (1 + size * 4);
    raw[rowOff] = 0;
    const dy = y - half;

    for (let x = 0; x < size; x += 1) {
      const dx = x - half;
      const t = (x + y) / (2 * size);
      let r = c1[0] * (1 - t) + c2[0] * t;
      let g = c1[1] * (1 - t) + c2[1] * t;
      let b = c1[2] * (1 - t) + c2[2] * t;

      // Subtle Islamic 8-point / diamond geometry
      const manhattan = Math.abs(dx) + Math.abs(dy);
      const chebyshev = Math.max(Math.abs(dx), Math.abs(dy));
      const dist = Math.sqrt(dx * dx + dy * dy);

      const isDiamond = Math.abs(manhattan - (ringR + 10)) < 2.2;
      const isSquare = Math.abs(chebyshev - ringR) < 2.0;
      const isCircle = Math.abs(dist - (ringR - 8)) < 1.8;
      const isTile = ((x >> (3 + variant)) ^ (y >> (3 + variant))) & 1;

      if (isTile) {
        r *= 0.92;
        g *= 0.92;
        b *= 0.92;
      }
      if (isDiamond || isSquare || isCircle) {
        r = r * 0.35 + accent[0] * 0.65;
        g = g * 0.35 + accent[1] * 0.65;
        b = b * 0.35 + accent[2] * 0.65;
      }

      const px = rowOff + 1 + x * 4;
      raw[px] = Math.max(0, Math.min(255, Math.round(r)));
      raw[px + 1] = Math.max(0, Math.min(255, Math.round(g)));
      raw[px + 2] = Math.max(0, Math.min(255, Math.round(b)));
      raw[px + 3] = 255;
    }
  }

  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  writer.write(raw);
  writer.close();
  const idatBytes = new Uint8Array(await new Response(cs.readable).arrayBuffer());

  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, size, false);
  dv.setUint32(4, size, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1Chunk = pngChunk('IHDR', ihdr);
  const c2Chunk = pngChunk('IDAT', idatBytes);
  const c3Chunk = pngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(sig.length + c1Chunk.length + c2Chunk.length + c3Chunk.length);
  let off = 0;
  for (const part of [sig, c1Chunk, c2Chunk, c3Chunk]) {
    out.set(part, off);
    off += part.length;
  }
  return out;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/api/health') {
      return jsonResponse({ ok: true, app: 'Lawaih', r2Connected: Boolean(env.LAWAIH_R2) });
    }

    if (pathname === '/api/remote-config') {
      const cfg = await readR2Json(env, 'remote-config.json', {
        announcement_banner: '100% Free · Zero Ads · Verified Ahl-us-Sunnah & Halal Audio/Video',
        seasonal_theme: 'emerald',
        updatedAt: new Date().toISOString(),
      });
      return jsonResponse(cfg, 200, 60);
    }

    if (pathname === '/api/r2-manifest') {
      const manifest = await readR2Json(env, 'r2-manifest.json', []);
      return jsonResponse(manifest, 200, 60);
    }

    if (pathname === '/api/check-update') {
      const versionMeta = await readR2Json(env, 'version.json', {
        id: 'com.zainaxes.lawaih',
        latestVersionCode: 1,
        latestVersionName: '1.0.0',
        updateAvailable: false,
        releaseNotes: 'Initial Lawaih release.',
      });
      return jsonResponse(versionMeta, 200, 60);
    }

    const artMatch = pathname.match(/^\/api\/art\/([^/]+?)(?:\.png)?$/);
    if (artMatch) {
      const seed = decodeURIComponent(artMatch[1]);
      const pngBytes = await generateUniquePng(seed);
      return new Response(pngBytes, {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'public, max-age=31536000, immutable',
          ...CORS_HEADERS,
        },
      });
    }

    if (pathname.startsWith('/r2/') && env.LAWAIH_R2) {
      const key = decodeURIComponent(pathname.slice('/r2/'.length));
      if (!key) return jsonResponse({ error: 'Missing R2 key' }, 400, 0);
      const obj = await env.LAWAIH_R2.get(key);
      if (!obj) return jsonResponse({ error: 'Object not found' }, 404, 15);
      const headers = new Headers(CORS_HEADERS);
      obj.writeHttpMetadata(headers);
      headers.set('etag', obj.httpEtag);
      headers.set('Cache-Control', 'public, max-age=3600');
      return new Response(obj.body, { headers });
    }

    return env.ASSETS.fetch(request);
  },
};
