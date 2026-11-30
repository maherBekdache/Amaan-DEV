# Architecture & privacy decisions

Short log of choices that are hard to undo, with who approved them.

## D1. URL.vet runs as a separate, unmodified service
*Approved by the team, Oct 2026 ("do what is more feasible").*

- `scripts/amaan.ps1` / `amaan.sh` clones URL.vet at a **pinned commit** into
  `third_party/urlvet/`, which is git-ignored, so its AGPL-3.0 code never
  enters our repository.
- We do not edit its code. We only add configuration:
  - `server/.env` and `docker/prod/.env`, generated from
    `infra/urlvet/server.env.template` with fresh random secrets;
  - a Compose overlay (`infra/urlvet/docker-compose.amaan.yml`) that binds
    its ports to `127.0.0.1` and joins its backend to the `amaan-urlvet`
    Docker network.
- Amaan talks to it over HTTP only (`GET /api/v1/analyze?url=`).
- We run URL.vet as its own Compose project (`-p urlvet`) rather than with
  Compose `include:`, so our compose file does not depend on its internal
  file layout. `docker compose up` on our side works without it (local rules
  only, clearly marked "incomplete").
- URL.vet allows 20 requests/minute per client and this is hard-coded. We cap
  links per request at 10 and show "rate limited" instead of a verdict.

## D2. Links leave the machine through URL.vet (exception to hard rule 2)
*Approved by the team, Oct 2026.*

Checking a link means something must contact it. URL.vet's container:
- fetches the destination page (HTTP/TLS/DNS) and follows redirects;
- looks up domain registration data (RDAP/WHOIS);
- asks the PhishTank API about the link **only until** PhishTank's
  downloadable list has loaded (normally a few seconds after start), then
  checks it locally.

What never leaves the machine: message text, images, QR images, audio,
history. Only the **link itself** goes to those services, and only after the
user asks for it to be checked.

Kept **off inside URL.vet**: its opt-in Google Safe Browsing / Web Risk, URLhaus
and OpenPhish feeds. Amaan checks those sources itself instead (D11). URL.vet
log files are disabled (`LOG_DIR` empty).

## D3. Short links are never expanded by our backend
*Approved by the team, Oct 2026 ("most secure and practical"). Updated 8 Nov 2026 (D19).*

Expanding a short link means requesting it, which is exactly the
"open untrusted URL" that hard rule 1 forbids. Our backend only recognizes
known shorteners (a local list) and flags them. The chain is followed only inside
a sandbox: URL.vet's container and, since D19, Amaan's expansion worker. We show
the chain ("Where it really goes") from their reports. Our backend HTTP clients
have `follow_redirects=False` and ignore system proxy settings.

## D4. One process serves API + UI; camera works on localhost
- The backend serves the built frontend at `http://localhost:8000`, so the
  browser talks to a single origin: no CORS, a strict Content-Security-Policy
  (`connect-src 'self'`, no external images, scripts or frames), and camera
  access works because `localhost` counts as a secure context.
- The Vite dev server (`:5173`) proxies to the backend and is the only extra
  CORS origin.

## D5. History is stored only in the browser, without content
*Approved by the team, Oct 2026.*

`localStorage` holds: time, input type, verdict, item count and up to 5
**defanged host names**. No message text, full URLs, images or QR payloads.
"Clear history" wipes it.

## D6. Uploads never touch disk (or are deleted right away)
- Images are decoded from memory (Pillow -> numpy -> OpenCV/zbar).
- If the multipart parser spools a large upload to a temp file, the endpoint
  closes it in a `finally:` block, which deletes it. In Docker that temp space
  is a `tmpfs` (RAM) and the container filesystem is read-only.
- Bodies larger than the limit are rejected from the `Content-Length` header
  before being read.

## D7. Logging
We log events and counts only. `httpx` request logging is silenced because it
would print the `?url=` being checked. A test asserts that links and message
text never appear in logs.

## D8. Evidence labels
- `automated_indicator`: an algorithm decided (URL.vet checks, Amaan rules,
  keyword cues).
- `community_report`: people reported it (threat lists such as PhishTank,
  via URL.vet).
- `verified`: matched a curated, trusted source. Today that is only
  `backend/amaan/data/brands.json` (official domains). **Each entry must be
  checked by a team member**: a wrong entry would mark a fake site as
  verified.

## D9. Local API hardening
- Ports bound to `127.0.0.1` only (Amaan and URL.vet).
- Host-header allowlist blocks DNS-rebinding attacks from websites in the
  user's browser.
