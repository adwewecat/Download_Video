# Project Progress

> **Rotation Rule:** Prepend new entries to the top of **Recent Milestones**. Keep at most **10 entries** here; move older entries (#11+) to `ARCHIVE.md`.

## Recent Milestones

- **[2026-12-24] Prefer social permalink over fbcdn.net & exclude .srt/.vtt subtitles**
  - **Done:** Updated `extension/content/content.js` so `ytdlp` route always resolves the social platform permalink first (before falling back to `fbcdn.net` direct URLs) and excluded `.srt`/`.vtt`/`.ass`/`.xml`/`.json` from `findDirectStreamFromPerformance`.
  - **Issues Fixed:** Prevented Facebook Reel/video downloads from picking up `.srt` subtitle files (`Facebook_*.srt`) instead of extracting the 1080x1920 MP4 video via `yt-dlp`.
  - **Next:** Verify in Chrome and confirm a real `.mp4` video is downloaded.

- **[2026-12-24] Block .avif & image/* from Facebook video stream detection**
  - **Done:** Excluded `.avif`/`.svg`/`.ico`/`.heic` and removed overly broad `/\/v\//i` match on `fbcdn.net` in `extension/content/content.js` (`findDirectStreamFromPerformance`), and rejected `image/*` `Content-Type` in `verifyDirectMediaUrl` (`extension/background.js`).
  - **Issues Fixed:** Prevented 40x40 Facebook `.avif` avatar thumbnails from being misidentified as video streams and downloaded as `Facebook_*.avif`.
  - **Next:** Reload the unpacked extension in `chrome://extensions` and verify on Facebook video URL.

- **[2026-12-24] Support Facebook pcb video permalinks & direct download notifications**
  - **Done:** Updated `normalizePermalink` for `facebook` in `extension/content/media-utils.js` to handle `/<user>/videos/pcb.<album>/<id>`, added `notifyDone` for completed `DVI_DIRECT` video/savedDirectly downloads in `extension/background.js`, and added a unit test in `tests/media-utils.test.js`.
  - **Issues Fixed:** Fixed Facebook `videos/pcb.*` URLs failing permalink validation and ensured completed direct video downloads show the notification with the "Mở thư mục" button.
  - **Next:** Reload the unpacked extension in `chrome://extensions` and test the Facebook video URL.

- **[2026-12-24] Remove MAX button (always highest quality) & tighten Instagram permalink**
  - **Done:** Removed `btnMax` from `extension/content/content.js` and updated primary `btnDownload` to always request `'best'` quality; tightened Instagram permalink matching in `extension/content/media-utils.js` (support `/<user>/p|reel/<id>/` and require numeric ID on `/stories/`). Updated `tests/extension-safety.test.js`.
  - **Issues Fixed:** Simplified toolbar to Download (`⬇`, always highest quality) + `MP3`, and prevented `/stories/<user>/` without ID from triggering `[instagram:user]` extraction errors.
  - **Next:** Reload the unpacked extension in `chrome://extensions` and test on Instagram.

- **[2026-12-24] Fix missing Download button on Instagram feed images**
  - **Done:** Updated `findMediaAt` in `extension/content/content.js` with `rectContainsPoint(rect, x, y)` checks, `querySelectorAll('img')` fallback for sibling/parent overlay wrappers (up to 40 elements deep), and strict cursor-bounds validation on `querySelectorAll('video')`. Added regression test in `tests/extension-safety.test.js`.
  - **Issues Fixed:** Fixed images on Instagram feed not showing the Download button when covered by transparent overlay `<div>` elements or when an unrelated `<video>` existed elsewhere in a parent feed container.
  - **Next:** Reload the unpacked extension in `chrome://extensions` and test hovering images on Instagram feed.

- **[2026-12-24] Remember OS folder (File System Access + IndexedDB) & image subfolder routing (`v2.2.2`)**
  - **Done:** Added `extension/fs-store.js` (IndexedDB `FileSystemDirectoryHandle` persistence), `extension/picker.html` + `extension/picker.js` (dedicated tab so `showDirectoryPicker` does not close on OS dialog focus loss), updated `popup.html`/`popup.js`, added direct folder saving in `offscreen.js`, and added `chrome.downloads.onDeterminingFilename` in `background.js` so HTTP images and all extension downloads stay in the remembered folder without repeated prompts.
  - **Issues Fixed:** Eliminated repeated folder selection for both video and image downloads; users can pick any OS folder once (e.g., on `D:\` or `E:\`) or use the remembered `Downloads` subfolder.
  - **Next:** Reload the unpacked extension in `chrome://extensions` and test video + image downloads.

- **[2026-12-24] Fix disconnected port race & corrupt Instagram.mp4 (`v2.2.1`)**
  - **Done:** Moved `await getCookiesForPlatform(platform)` before `connectNative`, added `if (finished) return;` guard and `disconnected port` catch fallback in `extension/background.js`; added `isPartialRangeUrl` & `verifyDirectMediaUrl` (including `moof`/`styp`/`sidx` 12-byte header check) in `background.js`, filtered out `bytestart`/`byteend`/`range` DASH fragment URLs in `page-probe.js` & `content.js`, added Instagram `video_versions` extraction in `media-utils.js`, and added empty/HTML checks in `offscreen.js`. Added regression tests in `tests/extension-safety.test.js`.
  - **Issues Fixed:** Eliminated `"Attempting to use a disconnected port object"` error when Native Host is absent and prevented unplayable partial DASH/HTML files (such as `Instagram.mp4` `0xC00D36E5`) from being saved as `.mp4`.
  - **Next:** Reload the unpacked extension in `chrome://extensions` and verify on target sites.

- **[2026-12-18] Pure-extension standalone download & folder memory**
  - **Done:** Added in-extension HLS (`.m3u8`/`.vl`, including AES-128 & fMP4) downloader via MV3 Offscreen Document (`extension/hls-utils.js`, `extension/offscreen.html`, `extension/offscreen.js`), automatic fallback in `extension/background.js` when Native Host is not installed, `fetch`/`XHR`/`performance` stream capture in `extension/content/page-probe.js`, and remembered subfolder + `saveAs: false` default via `extension/popup.html` & `extension/popup.js` (`chrome.storage.local`). Added unit tests in `tests/hls-utils.test.js` and updated `tests/extension-safety.test.js`.
  - **Issues Fixed:** Eliminated `"Chưa cài trình hỗ trợ — chạy native-host\setup.bat"` blocker for HLS/direct streams so users only need to load the extension, and stopped repeated folder prompts by remembering `dvi_save_subfolder` (`Download_Video` default) with `dvi_ask_every_time: false`.
  - **Next:** Reload the unpacked extension in `chrome://extensions` and test downloading on the target video site (note: Node.js is not in `PATH` on this machine, so `node --test` could not be executed locally).

- **[2026-12-18] Skill_Workflow_A.I integrated into Download_Video**
  - **Done:** Cloned `Download_Video.git` (`v2.1.0`: Chrome Extension MV3 + PowerShell Native Host + Android Kotlin/Chaquopy app), installed all 42 skills into `.agents/skills/`, verified global MCP config (`playwright`, `private-journal`, `context7` in `~/.gemini/config/mcp_config.json`), added `.env` & `.private-journal/` to `.gitignore`, populated `GEMINI.md` (< 300 lines) with real architecture/manifests/commands, and initialized `PROGRESS.md`.
  - **Issues Fixed:** Trimmed legacy work-log bloat from `GEMINI.md` (475 lines -> ~76 lines) and added missing `.env`/`.private-journal/` ignores to `.gitignore`.
  - **Next:** Ready for feature or bugfix tasks following `GEMINI.md` + `PROGRESS.md` layered startup, Context7 lookup, TDD, subagent execution, and verification.
