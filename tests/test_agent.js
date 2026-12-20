/* Тесты чистого модуля агента: node tests/test_agent.js
   Парсер текста, трассировка контура картинки, валидация команд ИИ. */
var fs = require('fs'), vm = require('vm'), path = require('path');
var code = fs.readFileSync(path.join(__dirname, '..', 'minicad-agent.js'), 'utf8');
var ctx = { console: console, Math: Math, JSON: JSON, Uint8Array: Uint8Array };
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(code, ctx);
var A = ctx.MiniCADAgent;
var ok = 0, fail = 0;
function check(name, cond, extra) { if (cond) { ok++; console.log('  ok  ' + name); } else { fail++; console.log('FAIL  ' + name + (extra !== undefined ? ' :: ' + extra : '')); } }
function near(a, b, t) { return Math.abs(a - b) < (t || 1e-3); }
check('модуль агента загружен', !!A && typeof A.parse === 'function');

/* --- Разбор простого текста --- */
var c = A.parse('куб 20 15 10');
check('куб: одна команда', c.length === 1 && c[0].op === 'primitive' && c[0].shape === 'box', JSON.stringify(c));
check('куб: размеры', c[0] && c[0].w === 20 && c[0].d === 15 && c[0].h === 10, JSON.stringify(c[0]));

c = A.parse('фланец 60 40 5, 4 отверстия 7 по окружности 50');
check('фланец: эскиз+выдавливание+отверстия', c.length === 3 && c[0].op === 'sketch' && c[1].op === 'extrude' && c[2].op === 'cut', JSON.stringify(c));
check('фланец: размер и массив', c[0] && c[0].w === 60 && c[0].h === 40 && c[1].h === 5 && c[2].pattern === 'circle' && c[2].count === 4 && c[2].pcd === 50 && c[2].d === 7, JSON.stringify(c));

c = A.parse('кольцо 40 20 толщина 5');
check('кольцо: круг, выдавливание, дырка', c.length === 3 && c[0].shape === 'circle' && c[0].d === 40 && c[1].h === 5 && c[2].d === 20 && c[2].depth === 5, JSON.stringify(c));

c = A.parse('ящик без верха 60 40 30 стенка 3');
check('открытый ящик', c.length === 1 && c[0].shape === 'openbox' && c[0].w === 60 && c[0].d === 40 && c[0].h === 30 && c[0].wall === 3, JSON.stringify(c));

c = A.parse('шайба диаметром 30 толщиной 2 отверстие 10');
check('шайба', c.length === 3 && c[0].d === 30 && c[2].d === 10, JSON.stringify(c));

c = A.parse('куб 20 20 10; цилиндр 6 25');
check('две команды через ;', c.length === 2 && c[1].shape === 'cylinder' && c[1].d === 6 && c[1].h === 25, JSON.stringify(c));

c = A.parse('деталь\nцилиндр 8 30\nотверстие 4 глубина 10');
check('команды по строкам', c.length >= 2 && c[0].shape === 'cylinder' && c[c.length - 1].op === 'cut', JSON.stringify(c));

c = A.parse('надпись ПРИНТ высотой 8 глубиной 1');
check('текст сохраняет регистр', c.length === 1 && c[0].op === 'text' && String(c[0].str).toUpperCase() === 'ПРИНТ' && c[0].size === 8, JSON.stringify(c));

c = A.parse('скругли углы 2');
check('скруглить углы контура', c.length === 1 && c[0].op === 'corner' && c[0].kind === 'fillet' && c[0].size === 2, JSON.stringify(c));

c = A.parse('фаску сверху 1');
check('фаска сверху', c.length === 1 && c[0].op === 'chamfer' && c[0].edge === 'top' && c[0].size === 1, JSON.stringify(c));

c = A.parse('резьба M8');
check('резьба M8 шаг 1.25', c.length === 1 && c[0].op === 'thread' && near(c[0].pitch, 1.25), JSON.stringify(c));

c = A.parse('паз 24 8 глубина 3');
check('паз', c.length === 1 && c[0].op === 'cut' && c[0].shape === 'slot' && c[0].len === 24 && c[0].wid === 8 && c[0].depth === 3, JSON.stringify(c));

