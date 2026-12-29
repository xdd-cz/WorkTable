# Work Table — project brief

Notes for the next person or AI who works on this project. Read this first.

## 1. What this is

Work Table is an **Obsidian plugin**. It turns the user's vault into a personal dashboard: goals, projects and focus time. The vault (plain Markdown notes) is the backend. The plugin only reads and writes those notes. There is no server and no database.

The long-term product has several pages (see the design file). **Only the Home page exists now**, as a proof of concept.

- Plugin id: `work-table`, name: `Work Table`, version: `0.1.0`, min Obsidian: `1.4.0`.
- Stack: TypeScript + plain DOM + CSS, bundled with esbuild. No UI framework.
- The Home page opens as a **full workspace tab** (view type `work-table-home`), with a ribbon icon (table icon, "Open Work Table") and the command "Work Table: Open home page".

## 2. Design source

The design lives in Open Pencil (a Figma file): `~/Downloads/work table.fig`, document name `work table`. It was made in Figma, so we can export parts as SVG.

Pages and frames (all frames 1280×832, deep blue dashboard, Chelsea Market + Doto fonts):

| Page | Frame | Status |
| --- | --- | --- |
| banner | Home page | **Built (this proof of concept)** |
| banner | Porjects page | Not built |
| banner | Calender | Not built |
| banner | Calender Day View | Not built |
| banner | Focus Scereen (two frames) | Not built |
| banner | Monthly goal | Not built (card click shows a placeholder) |
| banner | Weekly goal | Not built (card click shows a placeholder) |
| banner | Screen (to update) — component | Phone screen mockup |
| Page 1 | — | Empty |

How to get things out of the design: use the Open Pencil MCP tools (`open-pencil` server): `list_documents`, `list_pages`, `get_page_tree`, `get_node`, `export_image` (needs `path` inside the project folder), `export_svg` (writes SVG files), `export_code`.

### How the Home page design maps to the code

The Home page frame (`2006:430`) was rebuilt with HTML/CSS, using exported SVG art for the decoration:

- `assets/deco-grid.svg` — the rotated ruler/grid art with numbers, ticks, dashed curves and angle labels (from node `2006:431`, the "Content" group). The original background rectangle was removed from the SVG on purpose so the page background shows through.
- `assets/deco-tile.svg` — the tilted blue "folded corner" tile (`2006:812`), with its shadow.
- `assets/deco-projects.svg` — the dark slab + white stripe bottom-left (`2006:821`). The exported SVG was **cropped to the node box** (613.31×432.02), so the slab had a straight cut edge at the page bottom/left. It is now **extended to its full shape**: `width="711" height="727" viewBox="-136 13 711 727"`, which keeps the design position (SVG root coordinate X maps to page X+2, Y maps to Y+401) and lets the slab bleed past the safe zone. The "Projects" text was removed from the SVG and is drawn as live HTML (`.wt-word`) because the embedded SVG cannot use the page's web font. The slab and the word sit in one drag box `.wt-drag-group` (−134, 414, 711×727) with a `clip-path` that follows the full slab shape, so the empty part of the box does not catch clicks meant for the tile behind it.
- `assets/deco-tile.svg` — the tilted tile; its fill is set to the colour seen in the design frame (`#0e3cb4`).
- `assets/overlay.png` — the soft light overlay (design node `2006:826` "overay": an image + 100px blur, black blur mask plus a deep blue tint). In the design frame the overlay acts like a **multiply** with a deep blue map: the page background is `#002f9e` multiplied by a colour near `rgb(0, 180, 240)` at the top right and `rgb(0, 0, 190)` at the dark left/bottom corners. The map was rebuilt from the design frame background (per-pixel multiply factors `C = result / #002f9e`; holes under cards, pills, art and text are filled from the exported blur mask of the node plus smooth interpolation), stored as an **opaque RGB multiply map at 2× size (2560×1664)**.
  - It is shown as `.wt-stage-overlay`: a stage child with `mix-blend-mode: multiply`, `background-size: 100% 100%`, `inset: 0`. It covers the **whole pane, stretched, never letterboxed**, and sits under the canvas so it tints the page background everywhere (dark left and corners, light top right).
  - In the design raster the overlay is above the cards/pills/art too, but the text is pure white in the design frame while a multiply would tint white text light blue. So the tint is **baked into the element colours** instead: cards use gradients taken from the design frame, the pills use the design-frame colours, the tile/slab SVG fills are set to design-frame colours, and the phone gradient is tuned to the design frame. Result: page background = `#002f9e` × map (measured error ≤ 1.6/255 in flat areas), cards/pills/art match the frame colours, and all text stays white.
  - Do not move the overlay into the canvas and do not clip it to 1280×832: it must fill the stage.
