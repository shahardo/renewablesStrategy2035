const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { validateData } = require('./lib/validateData');

const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'data.json');
// `data` is replaced wholesale when an Excel import succeeds (see POST /api/import).
let data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));

const app = express();
const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));

function computeStats(initiative) {
  const actions = initiative.actions;
  const total = actions.length;
  const counts = { done: 0, progress: 0, early: 0, none: 0 };
  let pctSum = 0;
  for (const a of actions) {
    counts[a.status]++;
    pctSum += a.pct;
  }
  const avgPct = Math.round(pctSum / total);
  const breakdown = [
    { status: 'done',     label: 'הושלם',            count: counts.done,     pct: Math.round(counts.done     / total * 100) },
    { status: 'progress', label: 'בביצוע',            count: counts.progress, pct: Math.round(counts.progress / total * 100) },
    { status: 'early',    label: 'בשלבים ראשונים',   count: counts.early,    pct: Math.round(counts.early    / total * 100) },
    { status: 'none',     label: 'טרם החל',           count: counts.none,     pct: Math.round(counts.none     / total * 100) },
  ];
  return { counts, avgPct, breakdown };
}

// Sidebar items — recomputed whenever the data changes (startup + import)
let sidebarItems = [];
function buildSidebarItems() {
  sidebarItems = data.initiatives.map(i => {
    const { counts, avgPct } = computeStats(i);
    return {
      id:        i.id,
      title:     i.title,
      icon:      i.icon,
      iconBg:    i.iconBg,
      iconColor: i.iconColor,
      color:     i.color,
      avgPct,
      done:      counts.done,
      total:     i.actions.length,
    };
  });
}
buildSidebarItems();

// Excel import is a write operation on the live data, so it is gated:
//   IMPORT_TOKEN set       → 'token' (the client must send it in X-Import-Token)
//   NODE_ENV=production    → 'off'   (e.g. public Cloud Run without a token)
//   otherwise (local/dev)  → 'open'
function getImportMode() {
  if (process.env.IMPORT_TOKEN) return 'token';
  return process.env.NODE_ENV === 'production' ? 'off' : 'open';
}
app.use((req, res, next) => { res.locals.importMode = getImportMode(); next(); });

// ── Pages ─────────────────────────────────────────────────────────────────

app.get('/', (req, res) => {
  const initiatives = data.initiatives.map(i => ({ ...i, ...computeStats(i) }));
  res.render('dashboard', {
    kpis: data.dashboard.kpis,
    capacityTracks: data.dashboard.capacityTracks,
    initiatives,
    charts: data.charts,
    sidebarItems,
    activePage: 'dashboard',
  });
});

app.get('/initiative/:slug', (req, res) => {
  const base = data.initiatives.find(i => i.id === req.params.slug);
  if (!base) return res.status(404).render('404', { sidebarItems, activePage: '' });
  res.render('initiative', {
    initiative: { ...base, ...computeStats(base) },
    sidebarItems,
    activePage: req.params.slug,
  });
});

// ── REST API ──────────────────────────────────────────────────────────────

// Raw data document (what Excel export reads, and what import replaces)
app.get('/api/data', (req, res) => {
  res.json(data);
});

function tokenMatches(given) {
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(process.env.IMPORT_TOKEN).digest();
  return crypto.timingSafeEqual(a, b);
}

// Replace ALL data with a document produced by the Excel importer.
app.post('/api/import', express.json({ limit: '2mb' }), (req, res) => {
  const mode = getImportMode();
  if (mode === 'off') return res.status(403).json({ error: 'ייבוא נתונים מושבת בשרת זה.' });
  if (mode === 'token' && !tokenMatches(req.get('x-import-token'))) {
    return res.status(401).json({ error: 'קוד הייבוא שגוי.' });
  }

  const errors = validateData(req.body);
  if (errors.length) return res.status(400).json({ error: 'הנתונים בקובץ אינם תקינים.', errors });

  const previous = data;
  data = req.body;
  buildSidebarItems();

  let persisted = true;
  try {
    const tmp = `${DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) {
    // e.g. read-only container filesystem — the import still applies until the process restarts
    persisted = false;
    console.error('Could not persist imported data:', err.message);
  }
  res.json({ ok: true, persisted, initiatives: data.initiatives.length, replaced: previous.initiatives.length });
});

app.get('/api/dashboard', (req, res) => {
  res.json(data.dashboard);
});

app.get('/api/initiatives', (req, res) => {
  res.json(data.initiatives.map(i => ({ ...i, ...computeStats(i) })));
});

app.get('/api/initiatives/:slug', (req, res) => {
  const base = data.initiatives.find(i => i.id === req.params.slug);
  if (!base) return res.status(404).json({ error: 'Not found' });
  res.json({ ...base, ...computeStats(base) });
});

// ── Start ─────────────────────────────────────────────────────────────────

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
}

module.exports = { app, computeStats };
