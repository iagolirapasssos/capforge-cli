// Projects live in this browser, in IndexedDB. A project is
// { id, name, files: { path: string | Uint8Array }, dirs: [path], builds: [...], updated }.

const DB = 'capforge-web';
const STORE = 'projects';
let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const s = t.objectStore(STORE);
    const req = fn(s);
    t.oncomplete = () => resolve(req && req.result);
    t.onerror = () => reject(t.error);
  }));
}

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function listProjects() {
  return tx('readonly', (s) => s.getAll()).then((all) => (all || [])
    .map((p) => ({ id: p.id, name: p.name, updated: p.updated, count: Object.keys(p.files).length }))
    .sort((a, b) => b.updated - a.updated));
}

export function getProject(id) {
  return tx('readonly', (s) => s.get(id));
}

export function saveProject(p) {
  p.updated = Date.now();
  return tx('readwrite', (s) => s.put(p));
}

export function deleteProject(id) {
  return tx('readwrite', (s) => s.delete(id));
}

const BINARY_EXT = /\.(png|jpe?g|gif|webp|bmp|ico|jar|aar|so|zip|aix|apk|aab|ttf|otf|woff2?|mp3|wav|ogg|m4a|mp4|webm|keystore|jks|class|dex|pdf|bin)$/i;

/** Text if the bytes are UTF-8 text, else the bytes. */
export function decodeFile(path, bytes) {
  if (BINARY_EXT.test(path)) return bytes;
  if (bytes.length > 2 * 1024 * 1024) return bytes;
  for (let i = 0; i < Math.min(bytes.length, 8000); i++) if (bytes[i] === 0) return bytes;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    return bytes;
  }
}

export function isImage(path) {
  return /\.(png|jpe?g|gif|webp|bmp|ico|svg)$/i.test(path);
}

export function mimeOf(path) {
  const ext = path.split('.').pop().toLowerCase();
  return {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
    ico: 'image/x-icon', svg: 'image/svg+xml', aix: 'application/zip', zip: 'application/zip', md: 'text/markdown',
    json: 'application/json', txt: 'text/plain',
  }[ext] || 'application/octet-stream';
}
