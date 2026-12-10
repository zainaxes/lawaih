import { tadabburError, tadabburJson, verifyAdminBearerToken } from './cors';
import type { TadabburWorkerEnv } from './types';

/**
 * POST /api/tadabbur/admin/corpus-bump
 * Requires Authorization: Bearer ${TADABBUR_ADMIN_TOKEN}.
 * Atomically increments corpus_version in corpus_meta so all KV search caches
 * auto-invalidate after any new R2 book ingestion.
 */
export async function handleAdminCorpusBump(
  request: Request,
  env: TadabburWorkerEnv
): Promise<Response> {
  const auth = await verifyAdminBearerToken(request, env);
  if (!auth.ok) {
    return tadabburError(request, env, auth.status, auth.code, auth.message);
  }

  if (!env.TADABBUR_DB) {
    return tadabburError(request, env, 503, 'DB_UNAVAILABLE', 'TADABBUR_DB binding is unavailable.');
  }

  const row = await env.TADABBUR_DB.prepare(
    `INSERT INTO corpus_meta (key, value, updated_at)
     VALUES ('corpus_version', '2', unixepoch())
     ON CONFLICT(key) DO UPDATE SET
       value = CAST(COALESCE(CAST(corpus_meta.value AS INTEGER), 1) + 1 AS TEXT),
       updated_at = unixepoch()
     RETURNING value, updated_at`
  ).first<{ value?: string; updated_at?: number }>();

  const nextVersion = String(row?.value || '2');
  const updatedAt = Number(row?.updated_at || Math.floor(Date.now() / 1000));

  return tadabburJson(
    request,
    env,
    {
      ok: true,
      corpus_version: nextVersion,
      updated_at: updatedAt,
    },
    { status: 200, cacheControl: 'no-store' }
  );
}
