/**
 * Taffarus Guide — Client-Side SSE Streaming Client
 * Calls server-side POST /api/guide/chat (zero API keys in browser).
 */

export interface GuideAttachedContext {
  kind: 'quran_word' | 'quran_phrase' | 'quran_ayah' | 'hadith' | 'masala';
  label: string;
  reference: string;
  arabic?: string;
  translation?: string;
}

export interface GuideChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  context?: GuideAttachedContext | null;
  createdAt: number;
  error?: boolean;
}

export interface StreamGuideParams {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  context?: GuideAttachedContext | null;
  signal?: AbortSignal;
  onDelta: (chunkText: string) => void;
}

export async function streamGuideReply({
  message,
  history,
  context,
  signal,
  onDelta,
}: StreamGuideParams): Promise<string> {
  const response = await fetch('/api/guide/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Lawaih-Guide-Client': 'v1',
    },
    body: JSON.stringify({
      message,
      history: history.slice(-16).map((h) => ({
        role: h.role === 'assistant' ? 'model' : 'user',
        text: h.text,
      })),
      context: context
        ? {
            kind: context.kind,
            reference: context.reference,
            arabic: context.arabic,
            translation: context.translation,
          }
        : undefined,
    }),
    signal,
  });

  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (!response.ok) {
    let errMsg = `Guide service returned HTTP ${response.status}.`;
    try {
      const errJson = await response.json();
      if (typeof errJson?.error === 'string' && errJson.error.trim()) {
        errMsg = errJson.error.trim();
      }
    } catch {
      // keep default status error
    }
    throw new Error(errMsg);
  }

  if (!contentType.includes('text/event-stream') || !response.body) {
    const fallbackText = await response.text();
    try {
      const parsed = JSON.parse(fallbackText);
      if (parsed?.error) throw new Error(String(parsed.error));
      const text = String(parsed?.text || '');
      if (text) onDelta(text);
      return text;
    } catch (e) {
      if (e instanceof Error && e.message) throw e;
      throw new Error('Unexpected response format from Guide service.');
    }
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx = buffer.indexOf('\n\n');
    while (sepIdx !== -1) {
      const frame = buffer.slice(0, sepIdx).trim();
      buffer = buffer.slice(sepIdx + 2);

      for (const line of frame.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const raw = trimmed.slice(5).trim();
        if (!raw) continue;
        let evt: { text?: string; done?: boolean; error?: string };
        try {
          evt = JSON.parse(raw);
        } catch {
          continue;
        }
        if (evt.error) {
          throw new Error(String(evt.error));
        }
        if (typeof evt.text === 'string' && evt.text.length > 0) {
          accumulated += evt.text;
          onDelta(evt.text);
        }
      }
      sepIdx = buffer.indexOf('\n\n');
    }
  }

  return accumulated;
}
