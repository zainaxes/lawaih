import type { TadabburWorkerEnv } from './types';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://tafarrus.com',
  'https://www.tafarrus.com',
  'https://creator.tafarrus.com',
  'https://taffarus.com',
  'https://creator.taffarus.com',
  'https://lawaih.help-zyd.workers.dev',
  'http://localhost:3000',
  'http://localhost:8081',
  'capacitor://localhost',
  'ionic://localhost',
  'tauri://localhost',
];

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

const MAX_JSON_BODY_BYTES = 16 * 1024;

export function parseAllowedOrigins(raw?: string): Set<string> {
  const source = String(raw || '').trim();
  const list = source
    ? source
        .split(',')
        .map((item) => item.trim().replace(/\/+$/, ''))
        .filter(Boolean)
    : DEFAULT_ALLOWED_ORIGINS;
  return new Set(list);
}

export function buildTadabburCorsHeaders(
  request: Request,
  env: TadabburWorkerEnv
): Record<string, string> {
  const allowed = parseAllowedOrigins(env.TADABBUR_ALLOWED_ORIGINS);
  const rawOrigin = String(request.headers.get('Origin') || '').trim().replace(/\/+$/, '');

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Platform, X-App-Version',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };

  if (rawOrigin && allowed.has(rawOrigin)) {
    // Echo strictly allowlisted origin; never emit wildcard `*` with credentials.
    headers['Access-Control-Allow-Origin'] = rawOrigin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }

  return headers;
}

export function handleTadabburPreflight(request: Request, env: TadabburWorkerEnv): Response {
  return new Response(null, {
    status: 204,
    headers: {
      ...SECURITY_HEADERS,
      ...buildTadabburCorsHeaders(request, env),
    },
  });
}

export function tadabburJson(
  request: Request,
  env: TadabburWorkerEnv,
  payload: unknown,
  options?: {
    status?: number;
    cacheControl?: string;
    extraHeaders?: Record<string, string>;
  }
): Response {
  const status = options?.status ?? 200;
  const cacheControl = options?.cacheControl ?? 'no-store';
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ...SECURITY_HEADERS,
      ...buildTadabburCorsHeaders(request, env),
      ...(options?.extraHeaders ?? {}),
    },
  });
}

export function tadabburError(
  request: Request,
  env: TadabburWorkerEnv,
  status: number,
  code: string,
  message: string
): Response {
  return tadabburJson(
    request,
    env,
    {
      ok: false,
      code,
      error: message,
    },
    { status, cacheControl: 'no-store' }
  );
}

export async function readValidatedJsonObject(
  request: Request
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; code: string; message: string }> {
  const contentLength = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
    return { ok: false, status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds 16KB limit.' };
  }

  let rawText = '';
  try {
    rawText = await request.text();
  } catch {
    return { ok: false, status: 400, code: 'INVALID_BODY', message: 'Failed to read request body.' };
  }

  if (rawText.length > MAX_JSON_BODY_BYTES) {
    return { ok: false, status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds 16KB limit.' };
  }

  if (!rawText.trim()) {
    return { ok: true, data: {} };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, code: 'INVALID_JSON_OBJECT', message: 'JSON body must be an object.' };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, code: 'MALFORMED_JSON', message: 'Malformed JSON body.' };
  }
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return new Uint8Array(digest);
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function verifyAdminBearerToken(
  request: Request,
  env: TadabburWorkerEnv
): Promise<{ ok: true } | { ok: false; status: number; code: string; message: string }> {
  const authHeader = String(request.headers.get('Authorization') || '').trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const providedToken = match?.[1]?.trim() || '';

  if (!providedToken) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', message: 'Missing or invalid Bearer token.' };
  }

  const expectedToken = String(env.TADABBUR_ADMIN_TOKEN || '').trim();
  if (!expectedToken) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', message: 'Admin authorization is not configured.' };
  }

  // Constant-time comparison on fixed-length SHA-256 digests prevents token-length & timing leaks.
  const [providedHash, expectedHash] = await Promise.all([
    sha256Bytes(providedToken),
    sha256Bytes(expectedToken),
  ]);

  if (!timingSafeEqualBytes(providedHash, expectedHash)) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', message: 'Invalid admin Bearer token.' };
  }

  return { ok: true };
}
