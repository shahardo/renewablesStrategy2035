const ExcelJS = require('exceljs');
const IO = require('../public/excel-io');
const { validateData } = require('../lib/validateData');
const data = require('../data/data.json');

async function roundTrip(mutate, existing = data) {
  const wb = IO.buildWorkbook(ExcelJS, data);
  const buf = await wb.xlsx.writeBuffer();
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(buf);
  if (mutate) mutate(loaded);
  return IO.parseWorkbook(loaded, existing);
}

describe('Excel export', () => {
  test('creates one sheet per data area, README first, all RTL', () => {
    const wb = IO.buildWorkbook(ExcelJS, data);
    expect(wb.worksheets.map(w => w.name)).toEqual(Object.values(IO.SHEETS));
    for (const ws of wb.worksheets) expect(ws.views[0].rightToLeft).toBe(true);
  });

  test('actions sheet holds every action of every initiative', () => {
    const wb = IO.buildWorkbook(ExcelJS, data);
    const total = data.initiatives.reduce((n, i) => n + i.actions.length, 0);
    const ws = wb.getWorksheet(IO.SHEETS.actions);
    // header at row 4, data below
    let rows = 0;
    ws.eachRow((row, n) => { if (n > 4 && row.getCell(3).value) rows++; });
    expect(rows).toBe(total);
  });
});

describe('Excel export → import', () => {
  test('is loss-less for the live data', async () => {
    const { data: out, errors } = await roundTrip();
    expect(errors).toEqual([]);
    expect(JSON.parse(JSON.stringify(out))).toEqual(data);
    expect(validateData(out)).toEqual([]);
  });

  test('edits made in Excel come through (status label, percent, new KPI text)', async () => {
    const { data: out, errors } = await roundTrip(wb => {
      const a = wb.getWorksheet(IO.SHEETS.actions);
      a.getCell(5, 2).value = 'טרם החל';
      a.getCell(5, 4).value = 7;
      wb.getWorksheet(IO.SHEETS.kpis).getCell(5, 2).value = '99 GW';
    });
    expect(errors).toEqual([]);
    expect(out.initiatives[0].actions[0]).toMatchObject({ status: 'none', pct: 7 });
    expect(out.dashboard.kpis[0].value).toBe('99 GW');
  });

  test('a row added for a new initiative is picked up', async () => {
    const { data: out, errors } = await roundTrip(wb => {
      const init = wb.getWorksheet(IO.SHEETS.initiatives);
      const r = init.getRow(5 + data.initiatives.length);
      ['מהלך חדש', 'תת', 'תשתית מאפשרת'].forEach((v, i) => { r.getCell(i + 1).value = v; });
      const act = wb.getWorksheet(IO.SHEETS.actions);
      const total = data.initiatives.reduce((n, i) => n + i.actions.length, 0);
      const ar = act.getRow(5 + total);
      ['מהלך חדש', 'בביצוע', 'צעד ראשון', 50].forEach((v, i) => { ar.getCell(i + 1).value = v; });
    });
    expect(errors).toEqual([]);
    const added = out.initiatives.find(i => i.title === 'מהלך חדש');
    expect(added.id).toMatch(/^initiative-\d+$/);
    expect(added.icon).toBe('ti-bolt');
    expect(added.type).toBe('infra');
    expect(added.gwCurrent).toBeUndefined();
    expect(added.actions).toEqual([{ status: 'progress', title: 'צעד ראשון', pct: 50 }]);
    expect(validateData(out)).toEqual([]);
  });

  test('reports readable errors for bad cells', async () => {
    const { errors } = await roundTrip(wb => {
      const a = wb.getWorksheet(IO.SHEETS.actions);
      a.getCell(5, 4).value = 'abc';
      a.getCell(6, 2).value = 'לא קיים';
      a.getCell(7, 1).value = 'ghost';
      wb.getWorksheet(IO.SHEETS.kpis).getCell(5, 4).value = 150;
    });
    expect(errors.length).toBe(4);
    expect(errors.join('\n')).toMatch(/"abc" אינו מספר/);
    expect(errors.join('\n')).toMatch(/"לא קיים" אינו ערך מוכר/);
    expect(errors.join('\n')).toMatch(/"ghost" לא מוגדר/);
    expect(errors.join('\n')).toMatch(/150 אינו בין 0 ל-100/);
  });

  test('reports a missing sheet', async () => {
    const { errors } = await roundTrip(wb => wb.removeWorksheet(wb.getWorksheet(IO.SHEETS.milestones).id));
    expect(errors).toEqual([`חסר גיליון בשם "${IO.SHEETS.milestones}".`]);
  });
});

describe('Excel has no id / icon / colour columns', () => {
  test('no sheet exposes them', () => {
    const wb = IO.buildWorkbook(ExcelJS, data);
    const banned = /צבע|אייקון|מזהה|\(id\)/;
    for (const ws of wb.worksheets) {
      if (ws.name === IO.SHEETS.readme || ws.name === IO.SHEETS.settings) continue;
      const hdr = ws.getRow(4).values.filter(Boolean).map(String);
      expect(hdr.filter(h => banned.test(h))).toEqual([]);
    }
  });

  test('a renamed row is a new initiative; matched ones keep their id and colours', async () => {
    const { data: out, errors } = await roundTrip(wb => {
      wb.getWorksheet(IO.SHEETS.initiatives).getCell(5, 1).value = 'שם אחר';
    });
    expect(out.initiatives[1]).toEqual(data.initiatives[1]);
    expect(out.initiatives[0].id).not.toBe(data.initiatives[0].id);
    expect(errors.join('\n')).toMatch(/"מיצוי דו-שימוש" לא מוגדר/);
  });

  test('without existing data, defaults are used and the result is valid', async () => {
    const { data: out } = await roundTrip(null, null);
    expect(validateData(out)).toEqual([]);
  });
});

describe('validateData', () => {
  const clone = () => JSON.parse(JSON.stringify(data));

  test('accepts the live data', () => expect(validateData(data)).toEqual([]));
  test('rejects non-objects and missing sections', () => {
    expect(validateData(null).length).toBe(1);
    expect(validateData({}).length).toBe(1);
  });
  test('rejects bad status, colour, pct, duplicate id, and an initiative without actions', () => {
    const d = clone();
    d.initiatives[0].actions[0].status = 'bogus';
    d.initiatives[0].color = 'url(javascript:alert(1))';
    d.initiatives[1].actions[0].pct = 101;
    d.initiatives[2].id = d.initiatives[3].id;
    d.initiatives[4].actions = [];
    expect(validateData(d).length).toBeGreaterThanOrEqual(5);
  });
  test('rejects series whose length does not match the years', () => {
    const d = clone();
    d.charts.annualCapacity.dualuse.pop();
    expect(validateData(d).join()).toMatch(/dualuse/);
  });
});
