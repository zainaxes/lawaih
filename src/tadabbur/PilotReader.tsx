import React, { useEffect, useState } from 'react';
import { resolvePilotPassage } from './reader.mjs';

type Pack = Map<string, string>;
type Props = {
  ayah: number;
  onNavigate: (path: string) => void;
  loadPack?: () => Promise<Pack | null>;
};

// No publisher key or cleared pack is configured for the host preview.
const noApprovedPack = async () => null;

export default function PilotReader({ ayah, onNavigate, loadPack = noApprovedPack }: Props) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ kind: string; text?: string }>({ kind: 'loading' });
  useEffect(() => {
    let current = true;
    setState({ kind: 'loading' });
    Promise.resolve().then(loadPack).then(pack => {
      const result = resolvePilotPassage('/tadabbur/1/' + ayah, pack);
      if (current) setState({ kind: result.status, text: result.passage });
    }).catch(() => {
      if (current) setState({ kind: 'error' });
    });
    return () => { current = false; };
  }, [ayah, loadPack, attempt]);

  return (
    <section aria-label="Tadabbur" style={{padding: 20}}>
      <button onClick={() => onNavigate('/explore')}>Explore</button>
      <h1>Tadabbur</h1>
      <h2>Ayah 1:{ayah}</h2>
      <div role="status">
        {state.kind === 'loading' && 'Opening passage…'}
        {state.kind === 'unavailable' && 'No approved passage is available for this ayah.'}
        {state.kind === 'available' && <p dir="auto">{state.text}</p>}
        {state.kind === 'error' && 'The local pack could not be opened.'}
      </div>
      {state.kind === 'error' && <button onClick={() => setAttempt(value => value + 1)}>Retry</button>}
      <nav aria-label="Ayah navigation">
        <button disabled={ayah <= 1} onClick={() => onNavigate('/tadabbur/1/' + (ayah - 1))}>Previous ayah</button>
        <button disabled={ayah >= 7} onClick={() => onNavigate('/tadabbur/1/' + (ayah + 1))}>Next ayah</button>
      </nav>
    </section>
  );
}
