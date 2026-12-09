import React, { useEffect, useRef, useState } from 'react';

type Message = { role: 'user' | 'model'; text: string };
export function Guide({
  full,
  open,
  toggle,
  context,
  clear
}: {
  full: boolean;
  open: boolean;
  toggle: () => void;
  context: string;
  clear: () => void;
}) {
  const [messages, set] = useState<Message[]>([]),
    [draft, edit] = useState(''),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  const controller = useRef<AbortController | null>(null),
    end = useRef<HTMLDivElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim() || busy) return;
    const history: Message[] = [
      ...messages,
      { role: 'user', text: (context ? context + '\n' : '') + draft.trim() }
    ];
    set(history);
    edit('');
    clear();
    fail('');
    wait(true);
    const request = new AbortController();
    controller.current = request;
    try {
      const res = await fetch('/api/tadabbur-guide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history.slice(-12) }),
        signal: request.signal
      });
      if (
        !res.ok ||
        !res.body ||
        !res.headers.get('Content-Type')?.startsWith('text/plain')
      )
        throw Error();
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let text = '';
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        text += chunk.value;
        set([...history, { role: 'model', text }]);
      }
      if (!text.trim()) throw Error();
    } catch {
      fail('Guide unavailable. Try again later.');
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {!full && (
        <button
          className="td-launch"
          aria-expanded={open}
          onClick={toggle}
          aria-label="Toggle Lawaih Guide"
        >
          Guide
        </button>
      )}
      {(full || open) && (
        <section
          className={full ? 'td-chat td-full' : 'td-chat'}
          aria-label="Lawaih Guide"
        >
          <header>
            <h2>Lawaih Guide</h2>
            {!full && (
              <button onClick={toggle} aria-label="Close Guide">
                ×
              </button>
            )}
          </header>
          <div className="td-log" role="log">
            {messages.map((m, i) => (
              <p key={i} data-role={m.role} dir="auto">
                {m.text}
              </p>
            ))}
            {error && <p role="status">{error}</p>}
            <div ref={end} />
          </div>
          <form onSubmit={send}>
            {context && (
              <button type="button" onClick={clear} aria-label="Remove context">
                {context} ×
              </button>
            )}
            <div>
              <input
                aria-label="Message Guide"
                placeholder="Message Guide"
                value={draft}
                maxLength={2000}
                onChange={(e) => edit(e.target.value)}
              />
              <button disabled={busy || !draft.trim()}>Send</button>
            </div>
          </form>
          <small>
            Verified Sunni sources only · Consult a qualified Mufti for rulings.
          </small>
        </section>
      )}
    </>
  );
}
