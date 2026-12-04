/* ===================================================
   excel-io.js — data.json  <->  Excel workbook

   One module, two environments:
     • browser: <script src="/excel-io.js">  → window.ExcelIO   (ExcelJS is passed in)
     • node   : require('./public/excel-io')                    (used by the tests)

   ExcelIO.buildWorkbook(ExcelJS, data)  → ExcelJS workbook (pretty, RTL, human friendly)
   ExcelIO.parseWorkbook(workbook, existing)
                                         → { data, errors }  (errors are Hebrew strings)

   The workbook carries no ids, icons or colours: initiatives are identified by their
   name, and those technical fields are taken from `existing` (the current data.json,
   matched by name / label) or filled with defaults for brand-new rows.

   Every sheet is described once, by a column spec; the same spec drives
   both writing and reading, so export → import is loss-less.
   =================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ExcelIO = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HDR = 4;      // header row on every data sheet (rows 1-3: banner, description, spacer)
  const SPARE = 150;  // extra, pre-validated empty rows so people can add rows

  // Defaults for initiatives / fills that do not exist in the current data (not carried by the workbook)
  const DEFAULT_ICON = 'ti-bolt';
  const DEFAULT_PALETTE = [   // [iconBg, iconColor, color]
    ['#E6F1FB', '#185FA5', '#378ADD'], ['#EAF3DE', '#3B6D11', '#639922'], ['#FAEEDA', '#854F0B', '#BA7517'],
    ['#EEEDFE', '#534AB7', '#7F77DD'], ['#FAECE7', '#993C1D', '#D85A30'], ['#FBEAF0', '#993556', '#D4537E'],
  ];
  const DEFAULT_FILLS = ['#378ADD', '#B5D4F4'];

  const C = {
    banner:   'FF173404',
    header:   'FF3B6D11',
    band:     'FFF7F6F2',
    border:   'FFD9D8D2',
    muted:    'FF888780',
    computed: 'FFEFEEE8',
    white:    'FFFFFFFF',
    text:     'FF1A1A18',
  };

  const STATUS = [
    ['done',     'הושלם',          'FFEAF3DE', 'FF3B6D11'],
    ['progress', 'בביצוע',         'FFE6F1FB', 'FF185FA5'],
    ['early',    'בשלבים ראשונים', 'FFFAEEDA', 'FF854F0B'],
    ['none',     'טרם החל',        'FFEDECEA', 'FF5F5E5A'],
  ];
  const STATE = [
    ['done',   'הושלם', 'FFEAF3DE', 'FF3B6D11'],
    ['future', 'עתידי', 'FFEDECEA', 'FF5F5E5A'],
  ];
  const TYPE = [
    ['gw',    'הספק (GW)'],
    ['infra', 'תשתית מאפשרת'],
  ];
  const TECHS = [
    ['dualuse',      'דו-שימוש'],
    ['landsystems',  'מתקנים קרקעיים'],
    ['agrovoltaics', 'אגרו-וולטאי'],
    ['technologies', 'טכנולוגיות נוספות'],
  ];

  const S = {
    readme:       'קרא אותי',
    kpis:         'מדדי מפתח',
    tracks:       'מסלולי קיבולת',
    initiatives:  'מהלכי-על',
    detailKpis:   'מדדי מהלך',
    actions:      'צעדי מדיניות',
    milestones:   'אבני דרך',
    trajectory:   'מגמת נתח מתחדשות',
    annual:       'קיבולת שנתית',
    settings:     'הגדרות גרפים',
  };

  // ── Column specs ────────────────────────────────────────────────────────────
  // type: str | int | num | color | enum.  optional → blank cell allowed.

  const colsKpis = [
    { key: 'label',    header: 'שם המדד',     width: 26, type: 'str' },
    { key: 'value',    header: 'ערך מוצג',    width: 18, type: 'str' },
    { key: 'sub',      header: 'טקסט משנה',   width: 34, type: 'str', optional: true },
    { key: 'progress', header: 'התקדמות (%)', width: 14, type: 'int', min: 0, max: 100, optional: true },
  ];

  const trackBase = [
    { key: 'label',  header: 'שם המסלול',        width: 20, type: 'str' },
    { key: 'capval', header: 'טקסט מוצג',        width: 20, type: 'str' },
    { key: 'target', header: 'סימון יעד (%)',    width: 14, type: 'num', min: 0, max: 100 },
  ];
  const FILL_RE = /^מילוי (\d+) — התחלה \(%\)$/;
  function trackFillCols(n) {
    const cols = [];
    for (let i = 1; i <= n; i++) {
      cols.push(
        { key: 'l' + i, header: `מילוי ${i} — התחלה (%)`, width: 15, type: 'num', min: 0, max: 100, optional: true },
        { key: 'w' + i, header: `מילוי ${i} — רוחב (%)`,  width: 15, type: 'num', min: 0, max: 100, optional: true },
      );
    }
    return cols;
  }

  const colsInitiatives = [
    { key: 'title',     header: 'שם המהלך',        width: 28, type: 'str' },
    { key: 'subtitle',  header: 'תת-כותרת',        width: 42, type: 'str' },
    { key: 'type',      header: 'סוג',              width: 16, type: 'enum', list: TYPE },
    { key: 'gwCurrent', header: 'GW מותקן',        width: 12, type: 'num', min: 0, optional: true },
    { key: 'gwTarget',  header: 'GW יעד 2035',     width: 12, type: 'num', min: 0, optional: true },
  ];
  const computedInitiativeHeaders = ['צעדי מדיניות (מחושב)', 'הושלמו (מחושב)', 'התקדמות ממוצעת % (מחושב)'];

  const idCol    = { key: 'initiative', header: 'שם המהלך', width: 28, type: 'ref' };

  const colsDetailKpis = [
    idCol,
    { key: 'label',    header: 'שם המדד',     width: 24, type: 'str' },
    { key: 'value',    header: 'ערך מוצג',    width: 16, type: 'str' },
    { key: 'sub',      header: 'טקסט משנה',   width: 34, type: 'str', optional: true },
    { key: 'progress', header: 'התקדמות (%)', width: 14, type: 'int', min: 0, max: 100, optional: true },
  ];
  const colsActions = [
    idCol,
    { key: 'status', header: 'סטטוס',       width: 18, type: 'enum', list: STATUS },
    { key: 'title',  header: 'צעד מדיניות', width: 62, type: 'str' },
    { key: 'pct',    header: 'התקדמות (%)', width: 14, type: 'int', min: 0, max: 100 },
  ];
  const colsMilestones = [
    idCol,
    { key: 'year',  header: 'שנה',     width: 10, type: 'int', min: 1900, max: 2200 },
    { key: 'state', header: 'מצב',     width: 14, type: 'enum', list: STATE },
    { key: 'label', header: 'אבן דרך', width: 52, type: 'str' },
  ];

  const colsTrajectory = [
    { key: 'year',       header: 'שנה',                      width: 10, type: 'int', min: 1900, max: 2200 },
    { key: 'historical', header: 'מגמה היסטורית (%)',        width: 22, type: 'num', optional: true },
    { key: 'target',     header: 'תוכנית מואצת (%)',         width: 22, type: 'num', optional: true },
    { key: 'trend',      header: 'המשך המגמה הנוכחית (%)',   width: 26, type: 'num', optional: true },
  ];
  const colsAnnual = [{ key: 'year', header: 'שנה', width: 10, type: 'int', min: 1900, max: 2200 }]
    .concat(TECHS.map(([k, n]) => ({ key: k, header: `${n} — בפועל (GW)`, width: 20, type: 'num', min: 0, optional: true })))
    .concat(TECHS.map(([k, n]) => ({ key: 'future_' + k, header: `${n} — תחזית (GW)`, width: 20, type: 'num', min: 0, optional: true })));

  const SETTINGS = [
    { group: 'מגמת נתח מתחדשות', label: 'שנה נוכחית',                         path: 'charts.trajectory.currentYear', type: 'int' },
    { group: 'מגמת נתח מתחדשות', label: 'נתח מתחדשות נוכחי (%)',              path: 'charts.trajectory.currentPct',  type: 'num' },
    { group: 'מגמת נתח מתחדשות', label: 'יעד 2035 — תוכנית מואצת (%)',        path: 'charts.trajectory.targetEnd',   type: 'num' },
    { group: 'מגמת נתח מתחדשות', label: 'צפי 2035 — המשך המגמה הנוכחית (%)', path: 'charts.trajectory.trendEnd',    type: 'num' },
    { group: 'קיבולת שנתית',     label: 'קצב התקנה נוכחי (GW/שנה)',           path: 'charts.annualCapacity.currentRate',  type: 'num' },
    { group: 'קיבולת שנתית',     label: 'קצב התקנה נדרש (GW/שנה)',            path: 'charts.annualCapacity.requiredRate', type: 'num' },
  ]
    .concat(TECHS.map(([k, n]) => ({ group: 'קיבולת שנתית', label: `קצב עתידי — ${n} (GW/שנה)`,
      path: `charts.annualCapacity.futureAnnual.${k}`, type: 'num' })))
    .concat(TECHS.map(([k, n]) => ({ group: 'קיבולת מותקנת היום', label: `${n} (MW)`,
      path: `charts.annualCapacity.installedCapacity.${k}`, type: 'num' })));

  // ── Small helpers ───────────────────────────────────────────────────────────

  const colLetter = (n) => {
    let s = '';
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  };
  const q = (name) => `'${name}'`;                       // quoted sheet name for formulas
  const label = (list, code) => { const e = list.find(x => x[0] === code); return e ? e[1] : code; };
  const getPath = (obj, p) => p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  const setPath = (obj, p, v) => {
    const keys = p.split('.');
    keys.slice(0, -1).reduce((o, k) => (o[k] = o[k] || {}), obj)[keys[keys.length - 1]] = v;
  };

  function hexToArgb(hex) {
    if (typeof hex !== 'string') return null;
    let h = hex.trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map(c => c + c).join('');
    return /^[0-9a-f]{6}$/i.test(h) ? 'FF' + h.toUpperCase() : null;
  }
  function contrastArgb(argb) {
    const r = parseInt(argb.slice(2, 4), 16), g = parseInt(argb.slice(4, 6), 16), b = parseInt(argb.slice(6, 8), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? 'FF1A1A18' : 'FFFFFFFF';
  }

  const thin = { style: 'thin', color: { argb: C.border } };
  const allBorders = { top: thin, left: thin, bottom: thin, right: thin };

  // ── Writing ─────────────────────────────────────────────────────────────────

  function newSheet(wb, name, tab, ncols, title, note) {
    const ws = wb.addWorksheet(name, {
      properties: { tabColor: { argb: tab } },
      views: [{ rightToLeft: true, state: 'frozen', ySplit: HDR, showGridLines: false }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
    });
    ws.mergeCells(1, 1, 1, Math.max(ncols, 2));
    const t = ws.getCell(1, 1);
    t.value = title;
    t.font = { name: 'Calibri', size: 16, bold: true, color: { argb: C.white } };
    t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.banner } };
    t.alignment = { vertical: 'middle', horizontal: 'right', readingOrder: 'rtl', indent: 1 };
    ws.getRow(1).height = 32;

    ws.mergeCells(2, 1, 2, Math.max(ncols, 2));
    const n = ws.getCell(2, 1);
    n.value = note;
    n.font = { name: 'Calibri', size: 10.5, italic: true, color: { argb: C.muted } };
    n.alignment = { vertical: 'middle', horizontal: 'right', readingOrder: 'rtl', wrapText: true, indent: 1 };
    ws.getRow(2).height = 34;
    ws.getRow(3).height = 8;
    return ws;
  }

  /**
   * rows: array of plain objects keyed by column key.
   * opts.group(row) → group id (rows of the same group share a band colour; a heavier line separates groups)
   * opts.refRange   → formula range of valid initiative ids (list validation on `ref` columns)
   * opts.lookup     → (rowNumber) => { formula, result } for `lookup` columns
   * opts.computed   → [{ header, width, formula(r,row), result(row) }] extra read-only columns on the left of the data
   */
  function writeTable(ws, columns, rows, opts = {}) {
    const computed = opts.computed || [];
    const all = columns.concat(computed.map(c => ({ ...c, type: 'computed', key: '_c' + c.header })));
    all.forEach((col, i) => { ws.getColumn(i + 1).width = col.width; });

    const hr = ws.getRow(HDR);
    hr.height = 26;
    all.forEach((col, i) => {
      const cell = hr.getCell(i + 1);
      cell.value = col.header;
      const ro = col.type === 'computed' || col.type === 'lookup';
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: ro ? C.text : C.white } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ro ? 'FFD6D5CE' : C.header } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true, readingOrder: 'rtl' };
      cell.border = allBorders;
    });
    if (!opts.noFilter) ws.autoFilter = { from: { row: HDR, column: 1 }, to: { row: HDR, column: all.length } };

    let prevGroup, groupIdx = -1;
    rows.forEach((row, ri) => {
      const r = HDR + 1 + ri;
      const wr = ws.getRow(r);
      let groupStart = false;
      if (opts.group) {
        const g = opts.group(row);
        if (g !== prevGroup) { groupIdx++; groupStart = ri > 0; prevGroup = g; }
      }
      const banded = opts.group ? groupIdx % 2 === 1 : ri % 2 === 1;

      all.forEach((col, ci) => {
        const cell = wr.getCell(ci + 1);
        const v = row[col.key];
        cell.font = { name: 'Calibri', size: 11, color: { argb: C.text } };
        cell.border = groupStart ? { ...allBorders, top: { style: 'medium', color: { argb: C.muted } } } : allBorders;
        if (banded) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.band } };
        const numeric = col.type === 'int' || col.type === 'num';
        cell.alignment = {
          vertical: 'middle', readingOrder: 'rtl', wrapText: true,
          horizontal: numeric || col.type === 'color' || col.type === 'enum' || col.type === 'ref' ? 'center' : 'right',
        };

        if (col.type === 'computed') {
          cell.value = { formula: col.formula(r, row), result: col.result(row) };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.computed } };
          cell.font = { name: 'Calibri', size: 11, italic: true, color: { argb: C.muted } };
          cell.alignment = { ...cell.alignment, horizontal: 'center' };
          return;
        }
        if (col.type === 'lookup') {
          cell.value = opts.lookup(r, row);
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.computed } };
          cell.font = { name: 'Calibri', size: 11, italic: true, color: { argb: C.muted } };
          return;
        }
        if (v == null || v === '') return;
        if (col.type === 'enum') {
          cell.value = label(col.list, v);
        } else if (col.type === 'color') {
          cell.value = v;
          const argb = hexToArgb(v);
          if (argb) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } };
            cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: contrastArgb(argb) } };
          }
        } else {
          cell.value = v;
          if (col.type === 'ref' && opts.refColors && opts.refColors[v]) {
            const { bg, fg } = opts.refColors[v];
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
            cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: fg } };
          }
        }
      });
    });

    // Validation + conditional formatting also cover the spare rows
    const first = HDR + 1, last = HDR + rows.length + SPARE;
    all.forEach((col, ci) => {
      const L = colLetter(ci + 1);
      const rule = col.type === 'enum' ? {
        type: 'list', allowBlank: true, formulae: ['"' + col.list.map(x => x[1]).join(',') + '"'],
        showErrorMessage: true, errorTitle: 'ערך לא תקין', error: 'בחרו ערך מהרשימה.',
      } : col.type === 'ref' && opts.refRange ? {
        type: 'list', allowBlank: true, formulae: [opts.refRange],
        showErrorMessage: true, errorTitle: 'מהלך לא קיים', error: 'בחרו מהלך מגיליון "' + S.initiatives + '".',
      } : col.type === 'int' ? {
        type: 'whole', operator: 'between', allowBlank: true, formulae: [col.min != null ? col.min : -1e9, col.max != null ? col.max : 1e9],
        showErrorMessage: true, errorTitle: 'ערך לא תקין', error: 'יש להזין מספר שלם' + (col.max != null ? ` בין ${col.min} ל-${col.max}` : '') + '.',
      } : col.type === 'num' ? {
        type: 'decimal', operator: 'between', allowBlank: true, formulae: [col.min != null ? col.min : -1e9, col.max != null ? col.max : 1e9],
        showErrorMessage: true, errorTitle: 'ערך לא תקין', error: 'יש להזין מספר' + (col.max != null ? ` בין ${col.min} ל-${col.max}` : '') + '.',
      } : null;
      if (rule) for (let r = first; r <= last; r++) ws.getCell(r, ci + 1).dataValidation = rule;

      if (col.type === 'enum' && col.list[0].length > 2) {
        ws.addConditionalFormatting({
          ref: `${L}${first}:${L}${last}`,
          rules: col.list.map(([, text, bg, fg], idx) => ({
            type: 'cellIs', operator: 'equal', formulae: ['"' + text + '"'], priority: idx + 1,
            style: { font: { bold: true, color: { argb: fg } }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: bg } } },
          })),
        });
      }
    });
    return { first, last };
  }

  const initiativeColors = (data) => Object.fromEntries(
    data.initiatives.map(i => [i.title, { bg: hexToArgb(i.iconBg) || C.band, fg: hexToArgb(i.iconColor) || C.text }]));

  function buildWorkbook(ExcelJS, data) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'לוח מעקב — אנרגיות מתחדשות 2035';
    wb.created = new Date();
    wb.title = 'לוח מעקב — אנרגיות מתחדשות 2035';

    const colors  = initiativeColors(data);
    const nInit   = data.initiatives.length;
    const refRange = `${q(S.initiatives)}!$A$${HDR + 1}:$A$${HDR + nInit + SPARE}`;

    const sheetsInfo = [
      [S.kpis,        'המדדים בראש מסך "מבט כולל" — כרטיסי ה-KPI.'],
      [S.tracks,      'פסי ההתקדמות של מסלול הקיבולת ליעד 2035 (מסך "מבט כולל").'],
      [S.initiatives, 'מהלכי-העל: שם, תת-כותרת, סוג ויעד GW. כל מהלך מקבל דף נושאי משלו.'],
      [S.detailKpis,  'כרטיסי המדדים בראש הדף של כל מהלך.'],
      [S.actions,     'צעדי המדיניות של כל מהלך — סטטוס ואחוז התקדמות.'],
      [S.milestones,  'ציר אבני הדרך בדף של כל מהלך.'],
      [S.trajectory,  'נתוני גרף "מפת הדרכים" — נתח האנרגיה המתחדשת לאורך השנים.'],
      [S.annual,      'נתוני הגרפים של הקיבולת השנתית והמצטברת (GW לכל סוג).'],
      [S.settings,    'פרמטרים כלליים של הגרפים: שנה נוכחית, קצבי התקנה, קיבולת מותקנת.'],
    ];

    // 1 ── README ──────────────────────────────────────────────────────────────
    {
      const ws = wb.addWorksheet(S.readme, {
        properties: { tabColor: { argb: C.banner } },
        views: [{ rightToLeft: true, showGridLines: false }],
        pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
      });
      ws.getColumn(1).width = 3; ws.getColumn(2).width = 26; ws.getColumn(3).width = 78;
      ws.mergeCells('A1:C1');
      const t = ws.getCell('A1');
      t.value = 'לוח מעקב — תוכנית אנרגיות מתחדשות 2035';
      t.font = { name: 'Calibri', size: 22, bold: true, color: { argb: C.white } };
      t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.banner } };
      t.alignment = { vertical: 'middle', horizontal: 'right', readingOrder: 'rtl', indent: 1 };
      ws.getRow(1).height = 52;
      ws.mergeCells('A2:C2');
      const sub = ws.getCell('A2');
      sub.value = `ייצוא נתונים מלא · ${new Date().toLocaleDateString('he-IL')}`;
      sub.font = { name: 'Calibri', size: 12, color: { argb: C.muted } };
      sub.alignment = { vertical: 'middle', horizontal: 'right', readingOrder: 'rtl', indent: 1 };
      ws.getRow(2).height = 24;

      let r = 4;
      const head = (text) => {
        ws.mergeCells(r, 2, r, 3);
        const c = ws.getCell(r, 2);
        c.value = text;
        c.font = { name: 'Calibri', size: 13, bold: true, color: { argb: C.white } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.header } };
        c.alignment = { vertical: 'middle', horizontal: 'right', readingOrder: 'rtl', indent: 1 };
        ws.getRow(r).height = 24;
        r++;
      };
      const line = (a, b, opts = {}) => {
        const ca = ws.getCell(r, 2), cb = ws.getCell(r, 3);
        ca.value = a; cb.value = b;
        ca.font = { name: 'Calibri', size: 11, bold: true, color: { argb: C.text } };
        cb.font = { name: 'Calibri', size: 11, color: { argb: C.text } };
        for (const c of [ca, cb]) {
          c.alignment = { vertical: 'middle', horizontal: 'right', readingOrder: 'rtl', wrapText: true, indent: 1 };
          c.border = { bottom: thin };
          if (opts.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opts.fill } };
        }
        if (opts.link) { ca.value = { text: a, hyperlink: `#'${opts.link}'!A1` }; ca.font = { name: 'Calibri', size: 11, bold: true, underline: true, color: { argb: 'FF185FA5' } }; }
        ws.getRow(r).height = opts.height || 22;
        r++;
      };

      head('איך עובדים עם הקובץ');
      line('עריכה', 'ערכו את התאים בגיליונות ושמרו. ניתן להעלות את הקובץ חזרה דרך תפריט ☰ ← "ייבוא מאקסל" — הנתונים בלוח יוחלפו בנתוני הקובץ.', { height: 36 });
      line('מבנה', 'אין לשנות את שמות הגיליונות ואת כותרות העמודות (שורה 4) — לפיהם הלוח מזהה את הנתונים. מותר להוסיף ולמחוק שורות.', { height: 36 });
      line('עמודות מחושבות', 'עמודות באפור-נטוי ("מחושב") הן נוסחאות לצפייה בלבד; הלוח מחשב אותן בעצמו והן אינן מיובאות.');
      line('מהלך חדש', 'כדי להוסיף מהלך: הוסיפו שורה בגיליון "' + S.initiatives + '" ואחריה צעדים, מדדים ואבני דרך בגיליונות המתאימים עם אותו שם מהלך.', { height: 36 });
      line('אייקונים וצבעים', 'האייקונים והצבעים אינם בקובץ — הם נשמרים בלוח לפי שם המהלך (או שם המדד), ומהלך חדש מקבל אייקון וצבעים אוטומטית.');
      r++;

      head('הגיליונות בקובץ');
      for (const [name, desc] of sheetsInfo) line(name, desc, { link: name });
      r++;

      head('מקרא סטטוסים');
      for (const [, text, bg, fg] of STATUS) {
        const ca = ws.getCell(r, 2);
        ca.value = text;
        ca.font = { name: 'Calibri', size: 11, bold: true, color: { argb: fg } };
        ca.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        ca.alignment = { vertical: 'middle', horizontal: 'center', readingOrder: 'rtl' };
        ca.border = allBorders;
        ws.getRow(r).height = 20;
        r++;
      }
    }

    // 2 ── Dashboard KPIs ──────────────────────────────────────────────────────
    {
      const ws = newSheet(wb, S.kpis, 'FF639922', colsKpis.length, 'מדדי מפתח — מבט כולל',
        'כרטיסי ה-KPI בראש מסך "מבט כולל". "התקדמות" אופציונלית — בלעדיה הכרטיס מוצג בלי פס התקדמות. הצבעים נשמרים בלוח ואינם נערכים כאן.');
      writeTable(ws, colsKpis, data.dashboard.kpis);
    }

    // 3 ── Capacity tracks ─────────────────────────────────────────────────────
    {
      const tracks = data.dashboard.capacityTracks;
      const n = Math.max(3, ...tracks.map(t => t.fills.length));
      const cols = trackBase.concat(trackFillCols(n));
      const rows = tracks.map(t => {
        const row = { label: t.label, capval: t.capval, target: t.target };
        t.fills.forEach((f, i) => { row['l' + (i + 1)] = f.left; row['w' + (i + 1)] = f.width; });
        return row;
      });
      const ws = newSheet(wb, S.tracks, 'FFBA7517', cols.length, 'מסלולי קיבולת — יעד 26 GW ב-2035',
        'כל מסלול הוא פס אחד. מילוי = קטע צבעוני בפס: צבעי המילוי נשמרים בלוח ואינם נערכים כאן. "התחלה" ו"רוחב" באחוזים מרוחב הפס (0–100). "סימון יעד" — מיקום קו היעד. אפשר להשאיר מילויים ריקים.');
      writeTable(ws, cols, rows);
    }

    // 4 ── Initiatives ─────────────────────────────────────────────────────────
    {
      const ws = newSheet(wb, S.initiatives, 'FF378ADD', colsInitiatives.length + 3, 'מהלכי-על',
        'כל שורה היא מהלך-על ודף נושאי משלו. "שם המהלך" הוא גם המפתח שבו הגיליונות האחרים מתייחסים למהלך — שם ייחודי; שינוי שם כאן מחייב לשנות אותו גם בשאר הגיליונות, ומהלך עם שם חדש ייחשב למהלך חדש (אייקון וצבעים נקבעים אוטומטית). הסדר כאן הוא סדר התפריט. GW מותקן/יעד נדרשים רק בסוג "הספק (GW)".');
      const aCol = (c) => `${q(S.actions)}!$${c}:$${c}`;
      const stat = (i) => {
        const done = i.actions.filter(a => a.status === 'done').length;
        const avg = i.actions.length ? Math.round(i.actions.reduce((s, a) => s + a.pct, 0) / i.actions.length) : 0;
        return { total: i.actions.length, done, avg };
      };
      writeTable(ws, colsInitiatives, data.initiatives, {
        computed: [
          { header: computedInitiativeHeaders[0], width: 16, formula: (r) => `COUNTIF(${aCol('A')},A${r})`,                     result: (i) => stat(i).total },
          { header: computedInitiativeHeaders[1], width: 14, formula: (r) => `COUNTIFS(${aCol('A')},A${r},${aCol('B')},"${label(STATUS, 'done')}")`, result: (i) => stat(i).done },
          { header: computedInitiativeHeaders[2], width: 20, formula: (r) => `IFERROR(ROUND(AVERAGEIF(${aCol('A')},A${r},${aCol('D')}),0),0)`,       result: (i) => stat(i).avg },
        ],
      });
    }

    // 5-7 ── Per-initiative sheets (flattened) ─────────────────────────────────
    const flat = (key) => data.initiatives.flatMap(i => i[key].map(x => ({ ...x, initiative: i.title })));
    const group = (row) => row.initiative;
    const common = { group, refRange, refColors: colors };

    {
      const ws = newSheet(wb, S.detailKpis, 'FF7F77DD', colsDetailKpis.length, 'מדדי מהלך',
        'ארבעת הכרטיסים בראש הדף של כל מהלך. בחרו את המהלך (לפי שמו) ברשימה בעמודה הראשונה. סדר השורות הוא סדר הכרטיסים.');
      writeTable(ws, colsDetailKpis, flat('detailKpis'), common);
    }
    {
      const ws = newSheet(wb, S.actions, 'FF1D9E75', colsActions.length, 'צעדי מדיניות',
        'רשימת הצעדים של כל מהלך. סטטוס נבחר מרשימה; התקדמות באחוזים (0–100). סדר השורות הוא סדר ההצגה בדף. ההתקדמות הממוצעת וספירת הצעדים מחושבות מכאן אוטומטית.');
      writeTable(ws, colsActions, flat('actions'), common);
    }
    {
      const ws = newSheet(wb, S.milestones, 'FFD4537E', colsMilestones.length, 'אבני דרך',
        'ציר הזמן בדף של כל מהלך. מצב "הושלם" מוצג בצבע המהלך, "עתידי" כנקודה ריקה.');
      writeTable(ws, colsMilestones, flat('milestones'), common);
    }

    // 8 ── Trajectory ──────────────────────────────────────────────────────────
    {
      const tr = data.charts.trajectory;
      const rows = tr.years.map((y, i) => ({ year: y, historical: tr.historical[i], target: tr.target[i], trend: tr.trend[i] }));
      const ws = newSheet(wb, S.trajectory, 'FF4A90D9', colsTrajectory.length, 'מפת הדרכים — נתח אנרגיה מתחדשת (%)',
        'נתוני הגרף "עבר ← הווה ← עתיד". תא ריק = אין נתון לשנה זו (הקו לא יצויר שם).');
      writeTable(ws, colsTrajectory, rows);
    }

    // 9 ── Annual capacity ─────────────────────────────────────────────────────
    {
      const ac = data.charts.annualCapacity;
      const rows = ac.years.map((y, i) => {
        const row = { year: y };
        for (const [k] of TECHS) { row[k] = ac[k][i]; row['future_' + k] = ac['future_' + k][i]; }
        return row;
      });
      const ws = newSheet(wb, S.annual, 'FFBA7517', colsAnnual.length, 'קיבולת שנתית מותקנת לפי סוג (GW)',
        '"בפועל" = קיבולת שהותקנה בשנה; "תחזית" = הקיבולת הצפויה בשנים הבאות. תא ריק = אין נתון.');
      writeTable(ws, colsAnnual, rows);
    }

    // 10 ── Settings ───────────────────────────────────────────────────────────
    {
      const cols = [
        { key: 'group', header: 'קבוצה',      width: 24, type: 'str' },
        { key: 'label', header: 'פרמטר',      width: 44, type: 'str' },
        { key: 'value', header: 'ערך',        width: 16, type: 'num' },
        { key: 'path',  header: 'מפתח טכני',  width: 44, type: 'str' },
      ];
      const rows = SETTINGS.map(s => ({ group: s.group, label: s.label, value: getPath(data, s.path), path: s.path }));
      const ws = newSheet(wb, S.settings, 'FF888780', cols.length, 'הגדרות גרפים',
        'ערכו רק את עמודת "ערך". "מפתח טכני" משמש לזיהוי הפרמטר בעת ייבוא — אל תשנו אותו.');
      writeTable(ws, cols, rows, { group: (r) => r.group, noFilter: true });
      // keep the technical key column visibly read-only-ish
      for (let r = HDR + 1; r <= HDR + rows.length; r++) {
        ws.getCell(r, 4).font = { name: 'Consolas', size: 10, color: { argb: C.muted } };
        ws.getCell(r, 4).alignment = { horizontal: 'left', vertical: 'middle' };
      }
    }

    return wb;
  }

  // ── Reading ─────────────────────────────────────────────────────────────────

  function cellValue(cell) {
    let v = cell.value;
    if (v == null) return null;
    if (v instanceof Date) return v;
    if (typeof v === 'object') {
      if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
      if ('result' in v) { v = v.result; return v == null || (typeof v === 'object' && !(v instanceof Date)) ? null : v; }
      if ('text' in v) return typeof v.text === 'object' && v.text && Array.isArray(v.text.richText) ? v.text.richText.map(t => t.text).join('') : v.text;
      return null;
    }
    return v;
  }
  const toStr = (v) => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());
  function toNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
    if (typeof v === 'string') {
      const s = v.trim().replace(/%$/, '').replace(',', '.');
      if (s !== '' && !Number.isNaN(Number(s))) return Number(s);
    }
    return NaN;
  }

  function locateHeader(ws, required) {
    for (let r = 1; r <= 12; r++) {
      const map = {};
      const row = ws.getRow(r);
      row.eachCell({ includeEmpty: false }, (cell, c) => { const t = toStr(cellValue(cell)); if (t) map[t] = c; });
      if (required.every(h => map[h] != null)) return { row: r, map };
    }
    return null;
  }

  /** Read the rows under a located header into plain objects; push Hebrew errors. */
  function readRows(ws, columns, hdr, errors) {
    const rows = [];
    const last = ws.actualRowCount ? Math.max(ws.rowCount, ws.actualRowCount) : ws.rowCount;
    for (let r = hdr.row + 1; r <= last; r++) {
      const wr = ws.getRow(r);
      const raw = {};
      let any = false;
      for (const col of columns) {
        const c = hdr.map[col.header];
        if (!c || col.type === 'lookup') continue;
        const v = cellValue(wr.getCell(c));
        raw[col.key] = v;
        if (toStr(v) !== '') any = true;
      }
      if (!any) continue;

      const out = { _row: r };
      const err = (col, msg) => errors.push(`גיליון "${ws.name}", שורה ${r}, עמודה "${col.header}": ${msg}`);
      for (const col of columns) {
        if (col.type === 'lookup' || (!hdr.map[col.header] && col.optional)) continue;
        const v = raw[col.key];
        const s = toStr(v);
        let val;
        if (s === '') {
          if (!col.optional) err(col, 'ערך חסר.');
          continue;
        }
        switch (col.type) {
          case 'str': case 'ref': val = s; break;
          case 'int': case 'num': {
            const n = toNum(v);
            if (Number.isNaN(n)) { err(col, `"${s}" אינו מספר.`); break; }
            if (col.type === 'int' && !Number.isInteger(n)) { err(col, `"${s}" אינו מספר שלם.`); break; }
            if ((col.min != null && n < col.min) || (col.max != null && n > col.max)) {
              err(col, col.max != null ? `הערך ${n} אינו בין ${col.min} ל-${col.max}.` : `הערך ${n} קטן מהמינימום (${col.min}).`); break;
            }
            val = n; break;
          }
          case 'color': {
            const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
            if (!m) err(col, `"${s}" אינו קוד צבע תקין (למשל #378ADD).`); else val = '#' + m[1];
            break;
          }
          case 'enum': {
            const e = col.list.find(x => x[1] === s || x[0] === s);
            if (!e) err(col, `"${s}" אינו ערך מוכר. ערכים אפשריים: ${col.list.map(x => x[1]).join(', ')}.`); else val = e[0];
            break;
          }
        }
        if (val !== undefined) out[col.key] = val;
      }
      rows.push(out);
    }
    return rows;
  }

  function parseWorkbook(wb, existing) {
    const errors = [];
    const old = existing || {};
    const oldKpis   = (old.dashboard && old.dashboard.kpis) || [];
    const oldTracks = (old.dashboard && old.dashboard.capacityTracks) || [];
    const oldInits  = old.initiatives || [];
    // Colour of the previous item with the same label, else the one at the same position
    const keepColor = (list, label, idx) => {
      const m = list.find(x => x.label === label) || list[idx];
      return m && m.color ? m.color : undefined;
    };
    const sheet = (name) => {
      const ws = wb.getWorksheet(name);
      if (!ws) errors.push(`חסר גיליון בשם "${name}".`);
      return ws;
    };
    /** Locate header + read rows for a sheet with fixed columns. */
    const table = (name, columns) => {
      const ws = sheet(name);
      if (!ws) return [];
      const required = columns.filter(c => !c.optional && c.type !== 'lookup').map(c => c.header);
      const hdr = locateHeader(ws, required);
      if (!hdr) {
        errors.push(`בגיליון "${name}" לא נמצאה שורת כותרות תקינה (חסרות כותרות: ${required.join(', ')}).`);
        return [];
      }
      return readRows(ws, columns, hdr, errors);
    };

    const strip = (rows) => rows.map(({ _row, ...r }) => r);
    const dropEmpty = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

    // Dashboard KPIs
    const kpis = table(S.kpis, colsKpis).map((r, i) => dropEmpty({
      label: r.label, value: r.value, sub: r.sub !== undefined ? r.sub : '', progress: r.progress,
      color: keepColor(oldKpis, r.label, i),
    }));

    // Capacity tracks (variable number of fill groups)
    const capacityTracks = [];
    {
      const ws = sheet(S.tracks);
      if (ws) {
        const required = trackBase.map(c => c.header);
        const hdr = locateHeader(ws, required);
        if (!hdr) errors.push(`בגיליון "${S.tracks}" לא נמצאה שורת כותרות תקינה (חסרות כותרות: ${required.join(', ')}).`);
        else {
          let n = 0;
          for (const h of Object.keys(hdr.map)) { const m = FILL_RE.exec(h); if (m) n = Math.max(n, Number(m[1])); }
          for (const [ti, r] of readRows(ws, trackBase.concat(trackFillCols(n)), hdr, errors).entries()) {
            const prev = oldTracks.find(t => t.label === r.label) || oldTracks[ti] || {};
            const fills = [];
            for (let i = 1; i <= n; i++) {
              const l = r['l' + i], w = r['w' + i];
              if (l === undefined && w === undefined) continue;
              if (l === undefined || w === undefined) {
                errors.push(`גיליון "${S.tracks}", שורה ${r._row}: מילוי ${i} חלקי — יש למלא התחלה ורוחב (או להשאיר ריק).`);
                continue;
              }
              const pf = (prev.fills || [])[fills.length];
              fills.push({ left: l, width: w, color: pf ? pf.color : DEFAULT_FILLS[Math.min(fills.length, DEFAULT_FILLS.length - 1)] });
            }
            capacityTracks.push({ label: r.label, fills, target: r.target, capval: r.capval });
          }
        }
      }
    }

    // Initiatives
    // Identified by name; id / icon / colours come from the current data (or defaults for a new initiative)
    const initiatives = [];
    const byId = {};     // keyed by initiative name, as written in the workbook
    const usedIds = new Set(oldInits.map(i => i.id));
    let fresh = 0;
    for (const r of table(S.initiatives, colsInitiatives)) {
      if (r.title === undefined) continue;
      if (byId[r.title]) { errors.push(`גיליון "${S.initiatives}", שורה ${r._row}: השם "${r.title}" מופיע יותר מפעם אחת.`); continue; }
      let prev = oldInits.find(i => i.title === r.title);
      if (!prev) {
        let id;
        do { fresh++; id = 'initiative-' + fresh; } while (usedIds.has(id));
        usedIds.add(id);
        const [iconBg, iconColor, color] = DEFAULT_PALETTE[(initiatives.length) % DEFAULT_PALETTE.length];
        prev = { id, icon: DEFAULT_ICON, iconBg, iconColor, color };
      }
      const init = { id: prev.id, title: r.title, subtitle: r.subtitle, icon: prev.icon, iconBg: prev.iconBg, iconColor: prev.iconColor, color: prev.color, type: r.type };
      if (r.type === 'gw') {
        if (r.gwCurrent === undefined || r.gwTarget === undefined) {
          errors.push(`גיליון "${S.initiatives}", שורה ${r._row}: מהלך מסוג "${label(TYPE, 'gw')}" דורש "GW מותקן" ו-"GW יעד 2035".`);
        } else { init.gwCurrent = r.gwCurrent; init.gwTarget = r.gwTarget; }
      }
      Object.assign(init, { detailKpis: [], actions: [], milestones: [] });
      init._prev = prev;
      byId[r.title] = init;
      initiatives.push(init);
    }

    const attach = (name, columns, target, pick) => {
      for (const r of table(name, columns)) {
        if (r.initiative === undefined) continue;
        const init = byId[r.initiative];
        if (!init) { errors.push(`גיליון "${name}", שורה ${r._row}: המהלך "${r.initiative}" לא מוגדר בגיליון "${S.initiatives}".`); continue; }
        init[target].push(pick(r, init));
      }
    };
    attach(S.detailKpis, colsDetailKpis, 'detailKpis', (r, init) => dropEmpty({
      label: r.label, value: r.value, sub: r.sub !== undefined ? r.sub : '', progress: r.progress,
      color: keepColor(init._prev.detailKpis || [], r.label, init.detailKpis.length),
    }));
    attach(S.actions, colsActions, 'actions', r => ({ status: r.status, title: r.title, pct: r.pct }));
    attach(S.milestones, colsMilestones, 'milestones', r => ({ year: r.year, state: r.state, label: r.label }));
    for (const i of initiatives) {
      delete i._prev;
      if (!i.actions.length) errors.push(`למהלך "${i.title}" אין אף צעד מדיניות בגיליון "${S.actions}".`);
    }

    // Charts
    const charts = { trajectory: {}, annualCapacity: {} };
    const series = (rows, keys) => {
      const out = { years: rows.map(r => r.year) };
      for (const k of keys) out[k] = rows.map(r => (r[k] === undefined ? null : r[k]));
      return out;
    };
    Object.assign(charts.trajectory, series(table(S.trajectory, colsTrajectory), ['historical', 'target', 'trend']));
    Object.assign(charts.annualCapacity,
      series(table(S.annual, colsAnnual), TECHS.map(t => t[0]).concat(TECHS.map(t => 'future_' + t[0]))));

    {
      const ws = sheet(S.settings);
      if (ws) {
        const hdr = locateHeader(ws, ['מפתח טכני', 'ערך']);
        if (!hdr) errors.push(`בגיליון "${S.settings}" לא נמצאה שורת כותרות תקינה (חסרות כותרות: מפתח טכני, ערך).`);
        else {
          const found = {};
          for (let r = hdr.row + 1; r <= ws.rowCount; r++) {
            const key = toStr(cellValue(ws.getRow(r).getCell(hdr.map['מפתח טכני'])));
            if (key) found[key] = { r, v: cellValue(ws.getRow(r).getCell(hdr.map['ערך'])) };
          }
          for (const s of SETTINGS) {
            const f = found[s.path];
            if (!f || toStr(f.v) === '') { errors.push(`בגיליון "${S.settings}" חסר ערך עבור "${s.label}".`); continue; }
            const n = toNum(f.v);
            if (Number.isNaN(n) || (s.type === 'int' && !Number.isInteger(n))) {
              errors.push(`גיליון "${S.settings}", שורה ${f.r}: הערך של "${s.label}" חייב להיות ${s.type === 'int' ? 'מספר שלם' : 'מספר'}.`);
              continue;
            }
            setPath({ charts }, s.path, n);
          }
        }
      }
    }

    const data = { dashboard: { kpis, capacityTracks }, charts, initiatives };
    return { data, errors };
  }

  return { buildWorkbook, parseWorkbook, SHEETS: S, STATUS, STATE, TYPE, TECHS, SETTINGS };
});
