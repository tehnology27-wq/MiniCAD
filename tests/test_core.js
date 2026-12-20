/* Тесты ядра: node tests/test_core.js */
var fs = require('fs'), vm = require('vm'), path = require('path');
var core = fs.readFileSync(path.join(__dirname, '..', 'minicad-core.js'), 'utf8');
var ctx = { Blob: Blob, DataView: DataView, ArrayBuffer: ArrayBuffer, Math: Math, JSON: JSON };
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'jscad-lib.js'), 'utf8'), ctx);
vm.runInContext(core, ctx);
var C = ctx.MiniCAD, JC = ctx.jscadModeling;
var ok = 0, fail = 0;
function check(name, cond, extra) { if (cond) { ok++; console.log('  ok  ' + name); } else { fail++; console.log('FAIL  ' + name + (extra !== undefined ? ' :: ' + extra : '')); } }
function near(a, b, tol) { return Math.abs(a - b) < (tol || 1e-3); }

var rect = C.shapePoly({ shape: 'rect', w: 60, h: 40, x: 0, y: 0, rot: 0 });
check('rect area', near(C.area(rect), 2400), C.area(rect));
var circ = C.shapePoly({ shape: 'circle', d: 10, x: 0, y: 0, rot: 0 });
check('circle area', near(C.area(circ), Math.PI * 25, 0.5), C.area(circ));
var sub = C.subtractConvex(rect, circ);
var subArea = 0; sub.forEach(function (p) { subArea += C.area(p); });
check('rect - circle area', near(subArea, 2400 - Math.PI * 25, 1), subArea);
var u = C.unionSets([C.shapePoly({ shape: 'rect', w: 40, h: 40 })], [C.shapePoly({ shape: 'rect', w: 40, h: 40, x: 20 })]);
var uArea = 0; u.forEach(function (p) { uArea += C.area(p); });
check('union of two overlapping rects', near(uArea, 2400, 1e-6), uArea);

function demo() {
  var sk = { id: 's1', type: 'sketch', enabled: true, shape: 'rect', w: 60, h: 40, x: 0, y: 0, rot: 0 };
  return { features: [
    sk,
    { id: 'e1', type: 'extrude', enabled: true, sketch: 's1', z: 0, h: 5 },
    { id: 'c1', type: 'cut', enabled: true, shape: 'circle', d: 10, x: 0, y: 0, rot: 0, z: 0, depth: 5, pattern: 'none' },
    { id: 'c2', type: 'cut', enabled: true, shape: 'circle', d: 6, x: 0, y: 0, rot: 0, z: 0, depth: 5, pattern: 'circle', count: 4, pcd: 30, angle: 0 }
  ] };
}
var mesh = C.rebuild(demo());
var expectedVol = (2400 - Math.PI * 25 - 4 * Math.PI * 9) * 5;
check('flange triangles > 0', mesh.tris.length > 100, mesh.tris.length);
check('flange volume', near(mesh.stats.volume, expectedVol, 5), mesh.stats.volume + ' vs ' + expectedVol);
check('flange bbox', near(mesh.stats.size[0], 60, 1e-6) && near(mesh.stats.size[1], 40, 1e-6) && near(mesh.stats.size[2], 5, 1e-6), JSON.stringify(mesh.stats.size));
check('no warnings', mesh.warns.length === 0, JSON.stringify(mesh.warns));

/* Проверка замкнутости: каждое ребро ровно в двух треугольниках */
function edgeKey(a, b) {
  function k(p) { return p.map(function (v) { return Math.round(v * 10000) / 10000; }).join(','); }
  var ka = k(a), kb = k(b);
  return ka < kb ? ka + '|' + kb : kb + '|' + ka;
}
var edges = {};
mesh.tris.forEach(function (t) {
  [[t.p, t.q], [t.q, t.r], [t.r, t.p]].forEach(function (e) { edges[edgeKey(e[0], e[1])] = (edges[edgeKey(e[0], e[1])] || 0) + 1; });
});
var bad = 0, bads = [];
for (var e in edges) if (edges[e] !== 2) { bad++; if (bads.length < 5) bads.push(e + ':' + edges[e]); }
check('watertight manifold', bad === 0, bad + ' bad edges ' + bads.join(' ; '));

/* Слепое отверстие: дно должно быть */
var blind = demo(); blind.features[2].depth = 2;
var bm = C.rebuild(blind);
check('blind hole volume', near(bm.stats.volume, (2400 - Math.PI * 25 - 4 * Math.PI * 9) * 2 + (2400 - 4 * Math.PI * 9) * 3, 5), bm.stats.volume);
var bEdges = {};
bm.tris.forEach(function (t) { [[t.p, t.q], [t.q, t.r], [t.r, t.p]].forEach(function (x) { var kk = edgeKey(x[0], x[1]); bEdges[kk] = (bEdges[kk] || 0) + 1; }); });
var bbad = 0; for (var be in bEdges) if (bEdges[be] !== 2) bbad++;
check('blind hole watertight', bbad === 0, bbad);

