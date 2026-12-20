/* Тесты русской обёртки JSCAD: node tests/test_jscad.js */
var fs = require('fs'), vm = require('vm'), path = require('path');
var ctx = { console: console, Math: Math, JSON: JSON };
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'jscad-lib.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'jscad-ru.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'minicad-core.js'), 'utf8'), ctx);
var J = ctx.jscadRU, MC = ctx.MiniCAD;
var ok = 0, fail = 0;
function check(name, cond, extra) { if (cond) { ok++; console.log('  ok  ' + name); } else { fail++; console.log('FAIL  ' + name + (extra !== undefined ? ' :: ' + extra : '')); } }
function near(a, b, tol) { return Math.abs(a - b) < (tol || 0.01); }

check('API загружен', !!J && Object.keys(J).length > 30);
var cube = J.куб(20, 20, 20);
check('куб: объём', near(J.объем(cube), 8000, 1e-6), J.объем(cube));
check('куб: грани', cube.polygons.length === 6, cube.polygons.length);

var hole = J.двигать(J.цилиндр(5, 20, 32), 0, 0, 0);
var cut = J.вычесть(cube, hole);
check('вычесть: объём', near(J.объем(cut), 8000 - Math.PI * 25 * 20, 20), J.объем(cut));
check('вычесть: результат', cut.polygons.length > 6, cut.polygons.length);

var uni = J.объединить(J.куб(10, 10, 10), J.двигать(J.куб(10, 10, 10), 10, 0, 0));
check('объединить: объём', near(J.объем(uni), 2000, 1e-6), J.объем(uni));

var inter = J.пересечь(J.куб(10, 10, 10), J.двигать(J.куб(10, 10, 10), 5, 0, 0));
check('пересечь: объём', near(J.объем(inter), 500, 1e-6), J.объем(inter));

var ring = J.выдавливание(J.вычесть(J.круг(12, 32), J.круг(5, 32)), 6);
check('выдавливание кольца: объём', near(J.объем(ring), Math.PI * (144 - 25) * 6, 40), J.объем(ring));

var moved = J.двигать(J.куб(10, 10, 10), 5, 6, 7);
var bb = J.габариты(moved);
check('перемещение: габариты', near(bb[0][0], 0, 1e-6) && near(bb[1][2], 12, 1e-6), JSON.stringify(bb));

var rot = J.повернутьZ(J.прямоугольник(10, 20), Math.PI / 2);
var rb = J.габариты(J.выдавливание(rot, 1));
check('поворот профиля', near(rb[1][0] - rb[0][0], 20, 0.1) && near(rb[1][1] - rb[0][1], 10, 0.1), JSON.stringify(rb));

var rounded = J.скругленныйКуб(20, 20, 20, 2, 8);
check('скруглённый куб меньше', J.объем(rounded) < 8000 && J.объем(rounded) > 7000, J.объем(rounded));

var tor = J.тор(20, 5, 32, 16);
check('тор: объём', near(J.объем(tor), 2 * Math.PI * Math.PI * 20 * 25, 800), J.объем(tor));

var helix = J.винтовая(J.двигать(J.круг(2, 16), 6, 0, 0), { шаг: 4, высота: 8, сегменты: 32 });
check('винтовая: объём > 0', J.объем(helix) > 0, J.объем(helix));

var hull = J.оболочка(J.куб(5, 5, 5), J.двигать(J.куб(5, 5, 5), 20, 0, 0));
check('оболочка: объём', J.объем(hull) > 500, J.объем(hull));
var expanded = J.расширить(J.куб(10, 10, 10), 1);
check('расширение: объём больше', J.объем(expanded) > 1000, J.объем(expanded));

/* Мост JSCAD -> герметичный меш MiniCAD */
var raw = [];
J.развернуть(cut).forEach(function (g) {
  if (!g.polygons) return;
  g.polygons.forEach(function (p) {
    var v = p.vertices;
    for (var k = 1; k + 1 < v.length; k++) raw.push({ p: v[0], q: v[k], r: v[k + 1] });
  });
});
var welded = MC.weldSplit(raw);
var health = MC.meshHealth({ tris: welded });
check('JSCAD -> герметичный меш', health.ok, JSON.stringify(health));

console.log('\n' + ok + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
