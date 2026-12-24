/**
 * fs-store.js
 * Lưu và đọc FileSystemDirectoryHandle trong IndexedDB của extension
 * để ghi nhớ thư mục lưu người dùng đã chọn cho mọi lần tải sau.
 */
(function (root) {
  'use strict';

  const DB_NAME = 'dvi_fs_db';
  const STORE_NAME = 'handles';
  const KEY_DIR = 'save_dir';

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Không mở được IndexedDB'));
    });
  }

  async function saveDirectoryHandle(handle) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, KEY_DIR);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Không lưu được thư mục'));
      };
    });
  }

  async function getDirectoryHandle() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY_DIR);
      req.onsuccess = () => {
        db.close();
        resolve(req.result || null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error || new Error('Không đọc được thư mục đã lưu'));
      };
    });
  }

  async function clearDirectoryHandle() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(KEY_DIR);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('Không xóa được thư mục đã lưu'));
      };
    });
  }

  root.DVIFsStore = {
    saveDirectoryHandle,
    getDirectoryHandle,
    clearDirectoryHandle
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