- Container: non-root user, read-only root filesystem, all capabilities
  dropped, `no-new-privileges`.

## D10. WhatsApp: export import by default, Baileys live mode opt-in
*Requested by the team, Oct 2026. Comparison: `FEASIBILITY.md`.*

- Chat-export import (`/import/chat`): processed in memory, nothing kept.
- Live mode: separate `whatsapp-bridge` service (Baileys), started only with
  `start-whatsapp.bat` / the `whatsapp` Compose profile, not published on any host port.
- Default watch mode "unknown numbers": 1:1 chats with numbers not saved in the
  phone's contacts (and unknown callers) are watched automatically; saved
  contacts and groups are not, unless the user ticks them. Mode "only chats I
  pick" is available. Only watched chats are read; only new incoming messages
  and incoming-call notices; never sends, never answers or rejects calls, never
  marks as read, never appears online.
- On disk: the WhatsApp login session, the selected chat ids and the chat list
  (ids + names only, so the picker survives restarts) in the Docker volume
  `wa_session`. "Unlink WhatsApp" deletes all of it and removes the linked device.
- Flagged messages are kept in RAM only (last 50, snippet ≤ 400 characters).
- The bridge must present a random shared secret (`AMAAN_BRIDGE_TOKEN`, generated
  into the git-ignored `.env` by the scripts) to submit messages.
- Unofficial client: **test numbers only** (ban risk), shown in the UI.

## D11. Multi-source link reputation
*Approved by the team, Oct 2026 (all four source types).*

Like VirusTotal/URLVoid: every link goes to several independent sources in
parallel and each answer is shown ("Flagged / Nothing found / No data / Not
set up"). Each source sees **only the link**, never the message or image.

| Source | What leaves the machine | Notes |
|---|---|---|
| OpenPhish list | nothing (list downloaded every 6 h) | research use |
| URLhaus list | nothing (list downloaded) | free abuse.ch Auth-Key |
| Google Safe Browsing v5 | 4-byte hash prefixes only | free key, non-commercial |
| VirusTotal | the link (lookup of existing reports only, never submitted) | 4/min free |
| urlscan.io | the link, scanned remotely as **private** | small free quota |
| URL.vet | the link (our own container) | existing |

Keys live in the git-ignored `.env`. Missing keys simply skip that source.
Reported-by-people lists are labelled *Reported by others*; engine verdicts
*Automated check*. Hosts where anyone can publish (Google Sites, GitHub
Pages, …) are never flagged as a whole because of one listed page.

## D12. AI second opinion (now "AI summary", D17): local model now, cloud later
*Approved by the team, Oct 2026.*

- Local LLM via Ollama (default `qwen2.5:3b`); nothing leaves the computer.
- Shown as an advisory "AI second opinion" next to the evidence-based verdict, never
  replacing it. Scam text/pages are fenced as untrusted data; output is a fixed JSON
  schema, validated and clipped.
- The expansion worker (D19) gives the AI the redirect chain and page text of the link.
  This replaced Lookyloo, which was removed on 8 Nov 2026.
- A cloud model may replace Ollama later through `ai/provider.py`; that needs a new
  decision because content would leave the machine (see FUTURE.md §1).

## D13. One cross-platform app: React Native + Expo, hybrid checking
*Approved by the team, Oct 2026.*

- **Framework:** React Native + Expo (`app/`): one TypeScript code base for iOS,
  Android and web; desktop = the web build installed from Chrome/Edge (an Electron
  or Tauri wrapper can be added later if a store app is needed). Chosen over Flutter
  because the team and the existing web UI are already React/TypeScript, and the
  analysis code can be shared.
- **Hybrid:** the phone runs the same rules as the server (`packages/core`, a
  TypeScript port of `backend/amaan` kept identical by parity tests: same examples,
  same `brands.json` / `cues.json`). Messages, QR contents and images never leave
  the phone. Only the links found are sent to the paired computer, which checks them
  in URL.vet and the reputation sources (D2, D11).
- **Pairing:** the computer exposes only `/gateway/health` and
  `/gateway/analyze/link` on the local network (port 8001, `start-everything.bat` /
  `-Phone`), each call needing a random 256-bit token. The token reaches the phone
  through a QR on the laptop screen (`amaan://pair?...`); the app asks before
  connecting and warns if the address is outside the local network.
- **Offline / unpaired:** the app still gives a verdict; links are marked
  *not checked online* and are never shown as safe.
- The app never opens a checked link: links are shown defanged and are not tappable.

## D14. WhatsApp on the phone app
*Oct 2026.*

- **Check an exported chat** works in the phone app (Expo Go, no extra install): the
  export is read and analyzed on the phone (`packages/core/src/chat.ts`, same parser
  and rules as the server), photos are scanned for QR codes on the phone, and only the
  links (at most 15, most suspicious first) go to the paired computer. The picked file
  and the temporary photo files are deleted right after.
- **Live watching stays on the computer** (whatsapp-bridge, D10). WhatsApp has no API
  that lets a phone app read other apps' messages, and running Baileys on the phone
  is not possible in Expo and would be a second linked device. The paired phone shows
  the computer's alerts through `GET /gateway/whatsapp` (pairing token required; the
  WhatsApp linking QR is never sent to the phone).