/* Две выдавливания (ступенчатая деталь) */
var step = { features: [
  { id: 's1', type: 'sketch', enabled: true, shape: 'rect', w: 60, h: 40, x: 0, y: 0, rot: 0 },
  { id: 's2', type: 'sketch', enabled: true, shape: 'rect', w: 30, h: 40, x: 15, y: 0, rot: 0 },
  { id: 'e1', type: 'extrude', enabled: true, sketch: 's1', z: 0, h: 5 },
  { id: 'e2', type: 'extrude', enabled: true, sketch: 's2', z: 5, h: 5 }
] };
var sm = C.rebuild(step);
check('stepped volume', near(sm.stats.volume, 60 * 40 * 5 + 30 * 40 * 5, 1e-4), sm.stats.volume);
var sEdges = {};
sm.tris.forEach(function (t) { [[t.p, t.q], [t.q, t.r], [t.r, t.p]].forEach(function (x) { var kk = edgeKey(x[0], x[1]); sEdges[kk] = (sEdges[kk] || 0) + 1; }); });
var sbad = 0; for (var se in sEdges) if (sEdges[se] !== 2) sbad++;
check('stepped watertight', sbad === 0, sbad);

/* Перекрывающиеся выдавливания в одном слое */
var ov = { features: [
  { id: 's1', type: 'sketch', enabled: true, shape: 'rect', w: 40, h: 40, x: 0, y: 0, rot: 0 },
  { id: 's2', type: 'sketch', enabled: true, shape: 'rect', w: 40, h: 40, x: 20, y: 0, rot: 0 },
  { id: 'e1', type: 'extrude', enabled: true, sketch: 's1', z: 0, h: 5 },
  { id: 'e2', type: 'extrude', enabled: true, sketch: 's2', z: 0, h: 5 }
] };
var om = C.rebuild(ov);
check('overlap union volume', near(om.stats.volume, 2400 * 5, 1e-3), om.stats.volume);

/* Пазы и многоугольники */
var slot = C.shapePoly({ shape: 'slot', len: 30, wid: 10, x: 0, y: 0, rot: 0 });
check('slot convex area', near(C.area(slot), 10 * 20 + Math.PI * 25, 2), C.area(slot));
var poly = C.shapePoly({ shape: 'polygon', d: 20, n: 6, x: 0, y: 0, rot: 0 });
check('hexagon area', near(C.area(poly), 3 * Math.sqrt(3) / 2 * 100, 1), C.area(poly));

/* Фаска верхней кромки выдавливания */
function edgesDoc(extra) {
  var sk = { id: 's', type: 'sketch', enabled: true, shape: 'rect', w: 20, h: 20, x: 0, y: 0, rot: 0 };
  var ex = { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 10 };
  for (var k in extra) ex[k] = extra[k];
  return { features: [sk, ex] };
}
var plain = C.rebuild(edgesDoc({}));
var cham = C.rebuild(edgesDoc({ edgeTop: 'chamfer', edgeSize: 1 }));
check('chamfer removes material', cham.stats.volume < plain.stats.volume && cham.stats.volume > plain.stats.volume * 0.97,
      plain.stats.volume + ' -> ' + cham.stats.volume);
function watertight(mesh) {
  var edges = {};
  mesh.tris.forEach(function (t) { [[t.p, t.q], [t.q, t.r], [t.r, t.p]].forEach(function (e) { var kk = edgeKey(e[0], e[1]); edges[kk] = (edges[kk] || 0) + 1; }); });
  var bad = 0; for (var e in edges) if (edges[e] !== 2) bad++;
  return bad;
}
check('chamfer watertight', watertight(cham) === 0, watertight(cham));
var fil = C.rebuild(edgesDoc({ edgeTop: 'fillet', edgeBottom: 'fillet', edgeSize: 1 }));
check('fillet watertight', watertight(fil) === 0, watertight(fil));
check('fillet volume between chamfer and plain', fil.stats.volume < plain.stats.volume && fil.stats.volume > cham.stats.volume * 0.98,
      fil.stats.volume);

/* Фаска/скругление углов эскиза */
var cs = { id: 's', type: 'sketch', enabled: true, shape: 'rect', w: 20, h: 20, corner: 'chamfer', cornerSize: 2 };
check('corner chamfer area', near(C.area(C.shapePoly(cs)), 400 - 8, 1e-6), C.area(C.shapePoly(cs)));
var rs = { id: 's', type: 'sketch', enabled: true, shape: 'rect', w: 20, h: 20, corner: 'fillet', cornerSize: 2 };
check('corner fillet area', C.area(C.shapePoly(rs)) < 400 && C.area(C.shapePoly(rs)) > 380, C.area(C.shapePoly(rs)));
var cornerMesh = C.rebuild({ features: [cs, { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 5 }] });
check('corner chamfer watertight', watertight(cornerMesh) === 0, watertight(cornerMesh));

