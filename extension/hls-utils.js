/**
 * hls-utils.js
 * Bộ phân tích playlist HLS (.m3u8 / .vl) thuần JS để tải video trực tiếp trong Extension
 * mà không cần cài đặt Native Host / yt-dlp / ffmpeg.
 */
(function (root) {
  'use strict';

  /**
   * Giải quyết URL tương đối dựa trên baseUrl.
   */
  function resolveUrl(uri, baseUrl) {
    if (!uri || typeof uri !== 'string') return '';
    const trimmed = uri.trim();
    if (!trimmed) return '';
    try {
      return new URL(trimmed, baseUrl).href;
    } catch {
      return trimmed;
    }
  }

  /**
   * Trích xuất giá trị thuộc tính dạng KEY="VALUE" hoặc KEY=VALUE từ thẻ M3U8.
   */
  function parseAttributes(line) {
    const attrs = {};
    const regex = /([A-Z0-9-]+)=("([^"]*)"|([^,]*))/g;
    let match;
    while ((match = regex.exec(line)) !== null) {
      attrs[match[1]] = match[3] !== undefined ? match[3] : match[4];
    }
    return attrs;
  }

  /**
   * Phân tích nội dung file .m3u8 (Master Playlist hoặc Media Playlist).
   * @param {string} text
   * @param {string} baseUrl
   * @returns {{ type: 'master', variants: Array } | { type: 'media', segments: Array, mapUrl: string|null, isFmp4: boolean }}
   */
  function parseM3u8(text, baseUrl) {
    const lines = String(text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((l) => l.trim());

    const variants = [];
    const segments = [];
    let mapUrl = null;
    let currentKey = null;
    let pendingStreamInfo = null;
    let pendingDuration = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;

      if (line.startsWith('#EXT-X-STREAM-INF:')) {
        const attrs = parseAttributes(line.slice('#EXT-X-STREAM-INF:'.length));
        const bandwidth = parseInt(attrs.BANDWIDTH || '0', 10) || 0;
        let width = 0;
        let height = 0;
        if (attrs.RESOLUTION) {
          const parts = attrs.RESOLUTION.split('x');
          if (parts.length === 2) {
            width = parseInt(parts[0], 10) || 0;
            height = parseInt(parts[1], 10) || 0;
          }
        }
        pendingStreamInfo = {
          bandwidth,
          width,
          height,
          codecs: attrs.CODECS || ''
        };
        continue;
      }

      if (line.startsWith('#EXT-X-MAP:')) {
        const attrs = parseAttributes(line.slice('#EXT-X-MAP:'.length));
        if (attrs.URI) {
          mapUrl = resolveUrl(attrs.URI, baseUrl);
        }
        continue;
      }

      if (line.startsWith('#EXT-X-KEY:')) {
        const attrs = parseAttributes(line.slice('#EXT-X-KEY:'.length));
        const method = (attrs.METHOD || 'NONE').toUpperCase();
        if (method === 'NONE') {
          currentKey = null;
        } else {
          currentKey = {
            method,
            uri: attrs.URI ? resolveUrl(attrs.URI, baseUrl) : null,
            iv: attrs.IV || null
          };
        }
        continue;
      }

      if (line.startsWith('#EXTINF:')) {
        const durStr = line.slice('#EXTINF:'.length).split(',')[0];
        pendingDuration = parseFloat(durStr) || 0;
        continue;
      }

      if (line.startsWith('#')) {
        continue;
      }

      const resolved = resolveUrl(line, baseUrl);
      if (!resolved) continue;

      if (pendingStreamInfo) {
        variants.push({
          url: resolved,
          bandwidth: pendingStreamInfo.bandwidth,
          width: pendingStreamInfo.width,
          height: pendingStreamInfo.height,
          codecs: pendingStreamInfo.codecs
        });
        pendingStreamInfo = null;
      } else {
        segments.push({
          url: resolved,
          duration: pendingDuration,
          key: currentKey ? { ...currentKey } : null,
          seq: segments.length
        });
        pendingDuration = 0;
      }
    }

    if (variants.length > 0) {
      variants.sort((a, b) => b.bandwidth - a.bandwidth);
      return { type: 'master', variants };
    }

    const isFmp4 = Boolean(mapUrl) || segments.some((s) => /\.(m4s|mp4)(\?|$)/i.test(s.url));
    return { type: 'media', segments, mapUrl, isFmp4 };
  }

  /**
   * Chọn luồng chất lượng phù hợp từ Master Playlist.
   */
  function pickVariant(variants, quality = 'compatible') {
    if (!Array.isArray(variants) || variants.length === 0) return null;
    const sorted = [...variants].sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0));
    if (quality === 'max') {
      return sorted[0];
    }
    const compatible = sorted.find((v) => !v.height || v.height <= 1080);
    return compatible || sorted[0];
  }

  /**
   * Chuyển chuỗi hex IV (0x...) thành Uint8Array 16 byte cho AES-128-CBC.
   * Nếu không có IV tường minh, dùng sequence number theo chuẩn HLS RFC 8216.
   */
  function buildHlsIv(ivHex, seq) {
    const iv = new Uint8Array(16);
    if (ivHex && typeof ivHex === 'string') {
      const clean = ivHex.replace(/^0x/i, '').padStart(32, '0').slice(-32);
      for (let i = 0; i < 16; i++) {
        iv[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
      }
      return iv;
    }
    let n = seq >>> 0;
    for (let i = 15; i >= 12; i--) {
      iv[i] = n & 0xff;
      n = n >>> 8;
    }
    return iv;
  }

  const api = {
    resolveUrl,
    parseM3u8,
    pickVariant,
    buildHlsIv
  };

  root.DVIHlsUtils = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
