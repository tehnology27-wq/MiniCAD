/* jscad-ru.js — русскоязычный слой над JSCAD (@jscad/modeling, MIT).
   Все функции доступны глобально и_NAMES по-русски: куб(), вычесть(), двигать()...
   Исходный JSCAD: https://github.com/jscad/OpenJSCAD.org — см. jscad-LICENSE.txt */
(function () {
  'use strict';
  var J = window.jscadModeling;
  if (!J) { window.jscadRU = null; return; }
  var P = J.primitives, B = J.booleans, T = J.transforms, E = J.extrusions,
      M = J.measurements, G = J.geometries, H = J.hulls, X = J.expansions,
      MK = J.minkowski;

  function развернуть(g) {
    if (Array.isArray(g)) return g.reduce(function (a, x) { return a.concat(развернуть(x)); }, []);
    return g ? [g] : [];
  }
  function один(g) { var a = развернуть(g); return a.length ? a[0] : null; }
  function центр(c) { return c ? { center: c } : {}; }
  function объед(o, d) { var r = {}; for (var k in o) r[k] = o[k]; for (var q in d) r[q] = d[q]; return r; }

  /* --- Примитивы --- */
  function куб(ширина, глубина, высота, c) {
    return P.cuboid(объед({ size: [ширина || 10, глубина || 10, высота || 10] }, центр(c)));
  }
  function квадрат(сторона, c) { return P.square(объед({ size: сторона || 10 }, центр(c))); }
  function прямоугольник(ширина, глубина, c) {
    return P.rectangle(объед({ size: [ширина || 10, глубина || 10] }, центр(c)));
  }
  function цилиндр(радиус, высота, сегменты, c) {
    return P.cylinder(объед({ radius: радиус || 5, height: высота || 10,
      segments: сегменты || 32 }, центр(c)));
  }
  function конус(радиусНиз, радиусВерх, высота, сегменты, c) {
    return P.cylinder(объед({ radiusStart: радиусНиз === undefined ? 5 : радиусНиз,
      radiusEnd: радиусВерх === undefined ? 0 : радиусВерх, height: высота || 10,
      segments: сегменты || 32 }, центр(c)));
  }
  function сфера(радиус, сегменты, c) {
    return P.sphere(объед({ radius: радиус || 5, segments: сегменты || 24 }, центр(c)));
  }
  function тор(радиус, радиусТрубки, сегменты, сегментыТрубки, c) {
    var R = радиус || 15, r = Math.max(0.01, радиусТрубки || 4);
    return P.torus(объед({ innerRadius: r, outerRadius: R,
      innerSegments: сегментыТрубки || 16, outerSegments: сегменты || 32 }, центр(c)));
  }
  function эллипсоид(радиусы, c) {
    return P.ellipsoid(объед({ radius: радиусы || [5, 5, 5] }, центр(c)));
  }
  function скругленныйКуб(ширина, глубина, высота, радиус, сегменты, c) {
    return P.roundedCuboid(объед({ size: [ширина || 10, глубина || 10, высота || 10],
      roundRadius: радиус || 1, segments: сегменты || 8 }, центр(c)));
  }
  function скругленныйЦилиндр(радиус, высота, радиусСкругления, сегменты, c) {
    return P.roundedCylinder(объед({ radius: радиус || 5, height: высота || 10,
      roundRadius: радиусСкругления || 1, segments: сегменты || 32 }, центр(c)));
  }
  function круг(радиус, сегменты, c) {
    return P.circle(объед({ radius: радиус || 5, segments: сегменты || 32 }, центр(c)));
  }
  function эллипс(радиусы, сегменты, c) {
    return P.ellipse(объед({ radius: радиусы || [5, 3], segments: сегменты || 32 }, центр(c)));
  }
  function многоугольник(точки, c) {
    return P.polygon(объед({ points: точки }, центр(c)));
  }
  function звезда(вершины, внешнийРадиус, внутреннийРадиус) {
    return P.star({ vertices: вершины || 5, outerRadius: внешнийРадиус || 10,
                    innerRadius: внутреннийРадиус || 5 });
  }

  /* --- Выдавливание и вращение --- */
  function выдавливание(профиль, высота, options) {
    var o = options || {};
    return E.extrudeLinear({ height: высота || 10, twist: o.закрутка || 0,
      offset: o.смещение || [0, 0], segments: o.сегменты || 16 }, один(профиль));
  }
  function вращение(профиль, угол, options) {
    var o = options || {};
    return E.extrudeRotate({ angle: угол === undefined ? Math.PI * 2 : угол,
      segments: o.сегменты || 32, startAngle: o.начальныйУгол || 0 }, один(профиль));
  }
  function винтовая(профиль, options) {
    var o = options || {}, pitch = Math.max(0.1, o.шаг || 2), h = Math.max(0.1, o.высота || 10);
    var angle = o.угол !== undefined ? o.угол : (h / pitch) * Math.PI * 2;
    return E.extrudeHelical({ pitch: pitch, height: 0, angle: angle,
      startAngle: o.начальныйУгол || 0, segmentsPerRotation: o.сегменты || 16 }, один(профиль));
  }

  /* --- Булевы операции --- */
  function объединить() { return B.union.apply(null, развернуть(Array.prototype.slice.call(arguments))); }
  function вычесть(a) {
    return B.subtract.apply(null, развернуть([a].concat(Array.prototype.slice.call(arguments, 1))));
  }
  function пересечь() { return B.intersect.apply(null, развернуть(Array.prototype.slice.call(arguments))); }
  function собрать() { return развернуть(Array.prototype.slice.call(arguments)); }
  function разрезать(a, b) { return B.scission.apply(null, развернуть([a, b])); }
  function оболочка() { return H.hull.apply(null, развернуть(Array.prototype.slice.call(arguments))); }
  function оболочкаЦепочки() { return H.hullChain.apply(null, развернуть(Array.prototype.slice.call(arguments))); }
  function расширить(g, d) { return X.expand({ delta: d || 1, corners: 'round', segments: 16 }, развернуть(g)); }
  function сжать(g, d) { return X.contract({ delta: d || 1, corners: 'round', segments: 16 }, развернуть(g)); }
  function минковский(a, b) { return MK.minkowski(a, b); }

  /* --- Преобразования --- */
  function двигать(g, x, y, z) {
    var v = Array.isArray(x) ? x : [x || 0, y || 0, z || 0];
    return T.translate(v, развернуть(g));
  }
  function двигатьX(g, d) { return T.translateX(d, развернуть(g)); }
  function двигатьY(g, d) { return T.translateY(d, развернуть(g)); }
  function двигатьZ(g, d) { return T.translateZ(d, развернуть(g)); }
  function повернуть(g, у, п, к) {
    var v = Array.isArray(у) ? у : [у || 0, п || 0, к || 0];
    return T.rotate(v, развернуть(g));
  }
  function повернутьX(g, a) { return T.rotateX(a, развернуть(g)); }
  function повернутьY(g, a) { return T.rotateY(a, развернуть(g)); }
  function повернутьZ(g, a) { return T.rotateZ(a, развернуть(g)); }
  function масштаб(g, f) { return T.scale(Array.isArray(f) ? f : [f, f, f], развернуть(g)); }
  function зеркалоX(g) { return T.mirrorX(развернуть(g)); }
  function зеркалоY(g) { return T.mirrorY(развернуть(g)); }
  function зеркалоZ(g) { return T.mirrorZ(развернуть(g)); }
  function центрировать(g) { return T.center(развернуть(g)); }
  function выровнять(g, options) { return T.align(options || {}, развернуть(g)); }

  /* --- Измерения --- */
  function объем(g) { return M.measureAggregateVolume(развернуть(g)); }
  function габариты(g) { return M.measureAggregateBoundingBox(развернуть(g)); }
  function площадь(g) { return M.measureAggregateArea(развернуть(g)); }
  function центрМасс(g) { return M.measureCenterOfMass(один(g)); }

  var api = {
    куб: куб, квадрат: квадрат, прямоугольник: прямоугольник, цилиндр: цилиндр,
    конус: конус, сфера: сфера, тор: тор, эллипсоид: эллипсоид,
    скругленныйКуб: скругленныйКуб, скругленныйЦилиндр: скругленныйЦилиндр,
    круг: круг, эллипс: эллипс, многоугольник: многоугольник, звезда: звезда,
    выдавливание: выдавливание, вращение: вращение, винтовая: винтовая,
    объединить: объединить, вычесть: вычесть, пересечь: пересечь, собрать: собрать,
    разрезать: разрезать, оболочка: оболочка, оболочкаЦепочки: оболочкаЦепочки,
    расширить: расширить, сжать: сжать, минковский: минковский,
    двигать: двигать, двигатьX: двигатьX, двигатьY: двигатьY,
    двигатьZ: двигатьZ, повернуть: повернуть, повернутьX: повернутьX,
    повернутьY: повернутьY, повернутьZ: повернутьZ, масштаб: масштаб,
    зеркалоX: зеркалоX, зеркалоY: зеркалоY, зеркалоZ: зеркалоZ,
    центрировать: центрировать, выровнять: выровнять,
    объем: объем, габариты: габариты, площадь: площадь, центрМасс: центрМасс,
    развернуть: развернуть, jscad: J
  };
  window.jscadRU = api;
  for (var name in api) if (api.hasOwnProperty(name)) window[name] = api[name];
})();
