/**
 * offscreen.js
 * Chạy trong Offscreen Document của MV3 để tải các phân đoạn HLS (.m3u8/.vl),
 * ghép thành Blob video hoàn chỉnh và tạo Object URL (hỗ trợ tệp lớn không giới hạn IPC).
 */
'use strict';

const activeBlobUrls = new Set();

/**
 * Tải văn bản từ URL (tự động kèm cookie trình duyệt).
 */
async function fetchText(url) {
  const resp = await fetch(url, { credentials: 'include' });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} khi tải playlist`);
  }
  return resp.text();
}

/**
 * Tải dữ liệu nhị phân dạng ArrayBuffer từ URL.
 */
async function fetchBuffer(url) {
  const resp = await fetch(url, { credentials: 'include' });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} khi tải phân đoạn`);
  }
  return resp.arrayBuffer();
}

/**
 * Giải mã AES-128-CBC bằng WebCrypto nếu luồng HLS có #EXT-X-KEY.
 */
async function decryptSegment(buffer, keyInfo, seq, keyCache) {
  if (!keyInfo || keyInfo.method === 'NONE') {
    return new Uint8Array(buffer);
  }
  if (keyInfo.method !== 'AES-128' || !keyInfo.uri) {
    throw new Error(`Không hỗ trợ mã hóa HLS: ${keyInfo.method}`);
  }

  let cryptoKey = keyCache.get(keyInfo.uri);
  if (!cryptoKey) {
    const rawKey = await fetchBuffer(keyInfo.uri);
    cryptoKey = await crypto.subtle.importKey(
      'raw',
      rawKey,
      { name: 'AES-CBC' },
      false,
      ['decrypt']
    );
    keyCache.set(keyInfo.uri, cryptoKey);
  }

  const iv = globalThis.DVIHlsUtils.buildHlsIv(keyInfo.iv, seq);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-CBC', iv },
    cryptoKey,
    buffer
  );
  return new Uint8Array(decrypted);
}

/**
 * Tải toàn bộ playlist HLS và trả về blobUrl sẵn sàng cho chrome.downloads.download.
 */
async function downloadHlsToBlobUrl({ jobId, url, quality, filename }) {
  const H = globalThis.DVIHlsUtils;
  let playlistUrl = url;
  let text = await fetchText(playlistUrl);
  let parsed = H.parseM3u8(text, playlistUrl);

  // Nếu là Master Playlist, chọn biến thể phù hợp rồi tải Media Playlist
  if (parsed.type === 'master') {
    const chosen = H.pickVariant(parsed.variants, quality);
    if (!chosen || !chosen.url) {
      throw new Error('Không tìm thấy luồng video trong playlist');
    }
    playlistUrl = chosen.url;
    text = await fetchText(playlistUrl);
    parsed = H.parseM3u8(text, playlistUrl);
  }

  if (parsed.type !== 'media' || parsed.segments.length === 0) {
    throw new Error('Playlist không chứa phân đoạn video nào');
  }

  const totalSegments = parsed.segments.length;
  const chunks = new Array(totalSegments);
  const keyCache = new Map();
  let initChunk = null;

  if (parsed.mapUrl) {
    initChunk = new Uint8Array(await fetchBuffer(parsed.mapUrl));
  }

  let completed = 0;
  let lastReportedPercent = -1;
  const CONCURRENCY = 6;
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < totalSegments) {
      const idx = nextIndex++;
      const seg = parsed.segments[idx];
      const buf = await fetchBuffer(seg.url);
      chunks[idx] = await decryptSegment(buf, seg.key, seg.seq, keyCache);
      completed++;
      const percent = Math.min(99, Math.round((completed / totalSegments) * 100));
      if (percent !== lastReportedPercent) {
        lastReportedPercent = percent;
        chrome.runtime.sendMessage({
          type: 'DVI_HLS_PROGRESS',
          jobId,
          percent
        }).catch(() => {});
      }
    }
  }

  const workers = [];
  for (let i = 0; i < Math.min(CONCURRENCY, totalSegments); i++) {
    workers.push(worker());
  }
  await Promise.all(workers);

  const blobParts = initChunk ? [initChunk, ...chunks] : chunks;
  const totalBytes = blobParts.reduce((sum, part) => sum + (part ? part.byteLength : 0), 0);
  if (totalBytes === 0) {
    throw new Error('Dữ liệu video tải về rỗng (0 byte)');
  }
  const firstChunk = blobParts[0];
  if (firstChunk && firstChunk.byteLength >= 15) {
    const head = String.fromCharCode(...firstChunk.slice(0, 15)).trim().toLowerCase();
    if (head.startsWith('<!doctype') || head.startsWith('<html')) {
      throw new Error('Máy chủ trả về trang HTML thay vì dữ liệu video');
    }
  }
  const mimeType = parsed.isFmp4 ? 'video/mp4' : 'video/mp2t';
  const ext = parsed.isFmp4 ? 'mp4' : 'ts';
  const finalName = filename
    ? filename.replace(/\.(mp4|ts)$/i, `.${ext}`)
    : `video-${Date.now()}.${ext}`;

  const blob = new Blob(blobParts, { type: mimeType });
  const blobUrl = URL.createObjectURL(blob);
  activeBlobUrls.add(blobUrl);

  return { ok: true, blobUrl, filename: finalName };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.type === 'DVI_OFFSCREEN_HLS') {
    downloadHlsToBlobUrl(message)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true;
  }

  if (message.type === 'DVI_REVOKE_BLOB_URL' && message.blobUrl) {
    if (activeBlobUrls.has(message.blobUrl)) {
      URL.revokeObjectURL(message.blobUrl);
      activeBlobUrls.delete(message.blobUrl);
    }
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
