// Private pilot format. Only the test host currently supplies a publisher key.
const MAX_BYTES = 1024 * 1024;
const encoder = new TextEncoder();

async function verify(envelope, publicKey) {
  const { payload, signature } = envelope;
  if (typeof payload !== 'string' || payload.length > MAX_BYTES ||
      !(signature instanceof Uint8Array) || signature.length !== 64) {
    throw new Error('Invalid pilot envelope');
  }
  const bytes = encoder.encode(payload);
  if (bytes.length > MAX_BYTES || !await crypto.subtle.verify('Ed25519', publicKey, signature, bytes)) {
    throw new Error('Invalid pilot signature');
  }
  const data = JSON.parse(payload);
  if (data.schema !== 1 || data.chapter !== 1 || !Number.isSafeInteger(data.sequence) || data.sequence < 1) {
    throw new Error('Unsupported pilot revision');
  }
  if (data.state === 'withdrawn' && data.passages === undefined) return data;
  if (data.state !== 'active' || !Array.isArray(data.passages) || data.passages.length !== 7 ||
      !data.passages.every(text => typeof text === 'string' && text.trim())) {
    throw new Error('Incomplete pilot');
  }
  return data;
}

export async function openPilotStore(publicKey) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('lawaih-tadabbur-pilot-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('releases');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  return {
    async install(candidate) {
      const envelope = structuredClone(candidate);
      const data = await verify(envelope, publicKey);
      await new Promise((resolve, reject) => {
        const tx = db.transaction('releases', 'readwrite');
        const store = tx.objectStore('releases');
        const current = store.get('current');
        current.onsuccess = () => {
          if (current.result && current.result.sequence >= data.sequence) {
            tx.abort();
            return;
          }
          store.put({ sequence: data.sequence, envelope }, 'current');
        };
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error || new Error('Stale pilot revision'));
      });
    },
    async load() {
      const record = await new Promise((resolve, reject) => {
        const request = db.transaction('releases').objectStore('releases').get('current');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if (!record) return null;
      const data = await verify(record.envelope, publicKey);
      if (data.sequence !== record.sequence) throw new Error('Inconsistent pilot revision');
      if (data.state === 'withdrawn') return null;
      return new Map(data.passages.map((text, index) => ['1:' + (index + 1), text]));
    },
    close() { db.close(); },
  };
}
