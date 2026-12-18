const DB_NAME = 'english-anki';
const DB_VERSION = 1;
const KV_STORE = 'kv';
const BACKUP_STORE = 'backups';
let dbPromise = null;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(KV_STORE)) db.createObjectStore(KV_STORE);
        if (!db.objectStoreNames.contains(BACKUP_STORE)) db.createObjectStore(BACKUP_STORE, { keyPath: 'name' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('indexeddb-open-failed'));
      request.onblocked = () => reject(new Error('indexeddb-blocked'));
    }).catch(error => { dbPromise = null; throw error; });
  }
  return dbPromise;
}
function requestDone(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('indexeddb-request-failed'));
  });
}
async function withStore(storeName, mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('indexeddb-transaction-failed'));
    Promise.resolve(work(tx.objectStore(storeName))).then(value => { result = value; }, error => {
      try { tx.abort(); } catch {}
      reject(error);
    });
  });
}
export async function getKv(key) {
  // 读取失败必须上抛；不能当作空数据库并覆盖现有学习记录。
  return withStore(KV_STORE, 'readonly', store => requestDone(store.get(key)));
}
export async function setKv(key, value) {
  await withStore(KV_STORE, 'readwrite', store => requestDone(store.put(value, key)));
}
export async function deleteKv(key) {
  await withStore(KV_STORE, 'readwrite', store => requestDone(store.delete(key)));
}
export async function compareAndSetKv(key, expected, value) {
  return withStore(KV_STORE, 'readwrite', store => new Promise((resolve, reject) => {
    const read = store.get(key);
    read.onerror = () => reject(read.error);
    read.onsuccess = () => {
      if (JSON.stringify(read.result ?? null) !== JSON.stringify(expected ?? null)) return resolve(false);
      const write = store.put(value, key);
      write.onerror = () => reject(write.error);
      write.onsuccess = () => resolve(true);
    };
  }));
}
export async function putBackup(record) {
  await withStore(BACKUP_STORE, 'readwrite', store => requestDone(store.put(record)));
}
export async function getBackup(name) {
  return withStore(BACKUP_STORE, 'readonly', store => requestDone(store.get(name)));
}
export async function listBackupRecords() {
  return (await withStore(BACKUP_STORE, 'readonly', store => requestDone(store.getAll()))) || [];
}
export async function deleteBackup(name) {
  await withStore(BACKUP_STORE, 'readwrite', store => requestDone(store.delete(name)));
}
