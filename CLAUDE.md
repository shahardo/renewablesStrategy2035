# CLAUDE.md — AI Assistant Guide

## What this project is

Hebrew-language (RTL) fullstack dashboard tracking Israel's Renewables Strategy 2035.
Node.js + Express backend, EJS templates, all content data-driven from `data/data.json`.

## Architecture at a glance

```
server.js          Routes + computeStats() helper
data/data.json     Single source of truth — edit data here, pages update automatically
views/             EJS templates (no logic beyond loops and conditionals)
public/            Static assets served by Express
staticsite/        GENERATED static HTML (by build.js) — deployed to GitHub Pages, not served by Express
```

## Data model

`data/data.json` has two top-level keys: `dashboard` and `initiatives`.

### Initiative shape

```jsonc
{
  "id": "dualuse",          // URL slug → /initiative/dualuse
  "title": "...",           // Hebrew display name
  "subtitle": "...",
  "icon": "ti-building",    // Tabler icon class (no "ti " prefix — added in template)
  "iconBg": "#E6F1FB",      // icon wrapper background
  "iconColor": "#185FA5",   // icon foreground color
  "color": "#378ADD",       // primary accent (timeline dots, icard progress bar)
  "type": "gw",             // "gw" shows GW values; "infra" shows "תשתית מאפשרת"
  "gwCurrent": 4.5,         // (gw only) installed GW
  "gwTarget": 9.5,          // (gw only) 2035 target GW
  "detailKpis": [...],      // 4 KPI cards for the detail page
  "actions": [...],         // policy steps — see below
  "milestones": [...]       // timeline events
}
```

### Action shape

```jsonc
{ "status": "done|progress|early|none", "title": "Hebrew text", "pct": 0-100 }
```

Status colors: `done` → green #639922 · `progress` → blue #378ADD · `early` → amber #BA7517 · `none` → gray #888780

### Milestone shape

```jsonc
{ "year": 2026, "state": "done|future", "label": "Hebrew text" }
```

Done milestones render with the initiative's `color`; future ones render as hollow gray dots.

## Computed fields (server.js — computeStats)

`computeStats(initiative)` is called per request and returns:
- `counts` — `{ done, progress, early, none }` — action counts by status
- `avgPct` — `Math.round(sum of action pcts / total)` — shown in overview icard progress bar
- `breakdown` — array of `{ status, label, count, pct }` — policy breakdown chart

These are merged into the initiative object before passing to EJS. Templates access them as `initiative.counts`, `initiative.avgPct`, `initiative.breakdown`.

## Menu, Excel export/import

- The ☰ button lives in `views/partials/sidebar.ejs` (next to the brand title); behaviour is in `public/app-menu.js` (also applies the saved theme — it is loaded from `<head>` on every page, so new pages must include it).
- `public/excel-io.js` maps `data.json` ⇄ workbook (one column spec per sheet drives both directions). **If you change the shape of `data.json`, update the specs there and `lib/validateData.js`**; `tests/excel.test.js` fails if export → import is no longer loss-less.
- Import (`POST /api/import`) overwrites `data/data.json`; it is only enabled with `IMPORT_TOKEN`, or outside `NODE_ENV=production`. Tests must set `DATA_FILE` to a temp copy (see `tests/import.test.js`) — never import against the real file.
- The static site gets `app-menu.js`, `excel-io.js` and `data.json` copied by `build.js` (export only; no import without a server).

## Adding a new initiative

1. Add an entry to `data/data.json` → `initiatives` array following the shape above.
2. Done — the server auto-routes `/initiative/:id` and `/api/initiatives/:id`.

No template changes needed unless you want a new layout variant.

## RTL / Hebrew conventions

- All pages are `lang="he" dir="rtl"` — do not remove.
- The "back" link uses `ti-arrow-right` which is visually correct in RTL (points left).
- CSS `direction: rtl` is set on `html, body` — progress bars inside `.apbar`, `.kpbar`, etc. override with `direction: ltr` so they fill left-to-right.
- Use `<%- %>` (unescaped) in EJS for Hebrew text — it contains middot `·` and quote marks `"`.

## CSS notes

- `public/dashboard-styles.css` is the single stylesheet — no build step.
- Dark mode is handled via `@media (prefers-color-scheme: dark)` CSS variable overrides.
- Status colors are applied via compound classes: `.aitem.done`, `.atag.progress`, etc.
- Per-initiative colors (icon backgrounds, timeline dots, progress fills) remain as inline styles since they vary per item.

## Keeping `staticsite/` up to date

`staticsite/` is generated output (`node build.js` renders `views/`, `data/data.json` and `public/dashboard-styles.css`).
It is committed, so it goes stale unless regenerated.

**After ANY change to `data/data.json`, `views/**`, `public/dashboard-styles.css`, `public/app-menu.js`, `public/excel-io.js`, `build.js`, or the `computeStats()` logic in `server.js`, run `npm run build` and include the regenerated `staticsite/` files in the same commit.** Never edit files in `staticsite/` by hand — they are overwritten.

## Running locally

```bash
npm install && npm start    # http://localhost:3000
npm run dev                 # nodemon auto-reload
PORT=8080 npm start         # custom port
```
