/**
 * background.js
 * Service worker chính của Chrome Extension "Download Video & Image".
 * Quản lý tải trực tiếp (chrome.downloads) và điều phối công việc tải qua yt-dlp Native Host.
 */

'use strict';

const NATIVE_HOST_NAME = 'com.adwewecat.download_video';

// Danh sách domain cần thu thập cookie theo từng nền tảng mạng xã hội
const COOKIE_DOMAINS = {
  x: ['x.com', 'twitter.com'],
  instagram: ['instagram.com'],
  threads: ['threads.net', 'threads.com', 'instagram.com'],
  tiktok: ['tiktok.com'],
  facebook: ['facebook.com']
};

let activeJobCount = 0;
const activeHlsJobs = new Map();
const pendingBlobRevokes = new Map();

/**
 * Đọc cấu hình thư mục lưu và tùy chọn hỏi nơi lưu từ chrome.storage.local.
 */
function getDownloadPrefs() {
  return new Promise((resolve) => {
    if (!chrome.storage || !chrome.storage.local) {
      resolve({ subfolder: '', askEveryTime: false, pickedDirName: '' });
      return;
    }
    chrome.storage.local.get(
      { dvi_save_subfolder: '', dvi_ask_every_time: false, dvi_picked_dir_name: '' },
      (items) => {
        if (chrome.runtime.lastError || !items) {
          resolve({ subfolder: '', askEveryTime: false, pickedDirName: '' });
          return;
        }
        const rawSub = typeof items.dvi_save_subfolder === 'string' ? items.dvi_save_subfolder : '';
        const cleanSub = rawSub.replace(/[\\:*?"<>|]/g, '/').replace(/^\/+|\/+$/g, '');
        resolve({
          subfolder: cleanSub,
          askEveryTime: Boolean(items.dvi_ask_every_time),
          pickedDirName: typeof items.dvi_picked_dir_name === 'string' ? items.dvi_picked_dir_name : ''
        });
      }
    );
  });
}

/**
 * Tạo tên file an toàn từ tiêu đề trang để lưu qua chrome.downloads.
 */
function buildSafeVideoFilename(title, ext = 'mp4') {
  const cleanTitle = String(title || 'video')
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100) || 'video';
  return `${cleanTitle}.${ext}`;
}

/**
 * Ghép thư mục con đã nhớ vào tên file tương đối cho chrome.downloads.
 */
function applySubfolder(filename, subfolder) {
  const base = String(filename || '').replace(/^\/+/, '');
  if (!base) return '';
  if (!subfolder) return base;
  if (base.startsWith(`${subfolder}/`)) return base;
  return `${subfolder}/${base}`;
}

/**
 * Cập nhật số lượng tiến trình tải đang chạy trên icon extension.
 */
function updateBadge(delta) {
  activeJobCount = Math.max(0, activeJobCount + delta);
  if (chrome.action) {
    if (activeJobCount > 0) {
      chrome.action.setBadgeText({ text: String(activeJobCount) });
      chrome.action.setBadgeBackgroundColor({ color: '#1E88E5' });
    } else {
      chrome.action.setBadgeText({ text: '' });
    }
  }
}

/**
 * Lắng nghe thông điệp gửi từ content script.
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') {
    return false;
  }

  // Tải trực tiếp (ảnh hoặc video mp4 file thường)
  if (message.type === 'DVI_DIRECT') {
    handleDirectDownload(message)
      .then((result) => {
        if (result && result.ok) {
          const fileLabel = result.savedDirectly
            ? `${result.savedDir}/${result.filename}`
            : (result.filename || message.filename || '');
          if (/\.(mp4|webm|m4v|mov|ts|mp3|m4a)$/i.test(fileLabel) || result.savedDirectly) {
            notifyDone(fileLabel || 'Media', '', null, result.downloadId || null);
          }
        }
        sendResponse(result);
      })
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true; // Phản hồi bất đồng bộ
  }

  // Tải qua yt-dlp Native Host (video stream / mạng xã hội)
  if (message.type === 'DVI_YTDLP') {
    const jobId = crypto.randomUUID();
    sendResponse({ ok: true, jobId });

    startYtDlpJob({
      jobId,
      url: message.url,
      referer: message.referer || (sender.tab ? sender.tab.url : ''),
      platform: message.platform,
      quality: message.quality || 'compatible',
      title: message.title || '',
      noPrompt: !!message.noPrompt,
      tabId: sender.tab ? sender.tab.id : null,
      frameId: sender.frameId || 0
    });
    return false;
  }

  // Nhận tiến độ tải HLS từ Offscreen Document và chuyển tiếp về tab
  if (message.type === 'DVI_HLS_PROGRESS' && message.jobId) {
    const jobTarget = activeHlsJobs.get(message.jobId);
    if (jobTarget) {
      sendToTab(jobTarget.tabId, jobTarget.frameId, {
        type: 'DVI_PROGRESS',
        jobId: message.jobId,
        percent: message.percent
      });
    }
    return false;
  }

  return false;
});

/**
 * Thực hiện tải trực tiếp media bằng API chrome.downloads.
 * Lưu ý: Không truyền header `Referer` qua options.headers vì Chrome cấm các header
 * hạn chế của Fetch/XHR và sẽ từ chối lệnh chrome.downloads.download.
 */
async function handleDirectDownload({ url, filename, saveAs }) {
  if (!url || typeof url !== 'string') {
    return { ok: false, error: 'URL không hợp lệ' };
  }

  const trimmed = url.trim();
  const isValidScheme =
    /^https?:\/\//i.test(trimmed) ||
    /^data:/i.test(trimmed) ||
    /^blob:chrome-extension:\/\//i.test(trimmed);
  if (!isValidScheme) {
    return { ok: false, error: 'Giao thức không được hỗ trợ tải trực tiếp' };
  }

  const prefs = await getDownloadPrefs();
  const shouldAsk = typeof saveAs === 'boolean' ? saveAs : prefs.askEveryTime;

  // Nếu người dùng đã chọn thư mục cố định trên máy (D:\, E:\...) và không bật hỏi mỗi lần, lưu thẳng vào thư mục đó
  if (!shouldAsk && prefs.pickedDirName && !/^blob:chrome-extension:\/\//i.test(trimmed)) {
    try {
      await ensureOffscreenDocument();
      const baseName = (filename && typeof filename === 'string' && filename.trim())
        ? filename.trim()
        : `media-${Date.now()}`;
      const saved = await chrome.runtime.sendMessage({
        type: 'DVI_OFFSCREEN_SAVE_URL',
        url: trimmed,
        filename: baseName
      });
      if (saved && saved.ok) {
        return { ok: true, savedDirectly: true, savedDir: saved.savedDir, filename: saved.filename };
      }
    } catch {
      // Dự phòng sang chrome.downloads nếu Offscreen không khả dụng
    }
  }

  const options = {
    url: trimmed,
    conflictAction: 'uniquify',
    saveAs: shouldAsk
  };

  if (filename && typeof filename === 'string' && filename.trim()) {
    options.filename = applySubfolder(filename.trim(), prefs.subfolder);
  }

  try {
    const downloadId = await chrome.downloads.download(options);
    return { ok: true, downloadId };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
}

/**
 * Thu thập cookie đăng nhập của nền tảng tương ứng để gửi cho yt-dlp.
 * Lưu ý: Không gửi cookie của YouTube theo thiết kế.
 */
async function getCookiesForPlatform(platform) {
  if (!platform || platform === 'youtube' || !COOKIE_DOMAINS[platform]) {
    return [];
  }

  if (!chrome.cookies) {
    return [];
  }

  const domains = COOKIE_DOMAINS[platform];
  const cookieList = [];
  const seen = new Set();

  function addCookies(arr) {
    if (!Array.isArray(arr)) return;
    for (const c of arr) {
      const key = `${c.domain}|${c.path}|${c.name}`;
      if (!seen.has(key)) {
        seen.add(key);
        cookieList.push({
          domain: c.domain,
          hostOnly: c.hostOnly,
          path: c.path,
          secure: c.secure,
          expirationDate: c.expirationDate,
          name: c.name,
          value: c.value
        });
      }
    }
  }

  for (const domain of domains) {
    try {
      addCookies(await chrome.cookies.getAll({ domain }));
      addCookies(await chrome.cookies.getAll({ domain: '.' + domain }));
      addCookies(await chrome.cookies.getAll({ url: `https://${domain}/` }));
      addCookies(await chrome.cookies.getAll({ url: `https://www.${domain}/` }));
    } catch {
      // Bỏ qua lỗi đọc cookie từng domain
    }
  }

  return cookieList;
}

/**
 * Trích xuất tên file rút gọn từ đường dẫn tuyệt đối (Windows hoặc Unix).
 */
function getBaseName(filePath) {
  if (!filePath || typeof filePath !== 'string') return 'Video';
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || 'Video';
}

/**
 * Gửi message về tab chứa nút tải (nếu tab và frame còn tồn tại).
 */
function sendToTab(tabId, frameId, msg) {
  if (tabId === null || tabId === undefined) return;
  try {
    chrome.tabs.sendMessage(tabId, msg, { frameId }, () => {
      // Bỏ qua lỗi nếu tab hoặc frame đã bị đóng / chuyển hướng
      if (chrome.runtime.lastError) {}
    });
  } catch {}
}

/**
 * Đảm bảo Offscreen Document đang chạy để xử lý tải HLS và tạo Blob URL.
 */
async function ensureOffscreenDocument() {
  if (!chrome.offscreen) {
    throw new Error('Trình duyệt không hỗ trợ Offscreen API');
  }
  const offscreenUrl = chrome.runtime.getURL('offscreen.html');
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [offscreenUrl]
    });
    if (contexts.length > 0) return;
  }
  try {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['BLOBS'],
      justification: 'Tải và ghép phân đoạn video HLS thành Blob không cần Native Host'
    });
  } catch (err) {
    if (!String(err && err.message).includes('Only a single offscreen')) {
      throw err;
    }
  }
}

