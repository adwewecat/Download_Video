'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const subfolderInput = document.getElementById('subfolder');
  const askCheckbox = document.getElementById('askEveryTime');
  const statusEl = document.getElementById('status');

  chrome.storage.local.get(
    { dvi_save_subfolder: 'Download_Video', dvi_ask_every_time: false },
    (items) => {
      subfolderInput.value = items.dvi_save_subfolder || '';
      askCheckbox.checked = Boolean(items.dvi_ask_every_time);
    }
  );

  function showSaved() {
    statusEl.textContent = 'Đã lưu cài đặt';
    setTimeout(() => {
      statusEl.textContent = '';
    }, 1500);
  }

  subfolderInput.addEventListener('input', () => {
    const clean = subfolderInput.value.replace(/[\\:*?"<>|]/g, '/').replace(/^\/+|\/+$/g, '');
    chrome.storage.local.set({ dvi_save_subfolder: clean }, showSaved);
  });

  askCheckbox.addEventListener('change', () => {
    chrome.storage.local.set({ dvi_ask_every_time: askCheckbox.checked }, showSaved);
  });
});
