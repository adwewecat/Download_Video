/**
 * Unit test cho extension/hls-utils.js (phân tích playlist HLS .m3u8/.vl).
 * Chạy: node --test "tests/hls-utils.test.js"
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'extension', 'hls-utils.js'),
  'utf8'
);
const sandbox = { URL };
vm.createContext(sandbox);
vm.runInContext(source, sandbox);
const H = sandbox.DVIHlsUtils;

test('parseM3u8: phân tích Master Playlist và sắp xếp bandwidth giảm dần', () => {
  const m3u8 = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360',
    '360p/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080',
    '1080p/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=9000000,RESOLUTION=3840x2160',
    'https://cdn.example.com/4k/index.m3u8'
  ].join('\n');

  const parsed = H.parseM3u8(m3u8, 'https://stream.example.com/vod/master.m3u8');
  assert.equal(parsed.type, 'master');
  assert.equal(parsed.variants.length, 3);
  assert.equal(parsed.variants[0].url, 'https://cdn.example.com/4k/index.m3u8');
  assert.equal(parsed.variants[1].url, 'https://stream.example.com/vod/1080p/index.m3u8');

  assert.equal(H.pickVariant(parsed.variants, 'max').height, 2160);
  assert.equal(H.pickVariant(parsed.variants, 'compatible').height, 1080);
});

test('parseM3u8: phân tích Media Playlist TS có khóa AES-128', () => {
  const m3u8 = [
    '#EXTM3U',
    '#EXT-X-TARGETDURATION:6',
    '#EXT-X-KEY:METHOD=AES-128,URI="key.bin",IV=0x00000000000000000000000000000001',
    '#EXTINF:5.0,',
    'seg0.ts',
    '#EXTINF:5.0,',
    'seg1.ts',
    '#EXT-X-ENDLIST'
  ].join('\n');

  const parsed = H.parseM3u8(m3u8, 'https://stream.example.com/vod/1080p/index.m3u8');
  assert.equal(parsed.type, 'media');
  assert.equal(parsed.isFmp4, false);
  assert.equal(parsed.segments.length, 2);
  assert.equal(parsed.segments[0].url, 'https://stream.example.com/vod/1080p/seg0.ts');
  assert.equal(parsed.segments[0].key.method, 'AES-128');
  assert.equal(parsed.segments[0].key.uri, 'https://stream.example.com/vod/1080p/key.bin');
});

test('parseM3u8: nhận diện fMP4 khi có EXT-X-MAP', () => {
  const m3u8 = [
    '#EXTM3U',
    '#EXT-X-MAP:URI="init.mp4"',
    '#EXTINF:4.0,',
    'chunk1.m4s',
    '#EXT-X-ENDLIST'
  ].join('\n');

  const parsed = H.parseM3u8(m3u8, 'https://stream.example.com/fmp4/list.m3u8');
  assert.equal(parsed.type, 'media');
  assert.equal(parsed.isFmp4, true);
  assert.equal(parsed.mapUrl, 'https://stream.example.com/fmp4/init.mp4');
  assert.equal(parsed.segments[0].url, 'https://stream.example.com/fmp4/chunk1.m4s');
});