/**
 * Kiểm tra URL có phải phân đoạn byte-range/DASH rời rạc (không phải file video hoàn chỉnh) hay không.
 */
function isPartialRangeUrl(url) {
  return /[?&](bytestart|byteend|range)=/i.test(String(url || ''));
}

/**
 * Xác thực URL media trực tiếp trả về file video/audio hoàn chỉnh
 * (kiểm tra HTTP status, Content-Type và 12 byte đầu để chặn phân đoạn DASH `moof`/`styp`/`sidx`).
 */
async function verifyDirectMediaUrl(url) {
  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-11' },
      credentials: 'include'
    });
    if (!resp.ok) {
      return { ok: false, reason: `Máy chủ trả về HTTP ${resp.status}` };
    }
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (ct && (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain') || ct.startsWith('image/'))) {
      return { ok: false, reason: `Liên kết trả về ${ct} thay vì file video` };
    }
    const buf = await resp.arrayBuffer();
    if (buf.byteLength >= 8) {
      const bytes = new Uint8Array(buf);
      const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
      if (box === 'moof' || box === 'styp' || box === 'sidx') {
        return {
          ok: false,
          reason: 'Video này dùng luồng phân mảnh DASH — cần Native Host (native-host\\setup.bat) để ghép'
        };
      }
    }
    return { ok: true };
  } catch {
    // Nếu fetch bị chặn ở tầng mạng nhưng chrome.downloads vẫn có thể tải, cho phép thử tiếp
    return { ok: true };
  }
}

