/* ===================================================
   app-menu.js — shared by every page

   • applies the saved theme immediately (loaded from <head>, no flash)
   • sidebar toggle (mobile)
   • hamburger menu: light/dark, export to Excel, import from Excel
   =================================================== */
(function () {
  'use strict';

  var SCRIPT_BASE = document.currentScript ? document.currentScript.src.replace(/[^/]*$/, '') : '';
  var EXCELJS_URL = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
  var XLSX_MIME   = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  // ── Theme ──────────────────────────────────────────────────────────────────
  var html = document.documentElement;
  var systemDark = window.matchMedia('(prefers-color-scheme: dark)');

  function savedTheme() {
    try { var s = localStorage.getItem('theme'); if (s === 'dark' || s === 'light') return s; } catch (e) { /* storage blocked */ }
    return systemDark.matches ? 'dark' : 'light';
  }
  function isDark() { return html.getAttribute('data-theme') === 'dark'; }
  function applyTheme(theme, persist) {
    html.setAttribute('data-theme', theme);
    if (persist) { try { localStorage.setItem('theme', theme); } catch (e) { /* ignore */ } }
    var icon = document.getElementById('menuThemeIcon');
    var text = document.getElementById('menuThemeLabel');
    if (icon) icon.className = 'ti ' + (theme === 'dark' ? 'ti-sun' : 'ti-moon');
    if (text) text.textContent = theme === 'dark' ? 'מצב בהיר' : 'מצב כהה';
  }
  applyTheme(savedTheme(), false);

  // ── Small UI helpers ───────────────────────────────────────────────────────
  var toastTimer;
  function toast(message) {
    var old = document.querySelector('.app-toast');
    if (old) old.remove();
    var el = document.createElement('div');
    el.className = 'app-toast';
    el.setAttribute('role', 'status');
    el.textContent = message;
    document.body.appendChild(el);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.remove(); }, 3500);
  }

  /**
   * Modal dialog. Resolves { action, value } — action is the clicked button's id, or null on Escape/backdrop.
   * opts: title, text, items[] (error list), input ('password' placeholder), actions[{id,label,kind}]
   */
  function dialog(opts) {
    return new Promise(function (resolve) {
      var previouslyFocused = document.activeElement;
      var backdrop = document.createElement('div');
      backdrop.className = 'app-dialog-backdrop';
      var box = document.createElement('div');
      box.className = 'app-dialog';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');

      var h = document.createElement('h3'); h.textContent = opts.title; box.appendChild(h);
      if (opts.text) { var p = document.createElement('p'); p.textContent = opts.text; box.appendChild(p); }
      if (opts.items && opts.items.length) {
        var ul = document.createElement('ul');
        opts.items.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
        box.appendChild(ul);
      }
      var input;
      if (opts.input) {
        input = document.createElement('input');
        input.type = 'password';
        input.placeholder = opts.input;
        input.autocomplete = 'off';
        box.appendChild(input);
      }
      var bar = document.createElement('div'); bar.className = 'app-dialog-actions';
      var buttons = (opts.actions || [{ id: 'ok', label: 'סגור', kind: 'primary' }]).map(function (a) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'app-btn' + (a.kind ? ' ' + a.kind : '');
        b.textContent = a.label;
        b.addEventListener('click', function () { close(a.id); });
        bar.appendChild(b);
        return b;
      });
      box.appendChild(bar);
      backdrop.appendChild(box);
      document.body.appendChild(backdrop);

      function close(action) {
        document.removeEventListener('keydown', onKey, true);
        backdrop.remove();
        if (previouslyFocused && previouslyFocused.focus) previouslyFocused.focus();
        resolve({ action: action, value: input ? input.value : undefined });
      }
      function onKey(e) {
        if (e.key === 'Escape') { e.stopPropagation(); close(null); }
        else if (e.key === 'Enter' && input && document.activeElement === input) { e.preventDefault(); close(buttons[0] && opts.actions ? opts.actions[0].id : 'ok'); }
      }
      document.addEventListener('keydown', onKey, true);
      backdrop.addEventListener('mousedown', function (e) { if (e.target === backdrop) close(null); });
      (input || buttons[0]).focus();
    });
  }

  function showError(title, text, items) {
    return dialog({ title: title, text: text, items: items, actions: [{ id: 'ok', label: 'סגור', kind: 'primary' }] });
  }
  function limited(list, max) {
    return list.length > max ? list.slice(0, max).concat(['…ועוד ' + (list.length - max) + ' שגיאות.']) : list;
  }

  // ── Lazy loading of the Excel libraries (only when used) ──────────────────
  var loading = {};
  function loadScript(src) {
    if (!loading[src]) {
      loading[src] = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = function () { delete loading[src]; reject(new Error('טעינת הרכיב נכשלה: ' + src)); };
        document.head.appendChild(s);
      });
    }
    return loading[src];
  }
  function loadExcel() {
    return Promise.all([
      window.ExcelJS ? null : loadScript(EXCELJS_URL),
      window.ExcelIO ? null : loadScript(SCRIPT_BASE + 'excel-io.js'),
    ]);
  }

  // ── Export ─────────────────────────────────────────────────────────────────
  function download(buffer, filename) {
    var url = URL.createObjectURL(new Blob([buffer], { type: XLSX_MIME }));
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function exportExcel(source) {
    return Promise.all([loadExcel(), fetch(source, { cache: 'no-store' })])
      .then(function (r) {
        if (!r[1].ok) throw new Error('טעינת הנתונים נכשלה (' + r[1].status + ').');
        return r[1].json();
      })
      .then(function (data) {
        var wb = window.ExcelIO.buildWorkbook(window.ExcelJS, data);
        return wb.xlsx.writeBuffer();
      })
      .then(function (buf) {
        var d = new Date();
        var pad = function (n) { return String(n).padStart(2, '0'); };
        download(buf, 'renewables-strategy-2035_' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.xlsx');
        toast('הקובץ יוצא בהצלחה');
      });
  }

  // ── Import ─────────────────────────────────────────────────────────────────
  function importExcel(file, mode) {
    var parsed;
    return loadExcel()
      .then(function () {
        var wb = new window.ExcelJS.Workbook();
        return file.arrayBuffer().then(function (buf) { return wb.xlsx.load(buf); })
          .catch(function () { throw { friendly: 'הקובץ אינו קובץ Excel תקין (xlsx) או שהוא פגום.' }; });
      })
      .then(function (wb) {
        // The workbook has no ids / icons / colours — they are restored from the current data
        return fetch('/api/data', { cache: 'no-store' })
          .then(function (r) { if (!r.ok) throw new Error('טעינת הנתונים הקיימים נכשלה (' + r.status + ').'); return r.json(); })
          .then(function (existing) { return { wb: wb, existing: existing }; });
      })
      .then(function (x) {
        parsed = window.ExcelIO.parseWorkbook(x.wb, x.existing);
        if (parsed.errors.length) {
          return showError('לא ניתן לייבא את הקובץ',
            'נמצאו ' + parsed.errors.length + ' בעיות. תקנו אותן בקובץ ונסו שוב:', limited(parsed.errors, 12)).then(function () { return null; });
        }
        var actions = parsed.data.initiatives.reduce(function (n, i) { return n + i.actions.length; }, 0);
        return dialog({
          title: 'ייבוא נתונים מאקסל',
          text: 'הקובץ מכיל ' + parsed.data.initiatives.length + ' מהלכי-על ו-' + actions + ' צעדי מדיניות. הייבוא יחליף את כל הנתונים הקיימים בלוח ובדפים הנושאיים, ולא ניתן לבטל אותו. להמשיך?',
          input: mode === 'token' ? 'קוד ייבוא' : null,
          actions: [{ id: 'go', label: 'החלף נתונים', kind: 'danger' }, { id: 'cancel', label: 'ביטול' }],
        }).then(function (r) { return r.action === 'go' ? (r.value || '') : null; });
      })
      .then(function (token) {
        if (token === null) return null;
        var headers = { 'Content-Type': 'application/json' };
        if (mode === 'token') headers['X-Import-Token'] = token;
        return fetch('/api/import', { method: 'POST', headers: headers, body: JSON.stringify(parsed.data) })
          .then(function (res) { return res.json().catch(function () { return {}; }).then(function (body) { return { res: res, body: body }; }); });
      })
      .then(function (out) {
        if (!out) return;
        var res = out.res, body = out.body;
        if (res.ok) {
          var done = function () { setTimeout(function () { location.reload(); }, 600); };
          if (body.persisted === false) {
            return showError('הנתונים הוחלפו — אך לא נשמרו לדיסק',
              'השרת אינו מאפשר כתיבה לקובץ הנתונים, ולכן השינוי יאבד באתחול הבא של השרת.').then(done);
          }
          toast('הנתונים יובאו בהצלחה');
          return done();
        }
        return showError('הייבוא נכשל', body.error || ('שגיאת שרת (' + res.status + ')'), limited(body.errors || [], 12));
      })
      .catch(function (err) {
        return showError('הייבוא נכשל', (err && err.friendly) || (err && err.message) || 'אירעה שגיאה בלתי צפויה.');
      });
  }

  // ── Wiring ─────────────────────────────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', function () {
    var sidebar = document.getElementById('sidebar');
    var overlay = document.getElementById('sidebarOverlay');
    var toggle  = document.getElementById('sidebarToggle');
    if (!sidebar) return;

    // Off-canvas sidebar (mobile)
    function setSidebar(open) { sidebar.classList.toggle('open', open); if (overlay) overlay.classList.toggle('open', open); }
    if (toggle) toggle.addEventListener('click', function () { setSidebar(!sidebar.classList.contains('open')); });
    if (overlay) overlay.addEventListener('click', function () { setSidebar(false); });

    // Hamburger menu
    var btn  = document.getElementById('menuBtn');
    var menu = document.getElementById('appMenu');
    function items() { return Array.prototype.slice.call(menu.querySelectorAll('.app-menu-item:not([disabled])')); }
    function setMenu(open, focusFirst) {
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open && focusFirst) items()[0].focus();
      if (!open && menu.contains(document.activeElement)) btn.focus();
    }
    btn.addEventListener('click', function (e) { e.stopPropagation(); setMenu(menu.hidden, e.detail === 0); });
    document.addEventListener('click', function (e) { if (!menu.hidden && !menu.contains(e.target)) setMenu(false); });
    document.addEventListener('keydown', function (e) {
      if (menu.hidden) return;
      if (e.key === 'Escape') { setMenu(false); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        var list = items(), i = list.indexOf(document.activeElement);
        list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus();
      }
    });

    // Theme (also re-sync label now that the menu exists)
    applyTheme(html.getAttribute('data-theme') || savedTheme(), false);
    document.getElementById('menuTheme').addEventListener('click', function () {
      applyTheme(isDark() ? 'light' : 'dark', true);
      setMenu(false);
      document.dispatchEvent(new Event('themechange'));
    });

    // Export
    var exportBtn = document.getElementById('menuExport');
    exportBtn.addEventListener('click', function () {
      setMenu(false);
      exportBtn.disabled = true;
      toast('מכין את קובץ האקסל…');
      exportExcel(sidebar.dataset.source || '/api/data')
        .catch(function (err) { return showError('הייצוא נכשל', (err && err.message) || 'אירעה שגיאה בלתי צפויה.'); })
        .then(function () { exportBtn.disabled = false; });
    });

    // Import (only rendered when the server allows it)
    var importBtn = document.getElementById('menuImport');
    var fileInput = document.getElementById('importFile');
    if (importBtn && fileInput) {
      importBtn.addEventListener('click', function () { setMenu(false); fileInput.click(); });
      fileInput.addEventListener('change', function () {
        var file = fileInput.files && fileInput.files[0];
        fileInput.value = '';
        if (file) importExcel(file, sidebar.dataset.import);
      });
    }
  });
})();
