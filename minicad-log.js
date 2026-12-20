/* MiniCAD — журнал работы.
   Пишет действия пользователя, системные события и ошибки в папку «логи проекта».
   Через локальный сервер (server.py) строки добавляются в minicad.log.
   Без сервера журнал хранится в памяти/локальном хранилище и доступен кнопкой «Логи». */
(function (global) {
  'use strict';

  var MAX_LINES = 6000;
  var BACKUP_KEY = 'minicad_log_backup';
  var cfg = {
    app: 'MiniCAD',
    endpoint: '/log',
    viewUrl: '/логи%20проекта/minicad.log',
    network: false,
    resetDone: true
  };
  var all = [], pending = [], flushTimer = null, wheelTimer = null, initDone = false;

  function pad(v, n) { v = String(v); while (v.length < n) v = '0' + v; return v; }
  function stamp() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2) + ' ' +
      pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2) + ':' + pad(d.getSeconds(), 2) + '.' +
      pad(d.getMilliseconds(), 3);
  }
  function text(v) {
    if (v === undefined || v === null || v === '') return '';
    if (typeof v === 'string') return v;
    try {
      var s = JSON.stringify(v);
      if (s && s.length > 900) s = s.slice(0, 900) + '…';
      return s;
    } catch (e) { return String(v); }
  }
  function add(level, msg, data) {
    var line = stamp() + ' | ' + level + ' | ' + text(msg);
    var extra = text(data);
    if (extra) line += ' | ' + extra;
    all.push(line);
    if (all.length > MAX_LINES) all.shift();
    pending.push(line);
    if (level === 'ОШИБКА') {
      try { if (global.console && console.error) console.error('[MiniCAD] ' + msg, data || ''); } catch (e) {}
    }
    schedule();
    return line;
  }

  function schedule() {
    if (!cfg.network) { backup(); return; }
    if (flushTimer) return;
    flushTimer = setTimeout(flush, 350);
  }
  function endpointUrl(suffix) {
    var base = cfg.endpoint + (suffix || '');
    if (cfg.endpoint.indexOf('http') === 0) return base;
    if (global.location && global.location.protocol === 'file:')
      return 'http://127.0.0.1:8765' + base;
    return base;
  }
  function restore(batch) {
    pending = batch.concat(pending);
    backup();
  }
  function flush() {
    flushTimer = null;
    if (!cfg.network) return;
    if (!cfg.resetDone) { schedule(); return; }
    if (!pending.length) return;
    var batch = pending.slice(0, 250);
    pending = pending.slice(batch.length);
    var body = JSON.stringify({ lines: batch });
    if (typeof global.fetch === 'function') {
      global.fetch(endpointUrl(''), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true
      }).then(function (r) {
        if (!r || !r.ok) throw new Error('HTTP ' + (r && r.status));
      }).catch(function () {
        restore(batch);
        /* Сервер недоступен: не теряем строки, работаем без сети */
        cfg.network = false;
        backup();
      });
    } else {
      restore(batch);
      cfg.network = false;
      backup();
    }
  }
  function flushBeacon() {
    if (!cfg.network || !pending.length) { backup(); return; }
    var batch = pending.slice();
    pending = [];
    var body = JSON.stringify({ lines: batch });
    try {
      if (global.navigator && navigator.sendBeacon) {
        var ok = navigator.sendBeacon(endpointUrl(''), new Blob([body], { type: 'application/json' }));
        if (!ok) restore(batch);
      } else {
        pending = batch.concat(pending);
        flush();
      }
    } catch (e) { restore(batch); backup(); }
  }
  function backup() {
    try {
      if (!global.localStorage) return;
      var txt = all.slice(-1200).join('\n');
      global.localStorage.setItem(BACKUP_KEY, txt.slice(-200000));
    } catch (e) {}
  }
  function describe(el) {
    if (!el) return '';
    var tag = (el.tagName || '').toLowerCase();
    var id = el.id ? '#' + el.id : '';
    var txt = String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 70);
    return tag + id + (txt ? ' «' + txt + '»' : '');
  }

  function user(msg, data) { return add('ПОЛЬЗОВАТЕЛЬ', msg, data); }
  function system(msg, data) { return add('СИСТЕМА', msg, data); }
  function info(msg, data) { return add('ИНФО', msg, data); }
  function warn(msg, data) { return add('ВНИМАНИЕ', msg, data); }
  function error(msg, data) { return add('ОШИБКА', msg, data); }
  function debug(msg, data) { return add('ОТЛАДКА', msg, data); }

  function attach() {
    if (!global.document || !global.document.addEventListener) return;
    var D = global.document;

    D.addEventListener('click', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.id === 'cv' || (t.parentNode && t.parentNode.id === 'cv')) return;
      var btn = t.closest ? t.closest('button') : null;
      if (btn) {
        var menu = btn.closest ? btn.closest('#fileMenu, #viewMenu, #originMenu, #cmdModal') : null;
        user('нажата кнопка', {
          элемент: describe(btn), меню: menu ? (menu.id || '') : '',
          x: e.clientX, y: e.clientY
        });
        return;
      }
      var feat = t.closest ? t.closest('.feat') : null;
      if (feat) { user('выбрана операция в дереве', { текст: describe(feat) }); return; }
      var face = t.closest ? t.closest('.vc-face') : null;
      if (face) { user('куб вида', { грань: describe(face) }); return; }
      var selCard = t.closest ? t.closest('#selCard') : null;
      if (selCard) { user('карточка выделения', { элемент: describe(t) }); }
    }, true);

    D.addEventListener('change', function (e) {
      var el = e.target;
      if (!el || !el.getAttribute) return;
      if (el.getAttribute('data-k')) return; /* параметры операций пишутся отдельно */
      if (el.type === 'file') {
        user('выбран файл', { элемент: describe(el), файл: el.files && el.files[0] ? el.files[0].name : '' });
        return;
      }
      user('изменён элемент', { элемент: describe(el), значение: el.type === 'checkbox' ? el.checked : el.value });
    }, true);

    D.addEventListener('keydown', function (e) {
      var t = e.target, tag = t && t.tagName ? t.tagName : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      user('клавиша', {
        код: e.keyCode, клавиша: e.key,
        ctrl: !!e.ctrlKey, shift: !!e.shiftKey, alt: !!e.altKey
      });
    }, true);

    var cv = D.getElementById('cv');
    if (cv && cv.addEventListener) {
      cv.addEventListener('mousedown', function (e) {
        user('3D-вид: нажатие мыши', { x: e.clientX, y: e.clientY, кнопка: e.button });
      }, true);
      cv.addEventListener('wheel', function (e) {
        if (wheelTimer) clearTimeout(wheelTimer);
        wheelTimer = setTimeout(function () { user('3D-вид: масштаб колесом', { delta: e.deltaY }); }, 350);
      }, false);
    }

    global.addEventListener('error', function (e) {
      error('ошибка JavaScript', {
        сообщение: e.message, файл: e.filename, строка: e.lineno, колонка: e.colno,
        стек: e.error && e.error.stack
      });
    });
    global.addEventListener('unhandledrejection', function (e) {
      error('необработанный Promise', { причина: e.reason && (e.reason.stack || e.reason.message || e.reason) });
    });
    global.addEventListener('pagehide', flushBeacon);
    global.addEventListener('beforeunload', flushBeacon);
  }

  function init(settings) {
    if (initDone) return;
    initDone = true;
    settings = settings || {};
    cfg.app = settings.app || cfg.app;
    cfg.endpoint = settings.endpoint || cfg.endpoint;
    cfg.network = /^https?:$/.test(global.location.protocol) && typeof global.fetch === 'function';
    if (!cfg.network && global.location.protocol === 'file:' && typeof global.fetch === 'function') {
      cfg.network = true; /* попробуем локальный сервер на 127.0.0.1 */
    }
    cfg.viewUrl = cfg.endpoint.indexOf('http') === 0
      ? cfg.endpoint.replace(/\/log\/?$/, '/логи%20проекта/minicad.log')
      : '/логи%20проекта/minicad.log';

    attach();

    if (cfg.network) {
      cfg.resetDone = false;
      try {
        global.fetch(endpointUrl('/reset'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
          .catch(function () { cfg.network = false; })
          .then(function () { cfg.resetDone = true; schedule(); });
      } catch (e) { cfg.network = false; cfg.resetDone = true; }
    }

    system('запуск ' + cfg.app, {
      время: new Date().toISOString(),
      адрес: global.location.href,
      браузер: global.navigator ? global.navigator.userAgent : '',
      язык: global.navigator ? global.navigator.language : '',
      экран: global.screen ? (screen.width + '×' + screen.height) : '',
      окно: (global.innerWidth || 0) + '×' + (global.innerHeight || 0),
      сервер: cfg.network ? 'есть' : 'нет'
    });
  }

  function openLog() {
    var url = endpointUrl('').replace(/\/log\/?$/, '/логи%20проекта/minicad.log');
    if (cfg.network) {
      try { global.open(url, '_blank'); return; } catch (e) {}
    }
    download();
  }
  function download() {
    try {
      var data = all.length ? all.join('\n') : (global.localStorage ? localStorage.getItem(BACKUP_KEY) : '') || '';
      var blob = new Blob([data + '\n'], { type: 'text/plain;charset=utf-8' });
      var a = global.document.createElement('a');
      var u = (global.URL || global.webkitURL).createObjectURL(blob);
      a.href = u; a.download = 'minicad-log.txt';
      global.document.body.appendChild(a); a.click(); global.document.body.removeChild(a);
      setTimeout(function () { try { (global.URL || global.webkitURL).revokeObjectURL(u); } catch (e) {} }, 1000);
    } catch (e) { error('не удалось скачать журнал', { сообщение: e.message }); }
  }
  function lines() { return all.slice(); }
  function clear() { all = []; pending = []; backup(); }

  global.MiniCADLog = {
    init: init,
    user: user, system: system, info: info, warn: warn, error: error, debug: debug,
    flush: flush, lines: lines, clear: clear, open: openLog, download: download
  };
})(window);