/**
 * Dự phòng tải trực tiếp hoàn toàn trong Extension khi chưa cài Native Host:
 * - Luồng HLS (.m3u8 / .vl): tải & ghép phân đoạn qua Offscreen Document.
 * - Video HTTP trực tiếp (.mp4/.webm/CDN): kiểm tra hợp lệ rồi tải thẳng qua chrome.downloads.
 */
async function fallbackInBrowserDownload({ jobId, url, referer, quality, title, tabId, frameId }) {
  updateBadge(1);
  try {
    if (!url || isPartialRangeUrl(url)) {
      throw new Error('Video này dùng luồng phân mảnh DASH — cần Native Host (native-host\\setup.bat) để ghép');
    }

    const isHls = /\.(m3u8|vl)(\?|$)/i.test(url);
    const isDirectMedia =
      /\.(mp4|webm|m4v|mov|mp3|m4a)(\?|$)/i.test(url) ||
      /(fbcdn\.net|tiktokcdn|cdninstagram|googlevideo\.com)/i.test(url);

    if (isHls) {
      await ensureOffscreenDocument();
      activeHlsJobs.set(jobId, { tabId, frameId });
      const suggestedName = buildSafeVideoFilename(title, 'mp4');
      const res = await chrome.runtime.sendMessage({
        type: 'DVI_OFFSCREEN_HLS',
        jobId,
        url,
        referer,
        quality,
        filename: suggestedName
      });
      activeHlsJobs.delete(jobId);

      if (!res || !res.ok || (!res.blobUrl && !res.savedDirectly)) {
        throw new Error((res && res.error) || 'Không thể tải luồng HLS trong trình duyệt');
      }

      if (res.savedDirectly) {
        const displayPath = `${res.savedDir}/${res.filename || suggestedName}`;
        sendToTab(tabId, frameId, { type: 'DVI_DONE', jobId, file: displayPath });
        notifyDone(displayPath);
        return;
      }

      const dlRes = await handleDirectDownload({ url: res.blobUrl, filename: res.filename || suggestedName });
      if (!dlRes.ok) {
        chrome.runtime.sendMessage({ type: 'DVI_REVOKE_BLOB_URL', blobUrl: res.blobUrl }).catch(() => {});
        throw new Error(dlRes.error || 'Không thể lưu file video');
      }
      if (dlRes.downloadId) {
        pendingBlobRevokes.set(dlRes.downloadId, res.blobUrl);
      }
      sendToTab(tabId, frameId, { type: 'DVI_DONE', jobId, file: res.filename || suggestedName });
      notifyDone(res.filename || suggestedName, '', null, dlRes.downloadId || null);
      return;
    }

    if (isDirectMedia) {
      const check = await verifyDirectMediaUrl(url);
      if (!check.ok) {
        throw new Error(check.reason || 'Liên kết không phải file video hợp lệ');
      }
      const extMatch = url.match(/\.(mp4|webm|m4v|mov|mp3|m4a)(\?|$)/i);
      const ext = extMatch ? extMatch[1].toLowerCase() : 'mp4';
      const suggestedName = buildSafeVideoFilename(title, ext);
      const dlRes = await handleDirectDownload({ url, filename: suggestedName });
      if (!dlRes.ok) {
        throw new Error(dlRes.error || 'Không thể tải trực tiếp media');
      }
      sendToTab(tabId, frameId, { type: 'DVI_DONE', jobId, file: suggestedName });
      notifyDone(suggestedName, '', null, dlRes.downloadId);
      return;
    }

    throw new Error('Trang này cần Native Host (native-host\\setup.bat) hoặc phát video trực tiếp trước khi tải');
  } catch (err) {
    activeHlsJobs.delete(jobId);
    const errMsg = err.message || 'Lỗi tải video trong trình duyệt';
    sendToTab(tabId, frameId, { type: 'DVI_ERROR', jobId, message: errMsg });
    notifyError(errMsg);
  } finally {
    updateBadge(-1);
  }
}