/* Резьба во отверстии */
var threadDoc = function (isCut) {
  var base = [
    { id: 's', type: 'sketch', enabled: true, shape: 'rect', w: 30, h: 30 },
    { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 5 }
  ];
  if (isCut) base.push({ id: 'c', type: 'cut', enabled: true, shape: 'circle', d: 10, x: 0, y: 0, z: 0, depth: 4, pattern: 'none', thread: 'thread', pitch: 1 });
  else base[0] = { id: 's', type: 'sketch', enabled: true, shape: 'circle', d: 10, x: 0, y: 0 };
  if (!isCut) base[1].thread = 'thread'; if (!isCut) base[1].pitch = 1;
  return { features: base };
};
var ti = C.rebuild(threadDoc(true));
check('internal thread layers', ti.layers.length >= 15, ti.layers.length);
check('internal thread watertight', watertight(ti) === 0, watertight(ti));
var plainHole = C.rebuild({ features: [
  { id: 's', type: 'sketch', enabled: true, shape: 'rect', w: 30, h: 30 },
  { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 5 },
  { id: 'c', type: 'cut', enabled: true, shape: 'circle', d: 10, x: 0, y: 0, z: 0, depth: 4, pattern: 'none' }
] });
var plainMinor = C.rebuild({ features: [
  { id: 's', type: 'sketch', enabled: true, shape: 'rect', w: 30, h: 30 },
  { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 5 },
  { id: 'c', type: 'cut', enabled: true, shape: 'circle', d: 8.8, x: 0, y: 0, z: 0, depth: 4, pattern: 'none' }
] });
check('internal thread between minor and major hole', plainHole.stats.volume < ti.stats.volume && ti.stats.volume < plainMinor.stats.volume,
      plainHole.stats.volume + ' < ' + ti.stats.volume + ' < ' + plainMinor.stats.volume);
var te = C.rebuild(threadDoc(false));
check('external thread layers', te.layers.length >= 15, te.layers.length);
check('external thread watertight', watertight(te) === 0, watertight(te));
check('thread triangle count moderate', ti.tris.length < 60000 && te.tris.length < 60000, ti.tris.length + '/' + te.tris.length);

/* Вырез, выходящий за пределы заготовки */
var over = { features: [
  { id: 's', type: 'sketch', enabled: true, shape: 'rect', w: 40, h: 40 },
  { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 5 },
  { id: 'c', type: 'cut', enabled: true, shape: 'rect', w: 60, h: 10, x: 0, y: 0, z: 0, depth: 5, pattern: 'none' }
] };
var om2 = C.rebuild(over);
check('cut beyond profile volume', near(om2.stats.volume, (1600 - 400) * 5, 1e-4), om2.stats.volume);
var oe = {}; om2.tris.forEach(function (t) { [[t.p, t.q], [t.q, t.r], [t.r, t.p]].forEach(function (x) { var kk = edgeKey(x[0], x[1]); oe[kk] = (oe[kk] || 0) + 1; }); });
var obad = 0; for (var oe2 in oe) if (oe[oe2] !== 2) obad++;
check('cut beyond profile watertight', obad === 0, obad);

/* Пересекающиеся отверстия */
var inter = { features: [
  { id: 's', type: 'sketch', enabled: true, shape: 'rect', w: 60, h: 40 },
  { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 5 },
  { id: 'c1', type: 'cut', enabled: true, shape: 'circle', d: 20, x: -6, y: 0, z: 0, depth: 5, pattern: 'none' },
  { id: 'c2', type: 'cut', enabled: true, shape: 'circle', d: 20, x: 6, y: 0, z: 0, depth: 5, pattern: 'none' }
] };
var im = C.rebuild(inter);
check('overlapping holes volume', im.stats.volume > 0 && im.stats.volume < 2400 * 5, im.stats.volume);
var ie = {}; im.tris.forEach(function (t) { [[t.p, t.q], [t.q, t.r], [t.r, t.p]].forEach(function (x) { var kk = edgeKey(x[0], x[1]); ie[kk] = (ie[kk] || 0) + 1; }); });
var ibad = 0; for (var ie2 in ie) if (ie[ie2] !== 2) ibad++;
check('overlapping holes watertight', ibad === 0, ibad);

/* Примитивы и булевы операции в духе Tinkercad */
function prim(mode, shape, extra) {
  var p = { id: 'p', type: 'primitive', enabled: true, shape: shape, w: 20, d: 20, d1: 10, d2: 4, n: 6,
            x: 0, y: 0, z: 0, h: 10, mode: mode };
  for (var k in extra) p[k] = extra[k];
  return { features: [p] };
}
['box', 'cylinder', 'prism', 'cone', 'sphere'].forEach(function (shape) {
  var m2 = C.rebuild(prim('join', shape));
  check('primitive ' + shape + ' volume', m2.stats.volume > 0 && m2.warns.length === 0, m2.stats.volume);
  check('primitive ' + shape + ' watertight', watertight(m2) === 0, watertight(m2));
});
var openB = C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2 }));
check('ящик без верха: объём', near(openB.stats.volume, 40 * 30 * 20 - 36 * 26 * 18, 10), openB.stats.volume);
check('ящик без верха: герметичность', C.meshHealth(openB).ok, JSON.stringify(C.meshHealth(openB)));