- Fonts are embedded as base64 in `fonts.css`: Chelsea Market (SIL OFL) and Doto (SIL OFL).
- `esbuild.config.mjs` inlines every file in `assets/` as a CSS variable `--wt-asset-<name>` (e.g. `--wt-asset-overlay`, `--wt-asset-deco-grid`) on `:root` and as `.wt-art-<name> { background-image: var(--wt-asset-<name>) }`.

Important gotcha from the design file: **the rotation sign in the design file is the opposite of CSS**. Figma/Open Pencil rotation `-37.65°` means CSS `rotate(37.65deg)`; the phone and cards are rotated the positive-CSS way. Node `x/y` is the top-left of the unrotated box and rotation is around the node center.

Key coordinates (design pixels inside the 1280×832 canvas; the page canvas is scaled with `transform: scale()` to fit the Obsidian pane, and the stage background + `.wt-stage-overlay` fill the rest):

- "Welcome back": (101.3, 143.3), Chelsea Market 38px/48px, white.
- **Progress bars** (design nodes `2006:762` "This week" and `2006:787` "This month"): the design is a 3D box 293.47×41.87 with 3px side rails, so the visible box is 299.47×47.87 at (left−3, top−3). "This week" at (186.04, 195.16), "This month" at (18.16, 293.98). Two shadows: `-9px -21px 12.3px rgba(0,0,0,.25)` and `-9px -2px 12.3px rgba(0,0,0,.25)`. Inside, a bar frame at (13, 13) relative to the box, 271.45×21.87, with **15 segments** 16.23×21.87, 2px gap, radius ~1.5px. The first N segments are the "done" part. The label ("This week" / "This month") is drawn **over** the bar at (22.29, 15.93) in **Doto 800 13px/16px** white. Colours are baked from the design frame: `This week` box `#000824`, off segment `#000936`, on segment `#002396`; `This month` (it sits in the dark corner) box `#00030f`, off segment `#000032`, on segment `#00007c`. (Design source fills were `#002f9e` + 70% black for the box and + 54% black for the segments; the baked values include the overlay tint.)
- Cards: 278 wide, padding 16/26, radius 0, shadow `-9px -21px 12.3px rgba(0,0,0,.25)`; the design source fill is `#5278D5` + 20% black (`#4260AA`), and the frame shows gradient tint from the overlay. CSS gradients (baked from the frame):
  - Weekly goal: left 917.82, top 162.01, rotate 13.04deg, min-height 253; `linear-gradient(135deg,#1f3e96 0%,#2e4f9f 22%,#3d5ca8 50%,#3757a5 78%,#33529f 100%)`.
  - Monthly goal: left 556.98, top 118.03, rotate -12.05deg, min-height 280; `linear-gradient(100deg,#3a5ca8 0%,#3355a2 28%,#10308a 60%,#08278a 82%,#072886 100%)`.
  - Projects: left 633.27, top 487.99, rotate 10.3deg, min-height 253; `linear-gradient(100deg,#3354a2 0%,#1b3a91 25%,#0a2988 55%,#072886 100%)`.
- Card typography: title 31.67px/40px, margin-bottom 33px; goal rows 13.2px/17px, gap 10px; checkbox 13×13; footer "Edit  View" 13.2px.
- Phone: frame `2006:759` at (972.23, 526.53), screen instance 264.65×573.07 at offset (12.46, 9.63), rotate CSS 37.654deg. Inside: clock Doto 800 49px/59px (two lines: `02:23` / `PM`), "Recent" 19.92px, session rows 33.96px tall. Phone background gradient is baked from the frame: `linear-gradient(150deg,#00055c 0%,#000c60 30%,#0b2a86 70%,#0c2f8c 100%)`.
- Art positions in CSS: grid (29.94, 77.08, 1220.12×677.84, opacity 0.62), tile (336, 199, 306.62×318.92, fill `#0e3cb4`), slab group (−134, 414, 711×727, SVG fill `#00083d`, full slab shape with its own `clip-path` polygon), word centre (80, 679) = (214, 265) inside the group, rotated -46deg, white.
- Background: flat `#002f9e` on `.wt-stage` multiplied by `.wt-stage-overlay` (see above). No CSS radial gradients any more.
- Obsidian's theme styles `button`, `input`, `h1`, `h2` strongly, so the card buttons/checkboxes/inputs use `!important` resets in `src/styles.css`. Keep those when editing.

