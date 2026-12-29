# Project notes for coding agents

Vas Hermeticum: TanStack Start + React. Dev server `bun run dev` (port 8080), tests `bun run test`. If `bun run` fails on this PC, use `node node_modules/vite/bin/vite.js dev` and `node node_modules/vitest/vitest.mjs run`. History lives in git log; this file is the current state.

## Saves (never lose data)

- All saving goes through src/lib/local-saves.ts: Upstash Redis cloud slots when configured (pictures stored once by hash, version compare-and-set, SITE_PASSWORD required on Vercel); otherwise the git-ignored `saves/` folder via the vite dev plugin, or browser IndexedDB on deployed builds.
- useBoardPersistence queues all writes, retries failed ones, and never autosaves over a slot that failed to load. Saving and pulling take turns; other devices' saves are merged per field (src/lib/board-merge.ts, tabs matched by `id`), never swapped in whole. src/test/many-tabs.test.tsx simulates four boards at once (RUNS=300 for a long run).
- Unsaved edits are also kept on the device (src/lib/board-drafts.ts) and merged back in if the page closed before they were saved.
- Vercel refuses requests and answers over 4.5 MB: pictures are shrunk to fit when inserted (src/lib/shrink-picture.ts).
- Instant open: src/lib/board-cache.ts holds this device's copy of the last board (own IndexedDB database, stamped by cloud version or saved_at). It is shown at once; autosave waits for the real slot, which is then kept, replaces the copy, or is merged with edits made meanwhile. The blank board stays hidden until html[data-board-ready].
- Older saves must keep loading: new fields are optional with defaults in board-state's schema, and new templates are generated separately from migration so saved content is never renamed or moved.

## What's on the board

- Up next (up-next.tsx, rules in src/lib/tasks.ts): the top bar's checklist button gathers today's calendar lines and every tab's open checklist lines. Nothing extra is stored: ticking edits the line itself, and the same words in several boxes of one page are one task.
- Top bar: Home (moon), parent tabs (max MAX_PARENTS) with up to MAX_SUBTABS subtabs each, undo (3 steps), hide media, mute, save slots, help. Tabs reorder by drag; a 3 s hold plus two confirmations deletes; the last tab stays. The live count (presence-bar) lists every open tab and device; hidden without the cloud.
- One tab edits at a time: src/lib/presence.ts (client) and presence-rules.ts (pure rules, run by the server on the Upstash key `glow:presence`). Tabs check in, leave on pagehide and expire after 150 s. A takeover is instant when the editing tab is saved and idle; otherwise that tab stops, saves, then yields (20 s at most), and the new tab loads that save before editing. The editing tab shows "● EDITING" and an inverted icon in the browser tab. Every user change to the board goes through `edit()` in glow-board.tsx, never bare `setBoard`; view-only pan/zoom stays on screen only. Saving itself is never gated, so late edits still merge.
- Live edits: between saves the editing tab sends only its changes since the last save (src/lib/board-patch.ts; liveMessage/follow in use-board-persistence), to tabs of the same browser over BroadcastChannel and to other devices through the Upstash key `glow:live`, polled fast only while edits are happening. Goal: visible elsewhere within 1 second. A screen that misses a step falls back to reading the save.
- New versions (src/lib/site-update.ts): the build id is compiled in and written to /version.json. A page in use offers an Update button; one hidden for 10 minutes reloads itself once everything is saved.
- Top border: border-clock shows local time set by the US Navy master clock (USNO), asked over NTP by the server (navy-time.functions.ts); falls back to the server's, then the device's clock.
- Timer (board-timer.tsx): countdown ring in the bottom left corner. Kept per device in localStorage (`glow-board:timer`, shared by the browser's tabs), never on the board. Its chime follows the top bar's mute.
- Home: pictures plus domain rings, with its own zoom/pan saved as a view-only transform.
- Dashboards (DashboardView): pan/zoom saved per dashboard; gesture deltas are divided by zoom so stored coordinates stay stable. A tab or subtab (and Home) is built when first opened, then stays mounted. A tab with a spinning circle opens centred on it at a fixed OPENING_ZOOM (the anchor: shown only, saved once the user pans or zooms); its zoom buttons and reset work around it. Zooming in on a section fades the others to 2/5 of their light (src/lib/section-focus.ts; shown only, never saved). A section is a column of stacked or nearly touching boxes with its pictures (each of A1 … A6, thesis + summary); calendars are always their own. A picture over several columns is divided between them.
- Boxes (floating-boxes): progress, checklist notes (checkbox lines encoded in the note text), bar graphs (bar-graphs), and ledgers (ledger-box: code/amount rows; a bare code like "A1" sums every "A1.x" line on the board; a "Goal" line adds a percent bar). A ledger saved with `calendar` is a day table instead: 4 days, or `days`, always starting today; its days take checkboxes like notes do. On touch screens ledgers edit in a full-size sheet (.ledger-sheet, 16px text), and notes and calendar days in .note-sheet (checklist-paragraph.tsx); tapping a checkbox only ticks it. Optional per-box `reset` schedules unchecking (src/lib/reset-schedule.ts).
- Pictures (background-photos): beneath the boxes; move, resize, All toggle, lock (locked = background only, taps pass through), ◫ splits a picture into one crop per found circle.

## User decisions to keep

- On 2026-12-20 the user handed design decisions to the agent. The way back to before: git tag `v1` (code) and save slot 3 (board). Never overwrite slot 3; keep new saves loadable by v1 (same BOARD_FORMAT) while that matters.
- Decorative spins are plain CSS animations, always on and never throttled or scripted: the home moon sweep, the bottom HUD rings (some "breathe" via generated keyframes), and on the Rig and Money parent tabs only, the single biggest circle in the pictures, spinning in 4–7 seeded ring layers. Spinning is never saved, and saved `spin`/`spins` fields are dropped on load.
- The deployed site asks for SITE_PASSWORD on every page load, reloads included (src/lib/site-password.ts); never remember a device.
- Three wrong passwords lock the login for everyone for 24 hours (src/lib/login-lock.ts, page in login-page.ts: eyes that watch the visitor, with a black-and-white, restrained security-camera glitch over everything: the user wants no colors and nothing aggressive); boards already open keep saving. Only two ways to lift it: holding the locked page's button for 13 s and answering the owner's question (5 answers per lock), or the user asking for it in chat: `node scripts/login-lock.mjs lift` (also `status`, and `question "…" "…"` to change it). The repo is public: the question and answer live only in the cloud store, never in code, commits or docs.
- The site always opens on the Money tab (openOnStart in board-state.ts). Which tab is open is per screen: switching tabs never saves and never uses an undo step.
- There is no View/Edit mode; the board is always editable.

## Shortcuts

- When the user's whole message is just "open" (any case or punctuation), open the live site, https://jakobs-website-sigma.vercel.app, in the built-in browser and show that pane on the right (`preview_start` with the url, then `show_pane` "preview"). If a tab already has it, bring that tab to the front without reloading, since a reload asks for the password again. No task list, no checks; reply in a few words. The user types the password.
