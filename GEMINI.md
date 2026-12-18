# GEMINI.md — Download_Video_Image

> Strictly under 300 lines. On session start, read **ONLY `GEMINI.md` and `PROGRESS.md`**.

## 1. Project Overview

- **Name:** Download_Video_Image (`v2.2.0`)
- **Goal:** Multi-platform media downloader: Chrome Extension (`extension/`) + Windows Native Messaging Host (`native-host/`) + Standalone Chrome-style Android Browser App (`android-app/`).
- **Repository:** `https://github.com/adwewecat/Download_Video.git` (branch `main`)

## 2. Core Architecture & Key Paths

- **`extension/` (Chrome Extension Manifest V3):**
  - `manifest.json` — MV3 config (`downloads`, `nativeMessaging`, `cookies`, `notifications`, `<all_urls>`), `page-probe.js` in `MAIN` world + `media-utils.js` & `content.js` in isolated world.
  - `content/content.js`, `content/media-utils.js`, `content/page-probe.js` — Shadow DOM floating toolbar (`⬇`, `MAX`, `MP3`), multi-layer hit-test, platform/permalink detection (YouTube, Facebook, TikTok, Instagram, X, Threads, HLS/DASH streams).
  - `background.js` — Service worker handling `DVI_DIRECT` (`chrome.downloads`) and `DVI_YTDLP` (Native Messaging + cookie collection + progress badge + notifications).
- **`native-host/` (Windows PowerShell Native Messaging Host):**
  - `host.bat`, `host.ps1`, `HostUtils.psm1` — Binary stdin/stdout messaging, Save As dialog, `yt-dlp` + `ffmpeg` + Deno execution, Netscape cookie conversion, MP3 extraction.
  - `setup.bat`, `setup.ps1` — One-click installer downloading `yt-dlp`, `ffmpeg`, Deno into `native-host/bin/` and registering `HKCU` NativeMessagingHosts manifest.
- **`android-app/` (Standalone Android Native App — Chrome-style Browser):**
  - `app/build.gradle.kts` — `com.adwewecat.downloadvideo`, `minSdk = 26`, `targetSdk = 34`, `compileSdk = 34`, Java/Kotlin 17, ViewBinding, Chaquopy Python `3.10` (`pip install yt-dlp`), OkHttp `4.12.0`, AndroidX WebKit `1.10.0`, Material `1.11.0`.
  - `app/src/main/java/com/adwewecat/downloadvideo/` — Multi-tab browser (`TabManager.kt`, `WebTab.kt`, `ChromeToolbar.kt`, `NewTabView.kt`, `TabSwitcherView.kt`), JS bridge (`DVIBridge.kt` + `assets/dvi_mobile_content.js`), background downloader (`DownloadService.kt`, `YtDlpDownloader.kt`), UI & storage helpers.
  - `build-apk.ps1`, `build-apk.bat` (and root `build-apk.bat`) — Auto-detects JDK 17 / Android SDK / Gradle 8.2 and builds `app-debug.apk` -> `android-app/dist/DownloadVideoImage.apk`.
- **`tests/`:** Node.js unit & smoke tests (`extension-safety.test.js`, `host-utils.test.js`, `media-utils.test.js`, `mobile-bridge.test.js`, `native-host.smoke.test.js`) + `manual/test-page.html`.

## 3. Tech Stack & Verification Commands

- **Node.js Tests (Extension, Media Utils, Native Host):**
  ```powershell
  node --test "tests/*.test.js"
  ```
- **Android Build & Unit Tests:**
  ```powershell
  .\build-apk.bat
  # Or inside android-app/:
  .\gradlew.bat testDebugUnitTest assembleDebug
  ```
- **Native Host Setup (Windows):**
  ```powershell
  .\native-host\setup.bat
  ```

<!-- skill-workflow-ai:start -->
## Workflow & Memory Rules (Skill_Workflow_A.I)

### 1. Memory & Auto-Init (Context Budget Protection)
- **Layered Session Startup:** At the start of every session, read **ONLY `GEMINI.md` and `PROGRESS.md`**. Do NOT bulk-read `ARCHIVE.md` or other `.md` files unless a path is explicitly named in the current task or loaded as an active skill (`SKILL.md`).
- **Auto-Initialization:** Before writing or modifying code, verify all 4 root files exist: `.gitignore`, `README.md`, `GEMINI.md` (< 300 lines), `PROGRESS.md`. Create any missing file immediately; leave existing ones intact.
- **History Rotation (`PROGRESS.md`):** After each verified change or bugfix, prepend a brief entry at the top of `PROGRESS.md`. Keep **at most 10 recent entries**; move older entries (#11+) into `ARCHIVE.md`.
- **Cross-Project Memory (`private-journal` MCP):** Before debugging unfamiliar issues or making architectural decisions, query `private-journal` (`search_journal`) for reusable environment fixes and patterns from past projects. After solving non-obvious issues, save generalizable takeaways via `process_thoughts` (`technical_insights` / `world_knowledge`). Keep `.private-journal/` gitignored.

### 2. Execution Workflow & MCP Standards
- **Main Backbone (`obra/superpowers` — Auto-On):** Follow for every task: load `using-superpowers` -> `brainstorming` / `writing-plans` -> split work into independent tasks -> dispatch fresh-context subagents per task (`subagent-driven-development` / `dispatching-parallel-agents`) -> strict RED-GREEN-REFACTOR `test-driven-development` -> run `verification-before-completion` with real command output before claiming success.
- **Up-to-Date Library Docs (`context7` MCP):** *"Luôn gọi Context7 để tra cứu API trước khi viết code tích hợp thư viện ngoài"* — always call `context7` (`resolve-library-id` -> `query-docs`) for current API docs and examples before writing third-party library or SDK integration code.
- **Browser UI Verification (`playwright` MCP):** When changes touch web/frontend UI, include `playwright` MCP in `verification-before-completion`: open the localhost URL, inspect the Accessibility snapshot, test core interactions, and check browser console/runtime errors before `git commit`.
- **Manual / Milestone Tools (`mattpocock/skills` — Manual Only):** Never auto-trigger on routine tasks. Run ONLY when the user chats one of these exact trigger phrases (or invokes the matching slash command):
  - **`quy trinh moi`** *(skill `grill-with-docs` — use when initializing a project or adding a major feature)*: Act as a strict reviewer, ask one question at a time on business logic and input/output until zero ambiguity remains, then lock canonical terms in `GLOSSARY.md` and decisions in `docs/adr/`. Never auto-trigger on routine bugfixes.
  - **`nghi ngoi`** *(skill `handoff` — use at end of workday or when chat gets long)*: Summarize completed work at the top of `PROGRESS.md` (keep max 10 entries; move older entries #11+ to `ARCHIVE.md`) and write clear handoff instructions for the next session.
  - **`cau hinh`** *(skill `wizard` — use for off-code manual setup)*: Generate an interactive terminal bash script guiding the user step-by-step to configure `.env`, API keys, GitHub Secrets, or environment setup.

### 3. Clean Code & Git / GitHub Standards
- **Clean Code:** Immediately delete unused variables, functions, imports, and dead files. Comment only **WHY** (non-obvious invariants, edge cases, special error handling); never comment obvious code.
- **Git & GitHub:**
  - Never push failing, untested, or unverified code.
  - `git commit` locally only after finishing and verifying each task.
  - `git push` to GitHub right after completing a full feature, a complete bugfix, or before ending a session — always inspect `git status` and staged diff first to ensure no `.env`, secrets, keys, or credentials are included.
<!-- skill-workflow-ai:end -->