['chamfer', 'fillet'].forEach(function (be) {
  var em = C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2, boxEdge: be, boxEdgeSize: 1 }));
  check('ящик: ' + be + ' герметичность', C.meshHealth(em).ok, JSON.stringify(C.meshHealth(em)));
  check('ящик: ' + be + ' меняет объём', Math.abs(em.stats.volume - openB.stats.volume) > 1, em.stats.volume);
});

var wallThin = C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2, wallLeft: 1 }));
var wallThick = C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2, wallRight: 4, wallBack: 5 }));
check('ящик: тонкая стенка уменьшает объём', wallThin.stats.volume < openB.stats.volume - 1, wallThin.stats.volume);
check('ящик: толстые стенки увеличивают объём', wallThick.stats.volume > openB.stats.volume + 1, wallThick.stats.volume);
check('ящик: разная толщина герметична', C.meshHealth(wallThin).ok && C.meshHealth(wallThick).ok,
  JSON.stringify([C.meshHealth(wallThin), C.meshHealth(wallThick)]));
check('ящик: все стенки по умолчанию равны', near(
  C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2, wallLeft: 2, wallRight: 2, wallFront: 2, wallBack: 2 })).stats.volume,
  openB.stats.volume, 1e-6));

['grooveOut', 'grooveIn', 'grooveMid', 'rimOut', 'rimMid', 'rimIn'].forEach(function (rim) {
  var m = C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2, rim: rim, rimWidth: 2, rimHeight: 3 }));
  check('бортик ' + rim + ': герметичность', C.meshHealth(m).ok, JSON.stringify(C.meshHealth(m)));
});
var postsM = C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2, mount: 'corners', postW: 8, postD: 8, postHole: 3 }));
check('стойки по углам: объём больше', postsM.stats.volume > openB.stats.volume, postsM.stats.volume);
check('стойки по углам: герметичность', C.meshHealth(postsM).ok, JSON.stringify(C.meshHealth(postsM)));
var postsRim = C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2, rim: 'rimOut', rimWidth: 2, rimHeight: 3, mount: 'corners', postW: 8, postD: 8, postHole: 3 }));
check('стойки + бортик: герметичность', C.meshHealth(postsRim).ok, JSON.stringify(C.meshHealth(postsRim)));
var postsRimH = C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2, rim: 'rimOut', rimWidth: 2, rimHeight: 3, mount: 'corners', postW: 8, postD: 8, postHole: 3, postHeightMode: 'rim' }));
check('стойки до бортика', postsRimH.stats.size[2] > 22.9, postsRimH.stats.size[2]);
var postsCustom = C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2, mount: 'corners', postW: 8, postD: 8, postHole: 3, postHeightMode: 'custom', postHeight: 10 }));
check('произвольная высота стоек', postsCustom.stats.volume < postsM.stats.volume, postsCustom.stats.volume);
check('высота стоек: герметичность', C.meshHealth(postsCustom).ok, JSON.stringify(C.meshHealth(postsCustom)));

var rimOutM = C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2, rim: 'rimOut', rimWidth: 2, rimHeight: 3 }));
check('наружный бортик поднимается вверх', rimOutM.stats.size[2] > 20, rimOutM.stats.size[2]);
check('наружный бортик не расширяет стенку', near(rimOutM.stats.size[0], 40, 0.01) && near(rimOutM.stats.size[1], 30, 0.01), JSON.stringify(rimOutM.stats.size));
var rimInM = C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2, rim: 'rimIn', rimWidth: 2, rimHeight: 3 }));
check('внутренний бортик поднимается вверх', rimInM.stats.size[2] > 20, rimInM.stats.size[2]);
check('внутренний бортик не расширяет наружу', near(rimInM.stats.size[0], 40, 0.01) && near(rimInM.stats.size[1], 30, 0.01), JSON.stringify(rimInM.stats.size));
var grooveOutM = C.rebuild(prim('join', 'openbox', { w: 40, d: 30, h: 20, wall: 2, rim: 'grooveOut', rimWidth: 2, rimHeight: 3 }));
check('наружная выемка уменьшает объём', grooveOutM.stats.volume < openB.stats.volume, grooveOutM.stats.volume);

