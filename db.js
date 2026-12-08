/* Saves workouts on this phone using IndexedDB. Nothing here talks to a server. */
(function () {
  'use strict';
  let opening = null;

  function open() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open('my-gym-journal', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('workouts', { keyPath: 'id' });
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
      req.onerror = () => { opening = null; reject(req.error); };
    });
    return opening;
  }

  async function run(mode, work) {
    const attempt = async () => {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('workouts', mode);
        const req = work(tx.objectStore('workouts'));
        tx.oncomplete = () => resolve(req && req.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    };
    try { return await attempt(); }
    catch (err) {
      // iOS can drop the connection while the app is in the background: reopen once.
      if (err && (err.name === 'InvalidStateError' || err.name === 'UnknownError')) { opening = null; return attempt(); }
      throw err;
    }
  }

  window.DB = {
    all: () => run('readonly', (s) => s.getAll()),
    put: (w) => run('readwrite', (s) => { s.put(w); }),
    remove: (id) => run('readwrite', (s) => { s.delete(id); }),
    clear: () => run('readwrite', (s) => { s.clear(); }),
    // Both are single transactions: all of it happens or none of it does.
    addMany: (list) => run('readwrite', (s) => { list.forEach((w) => s.put(w)); }),
    replaceAll: (list) => run('readwrite', (s) => { s.clear(); list.forEach((w) => s.put(w)); }),
  };
})();