## 3. Project layout

```
manifest.json, versions.json   Obsidian plugin manifest
package.json, tsconfig.json    npm scripts: dev, build, typecheck
esbuild.config.mjs             bundle -> main.js; builds styles.css = fonts.css + assets CSS + src/styles.css
fonts.css                      base64 @font-face for Chelsea Market and Doto
assets/*.svg                   artwork exported from the design file
src/main.ts                    plugin entry: registers the view, ribbon icon, command
src/homeView.ts                ItemView: Home screen + placeholder screen, rendering, events
src/goals.ts                   year-note goal parsing and editing (pure functions, incl. moveGoal)
src/focus.ts                   focus-note parsing, clock/duration formatting
src/styles.css                 all page CSS
main.js, styles.css            build output (copied into the test vault plugin folder)
test-vault/                    sample vault with the plugin installed and enabled
brief.md                       this file
```

Build: `npm install`, then `npm run build` (runs `tsc -noEmit` + esbuild production). Output: `main.js`, `styles.css` in the project root. The build script also inlines `fonts.css` and `assets/*.svg` into `styles.css`; do not edit root `styles.css` by hand — edit `src/styles.css`.

Install to a vault: copy `main.js`, `manifest.json`, `styles.css` to `<vault>/.obsidian/plugins/work-table/` and enable the plugin (Settings → Community plugins). The test vault already has this done, plus `.obsidian/community-plugins.json` = `["work-table"]`. After a rebuild, reload Obsidian (`Cmd+R`) or toggle the plugin off/on.

Preview without Obsidian: the plugin DOM is plain HTML/CSS. A static HTML page with the same class names linking `styles.css` at 1280×832 can be screenshotted in headless Chrome to compare against the design export.

## 4. Vault data model (the "backend")

### Goals — `Goals/YYYY.md` (year note)

One note per year in `Goals/`. Structure:

```markdown
Focus time: [[Focus 2026]]      <- optional wikilink to the focus note

# December

- [ ] monthly goal text
- [x] another monthly goal

## week 1

- [ ] weekly goal text

## week 5

- [x] another weekly goal
```

Rules:

- `# January` … `# December` (H1) are month sections. Month headings may be in any order; missing months are added in calendar order when a goal is added.
- `## week N` (H2) is the **week of the month** (1-based, **Monday** start), not the ISO week. Week number for a date: `floor((day - 1 + offset) / 7) + 1`, where `offset = (weekday of the 1st, Monday=0)`.
- Monthly goals = tasks under the month heading before the first `##` heading. Weekly goals = tasks under the `## week N` heading for the current week (weeks are subsections of the month).
- Tasks are Markdown checkboxes (`- [ ]` / `- [x]`; `*` also accepted). The plugin keeps each goal's exact line and edits the line in place (toggle checkbox, rename text, delete line). Add goal inserts after the last task of that section, creating the month/week heading if missing. Blank lines are normalised on add/delete.
- A missing year note or a missing `Goals/` folder is created on the first add.

### Focus — `Focus/Focus YYYY.md`

Yearly focus note (for 2026: `Focus/Focus 2026.md`), linked from the year note with `[[Focus 2026]]`. The user is still deciding the final format; this is the current simple version:

```markdown
# Focus 2026

## December

### 2026-12-27
- 09:30 Coding 12m
- 18:00 Studing 22m
```

- Date comes from the `### YYYY-MM-DD` heading. Session regex: `- HH:MM Activity Nm`.
- The Home page shows the last 2 sessions (newest first by date+time) as `Activity` + duration (`12M`, `1H 2M`).
- The future focus app should write this note. The phone clock on Home is the current time, not a timer.

### Projects — `Projects/<Name>/<Name>.md`