function withSideHoles(doc) { return C.applySideHoles(C.rebuild(doc), doc.features, JC); }
function topHoleDoc(ht) {
  return { features: [
    { id: 'p', type: 'primitive', enabled: true, shape: 'box', w: 20, d: 20, h: 10, z: 0, mode: 'join' },
    { id: 'c', type: 'cut', enabled: true, shape: 'circle', d: 6, x: 3, y: 2, z: 10, dir: '-1', axis: 'z', depth: 12, pattern: 'none', holeType: ht || 'plain' }
  ] };
}
var topPlain = C.rebuild(topHoleDoc('plain'));
check('верхнее отверстие вниз: объём', near(topPlain.stats.volume, 4000 - Math.PI * 9 * 10, 60), topPlain.stats.volume);
check('верхнее отверстие вниз: герметичность', C.meshHealth(topPlain).ok, JSON.stringify(C.meshHealth(topPlain)));
var topCb = C.rebuild(topHoleDoc('counterbore'));
check('смена типа не сбивает отверстие', topCb.stats.volume < topPlain.stats.volume && C.meshHealth(topCb).ok, topCb.stats.volume);
var topCs = C.rebuild(topHoleDoc('countersink'));
check('зенковка сверху: герметичность', C.meshHealth(topCs).ok && topCs.stats.volume < topPlain.stats.volume, topCs.stats.volume);

var sideDoc = { features: [
  { id: 'p', type: 'primitive', enabled: true, shape: 'box', w: 40, d: 30, h: 20, z: 0, mode: 'join' },
  { id: 'c', type: 'cut', enabled: true, shape: 'circle', d: 6, axis: 'x', dir: '1', start: -20, x: 0, y: 0, z: 10, depth: 40, pattern: 'none' }
] };
var sideHole = withSideHoles(sideDoc);
check('боковое отверстие X: объём', near(sideHole.stats.volume, 40 * 30 * 20 - Math.PI * 9 * 40, 100), sideHole.stats.volume);
check('боковое отверстие X: герметичность', C.meshHealth(sideHole).ok, JSON.stringify(C.meshHealth(sideHole)));
var sideDocY = { features: [
  { id: 'p', type: 'primitive', enabled: true, shape: 'box', w: 40, d: 30, h: 20, z: 0, mode: 'join' },
  { id: 'c', type: 'cut', enabled: true, shape: 'circle', d: 6, axis: 'y', dir: '-1', start: 15, x: 0, y: 0, z: 10, depth: 20, pattern: 'none' }
] };
var sideHoleY = withSideHoles(sideDocY);
check('боковое отверстие Y: объём', sideHoleY.stats.volume < 40 * 30 * 20 && sideHoleY.stats.volume > 20000, sideHoleY.stats.volume);
check('боковое отверстие Y: герметичность', C.meshHealth(sideHoleY).ok, JSON.stringify(C.meshHealth(sideHoleY)));
var zStartDoc = { features: [
  { id: 'p', type: 'primitive', enabled: true, shape: 'box', w: 40, d: 30, h: 20, z: 0, mode: 'join' },
  { id: 'c', type: 'cut', enabled: true, shape: 'circle', d: 6, x: 0, y: 0, zStart: 10, start: -20, axis: 'x', dir: '1', depth: 40, pattern: 'none' }
] };
var zStartM = withSideHoles(zStartDoc);
check('Z начала бокового отверстия', near(zStartM.stats.volume, sideHole.stats.volume, 20), zStartM.stats.volume);
check('Z начала: герметичность', C.meshHealth(zStartM).ok, JSON.stringify(C.meshHealth(zStartM)));
withSideHoles(zStartDoc);
check('кэш бокового отверстия', near(withSideHoles(zStartDoc).stats.volume, zStartM.stats.volume, 1e-6));

var sideSlotDoc = { features: [
  { id: 'p', type: 'primitive', enabled: true, shape: 'box', w: 40, d: 30, h: 20, z: 0, mode: 'join' },
  { id: 'c', type: 'cut', enabled: true, shape: 'slot', len: 30, wid: 10, rot: 0, x: 0, y: 0, z: 10, start: -20, axis: 'x', dir: '1', depth: 40, pattern: 'none' }
] };
var sideSlot = withSideHoles(sideSlotDoc);
check('боковой паз: объём', near(sideSlot.stats.volume, 40 * 30 * 20 - (20 * 10 + Math.PI * 25) * 40, 300), sideSlot.stats.volume);
check('боковой паз: герметичность', C.meshHealth(sideSlot).ok, JSON.stringify(C.meshHealth(sideSlot)));

var cubeM = C.rebuild(prim('join', 'box', { cube: true, w: 12, d: 30, h: 50 }));
check('ящик с галкой «Куб»: все стороны равны', near(cubeM.stats.size[0], 12, 1e-6) &&
      near(cubeM.stats.size[1], 12, 1e-6) && near(cubeM.stats.size[2], 12, 1e-6),
      JSON.stringify(cubeM.stats.size));
check('куб: объём', near(cubeM.stats.volume, 1728, 1e-6), cubeM.stats.volume);