c = A.parse('9 отверстий сеткой 3x3 диаметр 6 шаг 15, глубина 5');
check('отверстия сеткой', c.length === 1 && c[0].pattern === 'grid' && c[0].nx === 3 && c[0].ny === 3 && c[0].d === 6 && c[0].px === 15 && c[0].depth === 5, JSON.stringify(c));

c = A.parse('шестигранник 30 высота 10');
check('шестигранник-призма', c.length === 1 && c[0].shape === 'prism' && c[0].n === 6 && c[0].d === 30 && c[0].h === 10, JSON.stringify(c));

c = A.parse('тор 40 10');
check('тор', c.length === 1 && c[0].shape === 'torus' && c[0].d === 40 && c[0].h === 10, JSON.stringify(c));

c = A.parse('абракадабра без цифр');
check('непонятная фраза -> error', c.length === 1 && c[0].op === 'error', JSON.stringify(c));

c = A.parse('[{"op":"primitive","shape":"sphere","d":12}]');
check('JSON-массив напрямую', c.length === 1 && c[0].op === 'primitive', JSON.stringify(c));

/* --- Валидация команд (в т.ч. ответов ИИ) --- */
check('валидация: куб ок', A.validate([{ op: 'primitive', shape: 'box', w: 10, d: 10, h: 10 }]).ok === true);
check('валидация: неизвестная op запрещена', A.validate([{ op: 'exec', cmd: 'rm' }]).ok === false);
check('валидация: полигон из 2 точек запрещён', A.validate([{ op: 'sketch', shape: 'poly', points: [[0, 0], [1, 1]] }]).ok === false);
check('валидация: полигон ок', A.validate([{ op: 'sketch', shape: 'poly', points: [[0, 0], [10, 0], [10, 10], [0, 10]] }]).ok === true);
check('валидация: NaN запрещён', A.validate([{ op: 'primitive', shape: 'box', w: NaN }]).ok === false);
check('OPS содержит poly-совместимые команды', A.OPS && A.OPS.indexOf('corner') >= 0 && A.OPS.indexOf('sketch') >= 0);

/* --- Ответ ИИ: достать JSON из прозы/ограждения --- */
var aiText = 'Вот план:\n```json\n[{"op":"new"},{"op":"primitive","shape":"box","w":20,"d":20,"h":10}]\n```\nГотово!';
var got = A.extractJson(aiText);
check('extractJson из ограждения', Array.isArray(got) && got.length === 2 && got[1].shape === 'box', JSON.stringify(got));
got = A.extractJson('{"op":"demo"}');
check('extractJson объекта', got && got.op === 'demo', JSON.stringify(got));
got = A.extractJson('тут нет json');
check('extractJson без json -> null', got === null);
check('промпт ИИ описывает команды', /op/.test(A.SYSTEM_PROMPT) && /poly/.test(A.SYSTEM_PROMPT) && /primitive/.test(A.SYSTEM_PROMPT));

/* --- Маска из пикселей --- */
/* Белый фон 20x14, чёрный прямоугольник x[4..15], y[3..10], один прозрачный пиксель фона */
function makePixels() {
  var w = 20, h = 14, data = new Uint8Array(w * h * 4), i, x, y, lum;
  for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
    var inside = x >= 4 && x <= 15 && y >= 3 && y <= 10;
    lum = inside ? 0 : 255;
    i = (y * w + x) * 4;
    data[i] = lum; data[i + 1] = lum; data[i + 2] = lum; data[i + 3] = 255;
  }
  data[3] = 0; /* прозрачный уголок */
  return { data: data, w: w, h: h };
}
var px = makePixels();
var mask = A.maskFromPixels(px.data, px.w, px.h, 'dark');
var filled = 0; for (var mi = 0; mi < mask.length; mi++) filled += mask[mi];
check('маска dark: прямоугольник 12x8=96', filled === 96, filled);
var maskA = A.maskFromPixels(px.data, px.w, px.h, 'alpha');
check('маска alpha: только непрозрачные', filled === 96 && maskA[0] === 0 && maskA[1 * 4] === 1, maskA[0] + '/' + maskA[4]);

/* --- Трассировка контура (marching squares) --- */
var loops = A.traceContour(mask, px.w, px.h);
check('контур найден', loops.length >= 1 && loops[0].length >= 4, loops.length && loops[0].length);
var bb = A.bbox(loops[0]);
check('контур: bbox около 4..16 x 3..11', near(bb.minX, 4, 0.6) && near(bb.maxX, 16, 0.6) && near(bb.minY, 3, 0.6) && near(bb.maxY, 11, 0.6), JSON.stringify(bb));
check('контур: площадь положительная после ориентации', A.polyArea(loops[0]) !== 0, A.polyArea(loops[0]));

