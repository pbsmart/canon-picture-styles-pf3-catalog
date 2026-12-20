/* Local, origin-scoped storage. No paths, object URLs or network requests. */
(() => {
    'use strict';

    const DB_NAME = 'canon-picture-styles-photo-library';
    const META = 'photos';
    const BLOBS = 'originals';
    const STATE = 'state';
    const ACTIVE_KEY = 'active-photo';
    let opening;

    function open() {
        if (opening) return opening;
        const attempt = new Promise((resolve, reject) => {
            if (!globalThis.indexedDB) {
                reject(new Error('IndexedDB is not available in this browser.'));
                return;
            }
            const request = indexedDB.open(DB_NAME, 1);
            let blocked = false;
            request.onblocked = () => {
                blocked = true;
                reject(new Error('Photo library is blocked by another open tab.'));
            };
            request.onerror = () => reject(request.error);
            request.onupgradeneeded = () => {
                if (blocked) {
                    request.transaction.abort();
                    return;
                }
                const db = request.result;
                db.createObjectStore(META, { keyPath: 'id', autoIncrement: true });
                db.createObjectStore(BLOBS);
                db.createObjectStore(STATE);
            };
            request.onsuccess = () => {
                const db = request.result;
                if (blocked) {
                    db.close();
                    return;
                }
                db.onversionchange = () => {
                    db.close();
                    if (opening === attempt) opening = undefined;
                };
                db.onclose = () => {
                    if (opening === attempt) opening = undefined;
                };
                resolve(db);
            };
        });
        opening = attempt;
        attempt.catch(() => {
            if (opening === attempt) opening = undefined;
        });
        return attempt;
    }

    async function transaction(stores, mode, issue) {
        const db = await open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(stores, mode);
            let result, failure;
            function fail(error) {
                failure = failure || error;
                try {
                    tx.abort();
                } catch (_) {
                    reject(failure);
                }
            }
            // Queue dependent requests from IDB's own active callbacks (including WebKit).
            function after(request, handler) {
                request.onsuccess = () => {
                    try {
                        handler(request.result);
                    } catch (error) {
                        fail(error);
                    }
                };
            }
            tx.oncomplete = () => resolve(result);
            tx.onabort = () => reject(failure || tx.error || new Error('Photo library transaction was aborted.'));
            tx.onerror = event => {
                failure = failure || event.target.error;
            };
            try {
                issue(tx, after, value => { result = value; });
            } catch (error) {
                fail(error);
            }
        });
    }

    function validID(id) {
        return Number.isSafeInteger(id) && id > 0;
    }

    async function list() {
        return transaction([META], 'readonly', (tx, after, done) => {
            after(tx.objectStore(META).getAll(), records => done(records.reverse()));
        });
    }

    async function get(id) {
        if (!validID(id)) return null;
        return transaction([META, BLOBS], 'readonly', (tx, after, done) => {
            after(tx.objectStore(META).get(id), record => {
                if (!record) return done(null);
                after(tx.objectStore(BLOBS).get(id), blob => {
                    if (!(blob instanceof Blob)) throw new Error('The original photo is missing from storage.');
                    done({ ...record, blob });
                });
            });
        });
    }

    async function add({ blob, name, settings = {}, thumbnail = null }) {
        if (!(blob instanceof Blob) || !blob.size) throw new TypeError('A non-empty photo file is required.');
        const record = {
            name: String(name || blob.name || '\u672a\u547d\u540d\u7167\u7247'),
            size: blob.size,
            type: blob.type,
            createdAt: Date.now(),
            thumbnail: thumbnail instanceof Blob ? thumbnail : null,
            settings
        };
        return transaction([META, BLOBS], 'readwrite', (tx, after, done) => {
            after(tx.objectStore(META).add(record), id => {
                tx.objectStore(BLOBS).add(blob, id);
                done({ ...record, id, blob });
            });
        });
    }

    async function updateSettings(id, settings) {
        if (!validID(id)) return false;
        return transaction([META], 'readwrite', (tx, after, done) => {
            const store = tx.objectStore(META);
            after(store.get(id), record => {
                if (!record) return done(false);
                store.put({ ...record, settings });
                done(true);
            });
        });
    }

    async function remove(id) {
        if (!validID(id)) return false;
        return transaction([META, BLOBS, STATE], 'readwrite', (tx, after, done) => {
            const meta = tx.objectStore(META);
            const state = tx.objectStore(STATE);
            after(meta.getKey(id), key => {
                if (key === undefined) return done(false);
                meta.delete(id);
                tx.objectStore(BLOBS).delete(id);
                after(state.get(ACTIVE_KEY), active => {
                    if (active === id) state.delete(ACTIVE_KEY);
                    done(true);
                });
            });
        });
    }

    async function getActive() {
        return transaction([STATE], 'readonly', (tx, after, done) => {
            after(tx.objectStore(STATE).get(ACTIVE_KEY), id => done(validID(id) ? id : null));
        });
    }

    async function setActive(id) {
        if (id !== null && !validID(id)) return false;
        return transaction([META, STATE], 'readwrite', (tx, after, done) => {
            const state = tx.objectStore(STATE);
            if (id === null) {
                state.delete(ACTIVE_KEY);
                done(true);
                return;
            }
            after(tx.objectStore(META).getKey(id), key => {
                if (key === undefined) return done(false);
                state.put(id, ACTIVE_KEY);
                done(true);
            });
        });
    }

    window.PhotoLibrary = Object.freeze({ list, get, add, updateSettings, remove, getActive, setActive });
})();