- Not done yet (need a development build instead of Expo Go, see FUTURE.md §6):
  "Share to Amaan" from WhatsApp, and Android notification reading.

## D15. "Check it yourself on other sites"
*Oct 2026.*

Under every link, Amaan lists other sites' rating pages (VirusTotal, Google Safe
Browsing, URLVoid, McAfee, Norton, Cisco Talos, Kaspersky, FortiGuard, Sucuri,
urlscan.io, URLhaus, ICANN lookup), like VirusTotal's own "other sources" links.
Amaan only builds the addresses (`data/lookups.json`, shared with the phone app);
nothing is sent until the user clicks one, which opens that site in their browser
and shares **the link only** with it (said on screen; no referrer). The suspicious
link itself is still never opened.

## D16. Third-party licences
- **URL.vet (AGPL-3.0):** never copied, linked or modified; cloned into the git-ignored
  `third_party/` and used over HTTP only. If we ever modify it and expose it over a
  network, those modifications must be published.
- **Lookyloo (BSD-3):** removed 8 Nov 2026 (D19); no longer used.
- **Baileys (MIT):** a normal npm dependency of `whatsapp-bridge/`.
- **PhishIntention (CC0 code, weights' licence unstated):** not used yet; see FUTURE.md §3.

## D17. AI summary: local by default, stronger model through one setting
*Requested by the team, Meeting 6 (20 Oct 2026).*

- The AI writes a plain-language summary: what the message, link, QR code or call is, what it
  asks the person to do, and what each security source found. It sits under the evidence-based
  verdict and never changes it.
- `AMAAN_AI_PROVIDER=ollama` (default, `qwen2.5:3b`) for the demo; `openai` for any
  OpenAI-compatible server (LM Studio, vLLM, llama.cpp on the lab GPU, or a cloud model).
- A model **not on this computer** only receives Amaan's findings (signals, source answers,
  defanged links), never the message, the page text or matched phrases. Letting it read messages
  needs `AMAAN_AI_REMOTE_MAY_READ_MESSAGES=1` and the owner's approval (hard rule 2).
- The phone asks for a summary through `/gateway/ai/explain` with findings only; the server
  ignores any text the phone might send.

## D18. WhatsApp calls and voice notes
*Oct 2026. Platform research: MOBILE_PERMISSIONS.md.*

- A linked device sees call **events** (ringing, answered, ended), never call audio. Amaan reports
  unknown callers when the call starts and, if it ends unanswered after a ring of 6 s or less, replaces
  that alert with a one-ring ("Wangiri") warning: High for foreign numbers, Medium otherwise.
- Voice notes from watched chats are sent (in memory) to the backend. If `AMAAN_STT_URL` points to a
  speech-to-text server **on this computer**, the transcript is checked like a message; any other address
  is refused. Without it, the alert says the voice note was not checked.

## D19. Link sandbox: expansion worker and egress proxy; Lookyloo removed
*Approved by the owner, 8 Nov 2026. Details: LINK_SECURITY.md.*

- **Hard rule 1 reworded:** only an approved, disposable, network-restricted sandbox (URL.vet or
  the expansion worker) opens untrusted links. The backend and the host still never do.
- **Expansion worker** (`sandbox/expander`, layer L5): follows a link hop by hop (HTTP redirects,
  meta refresh, script redirects that are read, never run), reads the last page's title, visible
  text and form fields, and hashes any download without keeping it. No browser, no disk, no logs
  of links. Limits: 10 hops, 5 s per hop, 20 s in total, 512 KB of HTML, 4,000 characters of text.
