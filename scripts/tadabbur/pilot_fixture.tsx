// Isolated browser test entry. Never imported by the application.
import React from 'react';
import { createRoot } from 'react-dom/client';
import PilotReader from '../../src/tadabbur/PilotReader';
import { openPilotStore } from '../../src/tadabbur/pilotStore.mjs';

async function exercise() {
  const savedKey = sessionStorage.getItem('synthetic-public-key');
  if (savedKey) {
    const key = await crypto.subtle.importKey('jwk', JSON.parse(savedKey), 'Ed25519', false, ['verify']);
    const stored = await openPilotStore(key);
    createRoot(document.getElementById('root')!).render(
      <PilotReader ayah={5} onNavigate={() => {}} loadPack={() => stored.load()} />
    );
    return;
  }
  const keys = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  sessionStorage.setItem('synthetic-public-key', JSON.stringify(await crypto.subtle.exportKey('jwk', keys.publicKey)));
  let store = await openPilotStore(keys.publicKey);
  async function signed(sequence: number, state: string) {
    const passages = state === 'active'
      ? Array.from({length: 7}, (_, i) => 'Synthetic passage ' + (i + 1))
      : undefined;
    const payload = JSON.stringify({schema: 1, chapter: 1, sequence, state, passages});
    const signature = new Uint8Array(await crypto.subtle.sign('Ed25519', keys.privateKey, new TextEncoder().encode(payload)));
    return {payload, signature};
  }
  async function mustReject(candidate: Awaited<ReturnType<typeof signed>>) {
    try { await store.install(candidate); } catch { return; }
    throw Error('Invalid update accepted');
  }
  const first = await signed(1, 'active');
  await store.install(first);
  await mustReject(first);
  const second = await signed(2, 'active');
  await mustReject({...second, payload: second.payload.slice(0, -1)});
  store.close();
  store = await openPilotStore(keys.publicKey);
  if ((await store.load())?.get('1:5') !== 'Synthetic passage 5') throw Error('Offline recovery failed');
  const root = createRoot(document.getElementById('root')!);
  let fail = true;
  async function loadPack() {
    if (fail) { fail = false; throw Error('Synthetic read error'); }
    return store.load();
  }
  root.render(<PilotReader ayah={5} onNavigate={() => {}} loadPack={loadPack} />);
  document.getElementById('withdraw')!.onclick = async () => {
    await store.install(await signed(3, 'withdrawn'));
    await mustReject(second);
    root.render(<PilotReader key="withdrawn" ayah={5} onNavigate={() => {}} loadPack={loadPack} />);
  };
}
exercise().catch(error => { document.body.textContent = error.message; });
