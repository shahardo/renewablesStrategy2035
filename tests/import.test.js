const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');

// Work on a copy so the real data/data.json is never touched by the tests
const tmpFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'renewables-')), 'data.json');
fs.copyFileSync(path.join(__dirname, '..', 'data', 'data.json'), tmpFile);
process.env.DATA_FILE = tmpFile;
delete process.env.IMPORT_TOKEN;
const { app } = require('../server');
const original = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
const clone = () => JSON.parse(JSON.stringify(original));

afterAll(() => { delete process.env.DATA_FILE; delete process.env.IMPORT_TOKEN; });

describe('GET /api/data', () => {
  test('returns the raw data document', async () => {
    const res = await request(app).get('/api/data');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(original);
  });
});

describe('menu markup', () => {
  test('page has hamburger menu with theme + export, and import when allowed', async () => {
    const res = await request(app).get('/');
    expect(res.text).toContain('id="menuBtn"');
    expect(res.text).toContain('id="menuTheme"');
    expect(res.text).toContain('id="menuExport"');
    expect(res.text).toContain('id="menuImport"');
    expect(res.text).toContain('/app-menu.js');
  });
  test('initiative pages have the menu too', async () => {
    const res = await request(app).get('/initiative/dualuse');
    expect(res.text).toContain('id="menuBtn"');
  });
  test('import item is not rendered when import is off (production, no token)', async () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const res = await request(app).get('/');
    process.env.NODE_ENV = env;
    expect(res.text).not.toContain('id="menuImport"');
    expect(res.text).toContain('id="menuExport"');
  });
});

describe('POST /api/import', () => {
  test('rejects invalid data with a list of errors and keeps the old data', async () => {
    const bad = clone();
    bad.initiatives[0].actions[0].status = 'bogus';
    const res = await request(app).post('/api/import').send(bad);
    expect(res.status).toBe(400);
    expect(res.body.errors.length).toBeGreaterThan(0);
    expect((await request(app).get('/api/data')).body).toEqual(original);
  });

  test('replaces data, updates pages + sidebar, and persists to the data file', async () => {
    const next = clone();
    next.dashboard.kpis[0].value = '123 GW';
    next.initiatives[0].title = 'כותרת חדשה';
    const res = await request(app).post('/api/import').send(next);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, persisted: true });

    expect((await request(app).get('/api/data')).body.dashboard.kpis[0].value).toBe('123 GW');
    const home = await request(app).get('/');
    expect(home.text).toContain('123 GW');
    expect(home.text).toContain('כותרת חדשה');        // sidebar rebuilt
    expect(JSON.parse(fs.readFileSync(tmpFile, 'utf8')).dashboard.kpis[0].value).toBe('123 GW');
  });

  test('is disabled in production without a token', async () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const res = await request(app).post('/api/import').send(clone());
    process.env.NODE_ENV = env;
    expect(res.status).toBe(403);
  });

  test('requires the right token when IMPORT_TOKEN is set', async () => {
    process.env.IMPORT_TOKEN = 's3cret';
    const noToken = await request(app).post('/api/import').send(clone());
    const wrong   = await request(app).post('/api/import').set('X-Import-Token', 'nope').send(clone());
    const right   = await request(app).post('/api/import').set('X-Import-Token', 's3cret').send(clone());
    delete process.env.IMPORT_TOKEN;
    expect(noToken.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(right.status).toBe(200);
  });
});