- **Egress proxy** (`sandbox/egress`): the only way out of the sandbox networks. Ports 80 and 443
  to public internet addresses only; it resolves names itself and connects to the checked address,
  so a page cannot reach the user's router, home network, cloud metadata or the Amaan server.
- **One-way channel:** the backend reaches the worker through a Unix socket in a shared volume;
  the worker has no network path to the backend.
- **URL.vet's Chrome** moved to its own internal network behind a second copy of the proxy
  (`infra/urlvet/docker-compose.amaan.yml`). Before this change it had open LAN and internet access.
  (9 Nov: URL.vet's analysis does not use this Chrome; only its screenshot endpoint and web page do.
  The analysis uses Go HTTP requests with URL.vet's own private-address guard. Private and local
  links are no longer sent to URL.vet, because its TLS check skips that guard.)
- **Container hardening:** read-only file system, all capabilities dropped, no-new-privileges,
  memory, CPU and process limits. gVisor is optional (`AMAAN_SANDBOX_RUNTIME=runsc`); Firecracker
  microVMs are planned for spring. MicroVMs cannot run inside a phone app (Android AVF is not
  available to third-party apps; Apple's Virtualization framework is macOS only), so the phone
  sends links to the server's sandbox.
- **Lookyloo removed:** it only covered the first link, took up to 60 s, its build was never
  verified, and its browser shared a Docker network with the Amaan backend.
- **Budget:** \$200 approved; everything here is self-hosted and costs nothing extra.

## D20. Browser sandbox (layer L6): one disposable Chromium per link
*14 Nov 2026. Covered by hard rule 1 as reworded in D19 (an approved, disposable, network-restricted
sandbox); details in LINK_SECURITY.md section 4b.*

- A real headless Chromium opens links that the script-free worker (L5) cannot see into, or that are
  already suspicious. It closes the main gap left by D19: scam pages shown only by JavaScript.
- One link per container: the worker exits after each page and Docker starts a clean one. This is the
  container version of the planned "one Firecracker microVM per link".
- Same network rule as L5: internal network, egress proxy only, Unix socket to the backend.
- Playwright (Apache-2.0) and Chromium (BSD) are installed in the image, unmodified.
- The verdict stays rule-based: browser findings are labelled *Automated check* like all others.

## D21. The AI can raise the verdict, never lower it (replaces "never changes it" in D12/D17)
*Decided 29 Nov 2026, after a voice note showed a warning in the AI text under a green verdict.*

- The rules decide first. The AI card, and for voice notes the cloned-voice check, can then only
  **raise** the level (Low → Be careful → Dangerous). Each raise is listed under *Why?* as its own
  reason, labelled *Automated check*, and the verdict says it was raised. The AI can never turn a
  rule warning green. Same code path on the server (`scoring/combine.py`, WhatsApp) and in the apps
  (`frontend/src/lib/combine.ts`, `app/src/ui.tsx`).
- The AI's label must agree with its words: its JSON answer writes the summary first and the label last,
  and a summary that warns the reader ("be careful", "could be a scam", Arabic too) can never come out
  "low" or "not a scam" (`ai/consistency.py`). The scam percentage always sits in its verdict's band
  (0-34 green, 35-69 amber, 70-100 red), so number, colour and words agree.

## D22. One AI card for voice notes; Arabic everywhere
*Decided 29 Nov 2026.*

- Uploaded and WhatsApp voice notes get **one** AI answer (summary, red flags, advice and the scam
  percentage and type), fed by everything: rules, sources, link sandbox, transcript and the
  cloned-voice result. The separate "scam intent" call stays only for live microphone mode, where a
  quick number must update while the person talks.
- WhatsApp voice notes, live and inside chat exports (.zip with media, newest 10), go through the same
  checks on this computer: transcript, cloned voice, AI card. Audio is not kept.
- English / Arabic switch in the web and phone apps (right-to-left layout). The rule texts are
  translated in one shared table (`packages/core/src/localize.ts`, tested against every rule); the AI
  is asked to answer in Arabic. Unknown text falls back to English, never to a blank.

## Open items for the team
- [ ] Verify every official domain in `backend/amaan/data/brands.json`, and add verified second
  domains (for example a bank's `.com` and `.com.lb`) to stop "other ending" false alarms.
- [ ] Build and run the sandbox images on Windows; try gVisor (LINK_SECURITY.md section 6).
- [ ] Decide whether a PhishIntention spike fits the ML part of the report.