/**
 * Quản lý vòng đời của một tác vụ tải qua yt-dlp Native Host (tự động fallback nếu chưa cài Host).
 */
async function startYtDlpJob({ jobId, url, referer, platform, quality, title, noPrompt, tabId, frameId }) {
  // Thu thập cookie trước khi mở Native Port để tránh port tự ngắt trong lúc await
  const cookies = await getCookiesForPlatform(platform);

  updateBadge(1);

  let finished = false;
  function finishJob() {
    if (!finished) {
      finished = true;
      updateBadge(-1);
    }
  }

  let port;
  try {
    port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
  } catch (err) {
    finishJob();
    fallbackInBrowserDownload({ jobId, url, referer, quality, title, tabId, frameId });
    return;
  }

  // Xử lý mất kết nối cổng Native Host
  port.onDisconnect.addListener(() => {
    if (finished) return;
    finishJob();

    if (chrome.runtime.lastError) {
      const lastMsg = chrome.runtime.lastError.message || '';
      if (lastMsg.includes('not found') || lastMsg.includes('specified native messaging host')) {
        fallbackInBrowserDownload({ jobId, url, referer, quality, title, tabId, frameId });
        return;
      }
    }

    const errMsg = 'Trình hỗ trợ dừng đột ngột';
    sendToTab(tabId, frameId, { type: 'DVI_ERROR', jobId, message: errMsg });
    notifyError(errMsg);
  });

  // Lắng nghe dữ liệu tiến độ và kết quả từ Native Host
  port.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'progress') {
      sendToTab(tabId, frameId, {
        type: 'DVI_PROGRESS',
        jobId,
        percent: msg.percent
      });
      return;
    }

    if (msg.type === 'cancelled') {
      finishJob();
      sendToTab(tabId, frameId, { type: 'DVI_CANCELLED', jobId });
      try { port.disconnect(); } catch {}
      return;
    }

    if (msg.type === 'done') {
      finishJob();
      sendToTab(tabId, frameId, {
        type: 'DVI_DONE',
        jobId,
        file: msg.file,
        vcodec: msg.vcodec,
        height: msg.height
      });
      notifyDone(msg.file, msg.vcodec, msg.height);
      try { port.disconnect(); } catch {}
      return;
    }

    if (msg.type === 'error') {
      finishJob();
      const errMsg = msg.message || 'Lỗi tải video';
      sendToTab(tabId, frameId, {
        type: 'DVI_ERROR',
        jobId,
        message: errMsg
      });
      notifyError(errMsg);
      try { port.disconnect(); } catch {}
      return;
    }
  });

  // Gửi lệnh download tới Host (chỉ gửi nếu port chưa bị ngắt kết nối)
  try {
    if (finished) return;
    port.postMessage({
      action: 'download',
      url,
      referer: referer || '',
      quality,
      title,
      noPrompt: !!noPrompt,
      cookies
    });
  } catch (e) {
    if (finished) return;
    finishJob();
    const errText = String((e && e.message) || e || '');
    if (errText.toLowerCase().includes('disconnected port')) {
      fallbackInBrowserDownload({ jobId, url, referer, quality, title, tabId, frameId });
      return;
    }
    const errMsg = errText || 'Lỗi kết nối Native Host';
    sendToTab(tabId, frameId, { type: 'DVI_ERROR', jobId, message: errMsg });
    notifyError(errMsg);
    try { port.disconnect(); } catch {}
  }
}

