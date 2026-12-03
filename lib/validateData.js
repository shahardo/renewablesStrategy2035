'use strict';

// Structural validation of a full data.json document (used before an import
// overwrites the live data). Returns an array of Hebrew error strings — empty when valid.

const HEX    = /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/;
const ID     = /^[a-z0-9][a-z0-9-]{0,40}$/;
const ICON   = /^ti-[a-z0-9-]{1,60}$/;
const STATUS = ['done', 'progress', 'early', 'none'];
const STATE  = ['done', 'future'];
const TYPES  = ['gw', 'infra'];
const TECHS  = ['dualuse', 'landsystems', 'agrovoltaics', 'technologies'];
const MAX_STR = 500;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function validateData(d) {
  const errors = [];
  const add = (msg) => { if (errors.length < 50) errors.push(msg); };

  const str = (v, where, { allowEmpty = false } = {}) => {
    if (typeof v !== 'string') return add(`${where}: חייב להיות טקסט.`);
    if (!allowEmpty && v.trim() === '') return add(`${where}: ערך חסר.`);
    if (v.length > MAX_STR) add(`${where}: ארוך מדי (מעל ${MAX_STR} תווים).`);
  };
  const num = (v, where, min, max) => {
    if (!isNum(v)) return add(`${where}: חייב להיות מספר.`);
    if ((min != null && v < min) || (max != null && v > max)) add(`${where}: הערך ${v} מחוץ לטווח.`);
  };
  const hex = (v, where) => { if (typeof v !== 'string' || !HEX.test(v)) add(`${where}: קוד צבע לא תקין.`); };

  if (!isObj(d)) return ['המסמך אינו אובייקט נתונים תקין.'];
  if (!isObj(d.dashboard) || !isObj(d.charts) || !Array.isArray(d.initiatives)) {
    return ['חסרים חלקים מרכזיים בנתונים (dashboard / charts / initiatives).'];
  }

  // ── dashboard ──────────────────────────────────────────────────────────────
  const { kpis, capacityTracks } = d.dashboard;
  const kpiList = (list, where) => {
    if (!Array.isArray(list)) return add(`${where}: חייב להיות מערך.`);
    list.forEach((k, i) => {
      const w = `${where} #${i + 1}`;
      if (!isObj(k)) return add(`${w}: לא תקין.`);
      str(k.label, `${w} — שם`); str(k.value, `${w} — ערך`); str(k.sub, `${w} — טקסט משנה`, { allowEmpty: true });
      if (k.progress != null) num(k.progress, `${w} — התקדמות`, 0, 100);
      if (k.color != null) hex(k.color, `${w} — צבע`);
    });
  };
  kpiList(kpis, 'מדדי מפתח');

  if (!Array.isArray(capacityTracks)) add('מסלולי קיבולת: חייב להיות מערך.');
  else capacityTracks.forEach((t, i) => {
    const w = `מסלול קיבולת #${i + 1}`;
    if (!isObj(t)) return add(`${w}: לא תקין.`);
    str(t.label, `${w} — שם`); str(t.capval, `${w} — טקסט`); num(t.target, `${w} — יעד`, 0, 100);
    if (!Array.isArray(t.fills)) return add(`${w} — מילויים: חייב להיות מערך.`);
    t.fills.forEach((f, j) => {
      if (!isObj(f)) return add(`${w} מילוי ${j + 1}: לא תקין.`);
      num(f.left, `${w} מילוי ${j + 1} — התחלה`, 0, 100);
      num(f.width, `${w} מילוי ${j + 1} — רוחב`, 0, 100);
      hex(f.color, `${w} מילוי ${j + 1} — צבע`);
    });
  });

  // ── initiatives ────────────────────────────────────────────────────────────
  if (d.initiatives.length === 0) add('חייב להיות לפחות מהלך אחד.');
  const seen = new Set();
  d.initiatives.forEach((i, idx) => {
    if (!isObj(i)) return add(`מהלך #${idx + 1}: לא תקין.`);
    const w = `מהלך "${typeof i.id === 'string' ? i.id : '#' + (idx + 1)}"`;
    if (typeof i.id !== 'string' || !ID.test(i.id)) add(`${w}: מזהה חייב להיות באנגלית קטנה, ספרות ומקפים בלבד.`);
    else if (seen.has(i.id)) add(`${w}: מזהה כפול.`);
    else seen.add(i.id);
    str(i.title, `${w} — שם`); str(i.subtitle, `${w} — תת-כותרת`, { allowEmpty: true });
    if (typeof i.icon !== 'string' || !ICON.test(i.icon)) add(`${w} — אייקון: חייב להתחיל ב-"ti-" (למשל ti-building).`);
    hex(i.iconBg, `${w} — צבע רקע אייקון`); hex(i.iconColor, `${w} — צבע אייקון`); hex(i.color, `${w} — צבע ראשי`);
    if (!TYPES.includes(i.type)) add(`${w} — סוג: חייב להיות gw או infra.`);
    if (i.type === 'gw') { num(i.gwCurrent, `${w} — GW מותקן`, 0); num(i.gwTarget, `${w} — GW יעד`, 0); }
    kpiList(i.detailKpis, `${w} — מדדי מהלך`);
    if (!Array.isArray(i.actions) || i.actions.length === 0) add(`${w}: חייב להיות לפחות צעד מדיניות אחד.`);
    else i.actions.forEach((a, j) => {
      const aw = `${w} — צעד ${j + 1}`;
      if (!isObj(a)) return add(`${aw}: לא תקין.`);
      if (!STATUS.includes(a.status)) add(`${aw} — סטטוס לא תקין.`);
      str(a.title, `${aw} — כותרת`); num(a.pct, `${aw} — אחוז`, 0, 100);
    });
    if (!Array.isArray(i.milestones)) add(`${w} — אבני דרך: חייב להיות מערך.`);
    else i.milestones.forEach((m, j) => {
      const mw = `${w} — אבן דרך ${j + 1}`;
      if (!isObj(m)) return add(`${mw}: לא תקין.`);
      num(m.year, `${mw} — שנה`, 1900, 2200);
      if (!STATE.includes(m.state)) add(`${mw} — מצב לא תקין.`);
      str(m.label, `${mw} — תיאור`);
    });
  });

  // ── charts ─────────────────────────────────────────────────────────────────
  const series = (obj, keys, where) => {
    if (!isObj(obj)) return add(`${where}: חסר.`);
    if (!Array.isArray(obj.years) || obj.years.length === 0) return add(`${where} — שנים: חסר.`);
    obj.years.forEach((y, i) => { if (!isNum(y)) add(`${where} — שנה #${i + 1}: לא מספר.`); });
    for (const k of keys) {
      const arr = obj[k];
      if (!Array.isArray(arr) || arr.length !== obj.years.length) { add(`${where} — ${k}: מספר הערכים חייב להתאים למספר השנים.`); continue; }
      arr.forEach((v, i) => { if (v !== null && !isNum(v)) add(`${where} — ${k} #${i + 1}: לא מספר.`); });
    }
  };
  const tr = d.charts.trajectory, ac = d.charts.annualCapacity;
  series(tr, ['historical', 'target', 'trend'], 'מגמת נתח מתחדשות');
  if (isObj(tr)) for (const k of ['currentYear', 'currentPct', 'targetEnd', 'trendEnd']) num(tr[k], `מגמת נתח מתחדשות — ${k}`);
  series(ac, TECHS.concat(TECHS.map(t => 'future_' + t)), 'קיבולת שנתית');
  if (isObj(ac)) {
    num(ac.currentRate, 'קיבולת שנתית — currentRate', 0); num(ac.requiredRate, 'קיבולת שנתית — requiredRate', 0);
    for (const group of ['futureAnnual', 'installedCapacity']) {
      if (!isObj(ac[group])) { add(`קיבולת שנתית — ${group}: חסר.`); continue; }
      for (const t of TECHS) num(ac[group][t], `קיבולת שנתית — ${group}.${t}`, 0);
    }
  }

  return errors;
}

module.exports = { validateData };