var boolCut = C.rebuild({ features: [
  { id: 'b', type: 'primitive', enabled: true, shape: 'box', w: 20, d: 20, z: 0, h: 10, mode: 'join' },
  { id: 'c', type: 'primitive', enabled: true, shape: 'cylinder', d: 8, z: 0, h: 10, mode: 'cut' }
] });
check('boolean cut volume', near(boolCut.stats.volume, 4000 - Math.PI * 16 * 10, 20), boolCut.stats.volume);
check('boolean cut watertight', watertight(boolCut) === 0, watertight(boolCut));
var boolInter = C.rebuild({ features: [
  { id: 'b', type: 'primitive', enabled: true, shape: 'box', w: 20, d: 20, z: 0, h: 10, mode: 'join' },
  { id: 'c', type: 'primitive', enabled: true, shape: 'cylinder', d: 8, z: 0, h: 10, mode: 'intersect' }
] });
check('boolean intersect volume', near(boolInter.stats.volume, Math.PI * 16 * 10, 20), boolInter.stats.volume);
check('boolean intersect watertight', watertight(boolInter) === 0, watertight(boolInter));
var mirror = C.rebuild(prim('join', 'cylinder', { pattern: 'mirrorX', x: 15 }));
check('mirror pattern', near(mirror.stats.size[0], 50, 1), mirror.stats.size[0]);
check('mirror watertight', watertight(mirror) === 0, watertight(mirror));

/* Текст на детали */
var txt = C.rebuild({ features: [
  { id: 't', type: 'text', enabled: true, str: 'ПЕЧАТЬ', size: 8, depth: 1, x: 0, y: 0, z: 0, mode: 'emboss' }
] });
check('text volume', txt.stats.volume > 10 && txt.stats.volume < 1000, txt.stats.volume);
check('text watertight', watertight(txt) === 0, watertight(txt));
var engr = C.rebuild({ features: [
  { id: 'b', type: 'primitive', enabled: true, shape: 'box', w: 40, d: 20, z: 0, h: 4, mode: 'join' },
  { id: 't', type: 'text', enabled: true, str: 'ABC', size: 6, depth: 1, x: 0, y: 0, z: 3, mode: 'engrave' }
] });
check('engraved text watertight', watertight(engr) === 0, watertight(engr));
check('slices have owners', txt.slices.length > 0 && txt.slices[0].owner === 't');

/* Резьба винтовая: радиус контура зависит от угла, а не только от Z */
function radialSpread(slices) {
  var s = slices[0], ps = slicePolysOf(s), rr = [], i, k, r0, r1;
  for (i = 0; i < ps.length; i++) for (k = 0; k < ps[i].length; k++) {
    rr.push(Math.sqrt(Math.pow(ps[i][k][0], 2) + Math.pow(ps[i][k][1], 2)));
  }
  return Math.max.apply(null, rr) - Math.min.apply(null, rr);
}
function slicePolysOf(s) { return s.polys || [s.poly]; }
var extHelix = C.rebuild({ features: [
  { id: 's', type: 'sketch', enabled: true, shape: 'circle', d: 12 },
  { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 6, thread: 'thread', pitch: 2 }
] });
var extSl = extHelix.slices.filter(function (s) { return s.owner === 'e'; });
check('external thread is helical', radialSpread(extSl) > 0.3, radialSpread(extSl));
var intHelix = C.rebuild({ features: [
  { id: 's', type: 'sketch', enabled: true, shape: 'rect', w: 30, h: 30 },
  { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 5 },
  { id: 'c', type: 'cut', enabled: true, shape: 'circle', d: 10, x: 0, y: 0, z: 0, depth: 4, pattern: 'none', thread: 'thread', pitch: 2 }
] });
var intSl = intHelix.slices.filter(function (s) { return s.owner === 'c'; });
function cent2(poly) {
  var x = 0, y = 0, i;
  for (i = 0; i < poly.length; i++) { x += poly[i][0]; y += poly[i][1]; }
  return [x / poly.length, y / poly.length];
}
var ic0 = cent2(intSl[0].poly), ic1 = cent2(intSl[Math.floor(intSl.length / 4)].poly);
check('internal thread is helical', Math.sqrt(ic0[0] * ic0[0] + ic0[1] * ic0[1]) > 0.1 &&
      ic0[0] * ic1[0] + ic0[1] * ic1[1] < 0, JSON.stringify([ic0, ic1]));
check('internal thread watertight', watertight(intHelix) === 0, watertight(intHelix));

/* Параметрические выражения и переменные (QymCAD-подобные) */
C.setVars({ W: 60, H: 40, T: 5 });
check('expression arithmetic', near(C.num('W/2', 0), 30, 1e-9), C.num('W/2', 0));
check('expression function', near(C.num('sin(30)*10', 0), 5, 1e-9), C.num('sin(30)*10', 0));
check('expression min', near(C.num('min(W,H)-2', 0), 38, 1e-9), C.num('min(W,H)-2', 0));
check('expression fallback', C.num('2 +', 7) === 7);
C.setVars({});