- Each project is a folder under `Projects/` with a note of the same name inside (a project can hold more files in its folder).
- **No title inside the note**: Obsidian already shows the file name as the note title, so project notes must not start with `# <Name>` (the sample notes in `test-vault` follow this).
- Home lists project folders that contain that note, sorted by name, 4 shown, then "N more projects..." which toggles showing all. A click opens the project note.

## 5. Home page behaviour (proof of concept)

- Renders from vault data; re-renders when the year note, focus note or anything in `Projects/` changes (debounced 150ms; own writes are ignored to avoid loops).
- Weekly goal card: current week's goals (max 4 lines, then "N more goals..."). Monthly goal card: current month's monthly goals, same rule.
- Checking a checkbox toggles `- [ ]` / `- [x]` in `Goals/YYYY.md`.
- **Done goals sink after 2.5 seconds**: when a goal is ticked, it stays in its place for 2.5 seconds. If it is still done after that, the card re-renders with done goals at the bottom (open goals keep their note order), so the next open goal (e.g. the 5th one) comes up into the 4 visible rows. Unticking within the 2.5 seconds cancels the wait. Logic: `scheduleDoneSort` / `orderGoals` in `src/homeView.ts` (`doneSortAt` and `doneTimers` are **per card**, so a tick in the monthly card never changes the weekly order and the other way round).
- The "N more goals..." line counts only **open** goals that do not fit. If the only hidden goal is done, the line is hidden. Word is singular for 1 ("1 more goal...").
- **Edit** switches that card into inline edit mode: each goal gets a text input (Enter/blur renames, empty reverts), a "×" delete button, and an "Add a goal..." input + Add button at the bottom; footer becomes "Done". Escape leaves edit mode.
- **Reorder goals in edit mode**: each goal row is draggable (HTML5 drag and drop). Drop a row onto another row to move it there: moving down puts it after the target, moving up puts it before the target. The new order is written to `Goals/YYYY.md` with `moveGoal` (`src/goals.ts`). Dragging a goal row does not drag the card (`attachDrag` ignores `.wt-goal-edit`).
- **View** opens `Goals/YYYY.md` in the vault.
- Clicking the card (not a button/input) opens a placeholder screen "Weekly goal page is not built yet." / "Monthly goal page is not built yet." with a "Back to home" button.
- Projects card: project rows open their note; no Edit/View footer yet (the frame shows one; not implemented because there is no project editor yet).
- Progress bars "This week" / "This month": share of ticked goals (weekly / monthly) shown as filled segments of 15; percent is in the tooltip/aria-label only. The frame shows 3 of 15 filled; the bars are **placeholders for a later goal-completion chart** (see open points).
- **Drag and drop**: everything except the "Welcome back" text and the background grid can be dragged: the two progress bars, the three cards, the phone, the tile, and the "Projects" slab + word (they move together; the drag box is the slab box with a `clip-path` on the slab shape, so the slab is grabbable on its visible area). Drag by any non-button part of the item (title, text, background). Buttons, checkboxes and inputs still work as clicks; a drag suppresses the click, so a card does not open its page after a drag. Double-click is not used.
- **Drag padding / safe-zone rule**: each object may leave the 1280×832 safe zone. It has an imaginary padding box (only for drag logic): **at least 34% of the object's rotated box must stay inside the safe zone** (`KEEP_INSIDE = 0.34` in `src/homeView.ts`), the other 66% may hang outside. Example: when you drag an object down, its **top edge** stops when 34% of the object is still inside the zone above the bottom edge; the same rule applies for up, left and right. So the object never crosses fully to the other side of the zone. The phone and the slab keep their design bleed at rest.
- **Projects card growth**: when "Show all" makes the Projects card taller, it is clamped fully inside the 1280×832 box (moves up) so no row is cut off (`clampElement(..., keepInside=true)`). Otherwise the same 34% rule is applied on render, so a card dragged partly off stays where the user left it.
- The canvas no longer clips its content (`overflow: visible`), so on panes with a different aspect ratio nothing is cut off by the frame line; the stage still clips at the pane edge.
- **Layout memory**: drag offsets are stored per vault in `localStorage` under `work-table-layout-<vault name>` and applied again on every render and reload. There is no reset button yet (clear the key or drag items back).
- Phone: live clock (updates every 10s) and last 2 focus sessions.

### Rotate by the corners