// Lưu trữ ánh xạ notifId -> { filePath, downloadId } để mở thư mục khi bấm vào thông báo
const notificationPaths = new Map();

/**
 * Gửi lệnh mở File Explorer và bôi đen file vừa tải (ưu tiên chrome.downloads.show nếu có downloadId).
 */
function openFolderInExplorer(target) {
  if (!target) return;
  if (typeof target === 'object' && target.downloadId && chrome.downloads && chrome.downloads.show) {
    try {
      chrome.downloads.show(target.downloadId);
      return;
    } catch {}
  }
  const filePath = typeof target === 'string' ? target : target.filePath;
  if (!filePath) return;
  try {
    chrome.runtime.sendNativeMessage(
      NATIVE_HOST_NAME,
      { action: 'open_folder', path: filePath },
      () => {
        if (chrome.runtime.lastError) {}
      }
    );
  } catch {}
}

/**
 * Hiển thị thông báo khi tải xong (kèm đường dẫn lưu, nút mở thư mục và gợi ý VLC nếu là video 2K/4K).
 */
function notifyDone(filePath, vcodec, height, downloadId = null) {
  if (!chrome.notifications) return;

  const fileName = getBaseName(filePath);
  const isHighResOrNewCodec =
    (typeof height === 'number' && height > 1080) ||
    (typeof vcodec === 'string' && /av01|vp09|vp9/i.test(vcodec));

  let message = `${fileName}\nĐã lưu: ${filePath}`;
  const buttons = [
    { title: '📂 Mở thư mục' }
  ];

  if (isHighResOrNewCodec) {
    message += '\nVideo 2K/4K (AV1/VP9) — nếu không mở được, hãy dùng VLC';
    buttons.push({ title: 'Tải VLC' });
  }

  const notifOptions = {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: 'Tải xong',
    message,
    buttons,
    priority: 1
  };

  const notifId = `dvi-done-${Date.now()}`;
  notificationPaths.set(notifId, { filePath, downloadId });

  chrome.notifications.create(notifId, notifOptions, () => {
    void chrome.runtime.lastError;
  });
}

