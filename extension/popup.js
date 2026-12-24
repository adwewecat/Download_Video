'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  const pickedDirEl = document.getElementById('pickedDirName');
  const pickDirBtn = document.getElementById('pickDirBtn');
  const clearDirBtn = document.getElementById('clearDirBtn');
  const subfolderInput = document.getElementById('subfolder');
  const askCheckbox = document.getElementById('askEveryTime');
  const statusEl = document.getElementById('status');

  function showSaved(msg = 'Đã lưu cài đặt') {
    statusEl.textContent = msg;
    setTimeout(() => {
      statusEl.textContent = '';
    }, 1800);
  }

  chrome.storage.local.get(
    { dvi_save_subfolder: 'Download_Video', dvi_ask_every_time: false, dvi_picked_dir_name: '' },
    (items) => {
      subfolderInput.value = items.dvi_save_subfolder || '';
      askCheckbox.checked = Boolean(items.dvi_ask_every_time);
      if (items.dvi_picked_dir_name) {
        pickedDirEl.textContent = `📁 ${items.dvi_picked_dir_name}`;
      }
    }
  );

  // Kiểm tra quyền thư mục đã nhớ trong IndexedDB
  if (globalThis.DVIFsStore) {
    try {
      const handle = await globalThis.DVIFsStore.getDirectoryHandle();
      if (handle) {
        const perm = await handle.queryPermission({ mode: 'readwrite' });
        pickedDirEl.textContent = perm === 'granted'
          ? `📁 ${handle.name}`
          : `📁 ${handle.name} (bấm Chọn để cấp lại quyền)`;
      }
    } catch {}
  }

  pickDirBtn.addEventListener('click', async () => {
    if (typeof window.showDirectoryPicker !== 'function') {
      showSaved('Trình duyệt không hỗ trợ chọn thư mục trực tiếp');
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ id: 'dvi-save-dir', mode: 'readwrite' });
      await globalThis.DVIFsStore.saveDirectoryHandle(handle);
      chrome.storage.local.set({ dvi_picked_dir_name: handle.name, dvi_ask_every_time: false }, () => {
        askCheckbox.checked = false;
        pickedDirEl.textContent = `📁 ${handle.name}`;
        showSaved(`Đã nhớ thư mục: ${handle.name}`);
      });
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        showSaved('Không thể chọn thư mục');
      }
    }
  });

  clearDirBtn.addEventListener('click', async () => {
    try {
      await globalThis.DVIFsStore.clearDirectoryHandle();
    } catch {}
    chrome.storage.local.set({ dvi_picked_dir_name: '' }, () => {
      pickedDirEl.textContent = 'Mặc định (Downloads)';
      showSaved('Đã chuyển về thư mục Downloads');
    });
  });

  subfolderInput.addEventListener('input', () => {
    const clean = subfolderInput.value.replace(/[\\:*?"<>|]/g, '/').replace(/^\/+|\/+$/g, '');
    chrome.storage.local.set({ dvi_save_subfolder: clean }, () => showSaved());
  });

  askCheckbox.addEventListener('change', () => {
    chrome.storage.local.set({ dvi_ask_every_time: askCheckbox.checked }, () => showSaved());
  });
});