- Every draggable object except the "Projects" slab has 4 invisible corner zones of 22×22px. The pointer turns into a round arrow over a zone; drag there to turn the object around its centre. No dot or handle is drawn on the design.
- The design angle of an object lives in the CSS variable `--wt-rot` (weekly card 13.04deg, monthly card -12.05deg, projects card 10.3deg, phone 37.654deg). A turn adds `--wt-rot-extra`. Both go into one `transform` on `[data-drag]`; the drag offset stays in the separate `translate` property, so drag and turn do not fight.
- Turns are stored per vault in `localStorage` under `work-table-layout-rotation-<vault name>` and applied on every render and reload.
- The slab group (`projects-art`) cannot turn, because its shape `clip-path` uses box coordinates. It can still move.
- Logic: `attachRotateHandles`, `startRotate`, `applyRotation`, `applyOffsets` in `src/homeView.ts`; `.wt-rot-handle*` in `src/styles.css`.

### Animations

- **Progress light-up**: only the segments that just turned on get a short fade in (200ms, 35ms apart, left to right) with the class `wt-seg-grow`. The count of lit segments per bar is kept in `litCount` (`src/homeView.ts`), so a click never plays the whole bar from zero again, and the first render has no animation. There is no glow on the segments; the lit colour is flat.
- **Strike line left to right**: a done goal has no `text-decoration`. A `::after` bar grows with `scaleX` from 0 to 1. A goal that was just ticked gets the class `wt-strike-in` for one render (`strikeIn` set in `src/homeView.ts`), so its bar animates. Goals that were already done show the full bar at once.
- **Strike out**: unticking a goal takes the line back the same way, from the left (class `wt-unstrike`, keyframes `wt-unstrike`, 260ms). The text also fades back to full opacity in 220ms.
- **Grab / float**: while an object is dragged it gets the class `wt-dragging`. It grows to `scale 1.045`, takes `z-index: 60` (above every other object), and its shadow becomes longer and softer (`--wt-shadow`). When it is let go, `scale`, shadow and layer return with a 170ms transition.
- **Hover lift**: a card that is not being dragged grows to `scale 1.012` with a slightly bigger shadow, so it reads as ready to grab.

## 6. Decisions log (from the user)

- Plugin is an Obsidian plugin using the vault as backend; Home page first as proof of concept.
- Goals live in `Goals/YYYY.md` as above; week = week of month, Monday start.
- Projects = `Projects/<Name>/<Name>.md` folders; card click opens the note.
- Focus should have a yearly note linked from the year note with a wikilink; a simple format now, refine later.
- Editing goals from Home: add, rename, delete, tick.
- View = open vault file; Edit = edit goals inline; card click = open that goal page (placeholder for now).
- Charts: goal completion, but the user wants two types of goals (monthly and weekly) with separate handling and is **undecided — pinned, revisit later**. For now: one progress value for the week, one for the month.
- Overlay: should match the design frame's colours (deep blue multiply, colours pop), white text stays white, and the overlay must cover the whole pane (not letterboxed).
- Progress bar: must match the design (15 segments, label over the bar, Doto font, design colours).
- Drag padding: objects can leave the safe zone; each object has an imaginary padding box, 34% of the object must stay inside the safe zone (checked on the opposite edge: top edge when dragging down).
- Objects turn by dragging a corner handle (steps the design angle); the slab only moves.
- Animations: progress segments light up one by one; a new strike line goes left to right; a grabbed object rises, gets a higher layer and a bigger ground shadow.

- Recent on phone = last 2 sessions; clock = current time.
- Plugin stack: TypeScript + plain DOM/CSS; full tab view.
- Test vault: `test-vault/` in this repo.

## 7. Open points / next steps

- **Pinned:** goal system design — separate monthly and weekly goal models, and the "This week"/"This month" chart design. Decide before building the Monthly/Weekly goal pages.
- Focus note format may change; parser lives in `src/focus.ts`.
- Build the other pages from the design: Weekly goal, Monthly goal, Projects, Calendar, Calendar day view, Focus screen (with timer that writes focus sessions).
- Home page: the Projects card in the frame shows checkbox rows and an "Edit View" footer; decide its real behaviour. The phone has no notch art apart from a CSS approximation. The overlay is a rebuilt multiply map from the design frame, not the original blurred node asset; card/pill/art colours are baked from the design frame (so dragging an item does not re-tint it with the overlay).
- Sample data in `test-vault` is only for testing (December 2026, week 5).