/* Начало построения от угла */
var anch = C.shapePoly({ shape: 'rect', w: 20, h: 10, x: 5, y: 7, anchor: 'start' });
var ab = [1e9, 1e9, -1e9, -1e9];
anch.forEach(function (p) {
  if (p[0] < ab[0]) ab[0] = p[0]; if (p[0] > ab[2]) ab[2] = p[0];
  if (p[1] < ab[1]) ab[1] = p[1]; if (p[1] > ab[3]) ab[3] = p[1];
});
check('начало от угла', near(ab[0], 5, 1e-9) && near(ab[1], 7, 1e-9) && near(ab[2], 25, 1e-9) && near(ab[3], 17, 1e-9), JSON.stringify(ab));
var anchC = C.shapePoly({ shape: 'circle', d: 10, x: 5, y: 7, anchor: 'start' });
var acb = [1e9, 1e9, -1e9, -1e9];
anchC.forEach(function (p) {
  if (p[0] < acb[0]) acb[0] = p[0]; if (p[0] > acb[2]) acb[2] = p[0];
  if (p[1] < acb[1]) acb[1] = p[1]; if (p[1] > acb[3]) acb[3] = p[1];
});
check('окружность от угла', near(acb[0], 5, 0.1) && near(acb[1], 7, 0.1) && near(acb[2], 15, 0.1), JSON.stringify(acb));

/*Зенковка, цековка, уклон, тор */
function holeDoc(hole) {
  return { features: [
    { id: 's', type: 'sketch', enabled: true, shape: 'rect', w: 40, h: 40 },
    { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 10 },
    { id: 'c', type: 'cut', enabled: true, shape: 'circle', d: 6, x: 0, y: 0, z: 0, depth: 10, pattern: 'none' }
  ].concat(hole ? [hole] : []) };
}
var d0 = holeDoc(); d0.features[2].holeType = 'counterbore'; d0.features[2].cboreD = 12; d0.features[2].cboreDepth = 4;
var cbm = C.rebuild(d0);
check('counterbore health', C.meshHealth(cbm).ok, JSON.stringify(C.meshHealth(cbm)));
check('counterbore removes more than plain', cbm.stats.volume < C.rebuild(holeDoc()).stats.volume);
var d1 = holeDoc(); d1.features[2].holeType = 'countersink'; d1.features[2].csinkD = 12; d1.features[2].csinkAngle = 90;
var csm = C.rebuild(d1);
check('countersink health', C.meshHealth(csm).ok, JSON.stringify(C.meshHealth(csm)));
var dm = C.rebuild({ features: [
  { id: 's', type: 'sketch', enabled: true, shape: 'rect', w: 40, h: 40 },
  { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 10, draft: 5 }
] });
check('draft narrows top', dm.stats.size[0] < 40 && dm.stats.size[0] > 38, dm.stats.size[0]);
check('draft health', C.meshHealth(dm).ok, JSON.stringify(C.meshHealth(dm)));
var tm = C.rebuild({ features: [
  { id: 'p', type: 'primitive', enabled: true, shape: 'torus', d: 40, h: 10, z: 0, mode: 'join' }
] });
check('torus volume', near(tm.stats.volume, 2 * Math.PI * Math.PI * 20 * 25, 150), tm.stats.volume);
check('torus health', C.meshHealth(tm).ok, JSON.stringify(C.meshHealth(tm)));

/* Произвольный контур (shape=poly): контур по картинке, невыпуклая Г-форма */
var lShape = [[-20, -15], [20, -15], [20, -5], [-5, -5], [-5, 15], [-20, 15]];
var lPoly = C.shapePoly({ shape: 'poly', points: lShape, x: 0, y: 0, rot: 0 });
check('poly: площадь Г-контура', near(C.area(lPoly), 40 * 10 + 15 * 20, 1e-6), C.area(lPoly));
var lDoc = { features: [
  { id: 's', type: 'sketch', enabled: true, shape: 'poly', points: lShape, x: 0, y: 0, rot: 0 },
  { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 4 }
] };
var lm = C.rebuild(lDoc);
check('poly Г: объём = площадь x высота', near(lm.stats.volume, 700 * 4, 1), lm.stats.volume);
check('poly Г: герметичность', C.meshHealth(lm).ok, JSON.stringify(C.meshHealth(lm)));
check('poly Г: нет предупреждений', lm.warns.length === 0, JSON.stringify(lm.warns));
/* Отверстие в невыпуклой детали */
var lDoc2 = { features: lDoc.features.concat([
  { id: 'c', type: 'cut', enabled: true, shape: 'circle', d: 8, x: -12, y: 5, z: 0, depth: 4, pattern: 'none' }
]) };
var lm2 = C.rebuild(lDoc2);
check('poly Г + отверстие: объём', near(lm2.stats.volume, (700 - Math.PI * 16) * 4, 2), lm2.stats.volume);
check('poly Г + отверстие: герметичность', C.meshHealth(lm2).ok, JSON.stringify(C.meshHealth(lm2)));
/* Выпуклый многоугольник по картинке (пятиугольник) */
var penta = [];
for (var pi2 = 0; pi2 < 5; pi2++) { var pa = 2 * Math.PI * pi2 / 5; penta.push([15 * Math.cos(pa), 15 * Math.sin(pa)]); }
var pm = C.rebuild({ features: [
  { id: 's', type: 'sketch', enabled: true, shape: 'poly', points: penta, x: 0, y: 0, rot: 0 },
  { id: 'e', type: 'extrude', enabled: true, sketch: 's', z: 0, h: 3 }
] });
check('poly пятиугольник: герметичность', C.meshHealth(pm).ok, JSON.stringify(C.meshHealth(pm)));
check('poly пятиугольник: объём > 0', pm.stats.volume > 1500 && pm.stats.volume < 2200, pm.stats.volume);

