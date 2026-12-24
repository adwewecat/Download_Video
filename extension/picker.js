'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  const currentDirEl = document.getElementById('currentDir');
  const pickBtn = document.getElementById('pickBtn');
  const statusEl = document.getElementById('status');

  try {
    const handle = await globalThis.DVIFsStore.getDirectoryHandle();
    if (handle) {
      currentDirEl.textContent = `Thư mục hiện tại: 📁 ${handle.name}`;
    }
  } catch {}

  pickBtn.addEventListener('click', async () => {
    if (typeof window.showDirectoryPicker !== 'function') {
      statusEl.textContent = 'Trình duyệt không hỗ trợ showDirectoryPicker';
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ id: 'dvi-save-dir', mode: 'readwrite' });
      await globalThis.DVIFsStore.saveDirectoryHandle(handle);
      chrome.storage.local.set(
        { dvi_picked_dir_name: handle.name, dvi_ask_every_time: false },
        () => {
          currentDirEl.textContent = `Thư mục hiện tại: 📁 ${handle.name}`;
          statusEl.textContent = `Đã ghi nhớ thư mục "${handle.name}". Tab sẽ tự đóng...`;
          setTimeout(() => window.close(), 1200);
        }
      );
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        statusEl.textContent = `Lỗi: ${err.message || 'Không thể chọn thư mục'}`;
      }
    }
  });
});