var simple = A.simplifyClosed(loops[0], 1.5);
check('упрощение: <= 8 точек у прямоугольника', simple.length >= 4 && simple.length <= 8, simple.length);

var scaled = A.scaleContour(simple, A.bbox(simple), 60, false);
var sbb = A.bbox(scaled);
check('масштаб по ширине 60 мм', near(sbb.maxX - sbb.minX, 60, 0.5), JSON.stringify(sbb));
check('масштаб: центр около (0,0)', near((sbb.minX + sbb.maxX) / 2, 0, 0.5) && near((sbb.minY + sbb.maxY) / 2, 0, 0.5), JSON.stringify(sbb));
check('масштаб: Y перевёрнута (верх картинки = +Y)', scaled.length > 0 && Math.max.apply(null, scaled.map(function (p) { return p[1]; })) > 0);

/* Г-образная маска: контур невыпуклый, площадь меньше описанного прямоугольника */
var W2 = 16, H2 = 16, m2 = new Uint8Array(W2 * H2), x2, y2;
for (y2 = 0; y2 < H2; y2++) for (x2 = 0; x2 < W2; x2++) {
  if ((x2 < 6 && y2 < 14) || (y2 < 6 && x2 < 14)) m2[y2 * W2 + x2] = 1;
}
var loops2 = A.traceContour(m2, W2, H2);
check('Г-контур найден', loops2.length >= 1 && loops2[0].length >= 6, loops2.length);
var a2 = Math.abs(A.polyArea(loops2[0]));
check('Г-контур: площадь заметно меньше 14x14', a2 > 60 && a2 < 170, a2);

/* Пустая маска */
check('пустая маска -> нет контуров', A.traceContour(new Uint8Array(25), 5, 5).length === 0);

/* Упрощение открытой цепочки убирает коллинеарные точки */
var chain = A.simplify([[0, 0], [5, 0], [10, 0], [10, 5], [10, 10]], 0.5);
check('simplify убирает прямую точку', chain.length === 3, JSON.stringify(chain));

/* --- buildDocument: команды агента -> документ MiniCAD (файл проекта) --- */
check('buildDocument существует', typeof A.buildDocument === 'function');
if (typeof A.buildDocument === 'function') {
  var seqN = 100;
  var doc1 = A.buildDocument([
    { op: 'sketch', shape: 'rect', w: 60, h: 40 },
    { op: 'extrude', h: 5 },
    { op: 'cut', shape: 'circle', d: 7, depth: 5, pattern: 'circle', count: 4, pcd: 50 }
  ], { name: 'Фланец', uidFn: function () { return 't' + (seqN++); } });
  check('buildDocument: имя и единица', doc1.name === 'Фланец' && doc1.units === 'mm' && doc1.version === 1, JSON.stringify(doc1.name));
  check('buildDocument: 3 операции', doc1.features.length === 3, doc1.features.length);
  check('buildDocument: выдавливание ссылается на эскиз', doc1.features[1].sketch === doc1.features[0].id, JSON.stringify(doc1.features[1]));
  check('buildDocument: типы и поля отверстия', doc1.features[2].type === 'cut' && doc1.features[2].pattern === 'circle' && doc1.features[2].pcd === 50, JSON.stringify(doc1.features[2]));

  var doc2 = A.buildDocument([
    { op: 'sketch', shape: 'poly', points: [[0, 0], [20, 0], [20, 10], [0, 10]] },
    { op: 'extrude', h: 3 },
    { op: 'corner', kind: 'fillet', size: 2 }
  ], { uidFn: function () { return 'p' + (seqN++); } });
  check('buildDocument: poly-точки сохранены', Array.isArray(doc2.features[0].points) && doc2.features[0].points.length === 4, JSON.stringify(doc2.features[0].points));
  check('buildDocument: corner применён к последнему эскизу', doc2.features[0].corner === 'fillet' && doc2.features[0].cornerSize === 2, JSON.stringify(doc2.features[0]));

  var doc3 = A.buildDocument([
    { op: 'new', name: 'Сброс' },
    { op: 'primitive', shape: 'box', w: 10, d: 10, h: 10 },
    { op: 'fillet', edge: 'top', size: 1 },
    { op: 'delete' }
  ], { uidFn: function () { return 'q' + (seqN++); } });
  check('buildDocument: new+delete в конце пусто', doc3.name === 'Сброс' && doc3.features.length === 0, JSON.stringify(doc3));

  var threw = false;
  try { A.buildDocument([{ op: 'extrude', h: 5 }]); } catch (e) { threw = /эскиз/.test(e.message); }
  check('buildDocument: выдавливание без эскиза — ошибка', threw === true);

  var doc4 = A.buildDocument([
    { op: 'jscad', script: 'return куб(10,10,10,true);' }
  ], { uidFn: function () { return 'j' + (seqN++); } });
  check('buildDocument: jscad сохраняется в проект', doc4.jscadMode === true && /куб/.test(doc4.jscadScript || ''), JSON.stringify(doc4));
}

