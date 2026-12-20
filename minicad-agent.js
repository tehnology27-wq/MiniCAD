/* minicad-agent.js — чистая логика агента моделирования (без DOM):
   разбор русского текста в команды, контур картинки (маска → marching squares →
   упрощение → масштаб в мм), JSON из ответа ИИ, валидация команд.
   Работает в браузере (window.MiniCADAgent) и в Node (тесты). */
(function (global) {
  'use strict';

  var OPS = ['new', 'clear', 'delete_all', 'demo', 'sketch', 'extrude', 'cut', 'primitive',
    'text', 'thread', 'fillet', 'chamfer', 'corner', 'align', 'delete', 'jscad', 'export', 'save', 'fit'];

  function nums(s) {
    /* Десятичная запятая только между цифрами без пробела: "2,5" -> 2.5, "60, 40" -> 60 40 */
    var t = String(s || '').replace(/(\d),(\d)/g, '$1.$2').replace(/(\d),(\d)/g, '$1.$2');
    var m = t.match(/-?\d+(?:\.\d+)?/g) || [], out = [], i;
    for (i = 0; i < m.length; i++) out.push(parseFloat(m[i]));
    return out;
  }

  function kwNum(s, re) {
    var m = re.exec(s);
    return m ? parseFloat(m[1].replace(',', '.')) : null;
  }

  var PITCH = { 3: 0.5, 4: 0.7, 5: 0.8, 6: 1, 8: 1.25, 10: 1.5, 12: 1.75, 16: 2, 20: 2.5 };
  function pitchFor(mm) { return PITCH[mm] || 1; }

  /* ---------- Разбор одного сегмента задания ---------- */
  function parseSegment(orig) {
    var s = String(orig || '').trim(), low = s.toLowerCase(), n = nums(low), i, m;
    if (!s) return [];
    function kw(re) { return kwNum(low, re); }
    var tWord = kw(/толщин[а-яё]*\s*[:=]?\s*(\d+(?:[.,]\d+)?)/);
    var hWord = kw(/высот[а-яё]*\s*[:=]?\s*(\d+(?:[.,]\d+)?)/);
    var dWord = kw(/глубин[а-яё]*\s*[:=]?\s*(\d+(?:[.,]\d+)?)/);
    var diaWord = kw(/(?:диаметр[а-яё]*|ø|⌀)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/);

    if (/привет|помощь|справка|help/.test(low) && n.length === 0) return [{ op: 'help' }];
    if (/новый документ|новый проект|начни с чистого|сначала новый/.test(low)) return [{ op: 'new' }];
    if (/^(очисти|очистить|удали всё|удали все)$/.test(low)) return [{ op: 'clear' }];
    if (/демо|пример/.test(low) && n.length === 0 && !/фланец/.test(low)) return [{ op: 'demo' }];
    if (/^(удали|убрать)$/.test(low) || /^удали(ть)?\s*(последн|этот|выбранн)/.test(low)) return [{ op: 'delete' }];

    /* --- Отверстия сеткой (раньше общего отверстия) --- */
    if (/отверсти|дырк/.test(low) && /сетк/.test(low)) {
      var gx = /(\d+)\s*[xх×]\s*(\d+)/.exec(low);
      var step = kw(/(?:шаг|расстояние между)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/);
      return [{
        op: 'cut', shape: 'circle', d: diaWord || n[n.length - 1] || 6, z: 0,
        depth: dWord || 5, pattern: 'grid',
        nx: gx ? parseInt(gx[1], 10) : 2, ny: gx ? parseInt(gx[2], 10) : 2,
        px: step || 15, py: step || 15
      }];
    }

    /* --- Кольцо / шайба / труба --- */
    if (/кольцо|шайба|труб/.test(low)) {
      var outer = diaWord || n[0] || 40;
      var inner = kw(/отверст[а-яё]*\s*(?:диаметр[а-яё]*\s*)?(\d+(?:[.,]\d+)?)/);
      var thick = tWord || hWord || n[n.length - 1] || 5;
      if (inner === null || inner >= outer) inner = n.filter(function (v) { return v !== outer && v !== thick; })[0] || outer / 2;
      return [
        { op: 'sketch', shape: 'circle', d: outer },
        { op: 'extrude', h: thick },
        { op: 'cut', shape: 'circle', d: inner, z: 0, depth: thick }
      ];
    }

    /* --- Угольник (Г-образная скоба) --- */
    if (/угольник|г-образн/.test(low)) {
      var uw = kw(/длин[а-яё]*\s*[:=]?\s*(\d+(?:[.,]\d+)?)/) || n[0] || 50;
      var ud = kw(/ширин[а-яё]*\s*[:=]?\s*(\d+(?:[.,]\d+)?)/) || n[1] || 40;
      var ut = tWord || n[2] || 5;
      var uh = hWord || n[3] || 40;
      return [
        { op: 'sketch', shape: 'rect', w: uw, h: ud },
        { op: 'extrude', h: ut },
        { op: 'sketch', shape: 'rect', w: uw, h: ut, x: 0, y: -ud / 2 + ut / 2 },
        { op: 'extrude', z: ut, h: Math.max(1, uh - ut) }
      ];
    }

    /* --- Фланец / пластина / плита --- */
    if (/фланец|пластин|плит/.test(low)) {
      var fw = n[0] || 60, fh = n[1] || 40, ft = tWord || n[2] || 5;
      var out = [
        { op: 'sketch', shape: 'rect', w: fw, h: fh, corner: /скругл/.test(low) ? 'fillet' : 'none', cornerSize: /скругл/.test(low) ? 2 : 0 },
        { op: 'extrude', h: ft }
      ];
      var after = low.indexOf('отверсти');
      if (after >= 0 || /дырк/.test(low)) {
        var cntM = /(\d+)\s*(?:отверсти|дырк|отв)/.exec(low);
        var rest = nums(low.slice(after >= 0 ? after : 0));
        var dia = kw(/(?:отверст[а-яё]*|ø|диаметр[а-яё]*)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/) || diaWord || rest[0] || 6;
        var pcd = /окружност|pcd/.test(low) ? kw(/окружност[а-яё]*\s*(?:диаметр[а-яё]*\s*)?(\d+(?:[.,]\d+)?)/) || (rest.length > 1 ? rest[1] : 0) : 0;
        var cut = {
          op: 'cut', shape: 'circle', d: dia, z: 0, depth: dWord || ft,
          pattern: pcd ? 'circle' : 'none', count: cntM ? parseInt(cntM[1], 10) : 1, pcd: pcd || 0
        };
        if (/резьб/.test(low) || /[mм]\s*\d+/.test(low)) {
          var mm = /[mм]\s*(\d+(?:[.,]\d+)?)/.exec(low);
          cut.thread = 'thread'; cut.pitch = mm ? pitchFor(parseFloat(mm[1])) : 1;
        }
        out.push(cut);
      }
      return out;
    }

    /* --- Ящик без верха (раньше обычного куба) --- */
    if (/ящик без верха|контейнер|коробк/.test(low)) {
      var wall = kw(/стенк[а-яё]*\s*[:=]?\s*(\d+(?:[.,]\d+)?)/) || kw(/толщин[а-яё]*\s*стенк[а-яё]*\s*[:=]?\s*(\d+(?:[.,]\d+)?)/) || 2;
      return [{
        op: 'primitive', shape: 'openbox', w: n[0] || 60, d: n[1] || 40, h: hWord || n[2] || 30,
        wall: wall, z: 0
      }];
    }

    /* --- Надпись --- */
    if (/надпис|текст|подпис|напиши|выгравир/.test(low)) {
      var qm = /["«]([^"»]{1,20})["»]/.exec(s);
      var wm = qm || /(?:надпис[а-яё]*|текст[а-яё]*|подпис[а-яё]*|напиши|выгравируй)\s+["«]?([A-Za-zА-Яа-яЁё0-9][A-Za-zА-Яа-яЁё0-9\-]*)/.exec(s);
      var size = hWord || kw(/высотой\s*(\d+(?:[.,]\d+)?)/) || n[0] || 8;
      var dep = dWord || (n.length > 1 && n[0] === size ? n[1] : null) ||
        kw(/глуб[а-яё]*\s*(\d+(?:[.,]\d+)?)/) || 1;
      var eng = /углуб|выгравир/.test(low);
      return [{ op: 'text', str: wm ? wm[1] : 'DETAL', size: size, depth: dep, mode: eng ? 'engrave' : 'emboss' }];
    }

    /* --- Скругление углов контура / кромки --- */
    if (/угл/.test(low) && /скругл|фаск/.test(low)) {
      return [{ op: 'corner', kind: /фаск/.test(low) ? 'chamfer' : 'fillet', size: n[0] || 2 }];
    }
    if (/фаск|скругл|кромк/.test(low)) {
      var kind2 = /фаск/.test(low) ? 'chamfer' : 'fillet';
      var edge = /сверху|верхн|верх/.test(low) ? 'top' : /снизу|нижн|низ/.test(low) ? 'bottom' : 'both';
      var sz = kw(/(\d+(?:[.,]\d+)?)\s*мм/) || n[0] || 1;
      return [{ op: kind2, edge: edge, size: sz }];
    }

    /* --- Резьба на последнюю операцию --- */
    if (/резьб|нарежь/.test(low) && !/отверсти|фланец|шайб|кольцо/.test(low)) {
      var rm2 = /[mм]\s*(\d+(?:[.,]\d+)?)/.exec(low);
      var step2 = kw(/шаг\s*[:=]?\s*(\d+(?:[.,]\d+)?)/);
      return [{ op: 'thread', pitch: step2 || (rm2 ? pitchFor(parseFloat(rm2[1])) : 1) }];
    }

    /* --- Паз --- */
    if (/паз/.test(low)) {
      return [{
        op: 'cut', shape: 'slot', len: n[0] || 20, wid: n[1] || 8, rot: 0,
        depth: dWord || n[2] || 3, z: 0, pattern: 'none'
      }];
    }

    /* --- Простые примитивы --- */
    if (/шестигранник/.test(low)) return [{ op: 'primitive', shape: 'prism', d: diaWord || n[0] || 30, n: 6, h: hWord || n[1] || 10, z: 0 }];
    if (/куб|параллелепипед|блок|ящик/.test(low)) {
      if (n.length === 1) return [{ op: 'primitive', shape: 'box', w: n[0], d: n[0], h: n[0], cube: true, z: 0 }];
      return [{ op: 'primitive', shape: 'box', w: n[0] || 20, d: n[1] || 20, h: hWord || n[2] || 10, z: n[3] || 0 }];
    }
    if (/цилиндр|диск/.test(low)) return [{ op: 'primitive', shape: 'cylinder', d: diaWord || n[0] || 10, h: hWord || n[1] || 20, z: n[2] || 0 }];
    if (/тор(?=\s|$)|торус/.test(low)) return [{ op: 'primitive', shape: 'torus', d: n[0] || 40, h: n[1] || 10, z: 0 }];
    if (/сфер|шар/.test(low)) return [{ op: 'primitive', shape: 'sphere', d: diaWord || n[0] || 10, z: n[1] || 0 }];
    if (/конус/.test(low)) return [{ op: 'primitive', shape: 'cone', d1: diaWord || n[0] || 20, d2: n[1] || 4, h: hWord || n[2] || 20, z: n[3] || 0 }];
    if (/призм/.test(low)) return [{ op: 'primitive', shape: 'prism', d: diaWord || n[0] || 10, n: n[1] || 6, h: hWord || n[2] || 20, z: n[3] || 0 }];

    /* --- Отверстие --- */
    if (/отверсти|дырк/.test(low)) {
      var cnt2 = /(\d+)\s*(?:отверсти|дырк)/.exec(low);
      var dia2 = diaWord || n[0] || 6;
      var cut2 = {
        op: 'cut', shape: 'circle', d: dia2, z: 0, depth: dWord || n[1] || 5,
        pattern: 'none', count: cnt2 ? parseInt(cnt2[1], 10) : 1, pcd: 0
      };
      if (/окружност/.test(low) && n.length > 2) { cut2.pattern = 'circle'; cut2.count = n[1] || 4; cut2.pcd = n[2] || 30; }
      if (/резьб/.test(low)) {
        var mm2 = /[mм]\s*(\d+(?:[.,]\d+)?)/.exec(low);
        cut2.thread = 'thread'; cut2.pitch = mm2 ? pitchFor(parseFloat(mm2[1])) : 1;
      }
      return [cut2];
    }

    if (/эскиз/.test(low)) return [{ op: 'sketch', w: n[0] || 40, h: n[1] || 30 }];
    if (/выдавли/.test(low)) return [{ op: 'extrude', h: n[0] || 5 }];

    /* Совместимость: прежний тест про удаления/очистку одним словом */
    if (/удали|удалить/.test(low)) return [{ op: 'delete' }];
    void i;
    return [{ op: 'error', msg: 'Не понял задание. Нажмите «Справка» или напишите, например: куб 20 20 10' }];
  }

  function parse(text) {
    var s = String(text || '').trim();
    if (!s) return [];
    if (s.charAt(0) === '{' || s.charAt(0) === '[') {
      var j = extractJson(s);
      if (j === null) return [{ op: 'error', msg: 'Не удалось прочитать JSON-команды' }];
      return Array.isArray(j) ? j : [j];
    }
    var jm = /^jscad\s*[:：]\s*([\s\S]*)$/i.exec(s);
    if (jm) return [{ op: 'jscad', script: jm[1] }];
    /* Несколько заданий: строки, «;», «а также», «и ещё» */
    var parts = s.split(/[\n;]+/).reduce(function (acc, line) {
      return acc.concat(line.split(/\s+(?:а также|и ещё|и еще|плюс)\s+/i));
    }, []).filter(function (p) { return p.trim(); });
    if (parts.length <= 1) return parseSegment(s);
    var cmds = [], anyErrOnly = true, p;
    for (var i = 0; i < parts.length; i++) {
      p = parseSegment(parts[i]);
      for (var k = 0; k < p.length; k++) {
        if (p[k].op !== 'error') { cmds.push(p[k]); anyErrOnly = false; }
      }
    }
    return anyErrOnly ? [{ op: 'error', msg: 'Не понял задание целиком. Нажмите «Справка».' }] : cmds;
  }

  /* ---------- JSON из ответа ИИ / произвольного текста ---------- */
  function extractJson(text) {
    var s = String(text || '');
    function tryParse(t) { try { return JSON.parse(t); } catch (e) { return undefined; } }
    var fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
    var cand = [];
    if (fence) cand.push(fence[1].trim());
    cand.push(s.trim());
    var a = s.indexOf('['), b = s.indexOf('{');
    var start = a < 0 ? b : (b < 0 ? a : Math.min(a, b));
    if (start >= 0) {
      var endArr = Math.max(s.lastIndexOf(']'), s.lastIndexOf('}'));
      if (endArr > start) cand.push(s.slice(start, endArr + 1));
      var bal = balancedSlice(s, start);
      if (bal) cand.push(bal);
    }
    for (var i = 0; i < cand.length; i++) {
      var v = tryParse(cand[i]);
      if (v !== undefined) return v;
    }
    return null;
  }

  function balancedSlice(s, start) {
    var depth = 0, inStr = false, esc = false, open = s.charAt(start), i;
    for (i = start; i < s.length; i++) {
      var ch = s.charAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === open) depth++;
      else if (ch === (open === '[' ? ']' : '}')) { depth--; if (depth === 0) return s.slice(start, i + 1); }
    }
    return null;
  }

  /* ---------- Валидация команд (перед применением, особенно от ИИ) ---------- */
  var NUM_KEYS = ['w', 'h', 'd', 'd1', 'd2', 'n', 'len', 'wid', 'x', 'y', 'z', 'zStart', 'start', 'rot',
    'depth', 'count', 'pcd', 'angle', 'nx', 'ny', 'px', 'py', 'size', 'pitch', 'wall', 'rimWidth', 'rimHeight',
    'cornerSize', 'edgeSize', 'planeOffset', 'postW', 'postD', 'postHole', 'postHeight', 'boxEdgeSize'];
  var NONNEG_KEYS = ['w', 'h', 'd', 'd1', 'd2', 'len', 'wid', 'depth', 'count', 'pcd', 'nx', 'ny', 'px', 'py',
    'rimWidth', 'rimHeight', 'cornerSize', 'edgeSize', 'postHole'];

  function validate(commands) {
    var errors = [], list = Array.isArray(commands) ? commands :
      (commands && typeof commands === 'object' ? [commands] : null);
    if (!list) return { ok: false, errors: ['Нужен массив команд'] };
    if (!list.length) return { ok: false, errors: ['Пустой список команд'] };
    if (list.length > 500) return { ok: false, errors: ['Слишком много команд (>500)'] };
    for (var i = 0; i < list.length; i++) {
      var c = list[i], where = 'Команда ' + (i + 1);
      if (!c || typeof c !== 'object') { errors.push(where + ': не объект'); continue; }
      if (OPS.indexOf(c.op) < 0) { errors.push(where + ': запрещённая операция «' + c.op + '»'); continue; }
      var k, v;
      for (k = 0; k < NUM_KEYS.length; k++) {
        v = c[NUM_KEYS[k]];
        if (v === undefined) continue;
        var num = typeof v === 'string' ? parseFloat(v) : v;
        if (typeof num !== 'number' || !isFinite(num)) { errors.push(where + ': поле ' + NUM_KEYS[k] + ' не число'); continue; }
        if (NONNEG_KEYS.indexOf(NUM_KEYS[k]) >= 0 && num < 0) errors.push(where + ': поле ' + NUM_KEYS[k] + ' отрицательно');
      }
      if (c.op === 'sketch' || c.op === 'cut') {
        var shapes = ['rect', 'circle', 'polygon', 'slot', 'poly'];
        if (c.shape !== undefined && shapes.indexOf(c.shape) < 0) errors.push(where + ': плохая форма «' + c.shape + '»');
      }
      if (c.op === 'sketch' && c.shape === 'poly') {
        if (!Array.isArray(c.points) || c.points.length < 3) errors.push(where + ': контур poly нужен минимум из 3 точек');
        else if (c.points.length > 2000) errors.push(where + ': контур poly длиннее 2000 точек');
        else {
          for (var pi = 0; pi < c.points.length; pi++) {
            var pt = c.points[pi];
            if (!pt || !isFinite(Number(pt[0])) || !isFinite(Number(pt[1]))) {
              errors.push(where + ': точка ' + (pi + 1) + ' контура нечисловая'); break;
            }
          }
        }
      }
      if (c.op === 'primitive') {
        var pshapes = ['box', 'openbox', 'cylinder', 'prism', 'cone', 'sphere', 'torus'];
        if (c.shape !== undefined && pshapes.indexOf(c.shape) < 0) errors.push(where + ': плохой примитив «' + c.shape + '»');
      }
      if (c.op === 'jscad' && (typeof c.script !== 'string' || c.script.length > 20000 || !c.script.trim())) {
        errors.push(where + ': пустой или слишком длинный JSCAD-скрипт');
      }
    }
    return { ok: errors.length === 0, errors: errors };
  }

  /* ---------- Картинка: пиксели -> бинарная маска ---------- */
  function otsuThreshold(lums) {
    var hist = new Array(256), i, t;
    for (i = 0; i < 256; i++) hist[i] = 0;
    for (i = 0; i < lums.length; i++) hist[lums[i]]++;
    var total = lums.length, sum = 0;
    for (i = 0; i < 256; i++) sum += i * hist[i];
    var sumB = 0, wB = 0, maxVar = -1, thr = 127;
    for (t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue;
      var wF = total - wB; if (!wF) break;
      sumB += t * hist[t];
      var mB = sumB / wB, mF = (sum - sumB) / wF;
      var between = wB * wF * (mB - mF) * (mB - mF);
      if (between > maxVar) { maxVar = between; thr = t; }
    }
    return thr;
  }

  function maskFromPixels(data, w, h, mode) {
    var out = new Uint8Array(w * h), lums = new Uint8Array(w * h), i, lum;
    var transparent = 0, opaqueLums = [];
    for (i = 0; i < w * h; i++) {
      var r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3];
      lum = Math.round((r * 299 + g * 587 + b * 114) / 1000);
      lums[i] = lum;
      if (a < 128) transparent++;
      else opaqueLums.push(lum);
    }
    var alphaFrac = transparent / (w * h);
    var useAlpha = mode === 'alpha' || (mode === 'auto' && alphaFrac > 0.02);
    var thr = otsuThreshold(opaqueLums.length ? opaqueLums : lums);
    for (i = 0; i < w * h; i++) {
      var a2 = data[i * 4 + 3];
      if (useAlpha) out[i] = a2 >= 128 ? 1 : 0;
      else if (mode === 'light') out[i] = (a2 >= 128 && lums[i] > thr) ? 1 : 0;
      else out[i] = (a2 >= 128 && lums[i] <= thr) ? 1 : 0;
    }
    if (mode === 'auto' && !useAlpha) {
      /* Фон обычно — бо́льшая часть кадра: выбираем меньший класс как фигуру */
      var dark = 0;
      for (i = 0; i < out.length; i++) dark += out[i];
      if (dark > out.length / 2) {
        for (i = 0; i < out.length; i++) out[i] = (data[i * 4 + 3] >= 128 && !out[i]) ? 1 : 0;
      }
    }
    return out;
  }

  /* ---------- Картинка: маска -> контуры (marching squares) ---------- */
  function traceContour(mask, w, h) {
    /* Паддинг в 1 пиксель: фигура у края кадра тоже даст замкнутый контур */
    var W = w + 2, H = h + 2, i, x, y;
    function at(px, py) {
      px -= 1; py -= 1;
      return (px >= 0 && py >= 0 && px < w && py < h && mask[py * w + px]) ? 1 : 0;
    }
    var segs = [];
    function mid(edge, cx, cy) {
      if (edge === 'T') return [cx + 0.5, cy];
      if (edge === 'R') return [cx + 1, cy + 0.5];
      if (edge === 'B') return [cx + 0.5, cy + 1];
      return [cx, cy + 0.5];
    }
    function seg(e1, e2, cx, cy) { segs.push([mid(e1, cx, cy), mid(e2, cx, cy)]); }
    for (y = 0; y < H - 1; y++) for (x = 0; x < W - 1; x++) {
      var tl = at(x, y), tr = at(x + 1, y), br = at(x + 1, y + 1), bl = at(x, y + 1);
      var idx = (tl << 3) | (tr << 2) | (br << 1) | bl;
      switch (idx) {
        case 8: case 7: seg('T', 'L', x, y); break;
        case 4: case 11: seg('T', 'R', x, y); break;
        case 2: case 13: seg('R', 'B', x, y); break;
        case 1: case 14: seg('B', 'L', x, y); break;
        case 12: case 3: seg('L', 'R', x, y); break;
        case 6: case 9: seg('T', 'B', x, y); break;
        case 5: seg('T', 'R', x, y); seg('B', 'L', x, y); break;
        case 10: seg('T', 'L', x, y); seg('R', 'B', x, y); break;
        default: break;
      }
    }
    /* Сшиваем отрезки в петли по совпадающим концам (координаты x2 — целые) */
    function key(p) { return Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2); }
    var byKey = {};
    for (i = 0; i < segs.length; i++) {
      var k1 = key(segs[i][0]), k2 = key(segs[i][1]);
      (byKey[k1] = byKey[k1] || []).push(i);
      (byKey[k2] = byKey[k2] || []).push(i);
    }
    var used = new Array(segs.length), loops = [];
    for (i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      var loop = [segs[i][0], segs[i][1]], guard = 0;
      while (guard++ < segs.length + 5) {
        var tail = loop[loop.length - 1], tk = key(tail);
        if (tk === key(loop[0])) { loop.pop(); break; }
        var cands = byKey[tk] || [], nxt = -1, j;
        for (j = 0; j < cands.length; j++) if (!used[cands[j]]) { nxt = cands[j]; break; }
        if (nxt < 0) break;
        used[nxt] = 1;
        var s2 = segs[nxt];
        loop.push(key(s2[0]) === tk ? s2[1] : s2[0]);
      }
      if (loop.length >= 3) {
        /* Паддинг: обратно в координаты исходной картинки, Y пока вниз */
        loops.push(loop.map(function (p) { return [p[0] - 1, p[1] - 1]; }));
      }
    }
    loops.sort(function (p, q) { return Math.abs(polyArea(q)) - Math.abs(polyArea(p)); });
    return loops;
  }

  function polyArea(p) {
    var s = 0, i, j;
    for (i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1];
    return s / 2;
  }

  function bbox(p) {
    var b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }, i;
    for (i = 0; i < p.length; i++) {
      if (p[i][0] < b.minX) b.minX = p[i][0];
      if (p[i][0] > b.maxX) b.maxX = p[i][0];
      if (p[i][1] < b.minY) b.minY = p[i][1];
      if (p[i][1] > b.maxY) b.maxY = p[i][1];
    }
    return b;
  }

  /* ---------- Упрощение Дугласа–Пеккера ---------- */
  function simplify(points, eps) {
    if (points.length <= 2) return points.slice();
    var keep = new Array(points.length), stack = [[0, points.length - 1]], i;
    for (i = 0; i < keep.length; i++) keep[i] = false;
    keep[0] = keep[points.length - 1] = true;
    while (stack.length) {
      var seg = stack.pop(), a = seg[0], b = seg[1];
      var A = points[a], B = points[b];
      var dx = B[0] - A[0], dy = B[1] - A[1], len = Math.sqrt(dx * dx + dy * dy);
      var maxD = 0, maxI = -1;
      for (i = a + 1; i < b; i++) {
        var P = points[i];
        var d = len < 1e-12 ? Math.sqrt((P[0] - A[0]) * (P[0] - A[0]) + (P[1] - A[1]) * (P[1] - A[1]))
          : Math.abs(dy * P[0] - dx * P[1] + B[0] * A[1] - B[1] * A[0]) / len;
        if (d > maxD) { maxD = d; maxI = i; }
      }
      if (maxD > eps && maxI > 0) {
        keep[maxI] = true;
        stack.push([a, maxI]); stack.push([maxI, b]);
      }
    }
    var out = [];
    for (i = 0; i < points.length; i++) if (keep[i]) out.push(points[i]);
    return out;
  }

  function simplifyClosed(points, eps) {
    if (points.length <= 4) return points.slice();
    var far = 0, best = -1, i;
    for (i = 1; i < points.length; i++) {
      var dx = points[i][0] - points[0][0], dy = points[i][1] - points[0][1];
      var d = dx * dx + dy * dy;
      if (d > best) { best = d; far = i; }
    }
    var chain1 = simplify(points.slice(0, far + 1), eps);
    var chain2 = simplify(points.slice(far).concat([points[0]]), eps);
    return chain1.concat(chain2.slice(1, -1));
  }

  /* ---------- Контур картинки -> мм, центр в начале координат, Y вверх ---------- */
  function scaleContour(points, bb, targetMm, byHeight) {
    bb = bb || bbox(points);
    var wdt = bb.maxX - bb.minX, hgt = bb.maxY - bb.minY;
    var s = targetMm / (byHeight ? hgt : wdt);
    if (!isFinite(s) || s <= 0) s = 1;
    var cx = (bb.minX + bb.maxX) / 2, cy = (bb.minY + bb.maxY) / 2, out = [], i;
    for (i = 0; i < points.length; i++) {
      var px = Math.round((points[i][0] - cx) * s * 100) / 100;
      var py = Math.round(-(points[i][1] - cy) * s * 100) / 100;
      var last = out[out.length - 1];
      if (!last || Math.abs(last[0] - px) > 1e-9 || Math.abs(last[1] - py) > 1e-9) out.push([px, py]);
    }
    if (out.length > 1) {
      var f = out[0], l = out[out.length - 1];
      if (Math.abs(f[0] - l[0]) < 1e-9 && Math.abs(f[1] - l[1]) < 1e-9) out.pop();
    }
    return out;
  }

  /* ---------- ИИ: промпт и сообщения OpenAI-совместимого API ---------- */
  var SYSTEM_PROMPT = [
    'Ты агент моделирования для MiniCAD (3D-печать, единицы — миллиметры, Z вверх, начало координат в центре детали).',
    'Ответь ТОЛЬКО JSON-массивом команд, без текста и пояснений. Формат одной команды: {"op":"...","параметры":...}',
    'Доступные op:',
    '- {"op":"new","name":"Деталь"} — новый документ (давай первой командой, если просят новую деталь)',
    '- {"op":"sketch","shape":"rect","w":60,"h":40,"x":0,"y":0,"corner":"fillet|chamfer|none","cornerSize":2} — эскиз; shape: rect|circle(d)|polygon(d,n)|slot(len,wid)',
    '- {"op":"sketch","shape":"poly","points":[[x,y],...]} — произвольный контур по картинке, 3..200 точек, против часовой стрелки',
    '- {"op":"extrude","h":5,"z":0,"edgeTop":"fillet|chamfer|none","edgeBottom":"none","edgeSize":1,"thread":"thread","pitch":1.25} — выдавливание последнего эскиза',
    '- {"op":"cut","shape":"circle","d":6,"depth":5,"pattern":"none|circle|grid","count":4,"pcd":50,"nx":3,"ny":3,"px":15,"py":15} — отверстие/вырез',
    '- {"op":"primitive","shape":"box|openbox|cylinder|prism|cone|sphere|torus","w":20,"d":20,"h":10,"wall":2,"mode":"join|cut|intersect"} — примитив',
    '- {"op":"text","str":"ПРИНТ","size":8,"depth":1,"mode":"emboss|engrave"}',
    '- {"op":"thread","pitch":1.25} — резьба на последнюю операцию; {"op":"fillet","edge":"top","size":1} — кромка; {"op":"corner","kind":"fillet","size":2} — углы контура',
    'Пример для «фланец 60x40x5 с 4 отверстиями d7 по окружности d50»: [{"op":"sketch","shape":"rect","w":60,"h":40},{"op":"extrude","h":5},{"op":"cut","shape":"circle","d":7,"depth":5,"pattern":"circle","count":4,"pcd":50}]',
    'Числа — только числа. Не выдумывай размеры: если на картинке не видно, бери разумные для печати (стенки от 1.2 мм).'
  ].join('\n');

  function aiMessages(text, imageDataUrl) {
    var content = [];
    content.push({ type: 'text', text: String(text || 'Построй эту деталь в MiniCAD. Верни только JSON-массив команд.') });
    if (imageDataUrl) content.push({ type: 'image_url', image_url: { url: imageDataUrl } });
    return [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: content }
    ];
  }

  /* ---------- Команды агента -> документ MiniCAD (файл открывается в проекте) ----------
     Поля и значения по умолчанию повторяют Agent.apply в minicad.html, но без DOM:
     так генератор файлов (gen-model.js) и я-агент в терминале могут собрать проект без браузера. */
  function buildDocument(commands, options) {
    options = options || {};
    var seq = 1;
    function uid() {
      if (options.uidFn) return options.uidFn();
      return 'f' + (seq++) + '_' + Math.floor(Math.random() * 100000);
    }
    function nn(v, d) { var x = typeof v === 'string' ? parseFloat(v) : v; return isFinite(x) ? x : d; }
    var doc = { version: 1, units: 'mm', name: options.name || 'Деталь по описанию', vars: options.vars || [], features: [] };
    var list = Array.isArray(commands) ? commands : [commands];
    if (list.length && list[0] && list[0].commands) list = list[0].commands;
    var lastSketch = null, lastSolid = null, lastCut = null, cur = null, i, c, f;
    function byId(id) {
      for (var k = 0; k < doc.features.length; k++) if (doc.features[k].id === id) return doc.features[k];
      return null;
    }
    for (i = 0; i < list.length; i++) {
      c = list[i];
      if (!c || !c.op) continue;
      if (c.op === 'new') {
        doc = { version: 1, units: 'mm', name: c.name || 'Деталь', vars: doc.vars || [], features: [] };
        lastSketch = lastSolid = lastCut = cur = null;
      } else if (c.op === 'clear' || c.op === 'delete_all') {
        doc.features = []; lastSketch = lastSolid = lastCut = cur = null;
      } else if (c.op === 'demo') {
        throw new Error('операция demo не поддерживается файловым генератором (откройте демо в интерфейсе)');
      } else if (c.op === 'sketch') {
        f = {
          id: uid(), type: 'sketch', name: c.name || ('Эскиз ' + (doc.features.length + 1)), enabled: true,
          shape: c.shape || 'rect', anchor: c.anchor || 'center',
          w: nn(c.w, 40), h: nn(c.h, 30), d: nn(c.d, 10), n: nn(c.n, 6),
          len: nn(c.len, 20), wid: nn(c.wid, 10),
          x: nn(c.x, 0), y: nn(c.y, 0), rot: nn(c.rot, 0),
          plane: c.plane || 'xy', planeOffset: nn(c.planeOffset, 0), lines: c.lines || [],
          corner: c.corner || 'none', cornerSize: nn(c.cornerSize, 0),
          points: Array.isArray(c.points) ? c.points.map(function (p) { return [Number(p[0]), Number(p[1])]; }) : undefined
        };
        doc.features.push(f); lastSketch = f; cur = f;
      } else if (c.op === 'extrude') {
        var sk = c.sketch && c.sketch !== 'last' ? byId(c.sketch) : lastSketch;
        if (!sk) throw new Error('выдавливание без эскиза: сначала нужен эскиз');
        f = {
          id: uid(), type: 'extrude', name: c.name || ('Выдавливание ' + (doc.features.length + 1)), enabled: true, sketch: sk.id,
          z: nn(c.z, 0), h: nn(c.h, 5), edgeBottom: c.edgeBottom || 'none',
          edgeTop: c.edgeTop || 'none', edgeSize: nn(c.edgeSize, 0),
          thread: c.thread || 'none', pitch: nn(c.pitch, 1)
        };
        doc.features.push(f); lastSolid = f; cur = f;
      } else if (c.op === 'cut') {
        f = {
          id: uid(), type: 'cut', name: c.name || ('Отверстие ' + (doc.features.length + 1)), enabled: true,
          shape: c.shape || 'circle', anchor: c.anchor || 'center',
          w: nn(c.w, 10), h: nn(c.h, 10), d: nn(c.d, 6), n: nn(c.n, 6),
          len: nn(c.len, 20), wid: nn(c.wid, 10),
          x: nn(c.x, 0), y: nn(c.y, 0), rot: nn(c.rot, 0),
          z: nn(c.z, 0), zStart: c.zStart === undefined ? undefined : nn(c.zStart, 0),
          start: nn(c.start, 0), axis: c.axis || 'z', dir: c.dir || '1',
          depth: nn(c.depth, 5), pattern: c.pattern || 'none',
          count: nn(c.count, 4), pcd: nn(c.pcd, 30), angle: nn(c.angle, 0),
          nx: nn(c.nx, 2), ny: nn(c.ny, 2), px: nn(c.px, 10), py: nn(c.py, 10),
          edgeBottom: c.edgeBottom || 'none', edgeTop: c.edgeTop || 'none', edgeSize: nn(c.edgeSize, 0),
          thread: c.thread || 'none', pitch: nn(c.pitch, 1)
        };
        doc.features.push(f); lastCut = f; cur = f;
      } else if (c.op === 'primitive') {
        f = {
          id: uid(), type: 'primitive', name: c.name || ('Примитив ' + (doc.features.length + 1)), enabled: true,
          shape: c.shape || 'box', anchor: c.anchor || 'center', cube: !!c.cube, wall: nn(c.wall, 2),
          wallLeft: c.wallLeft === undefined ? undefined : nn(c.wallLeft, 2),
          wallRight: c.wallRight === undefined ? undefined : nn(c.wallRight, 2),
          wallFront: c.wallFront === undefined ? undefined : nn(c.wallFront, 2),
          wallBack: c.wallBack === undefined ? undefined : nn(c.wallBack, 2),
          rim: c.rim || 'none', rimWidth: nn(c.rimWidth, 3), rimHeight: nn(c.rimHeight, 3),
          boxEdge: c.boxEdge || 'none', boxEdgeSize: nn(c.boxEdgeSize, 1),
          mount: c.mount || 'none', postW: nn(c.postW, 8), postD: nn(c.postD, 8), postHole: nn(c.postHole, 3),
          postHeightMode: c.postHeightMode || 'wall', postHeight: nn(c.postHeight, 20),
          w: nn(c.w, 20), d: nn(c.d, 20), d1: nn(c.d1, 10), d2: nn(c.d2, 4), n: nn(c.n, 6),
          x: nn(c.x, 0), y: nn(c.y, 0), z: nn(c.z, 0), h: nn(c.h, 10), rot: nn(c.rot, 0),
          mode: c.mode || 'join', pattern: c.pattern || 'none', count: nn(c.count, 4),
          pcd: nn(c.pcd, 30), nx: nn(c.nx, 2), ny: nn(c.ny, 2), px: nn(c.px, 10), py: nn(c.py, 10)
        };
        doc.features.push(f); lastSolid = f; lastCut = f; cur = f;
      } else if (c.op === 'text') {
        f = {
          id: uid(), type: 'text', name: c.name || ('Текст ' + (doc.features.length + 1)), enabled: true,
          str: String(c.str || 'DETAL'), size: nn(c.size, 8), depth: nn(c.depth, 1),
          x: nn(c.x, 0), y: nn(c.y, 0), z: nn(c.z, 0), mode: c.mode || 'emboss'
        };
        doc.features.push(f); cur = f;
      } else if (c.op === 'corner') {
        var cs = c.target && c.target !== 'last' ? byId(c.target) : lastSketch;
        if (!cs || cs.type !== 'sketch') throw new Error('нет эскиза для углов контура');
        cs.corner = c.kind === 'chamfer' ? 'chamfer' : 'fillet';
        cs.cornerSize = nn(c.size, 2);
        cur = cs;
      } else if (c.op === 'thread' || c.op === 'fillet' || c.op === 'chamfer') {
        var t = c.target && c.target !== 'last' ? byId(c.target) : null;
        if (!t) t = c.op === 'thread' ? (lastCut || lastSolid)
          : (c.target === 'cut' ? (lastCut || lastSolid) : (lastSolid || lastCut));
        if (!t) throw new Error('нет операции для резьбы/кромки');
        if (c.op === 'thread') { t.thread = 'thread'; t.pitch = nn(c.pitch, 1); }
        else {
          var kind = c.op === 'fillet' ? 'fillet' : 'chamfer';
          if (c.edge === 'top' || c.edge === 'both' || !c.edge) t.edgeTop = kind;
          if (c.edge === 'bottom' || c.edge === 'both' || !c.edge) t.edgeBottom = kind;
          t.edgeSize = nn(c.size, 1);
        }
        cur = t;
      } else if (c.op === 'align') {
        var a = c.target && c.target !== 'last' ? byId(c.target) : cur;
        if (!a || a.x === undefined) throw new Error('нечего выравнивать');
        if (c.to === 'center') throw new Error('align к центру доступен только в интерфейсе (нужна готовая модель)');
        if (c.axis === 'x' || c.axis === 'both') a.x = 0;
        if (c.axis === 'y' || c.axis === 'both') a.y = 0;
        cur = a;
      } else if (c.op === 'delete') {
        var idx = -1;
        if (c.id) { for (var di = 0; di < doc.features.length; di++) if (doc.features[di].id === c.id) idx = di; }
        else idx = doc.features.length - 1;
        if (idx >= 0) {
          var removedId = doc.features[idx].id;
          doc.features.splice(idx, 1);
          for (var dj = doc.features.length - 1; dj >= 0; dj--)
            if (doc.features[dj].type === 'extrude' && doc.features[dj].sketch === removedId) doc.features.splice(dj, 1);
        }
        cur = null;
      } else if (c.op === 'jscad') {
        if (!c.script) throw new Error('нет текста JSCAD-скрипта');
        doc.jscadScript = c.script; doc.jscadMode = true;
      } else if (c.op === 'export' || c.op === 'save' || c.op === 'fit') {
        /* В файле проекта действий не требует */
      } else {
        throw new Error('неизвестная команда: ' + c.op);
      }
    }
    return doc;
  }

  /* ---------- Импорт: OBJ / STL треугольниками {p,q,r} ---------- */
  function parseObj(text) {
    var verts = [], tris = [], lines = String(text || '').split(/\r?\n/), li, line, parts, i;
    for (li = 0; li < lines.length; li++) {
      line = lines[li].trim();
      if (line.indexOf('v ') === 0) {
        parts = line.split(/\s+/);
        if (parts.length >= 4) verts.push([parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])]);
      } else if (line.indexOf('f ') === 0) {
        parts = line.split(/\s+/).slice(1);
        var idxs = [];
        for (i = 0; i < parts.length; i++) {
          var raw = parseInt(parts[i].split('/')[0], 10);
          if (!raw) continue;
          var ix = raw < 0 ? verts.length + raw : raw - 1;
          if (ix >= 0 && ix < verts.length) idxs.push(ix);
        }
        for (i = 1; i + 1 < idxs.length; i++) {
          tris.push({ p: verts[idxs[0]].slice(), q: verts[idxs[i]].slice(), r: verts[idxs[i + 1]].slice() });
        }
      }
    }
    return tris;
  }

  function parseStl(content) {
    var tris = [], i, m;
    if (content instanceof Uint8Array || content instanceof ArrayBuffer) {
      var bytes = content instanceof Uint8Array ? content : new Uint8Array(content);
      if (bytes.length >= 84) {
        var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        var count = dv.getUint32(80, true);
        if (count > 0 && 84 + count * 50 === bytes.length) {
          for (i = 0; i < count; i++) {
            var o = 84 + i * 50 + 12, v = [];
            for (var k = 0; k < 9; k++) v.push(dv.getFloat32(o + k * 4, true));
            tris.push({ p: [v[0], v[1], v[2]], q: [v[3], v[4], v[5]], r: [v[6], v[7], v[8]] });
          }
          return tris;
        }
      }
      var s = '';
      for (i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + 32768)));
      content = s;
    }
    var verts = [], re = /vertex\s+(-?\d+(?:\.\d+)?(?:e[-+]?\d+)?)\s+(-?\d+(?:\.\d+)?(?:e[-+]?\d+)?)\s+(-?\d+(?:\.\d+)?(?:e[-+]?\d+)?)/gi;
    while ((m = re.exec(String(content || '')))) verts.push([parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])]);
    for (i = 0; i + 2 < verts.length; i += 3) tris.push({ p: verts[i], q: verts[i + 1], r: verts[i + 2] });
    return tris;
  }

  /* ---------- Импорт контуров: SVG и DXF ---------- */
  function cleanContour(pts) {
    var out = [], i, p;
    for (i = 0; i < pts.length; i++) {
      p = pts[i];
      if (!p || !isFinite(p[0]) || !isFinite(p[1])) continue;
      var last = out[out.length - 1];
      if (!last || Math.abs(last[0] - p[0]) > 1e-9 || Math.abs(last[1] - p[1]) > 1e-9) out.push([p[0], p[1]]);
    }
    if (out.length > 1) {
      var f = out[0], l = out[out.length - 1];
      if (Math.abs(f[0] - l[0]) < 1e-9 && Math.abs(f[1] - l[1]) < 1e-9) out.pop();
    }
    return out;
  }

  function parseSvgPath(d) {
    var tokens = String(d || '').match(/[MmLlHhVvCcSsQqTtZzAa]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) || [];
    var contours = [], pts = [], cur = [0, 0], start = null, prevC2 = null, prevQ = null, cmd = 'M', i = 0;
    function isCmd(t) { return /^[A-Za-z]$/.test(t); }
    function num() { return parseFloat(tokens[i++]); }
    function pt(rel) { var x = num(), y = num(); return rel ? [cur[0] + x, cur[1] + y] : [x, y]; }
    function flush() {
      var c = cleanContour(pts);
      if (c.length >= 2) contours.push(c);
      pts = [];
    }
    function cubic(p0, p1, p2, p3, steps) {
      for (var s = 1; s <= steps; s++) {
        var t = s / steps, u = 1 - t;
        pts.push([
          u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
          u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]
        ]);
      }
    }
    function quad(p0, p1, p2, steps) {
      for (var s = 1; s <= steps; s++) {
        var t = s / steps, u = 1 - t;
        pts.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
                  u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]);
      }
    }
    while (i < tokens.length) {
      if (isCmd(tokens[i])) {
        cmd = tokens[i++];
        if (cmd === 'Z' || cmd === 'z') {
          if (pts.length) flush();
          if (start) cur = start.slice();
          prevC2 = prevQ = null;
          continue;
        }
      }
      var rel = cmd === cmd.toLowerCase(), up = cmd.toUpperCase(), a, b, c2, end;
      if (i >= tokens.length) break;
      if (up === 'M') {
        var p0 = pt(rel);
        if (pts.length) flush();
        cur = p0; start = p0.slice(); pts = [p0.slice()];
        cmd = rel ? 'l' : 'L';
      } else if (up === 'L') {
        cur = pt(rel); pts.push(cur.slice());
      } else if (up === 'H') {
        var hx = num(); cur = [rel ? cur[0] + hx : hx, cur[1]]; pts.push(cur.slice());
      } else if (up === 'V') {
        var vyv = num(); cur = [cur[0], rel ? cur[1] + vyv : vyv]; pts.push(cur.slice());
      } else if (up === 'C') {
        a = pt(rel); b = pt(rel); end = pt(rel);
        cubic(cur, a, b, end, 8);
        prevC2 = b; prevQ = null; cur = end;
      } else if (up === 'S') {
        a = prevC2 ? [2 * cur[0] - prevC2[0], 2 * cur[1] - prevC2[1]] : cur.slice();
        b = pt(rel); end = pt(rel);
        cubic(cur, a, b, end, 8);
        prevC2 = b; prevQ = null; cur = end;
      } else if (up === 'Q') {
        a = pt(rel); end = pt(rel);
        quad(cur, a, end, 8);
        prevQ = a; prevC2 = null; cur = end;
      } else if (up === 'T') {
        a = prevQ ? [2 * cur[0] - prevQ[0], 2 * cur[1] - prevQ[1]] : cur.slice();
        end = pt(rel);
        quad(cur, a, end, 8);
        prevQ = a; prevC2 = null; cur = end;
      } else if (up === 'A') {
        num(); num(); num(); num(); num(); end = pt(rel);
        cur = end; pts.push(cur.slice()); /* дуга упрощённо прямой — для силуэтной печати хватает */
        prevC2 = prevQ = null;
      } else {
        i++; /* неизвестный токен — пропуск */
      }
    }
    if (pts.length) flush();
    return contours;
  }

  function svgAttr(tag, name) {
    var m = new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"', 'i').exec(tag);
    return m ? parseFloat(m[1]) : null;
  }

  function svgContours(text) {
    var s = String(text || ''), loops = [], m, vals, pts, i;
    var rePts = /<(?:polygon|polyline)\b[^>]*\bpoints\s*=\s*"([^"]*)"/gi;
    while ((m = rePts.exec(s))) {
      vals = nums(m[1]); pts = [];
      for (i = 0; i + 1 < vals.length; i += 2) pts.push([vals[i], vals[i + 1]]);
      pts = cleanContour(pts);
      if (pts.length >= 2) loops.push(pts);
    }
    var reRect = /<rect\b[^>]*>/gi;
    while ((m = reRect.exec(s))) {
      var x = svgAttr(m[0], 'x') || 0, y = svgAttr(m[0], 'y') || 0;
      var w = svgAttr(m[0], 'width'), h = svgAttr(m[0], 'height');
      if (w > 0 && h > 0) loops.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
    }
    var rePath = /<path\b[^>]*\bd\s*=\s*"([^"]*)"/gi;
    while ((m = rePath.exec(s))) {
      var pc = parseSvgPath(m[1]);
      for (i = 0; i < pc.length; i++) loops.push(pc[i]);
    }
    return loops;
  }

  function dxfContours(text) {
    var lines = String(text || '').split(/\r?\n/), pairs = [], i;
    for (i = 0; i + 1 < lines.length; i += 2) {
      var code = parseInt(lines[i].trim(), 10);
      if (isFinite(code)) pairs.push([code, lines[i + 1].trim()]);
    }
    var loops = [], type = null, data = {}, polyPts = [], pendingX = null, vertPts = [], vertPt = null;
    function finish() {
      if (type === 'LINE' && data.x1 !== undefined && data.x2 !== undefined) {
        loops.push([[data.x1, data.y1], [data.x2, data.y2]]);
      } else if (type === 'LWPOLYLINE' && polyPts.length >= 2) {
        loops.push(cleanContour(polyPts.slice()));
      } else if (type === 'CIRCLE' && data.cx !== undefined && data.r > 0) {
        var pts = [], k;
        for (k = 0; k < 24; k++) {
          var a = 2 * Math.PI * k / 24;
          pts.push([data.cx + data.r * Math.cos(a), data.cy + data.r * Math.sin(a)]);
        }
        loops.push(pts);
      } else if (type === 'VERTEX') {
        if (vertPt) vertPts.push([vertPt.x, vertPt.y]);
        vertPt = null;
      }
      if (type !== 'VERTEX' && vertPts.length >= 2) { loops.push(cleanContour(vertPts.slice())); vertPts = []; }
      data = {}; polyPts = []; pendingX = null;
      if (type !== 'VERTEX') vertPt = null;
    }
    for (i = 0; i < pairs.length; i++) {
      var code = pairs[i][0], val = pairs[i][1];
      if (code === 0) {
        finish();
        type = val.toUpperCase();
        continue;
      }
      var fv = parseFloat(val);
      if (type === 'LINE') {
        if (code === 10) data.x1 = fv; else if (code === 20) data.y1 = fv;
        else if (code === 11) data.x2 = fv; else if (code === 21) data.y2 = fv;
      } else if (type === 'CIRCLE') {
        if (code === 10) data.cx = fv; else if (code === 20) data.cy = fv; else if (code === 40) data.r = fv;
      } else if (type === 'LWPOLYLINE') {
        if (code === 10) pendingX = fv;
        else if (code === 20 && pendingX !== null) { polyPts.push([pendingX, fv]); pendingX = null; }
      } else if (type === 'VERTEX') {
        if (!vertPt) vertPt = {};
        if (code === 10) vertPt.x = fv; else if (code === 20) vertPt.y = fv;
      }
    }
    finish();
    return loops.filter(function (p) { return p.length >= 2; });
  }

  /* ---------- Галерея шаблонов деталей (типовые задачи для печати) ---------- */
  var TEMPLATES = [
    {
      name: 'Фланец 60×40', desc: 'Пластина 60×40×5, центр Ø10 и 4×Ø6 по окружности Ø30',
      commands: [
        { op: 'new', name: 'Фланец 60×40' },
        { op: 'sketch', shape: 'rect', w: 60, h: 40, corner: 'fillet', cornerSize: 3 },
        { op: 'extrude', h: 5 },
        { op: 'cut', shape: 'circle', d: 10, depth: 5 },
        { op: 'cut', shape: 'circle', d: 6, depth: 5, pattern: 'circle', count: 4, pcd: 30 }
      ]
    },
    {
      name: 'Шайба Ø50', desc: 'Внешний Ø50, толщина 4, отверстие Ø12 и 4×Ø5 по Ø36',
      commands: [
        { op: 'new', name: 'Шайба Ø50' },
        { op: 'sketch', shape: 'circle', d: 50 },
        { op: 'extrude', h: 4 },
        { op: 'cut', shape: 'circle', d: 12, depth: 4 },
        { op: 'cut', shape: 'circle', d: 5, depth: 4, pattern: 'circle', count: 4, pcd: 36 }
      ]
    },
    {
      name: 'Угольник', desc: 'Г-образная скоба 50×40, полка 5 мм, стойка высотой 40',
      commands: [
        { op: 'new', name: 'Угольник' },
        { op: 'sketch', shape: 'rect', w: 50, h: 40 },
        { op: 'extrude', h: 5 },
        { op: 'sketch', shape: 'rect', w: 50, h: 5, y: -17.5 },
        { op: 'extrude', z: 5, h: 35 }
      ]
    },
    {
      name: 'Коробка без верха', desc: 'Контейнер 70×50×35, стенка и дно 2,5 мм, стойки по углам с отверстиями Ø3',
      commands: [
        { op: 'new', name: 'Коробка без верха' },
        { op: 'primitive', shape: 'openbox', w: 70, d: 50, h: 35, wall: 2.5, mount: 'corners', postHole: 3 }
      ]
    },
    {
      name: 'Гайка М10', desc: 'Шестигранник 19 мм под ключ, высота 8, отверстие Ø10 (нарезать метчиком)',
      commands: [
        { op: 'new', name: 'Гайка М10' },
        { op: 'primitive', shape: 'prism', d: 19, n: 6, h: 8 },
        { op: 'cut', shape: 'circle', d: 10, depth: 8 }
      ]
    },
    {
      name: 'Планка с пазами', desc: 'Полоса 100×30×4 с тремя пазами 16×6',
      commands: [
        { op: 'new', name: 'Планка с пазами' },
        { op: 'sketch', shape: 'rect', w: 100, h: 30, corner: 'fillet', cornerSize: 4 },
        { op: 'extrude', h: 4 },
        { op: 'cut', shape: 'slot', len: 16, wid: 6, depth: 4, x: -34 },
        { op: 'cut', shape: 'slot', len: 16, wid: 6, depth: 4, x: 0 },
        { op: 'cut', shape: 'slot', len: 16, wid: 6, depth: 4, x: 34 }
      ]
    },
    {
      name: 'Основание с двумя стойками', desc: 'Пластина 60×24×4 и две стойки 8×24 высотой 30 по краям',
      commands: [
        { op: 'new', name: 'Основание с двумя стойками' },
        { op: 'sketch', shape: 'rect', w: 60, h: 24 },
        { op: 'extrude', h: 4 },
        { op: 'sketch', shape: 'rect', w: 8, h: 24, x: -24 },
        { op: 'extrude', z: 4, h: 26 },
        { op: 'sketch', shape: 'rect', w: 8, h: 24, x: 24 },
        { op: 'extrude', z: 4, h: 26 }
      ]
    }
  ];

  var api = {
    OPS: OPS, SYSTEM_PROMPT: SYSTEM_PROMPT, buildDocument: buildDocument,
    parseObj: parseObj, parseStl: parseStl, svgContours: svgContours, dxfContours: dxfContours,
    TEMPLATES: TEMPLATES,
    nums: nums, pitchFor: pitchFor, parse: parse,
    extractJson: extractJson, validate: validate,
    maskFromPixels: maskFromPixels, traceContour: traceContour,
    simplify: simplify, simplifyClosed: simplifyClosed, scaleContour: scaleContour,
    polyArea: polyArea, bbox: bbox, aiMessages: aiMessages
  };
  global.MiniCADAgent = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