// Chỉ áp dụng thư mục con khi người dùng tự nhập (không ép 'Download_Video' mặc định để Chrome nhớ thư mục Save As gần nhất)
if (chrome.downloads && chrome.downloads.onDeterminingFilename) {
  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    if (!item || item.byExtensionId !== chrome.runtime.id) {
      return false;
    }
    getDownloadPrefs().then((prefs) => {
      if (prefs.subfolder && prefs.subfolder !== 'Download_Video') {
        const base = getBaseName(item.filename || 'media');
        suggest({
          filename: applySubfolder(base, prefs.subfolder),
          conflictAction: 'uniquify'
        });
      } else {
        suggest();
      }
    });
    return true;
  });
}

// Giải phóng Blob URL sau khi chrome.downloads hoàn tất hoặc bị hủy
if (chrome.downloads && chrome.downloads.onChanged) {
  chrome.downloads.onChanged.addListener((delta) => {
    if (!delta || !delta.id || !delta.state) return;
    if (delta.state.current === 'complete' || delta.state.current === 'interrupted') {
      const blobUrl = pendingBlobRevokes.get(delta.id);
      if (blobUrl) {
        pendingBlobRevokes.delete(delta.id);
        chrome.runtime.sendMessage({ type: 'DVI_REVOKE_BLOB_URL', blobUrl }).catch(() => {});
      }
    }
  });
}

/**
 * Hiển thị thông báo khi tải thất bại.
 */
function notifyError(errorMessage) {
  if (!chrome.notifications) return;

  chrome.notifications.create(`dvi-error-${Date.now()}`, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: 'Tải thất bại',
    message: errorMessage,
    priority: 1
  }, () => {
    void chrome.runtime.lastError;
  });
}

// Bắt sự kiện click vào nút hành động trên thông báo
if (chrome.notifications && chrome.notifications.onButtonClicked) {
  chrome.notifications.onButtonClicked.addListener((notifId, buttonIndex) => {
    if (notifId.startsWith('dvi-done-')) {
      const filePath = notificationPaths.get(notifId);
      if (buttonIndex === 0) {
        // Nút "Mở thư mục"
        openFolderInExplorer(filePath);
      } else if (buttonIndex === 1) {
        // Nút "Tải VLC"
        chrome.tabs.create({ url: 'https://www.videolan.org/vlc/' });
      }
    }
  });
}

// Bắt sự kiện click vào chính khung thông báo
if (chrome.notifications && chrome.notifications.onClicked) {
  chrome.notifications.onClicked.addListener((notifId) => {
    if (notifId.startsWith('dvi-done-')) {
      const filePath = notificationPaths.get(notifId);
      openFolderInExplorer(filePath);
    }
  });
}