/* --- Импорт: OBJ / STL (ascii+binary) / SVG / DXF --- */
var objParsed = A.parseObj('o test\nv 0 0 0\nv 10 0 0\nv 10 10 0\nv 0 10 0\nf 1 2 3 4\n');
check('OBJ: квадрат -> 2 треугольника', objParsed.length === 2, objParsed.length);
check('OBJ: координаты вершин', objParsed[0] && objParsed[0].p[0] === 0 && objParsed[0].q[0] === 10 && objParsed[0].r[1] === 10, JSON.stringify(objParsed[0]));
var objNeg = A.parseObj('v 0 0 0\nv 5 0 0\nv 0 5 0\nf -3 -2 -1\n');
check('OBJ: отрицательные индексы', objNeg.length === 1 && objNeg[0].q[0] === 5, JSON.stringify(objNeg));

var stlAscii = 'solid t\n facet normal 0 0 1\n  outer loop\n   vertex 0 0 0\n   vertex 8 0 0\n   vertex 0 8 0\n  endloop\n endfacet\nendsolid t\n';
var stlParsed = A.parseStl(stlAscii);
check('STL ascii: 1 треугольник', stlParsed.length === 1 && stlParsed[0].q[0] === 8, JSON.stringify(stlParsed));

var stlBytes = new Uint8Array(84 + 50);
var dv = new DataView(stlBytes.buffer);
dv.setUint32(80, 1, true);
var bf = [0, 0, 1, 0, 0, 0, 6, 0, 0, 0, 6, 0];
bf.forEach(function (v, i) { dv.setFloat32(84 + i * 4, v, true); });
var stlBin = A.parseStl(stlBytes);
check('STL binary: 1 треугольник', stlBin.length === 1 && stlBin[0].r[1] === 6, JSON.stringify(stlBin));

var svg = '<svg xmlns="http://www.w3.org/2000/svg"><polygon points="0,0 20,0 20,10 0,10"/><path d="M 30 0 L 40 0 L 40 10 L 30 10 Z"/><rect x="50" y="0" width="10" height="10"/></svg>';
var svgLoops = A.svgContours(svg);
check('SVG: три контура (polygon, path, rect)', svgLoops.length === 3, svgLoops.length);
check('SVG: контур path — 4 точки', svgLoops[1] && svgLoops[1].length === 4, svgLoops[1] && svgLoops[1].length);
var svgCurve = A.svgContours('<path d="M0,0 C10,0 20,10 20,20 L0,20 Z"/>');
check('SVG: кривая Безье развёрнута в точки', svgCurve.length === 1 && svgCurve[0].length > 6, svgCurve[0] && svgCurve[0].length);

var dxf = [
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '10', '0', '20', '0', '10', '30', '20', '0', '10', '30', '20', '15', '10', '0', '20', '15',
  '0', 'CIRCLE', '10', '50', '20', '50', '40', '10',
  '0', 'ENDSEC', '0', 'EOF'
].join('\n');
var dxfLoops = A.dxfContours(dxf);
check('DXF: полилиния + круг = 2 контура', dxfLoops.length === 2, dxfLoops.length);
check('DXF: круг развёрнут в многоугольник', dxfLoops[1] && dxfLoops[1].length >= 12, dxfLoops[1] && dxfLoops[1].length);

console.log('\n' + ok + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
