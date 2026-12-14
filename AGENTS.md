# Project notes for coding agents

Glow Progress Board: a TanStack Start + React app. Run it with `bun run dev` (port 8080); tests with `bun run test`.
Saves and uploaded videos live on the user's computer in `saves/` (git-ignored), not in any cloud service.

## Rules

- Keep photo editing in a dedicated background-photo module; render photos beneath opaque dashboard controls so movement and formatting never cover text or inputs. The picture toolbar's All toggle makes one move or corner-resize apply to every picture on that screen (each scaled around its own centre).
- Keep main and mini note groups unframed with shared proportional width calculations, wrapping the mini group above-left on narrow screens to preserve the original four-note row.
- Keep dashboard tabs mounted with independent state in the glow-board module; collect all home and dashboard content into explicit snapshots for save and restore.
- Keep home photo state mounted alongside dashboard state and reuse the photo module's insertion and pointer gestures so every screen has the same editing behavior.
- Share checklist-aware paragraph editing between main and mini notes, encoding checkbox lines in note text so snapshots retain completion.
- Store whole-board snapshots through src/lib/local-saves.ts: Upstash Redis cloud slots (pictures content-addressed, version compare-and-set, SITE_PASSWORD required on Vercel) when configured; otherwise the git-ignored `saves/` folder via the dev-server plugin, or browser IndexedDB on deployed builds.
- Keep editable graphs in a dedicated bar-graph module and dashboard snapshots, defaulting missing graph arrays to empty so earlier saves remain compatible.
- Store at most ten child dashboard contents (MAX_SUBTABS) under each parent and keep them mounted through the shared dashboard renderer; snapshot defaults preserve older saves and independent child edits.
- Keep home zoom and background panning in the board snapshot as view-only transforms, moving the moon and photos together and scaling photo gesture deltas inversely to retain stored coordinates. Wheel zoom is proportional to the scroll amount, two-finger touch pinch zooms around the fingers, and home view updates are batched to one per animation frame.
- Serialize manual and automatic slot writes through the board persistence hook, and never autosave over a slot that failed to load.
- Reorder tabs through board-state helpers and axis-specific pointer gestures so saved array order and active content remain aligned; movement cancels the subtab and parent-tab deletion holds. Parent tabs delete through removeParent after a 3 s hold and two confirmations, and the last tab always stays.
- Keep dashboard pan/zoom in DashboardView with a per-dashboard view in snapshots; inserted progress and paragraph boxes live in floating-boxes and divide gesture deltas by zoom so stored coordinates stay stable.
- Original dashboard bars/paragraphs are a movable floating-box template; only items[0] stays fixed as the anchor for the insert buttons, and the schema migrates older 4+3 saves into floating boxes.
- Generate new dashboard templates separately from legacy snapshot migration so new defaults never rename or reposition saved content.
- Share metric editing between anchor and floating boxes, persisting optional box-mode fields in snapshots so older saves remain compatible.
- Floating boxes keep plain outer move/corner-resize; an optional textScale, set by the inner-area corner grip, scales only the inner content (note font size, progress content zoom).
- Checkbox metric boxes keep a rigid single-line title and a digit-fitted total, with resize floors measured from the heading; clipping the square area never changes completion data.
- Scheduled unchecking lives in src/lib/reset-schedule.ts: an optional per-box `reset` (day / week+weekday / 30days+start, local time, `last` stamp) on note and progress boxes; GlowBoard applies due resets via applyResets so each scheduled moment fires once across devices.
- Dashboard boxes (ledgers) live in src/components/ledger-box.tsx: per-dashboard `ledgers` of titled code/amount rows with optional highlight and totals; notes and ledgers have an optional `centered` title. Older saves default `ledgers` to []. A line coded with a bare parent code (e.g. "A1") is a read-only summary showing the net of every "A1.x" line on the board; typed text stays saved. A summary box shows one circle per code that opens the subtab titled with that code, and such subtabs show a back circle (bottom-left) to the summary's tab.
- Spinning circles share one of three screen-wide presets (src/lib/spin-presets.ts): each circle has 4–7 layers, all turning at seeded random speeds and directions (preset + circle id + layer), so the three settings are fixed with nothing extra stored (no per-circle speed settings); one button beside the zoom controls runs every circle on the screen (Drift → Clockwork → Surge → off); split-out circles have no per-circle spin buttons. ◫ splits a picture into one cropped picture per circle (found in the image when none spin), placed exactly where it was; the original stays behind, still.