/* Экспорт OBJ / 3MF, импортная сборка меша, материалы, шаблоны */
var objText = C.objText(mesh, 'Фланец');
var objLines = objText.split('\n');
var objV = objLines.filter(function (l) { return l.indexOf('v ') === 0; }).length;
var objF = objLines.filter(function (l) { return l.indexOf('f ') === 0; }).length;
check('OBJ: заголовок объекта', objLines[0] === 'o Фланец', objLines[0]);
check('OBJ: грани = треугольникам меша', objF === mesh.tris.length, objF + ' vs ' + mesh.tris.length);
check('OBJ: вершины есть', objV > 0 && objV <= mesh.tris.length * 3, objV);

check('CRC32 контрольная строка', C.crc32(Buffer.from('123456789', 'utf8')) === 0xCBF43926, C.crc32(Buffer.from('123456789', 'utf8')).toString(16));
var mf = C.model3mf(mesh, 'Фланец');
check('3MF: начинается с PK zip', mf[0] === 80 && mf[1] === 75 && mf[2] === 3 && mf[3] === 4);
var mfText = Buffer.from(mf).toString('utf8');
check('3MF: есть 3dmodel.model', mfText.indexOf('3D/3dmodel.model') >= 0);
check('3MF: есть [Content_Types] и _rels', mfText.indexOf('[Content_Types].xml') >= 0 && mfText.indexOf('_rels/.rels') >= 0);
var mfTriCount = (mfText.match(/<triangle /g) || []).length;
check('3MF: треугольники в XML = мешу', mfTriCount === mesh.tris.length, mfTriCount + ' vs ' + mesh.tris.length);
check('3MF: EOCD в конце', mfText.indexOf('PK\x05\x06') === mf.length - 22 - ('Фланец'.length * 0) || mfText.lastIndexOf('PK\x05\x06') >= mf.length - 100, mfText.lastIndexOf('PK\x05\x06'));

var mat = C.materialStats(1000, 1.24, 1240);
check('материал: масса 1 см³ PLA', near(mat.massG, 1.24, 1e-6), mat.massG);
check('материал: стоимость', near(mat.cost, 1.5376, 1e-3), mat.cost);
check('материал: метраж филамента ~0,42 м', mat.filamentM > 0.40 && mat.filamentM < 0.43, mat.filamentM);

var rejoined = C.trisToMesh(mesh.tris);
check('trisToMesh: объём совпал', near(rejoined.stats.volume, mesh.stats.volume, 5), rejoined.stats.volume);
check('trisToMesh: герметичность', C.meshHealth(rejoined).ok, JSON.stringify(C.meshHealth(rejoined)));

/* Шаблоны галереи: каждый собирается и перестраивается в герметичное тело */
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'minicad-agent.js'), 'utf8'), ctx);
var Agent2 = ctx.MiniCADAgent;
check('шаблоны есть (>=6)', !!Agent2 && Array.isArray(Agent2.TEMPLATES) && Agent2.TEMPLATES.length >= 6, Agent2 && Agent2.TEMPLATES && Agent2.TEMPLATES.length);
(Agent2.TEMPLATES || []).forEach(function (tpl) {
  var seqT = 500;
  var tdoc = Agent2.buildDocument(tpl.commands, { name: tpl.name, uidFn: function () { return 't' + (seqT++); } });
  var tm2 = C.rebuild(tdoc);
  check('шаблон «' + tpl.name + '»: объём > 0', tm2.stats.volume > 10, tm2.stats.volume + ' warns=' + tm2.warns.join(';'));
  check('шаблон «' + tpl.name + '»: герметичен', C.meshHealth(tm2).ok, JSON.stringify(C.meshHealth(tm2)));
});

/* Бинарный STL */
var blob = C.stlBlob(mesh, 'test');
check('STL blob created', !!blob && typeof blob.arrayBuffer === 'function');
if (blob && blob.arrayBuffer) {
  blob.arrayBuffer().then(function (buf) {
    var dv = new DataView(buf);
    check('STL header size', buf.byteLength === 84 + mesh.tris.length * 50, buf.byteLength);
    check('STL triangle count', dv.getUint32(80, true) === mesh.tris.length);
    var t0 = mesh.tris[0], o = 84;
    check('STL first normal', near(dv.getFloat32(o, true), t0.n[0], 1e-6) && near(dv.getFloat32(o + 4, true), t0.n[1], 1e-6));
    check('STL first vertex', near(dv.getFloat32(o + 12, true), t0.p[0], 1e-4));
    console.log('\n' + ok + ' passed, ' + fail + ' failed');
    process.exit(fail ? 1 : 0);
  });
} else {
  console.log('\n' + ok + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}
