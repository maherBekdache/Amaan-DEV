# Amaan (أمان)

Check if a message, link or QR code is a scam, in Arabic, Arabizi or English.
Paste it, drop it, upload a screenshot, or show a QR to your webcam. Amaan
answers **Dangerous / Be careful / No warning signs** and explains **why**.

- Links are never opened on your computer: they are checked inside isolated Docker sandboxes
  (a redirect follower, a disposable Chromium browser and [URL.vet](https://github.com/urlvet/urlvet)),
  which can reach the internet only through a restricted proxy.
- Messages, images and history stay on your computer.

AUB final-year project prototype.

## Run it (Windows)

**Install once:** [Git](https://git-scm.com/download/win) and
[Docker Desktop](https://www.docker.com/products/docker-desktop/) (it sets up WSL2 for you; reboot when asked).

```powershell
git clone https://github.com/maherBekdache/Amaan-DEV.git
```

**Start:** open Docker Desktop and wait for *Engine running*, then double-click
**`start.bat`** in the `Amaan-DEV` folder. The first start takes 5-15 minutes,
later ones about 30 seconds. Then open **http://localhost:8000**.

**Stop:** double-click **`stop.bat`**.

macOS / Linux / WSL: `./scripts/amaan.sh up` and `./scripts/amaan.sh down`.

## What you need installed

| Tool | For | Where |
|---|---|---|
| Git | cloning and pushing | https://git-scm.com/download/win |
| Docker Desktop (WSL2) | the whole backend and all sandboxes | https://www.docker.com/products/docker-desktop/ |
| Node.js 22 LTS | the phone app, web app build, shared rules | https://nodejs.org/ |
| Expo Go (phone) | running the phone app | App Store / Play Store |
| Ollama | the AI summary (optional) | https://ollama.com/download, then `ollama pull qwen2.5:3b` |
| Python 3.11+ | only to run backend or sandbox tests outside Docker | https://www.python.org/ |

## Layers and containers
A link goes through 8 layers (diagram and details: [docs/LINK_SECURITY.md](docs/LINK_SECURITY.md)).
`docker compose ps` should list these services:

| Service | Layer | What it does |
|---|---|---|
| `amaan` | L1 to L4, L7, L8 | API, web app, static rules, reputation sources, verdict, AI summary |
| `expander` | L5 | follows redirects without running scripts |
| `browser` | L6 | disposable Chromium, one link per container, then replaced automatically |
| `egress` | proxy | the only way out of the sandbox networks (public addresses, ports 80/443) |
| URL.vet (`docker compose -p urlvet ps`) | extra checker | score and reasons for the link |

Useful commands (PowerShell):
```powershell
docker compose ps                                    # what is running
docker compose logs -f browser                       # follow one service
docker compose up -d --build                         # rebuild after code changes
docker inspect -f "{{.RestartCount}}" amaan-browser-1   # 1 or more: a clean browser replaced the used one
.\scripts\amaan.ps1 down                             # stop everything
```
Optional stronger isolation (Linux or WSL2 with Docker Engine): gVisor, see LINK_SECURITY.md section 6.
Docker Desktop on Windows uses the normal runtime (`runc`), which is fine for development.

## Models and what is not in git
- **AI summary:** Ollama on the host, model `qwen2.5:3b` (set in `.env.example`). Model files live in Ollama, never in git.
- **Speech-to-text (Taha) and deepfake audio detection (Ali):** not in this repo yet. Amaan already has a hook for a
  speech-to-text server: set `AMAAN_STT_URL` in `.env` to a server that offers `POST /v1/audio/transcriptions`.
  Put code in its own folder (for example `models/stt/`, `models/deepfake/`) with a README that says how to run it.
  Do **not** commit large weights (over 50 MB): share them by Drive link or use Git LFS, and document the download step.
- **Secrets:** `.env` and `wa-session/` are ignored by git. Copy `.env.example` to `.env` and fill in your own keys.

## Testing
Everything in one command (about 1 minute):
```powershell
.\scripts\amaan.ps1 test
```
Individual suites:
```powershell
cd backend;  python -m venv .venv; .venv\Scripts\pip install -e ".[dev]"; .venv\Scripts\python -m pytest
cd sandbox;  ..\backend\.venv\Scripts\pip install -r browser\requirements.txt; ..\backend\.venv\Scripts\python -m playwright install chromium; ..\backend\.venv\Scripts\python -m pytest
cd packages\core; npm ci; npm test            # on-device rules, parity with the backend
cd frontend;  npm ci; npm run typecheck        # web app
cd app;       npm ci; npx tsc --noEmit         # phone app
```
Manual, step by step (web app, sandbox, WhatsApp, phone): [docs/TESTING.md](docs/TESTING.md).
GitHub Actions runs the tests and a live check of the real containers (including gVisor) on every push.

## Running the phone app (Expo)
See the next section. Quick version: `start-everything.bat`, then `cd app; npm ci; npx expo start`, scan the QR with Expo Go.
If Expo says "package.json path does not exist", you are in the wrong folder: run it inside `app\`.

## Try it
Click any **Try an example** button on the page: scam messages, a fake and a
real OMT QR code, a free Wi-Fi QR, several QR codes in one image. Or paste
your own text, drop a screenshot, or click **Scan a QR with the camera**.

**WhatsApp tab:**
- **Check a whole chat:** export it from WhatsApp (chat → ⋮ → More → Export chat) and upload the file. No login needed.
- **Watch chats live** (optional, test number only): start with **`start-whatsapp.bat`**, click *Link WhatsApp*,
  scan the QR with the phone (Linked devices). By default Amaan watches **numbers that aren't in your contacts** and
  unknown callers; family and friends stay private unless you tick them. Suspicious messages, voice notes and calls
  appear automatically, including a warning for "one ring and hang up" calls from foreign numbers.
  Details and risks: [docs/FEASIBILITY.md](docs/FEASIBILITY.md).

**Extra checks (optional):**
- **Security sources** (Google Safe Browsing, VirusTotal, urlscan.io, URLhaus): copy
  `.env.example` to `.env` and paste your free keys, then restart. Without keys those rows show "Not set up".
- **AI summary** (explains the result in plain words; runs on your computer): install
  [Ollama](https://ollama.com/download), then in PowerShell run `ollama pull qwen2.5:3b` once.
  Amaan finds it automatically. A stronger model on another server: see `.env.example`.
- **Link sandbox** (L5 redirect follower and L6 disposable browser, with no access to your home network):
  starts with Amaan, nothing to install; the first build downloads Chromium and takes longer.
  Details: `docs/LINK_SECURITY.md`.

## Phone app (iOS, Android, web, desktop)
One app in `app/` (React Native + Expo). It checks messages and QR codes **on the phone**;
only links are sent to your computer's sandbox and security sources.

**Install once:** [Node.js 22 LTS](https://nodejs.org/) on the computer, **Expo Go** on the phone (App Store / Play Store).

1. Double-click **`start-everything.bat`** (allow it through the Windows firewall if asked).
2. In PowerShell:
   ```powershell
   cd Amaan-DEV\app
   npm ci
   npx expo start
   ```
3. Scan the QR code in the terminal: Android with **Expo Go**, iPhone with the **Camera** app.
   Phone and computer must be on the **same Wi-Fi** (on AUB Wi-Fi, use your phone's hotspot instead).
4. In the app tap **Connect to computer**, then scan the code in **http://localhost:8000 → 📱 Phone app**.

**WhatsApp tab in the app:** check an exported chat on the phone, and see the live alerts of
the computer's WhatsApp watcher. Test files: [samples/](samples/).

**Web / desktop:** press `w` in the same terminal (opens the app in the browser; Chrome/Edge can
*Install* it as a desktop app). Pair it with **Copy pairing link** on the 📱 Phone app tab.
Without pairing, the app still works, but links are marked *not checked online*.

**Testing everything step by step:** [docs/TESTING.md](docs/TESTING.md).

Demo video plan: [docs/DEMO.md](docs/DEMO.md) · Future directions: [docs/FUTURE.md](docs/FUTURE.md).

## Work on it
- How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md)
- Developer guide (tests, dev mode, API, project layout): [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- Design and privacy decisions: [docs/DECISIONS.md](docs/DECISIONS.md)
- What a phone app may access on Android and iOS: [docs/MOBILE_PERMISSIONS.md](docs/MOBILE_PERMISSIONS.md)

| Milestone | | |
|---|---|---|
| 1 | Links + QR codes (text, drop, upload, webcam) | ✅ |
| 2 | Lebanese voice-note transcription | next |
| 3 | WhatsApp: chat-export import + live watching of selected chats | ✅ |
| + | Phone app (iOS / Android / web / desktop), multi-source link check, AI summary | ✅ |
| + | WhatsApp calls (unknown callers, one-ring warning) and voice notes (with a local speech-to-text server) | ✅ |
| + | Link security: 8 layers, redirect follower (L5), disposable browser sandbox (L6), egress proxy | ✅ |
| next | Combine link checking, deepfake audio detection and Lebanese speech-to-text in one app | in progress |
