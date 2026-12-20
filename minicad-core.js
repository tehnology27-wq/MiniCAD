
/* ==== Ядро MiniCAD: геометрия, дерево операций, STL. Без DOM. ==== */
var MiniCAD = (function () {
  'use strict';
  var EPS = 1e-7, PI = Math.PI;

  /* Параметрические выражения: 60/2, pi, sin(30), min(W,40), W*0.5+2.
     Углы в функциях — в градусах. Переменные задаются через setVars(). */
  var VARS = {};
  function setVars(v) { VARS = v || {}; }
  function tokenize(s) {
    var out = [], re = /\s*(\d+(?:\.\d+)?|\.\d+|[A-Za-z_][A-Za-z0-9_]*|[-+*/%^(),])/g, m;
    while ((m = re.exec(s))) out.push(m[1]);
    return out;
  }
  function evalExpr(s) {
    if (typeof s === 'number') return s;
    if (s === undefined || s === null || String(s).trim() === '') return NaN;
    var t = tokenize(String(s)), p = 0;
    function peek() { return t[p]; }
    function take() { return t[p++]; }
    function expr() {
      var v = term();
      while (peek() === '+' || peek() === '-') { var o = take(), r = term(); v = o === '+' ? v + r : v - r; }
      return v;
    }
    function term() {
      var v = power();
      while (peek() === '*' || peek() === '/' || peek() === '%') {
        var o = take(), r = power();
        v = o === '*' ? v * r : o === '/' ? v / r : v % r;
      }
      return v;
    }
    function power() {
      var v = unary();
      if (peek() === '^') { take(); v = Math.pow(v, unary()); }
      return v;
    }
    function unary() {
      if (peek() === '-') { take(); return -unary(); }
      if (peek() === '+') { take(); return unary(); }
      return primary();
    }
    function primary() {
      var v = take(), a, b;
      if (v === '(') { a = expr(); if (peek() === ')') take(); return a; }
      if (v === undefined) return NaN;
      if (/^\d/.test(v) || v.charAt(0) === '.') return parseFloat(v);
      if (peek() === '(') {
        take(); a = [];
        if (peek() !== ')') { a.push(expr()); while (peek() === ',') { take(); a.push(expr()); } }
        if (peek() === ')') take();
        var d = a[0] * PI / 180;
        if (v === 'sin') return Math.sin(d); if (v === 'cos') return Math.cos(d);
        if (v === 'tan') return Math.tan(d); if (v === 'sqrt') return Math.sqrt(a[0]);
        if (v === 'abs') return Math.abs(a[0]); if (v === 'round') return Math.round(a[0]);
        if (v === 'floor') return Math.floor(a[0]); if (v === 'ceil') return Math.ceil(a[0]);
        if (v === 'min') return Math.min.apply(null, a); if (v === 'max') return Math.max.apply(null, a);
        if (v === 'pow') return Math.pow(a[0], a[1]);
        return NaN;
      }
      if (v === 'pi' || v === 'PI') return PI;
      if (v === 'e' || v === 'E') return Math.E;
      if (VARS[v] !== undefined) return num(VARS[v], NaN);
      return NaN;
    }
    var r = expr();
    return p === t.length ? r : NaN;
  }
  function num(v, d) { var r = evalExpr(v); return isFinite(r) ? r : d; }
  function cross(ax, ay, bx, by) { return ax * by - ay * bx; }
  function clone(o) { var r = {}, k; for (k in o) if (o.hasOwnProperty(k)) r[k] = o[k]; return r; }
  function area(p) {
    var s = 0, i, j;
    for (i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1];
    return s / 2;
  }
  function clean(p) {
    var out = [], i, a, b;
    for (i = 0; i < p.length; i++) {
      a = p[i]; b = out[out.length - 1];
      if (!b || Math.abs(b[0] - a[0]) > 1e-9 || Math.abs(b[1] - a[1]) > 1e-9) out.push([a[0], a[1]]);
    }
    if (out.length > 1) {
      a = out[0]; b = out[out.length - 1];
      if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) out.pop();
    }
    if (area(out) < 0) out.reverse();
    return out;
  }
  function transformPoly(pts, x, y, deg) {
    var a = deg * PI / 180, c = Math.cos(a), s = Math.sin(a), out = [], i;
    for (i = 0; i < pts.length; i++) out.push([x + pts[i][0] * c - pts[i][1] * s, y + pts[i][0] * s + pts[i][1] * c]);
    return clean(out);
  }

  /* Фаска или скругление углов выпуклого полигона (вертикальные рёбра) */
  function applyCorners(poly, type, dist) {
    var out = [], n = poly.length, i, j, cur, prev, next, v1, v2, l1, l2, d, bis, bl, cen, ang, a0, a1, da, t;
    for (i = 0; i < n; i++) {
      cur = poly[i]; prev = poly[(i + n - 1) % n]; next = poly[(i + 1) % n];
      v1 = [prev[0] - cur[0], prev[1] - cur[1]]; v2 = [next[0] - cur[0], next[1] - cur[1]];
      l1 = Math.sqrt(v1[0] * v1[0] + v1[1] * v1[1]); l2 = Math.sqrt(v2[0] * v2[0] + v2[1] * v2[1]);
      if (l1 < 1e-9 || l2 < 1e-9) { out.push(cur); continue; }
      v1 = [v1[0] / l1, v1[1] / l1]; v2 = [v2[0] / l2, v2[1] / l2];
      d = Math.min(dist, Math.min(l1, l2) * 0.45);
      if (d < 1e-6) { out.push(cur); continue; }
      if (type === 'chamfer') {
        out.push([cur[0] + v1[0] * d, cur[1] + v1[1] * d]);
        out.push([cur[0] + v2[0] * d, cur[1] + v2[1] * d]);
      } else {
        bis = [v1[0] + v2[0], v1[1] + v2[1]]; bl = Math.sqrt(bis[0] * bis[0] + bis[1] * bis[1]);
        if (bl < 1e-9) { out.push(cur); continue; }
        bis = [bis[0] / bl, bis[1] / bl];
        ang = Math.acos(Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1])));
        cen = [cur[0] + bis[0] * d / Math.sin(ang / 2), cur[1] + bis[1] * d / Math.sin(ang / 2)];
        a0 = Math.atan2(cur[1] + v1[1] * d - cen[1], cur[0] + v1[0] * d - cen[0]);
        a1 = Math.atan2(cur[1] + v2[1] * d - cen[1], cur[0] + v2[0] * d - cen[0]);
        da = a1 - a0;
        while (da > PI) da -= 2 * PI;
        while (da < -PI) da += 2 * PI;
        for (j = 0; j <= 4; j++) {
          t = a0 + da * j / 4;
          out.push([cen[0] + d * Math.cos(t), cen[1] + d * Math.sin(t)]);
        }
      }
    }
    return clean(out);
  }

  /* Построение Convex-полигона из параметров эскиза/выреза */
  function shapePoly(f, seg) {
    seg = seg || 48;
    var p = [], i, a, r, k, w, h, L, W, c, m, ct, cs;
    if (f.shape === 'rect') {
      w = Math.max(num(f.w, 10), 0.01); h = Math.max(num(f.h, 10), 0.01);
      p = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    } else if (f.shape === 'circle') {
      r = Math.max(num(f.d, 10), 0.01) / 2;
      for (i = 0; i < seg; i++) { a = 2 * PI * i / seg; p.push([r * Math.cos(a), r * Math.sin(a)]); }
    } else if (f.shape === 'polygon') {
      r = Math.max(num(f.d, 10), 0.01) / 2; k = Math.max(3, Math.round(num(f.n, 6)));
      for (i = 0; i < k; i++) { a = 2 * PI * i / k - PI / 2; p.push([r * Math.cos(a), r * Math.sin(a)]); }
    } else if (f.shape === 'slot') {
      L = Math.max(num(f.len, 20), 0.01); W = Math.max(num(f.wid, 10), 0.01);
      r = W / 2; c = Math.max(0, (L - W) / 2); m = 16;
      for (i = 0; i <= m; i++) { a = -PI / 2 + PI * i / m; p.push([c + r * Math.cos(a), r * Math.sin(a)]); }
      for (i = 0; i <= m; i++) { a = PI / 2 + PI * i / m; p.push([-c + r * Math.cos(a), r * Math.sin(a)]); }
    } else if (f.shape === 'poly' && f.points && f.points.length) {
      /* Произвольный контур: точки заданы относительно центра эскиза (агент по картинке,
         JSON-команды). Может быть невыпуклым — крышки триангулируются ушами ниже. */
      for (i = 0; i < f.points.length; i++) {
        var pt = f.points[i];
        if (!pt || pt.length < 2) continue;
        var pxv = num(pt[0], NaN), pyv = num(pt[1], NaN);
        if (isFinite(pxv) && isFinite(pyv)) p.push([pxv, pyv]);
      }
    }
    ct = f.corner || 'none'; cs = num(f.cornerSize, 0);
    if (ct !== 'none' && cs > 0 && (f.shape === 'rect' || f.shape === 'polygon')) p = applyCorners(p, ct, cs);
    /* Начало построения: от центра или от нижнего левого угла */
    if ((f.anchor === 'start') && p.length) {
      var mnx = 1e9, mny = 1e9, pi;
      for (pi = 0; pi < p.length; pi++) { if (p[pi][0] < mnx) mnx = p[pi][0]; if (p[pi][1] < mny) mny = p[pi][1]; }
      for (pi = 0; pi < p.length; pi++) { p[pi][0] -= mnx; p[pi][1] -= mny; }
    }
    return transformPoly(p, num(f.x, 0), num(f.y, 0), num(f.rot, 0));
  }

  /* Внутренняя полость ящика с разной толщиной стенок.
     wl/wr — стенки по X−/X+, wf/wb — по Y−/Y+. */
  function innerOpenPoly(g, ww, dd, wl, wr, wf, wb, edge, es) {
    var lx = -ww / 2 + wl, rx = ww / 2 - wr;
    var ly = -dd / 2 + wf, ry = dd / 2 - wb;
    if (lx >= rx - 1e-6 || ly >= ry - 1e-6) return [];
    var p = [[lx, ly], [rx, ly], [rx, ry], [lx, ry]], i;
    if ((edge === 'chamfer' || edge === 'fillet') && es > 0) {
      var cs = Math.min(es, Math.min(rx - lx, ry - ly) * 0.45);
      if (cs > 0.01) p = applyCorners(p, edge, cs);
    }
    if (g.anchor === 'start') {
      for (i = 0; i < p.length; i++) { p[i][0] += ww / 2; p[i][1] += dd / 2; }
    }
    return transformPoly(p, num(g.x, 0), num(g.y, 0), num(g.rot, 0));
  }

  /* Отсечение выпуклого многоугольника полуплоскостью ребра a->b */
  function clipHalf(sub, ax, ay, bx, by, inside) {
    var out = [], n = sub.length, i, s, e, dx, dy, ds, de, sin, ein, t;
    if (!n) return out;
    dx = bx - ax; dy = by - ay;
    for (i = 0; i < n; i++) {
      s = sub[i]; e = sub[(i + 1) % n];
      ds = cross(dx, dy, s[0] - ax, s[1] - ay);
      de = cross(dx, dy, e[0] - ax, e[1] - ay);
      sin = inside ? ds >= -EPS : ds <= EPS;
      ein = inside ? de >= -EPS : de <= EPS;
      if (sin && ein) out.push(e);
      else if (sin !== ein) {
        t = Math.abs(ds - de) < 1e-12 ? 0 : ds / (ds - de);
        out.push([s[0] + (e[0] - s[0]) * t, s[1] + (e[1] - s[1]) * t]);
        if (!sin) out.push(e);
      }
    }
    return out;
  }
  function intersectConvex(a, b) {
    var out = a.slice(), i, j;
    for (i = 0; i < b.length && out.length >= 3; i++) {
      j = (i + 1) % b.length;
      out = clipHalf(out, b[i][0], b[i][1], b[j][0], b[j][1], true);
    }
    return out.length >= 3 ? clean(out) : [];
  }
  /* A minus B -> список непересекающихся выпуклых кусков */
  function subtractConvex(a, b) {
    var pieces = [], inside = a.slice(), i, j, ax, ay, bx, by, outside, c;
    for (i = 0; i < b.length && inside.length >= 3; i++) {
      j = (i + 1) % b.length; ax = b[i][0]; ay = b[i][1]; bx = b[j][0]; by = b[j][1];
      outside = clipHalf(inside, ax, ay, bx, by, false);
      if (outside.length >= 3) { c = clean(outside); if (area(c) > 1e-6) pieces.push(c); }
      inside = clipHalf(inside, ax, ay, bx, by, true);
    }
    return pieces;
  }
  function slicePolys(s) { return s.polys || [s.poly]; }
  function bbox(p) {
    var b = [1e9, 1e9, -1e9, -1e9], i;
    for (i = 0; i < p.length; i++) {
      if (p[i][0] < b[0]) b[0] = p[i][0]; if (p[i][1] < b[1]) b[1] = p[i][1];
      if (p[i][0] > b[2]) b[2] = p[i][0]; if (p[i][1] > b[3]) b[3] = p[i][1];
    }
    return b;
  }
  function overlap(a, b) { return !(a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]); }
  function unionSets(A, B) {
    var res = A.slice(), rem = [], i, j, next, bj;
    for (i = 0; i < B.length; i++) rem.push({ p: B[i], b: bbox(B[i]) });
    for (i = 0; i < A.length; i++) {
      var ba = bbox(A[i]);
      next = [];
      for (j = 0; j < rem.length; j++) {
        if (!overlap(rem[j].b, ba)) { next.push(rem[j]); continue; }
        var sub = subtractConvex(rem[j].p, A[i]);
        for (bj = 0; bj < sub.length; bj++) next.push({ p: sub[bj], b: bbox(sub[bj]) });
      }
      rem = next;
    }
    for (i = 0; i < rem.length; i++) res.push(rem[i].p);
    return res;
  }
  function diffSets(A, B) {
    var res = [], i, j, k, parts, next, bb = [], bp, sub, z;
    for (j = 0; j < B.length; j++) bb.push(bbox(B[j]));
    for (i = 0; i < A.length; i++) {
      parts = [{ p: A[i], b: bbox(A[i]) }];
      for (j = 0; j < B.length && parts.length; j++) {
        next = [];
        for (k = 0; k < parts.length; k++) {
          bp = parts[k].b;
          if (!overlap(bp, bb[j])) { next.push(parts[k]); continue; }
          sub = subtractConvex(parts[k].p, B[j]);
          for (z = 0; z < sub.length; z++) next.push({ p: sub[z], b: bbox(sub[z]) });
        }
        parts = next;
      }
      for (k = 0; k < parts.length; k++) res.push(parts[k].p);
    }
    return res;
  }

  /* Смещение выпуклого контура: d > 0 — внутрь, d < 0 — наружу.
     Строим пересечение сдвинутых полуплоскостей, начиная с большого квадрата:
     так работает и внутреннее, и наружное смещение. */
  function offsetPoly(poly, d) {
    if (Math.abs(d) < 1e-9) return poly.slice();
    var i, a, b, len, nx, ny, cx = 0, cy = 0, R, mnx = 1e9, mny = 1e9, mxx = -1e9, mxy = -1e9;
    for (i = 0; i < poly.length; i++) {
      cx += poly[i][0]; cy += poly[i][1];
      if (poly[i][0] < mnx) mnx = poly[i][0]; if (poly[i][0] > mxx) mxx = poly[i][0];
      if (poly[i][1] < mny) mny = poly[i][1]; if (poly[i][1] > mxy) mxy = poly[i][1];
    }
    cx /= poly.length; cy /= poly.length;
    R = Math.max(mxx - mnx, mxy - mny) * 2 + Math.abs(d) * 4 + 10;
    var res = [[cx - R, cy - R], [cx + R, cy - R], [cx + R, cy + R], [cx - R, cy + R]];
    for (i = 0; i < poly.length && res.length >= 3; i++) {
      a = poly[i]; b = poly[(i + 1) % poly.length];
      len = Math.sqrt((b[1] - a[1]) * (b[1] - a[1]) + (b[0] - a[0]) * (b[0] - a[0]));
      if (len < 1e-9) continue;
      nx = (b[1] - a[1]) / len; ny = -(b[0] - a[0]) / len;
      res = clipHalf(res, a[0] - nx * d, a[1] - ny * d, b[0] - nx * d, b[1] - ny * d, true);
    }
    if (res.length < 3 || area(res) < 1e-6) return [];
    return clean(res);
  }
  function circlePoly(r, f, seg) {
    var g = clone(f);
    g.shape = 'circle'; g.d = 2 * Math.max(r, 0.01); g.corner = 'none';
    return shapePoly(g, seg);
  }
  /* Упрощённый метрический профиль: чередование вершин и впадин по шагу */
  /* Профиль витка: площадка вершины, боковая грань, площадка впадины */
  function threadProfile(ph) {
    if (ph < 0.125 || ph >= 0.875) return 1;
    if (ph < 0.375) return 1 - (ph - 0.125) / 0.25;
    if (ph < 0.625) return 0;
    return (ph - 0.625) / 0.25;
  }
  /* Настоящая винтовая резьба: радиус зависит и от Z, и от угла.
     Звездообразное сечение раскладывается на выпуклые секторы. */
  function helicalSlices(shapeF, opF, z0, z1, isCut) {
    var r = Math.max(0.01, num(shapeF.d, 10)) / 2, pitch = Math.max(0.4, num(opF.pitch, 1)),
        depth = Math.min(0.6 * pitch, r * 0.62), seg = 24, perPitch = 12,
        n = Math.max(4, Math.ceil((z1 - z0) / pitch * perPitch)), res = [],
        cx = num(shapeF.x, 0), cy = num(shapeF.y, 0), rot = num(shapeF.rot, 0) * PI / 180,
        i, k, za, zb, zm, th, ph, rad, pts, polys;
    for (i = 0; i < n; i++) {
      za = z0 + (z1 - z0) * i / n; zb = z0 + (z1 - z0) * (i + 1) / n; zm = (za + zb) / 2;
      pts = [];
      for (k = 0; k < seg; k++) {
        th = 2 * PI * k / seg + rot;
        ph = ((zm - z0) / pitch - th / (2 * PI)) % 1;
        if (ph < 0) ph += 1;
        rad = isCut ? (r - depth) + depth * threadProfile(ph) : r - depth * threadProfile(ph);
        pts.push([cx + rad * Math.cos(th), cy + rad * Math.sin(th)]);
      }
      polys = [];
      for (k = 0; k < seg; k++) polys.push(clean([[cx, cy], pts[k], pts[(k + 1) % seg]]));
      res.push({ z0: za, z1: zb, polys: polys });
    }
    return res;
  }
  function snapPoly(poly, grid) {
    var out = [], i;
    for (i = 0; i < poly.length; i++) out.push([Math.round(poly[i][0] / grid) * grid, Math.round(poly[i][1] / grid) * grid]);
    return clean(out);
  }
  /* Внутренняя резьба: отверстие с вращающейся винтовой гранью.
     Сечение остаётся выпуклым, поэтому булевы операции надёжны. */
  function helicalSlicesInternal(shapeF, opF, z0, z1) {
    var r = Math.max(0.01, num(shapeF.d, 10)) / 2, pitch = Math.max(0.4, num(opF.pitch, 1)),
        depth = Math.min(0.54 * pitch, r * 0.6), rmin = r - depth,
        cx = num(shapeF.x, 0), cy = num(shapeF.y, 0), rot = num(shapeF.rot, 0) * PI / 180,
        perPitch = 16, n = Math.max(4, Math.ceil((z1 - z0) / pitch * perPitch)),
        res = [], i, za, zb, zm, th, ax, ay, tx, ty, poly;
    for (i = 0; i < n; i++) {
      za = z0 + (z1 - z0) * i / n; zb = z0 + (z1 - z0) * (i + 1) / n; zm = (za + zb) / 2;
      th = rot + 2 * PI * ((zm - z0) / pitch);
      ax = cx + rmin * Math.cos(th); ay = cy + rmin * Math.sin(th);
      tx = -Math.sin(th); ty = Math.cos(th);
      poly = clipHalf(circlePoly(r, shapeF, 24), ax, ay, ax + tx, ay + ty, true);
      if (poly.length >= 3) res.push({ z0: za, z1: zb, poly: clean(poly) });
      else res.push({ z0: za, z1: zb, poly: circlePoly(rmin, shapeF, 24) });
    }
    return res;
  }
  function threadRadius(r, pitch, z, z0, internal) {
    var ph = ((z - z0) / pitch) % 1; if (ph < 0) ph += 1;
    var tri = ph < 0.5 ? 1 - 2 * ph : 2 * ph - 1;
    var depth = Math.min(0.6 * pitch, r * 0.62);
    return internal ? (r - depth) + depth * tri : r - depth * tri;
  }
  function edgeOffset(type, size, t) {
    if (size <= 0 || t <= 0) return size;
    if (t >= size) return 0;
    if (type === 'fillet') return size - Math.sqrt(Math.max(0, size * size - (size - t) * (size - t)));
    return size - t;
  }
  /* Срезы операции по Z: фаски/скругления кромок и резьба */
  function makeSlices(shapeF, opF, z0, z1, isCut) {
    var res = [], base = shapePoly(shapeF), thread = opF.thread || 'none', i, n, za, zb, zm, rr, poly;
    if (thread !== 'none' && shapeF.shape === 'circle') {
      return isCut ? helicalSlicesInternal(shapeF, opF, z0, z1) : helicalSlices(shapeF, opF, z0, z1, false);
    }
    /* Зенковка и цековка: разные диаметры по высоте отверстия */
    var ht = opF.holeType || 'plain', hd = num(shapeF.d, 10), hgt = z1 - z0, cdep, cd, kk, rr2, dep;
    if (isCut && shapeF.shape === 'circle' && ht !== 'plain') {
      var fromBottom = num(opF.dir, 1) >= 0;
      if (ht === 'counterbore') {
        cd = Math.max(hd, num(opF.cboreD, hd + 4));
        cdep = Math.min(hgt, Math.max(0, num(opF.cboreDepth, 2)));
        if (fromBottom) {
          if (cdep > 1e-6) res.push({ z0: z0, z1: z0 + cdep, poly: circlePoly(cd / 2, shapeF, 32) });
          if (cdep < hgt - 1e-6) res.push({ z0: z0 + cdep, z1: z1, poly: circlePoly(hd / 2, shapeF, 32) });
        } else {
          if (cdep < hgt - 1e-6) res.push({ z0: z0, z1: z1 - cdep, poly: circlePoly(hd / 2, shapeF, 32) });
          if (cdep > 1e-6) res.push({ z0: z1 - cdep, z1: z1, poly: circlePoly(cd / 2, shapeF, 32) });
        }
        return res.length ? res : [{ z0: z0, z1: z1, poly: circlePoly(hd / 2, shapeF, 32) }];
      }
      if (ht === 'countersink') {
        cd = Math.max(hd, num(opF.csinkD, hd + 5));
        var ang = Math.max(10, Math.min(150, num(opF.csinkAngle, 90))) * PI / 360;
        dep = Math.min(hgt, (cd - hd) / 2 / Math.tan(ang));
        if (fromBottom) {
          for (kk = 0; kk < 4 && dep > 1e-6; kk++) {
            rr2 = hd / 2 + (cd - hd) / 2 * (1 - (kk + 0.5) / 4);
            res.push({ z0: z0 + dep * kk / 4, z1: z0 + dep * (kk + 1) / 4, poly: circlePoly(rr2, shapeF, 32) });
          }
          if (dep < hgt - 1e-6) res.push({ z0: z0 + dep, z1: z1, poly: circlePoly(hd / 2, shapeF, 32) });
        } else {
          if (dep < hgt - 1e-6) res.push({ z0: z0, z1: z1 - dep, poly: circlePoly(hd / 2, shapeF, 32) });
          for (kk = 0; kk < 4 && dep > 1e-6; kk++) {
            rr2 = hd / 2 + (cd - hd) / 2 * (kk + 0.5) / 4;
            res.push({ z0: z1 - dep + dep * kk / 4, z1: z1 - dep + dep * (kk + 1) / 4, poly: circlePoly(rr2, shapeF, 32) });
          }
        }
        return res.length ? res : [{ z0: z0, z1: z1, poly: circlePoly(hd / 2, shapeF, 32) }];
      }
    }
    /* Произвольный контур: без фасок кромок и уклона (offsetPoly рассчитан на выпуклые) */
    if (shapeF.shape === 'poly') return [{ z0: z0, z1: z1, poly: base }];
    /* Уклон стенок: сечение сужается кверху на h*tan(угол) */
    var draft = num(opF.draft, 0);
    if (!isCut && Math.abs(draft) > 1e-4) {
      var dt = (z1 - z0) * Math.tan(draft * PI / 180), stepsD = 6, offD;
      for (kk = 0; kk < stepsD; kk++) {
        za = z0 + (z1 - z0) * kk / stepsD; zb = z0 + (z1 - z0) * (kk + 1) / stepsD;
        zm = (za + zb) / 2; offD = dt * (zm - z0) / (z1 - z0);
        poly = shapeF.shape === 'circle' ? circlePoly(Math.max(0.01, num(shapeF.d, 10) / 2 - offD), shapeF)
                                         : offsetPoly(base, offD);
        if (poly.length >= 3 && area(poly) > 1e-6) res.push({ z0: za, z1: zb, poly: poly });
      }
      if (res.length) return res;
    }
    var eb = opF.edgeBottom || 'none', et = opF.edgeTop || 'none', es = Math.max(0, num(opF.edgeSize, 0));
    var dir = isCut ? -1 : 1, lo = z0, hi = z1, off, k, steps;
    if (es > 1e-6) {
      lo = z0 + Math.min(es, (z1 - z0) / 2); hi = z1 - Math.min(es, (z1 - z0) / 2);
      steps = 4;
      for (k = steps; k > 0; k--) {
        za = z0 + (lo - z0) * (k - 1) / steps; zb = z0 + (lo - z0) * k / steps;
        off = dir * edgeOffset(eb, es, za - z0);
        poly = shapeF.shape === 'circle' ? circlePoly(num(shapeF.d, 10) / 2 + off, shapeF) : offsetPoly(base, off);
        if (poly.length >= 3) res.push({ z0: za, z1: zb, poly: poly });
      }
    }
    res.push({ z0: lo, z1: hi, poly: base });
    if (es > 1e-6) {
      for (k = 0; k < 4; k++) {
        za = hi + (z1 - hi) * k / 4; zb = hi + (z1 - hi) * (k + 1) / 4;
        off = dir * edgeOffset(et, es, z1 - zb);
        poly = shapeF.shape === 'circle' ? circlePoly(num(shapeF.d, 10) / 2 + off, shapeF) : offsetPoly(base, off);
        if (poly.length >= 3) res.push({ z0: za, z1: zb, poly: poly });
      }
    }
    return res;
  }

  /* Массив экземпляров формы: нет / окружность / сетка / зеркало */
  function patternShapes(f) {
    var base = { shape: f.shape, w: f.w, h: f.h, d: f.d, d1: f.d1, d2: f.d2,
                 n: f.n, len: f.len, wid: f.wid, corner: f.corner, cornerSize: f.cornerSize,
                 zStart: f.zStart, holeType: f.holeType, cboreD: f.cboreD, cboreDepth: f.cboreDepth,
                 csinkD: f.csinkD, csinkAngle: f.csinkAngle, draft: f.draft,
                 wall: f.wall, wallLeft: f.wallLeft, wallRight: f.wallRight,
                 wallFront: f.wallFront, wallBack: f.wallBack,
                 rim: f.rim, rimWidth: f.rimWidth, rimHeight: f.rimHeight,
                 mount: f.mount, postW: f.postW, postD: f.postD, postHole: f.postHole,
                 postHeightMode: f.postHeightMode, postHeight: f.postHeight,
                 boxEdge: f.boxEdge, boxEdgeSize: f.boxEdgeSize,
                 x: f.x, y: f.y, rot: f.rot,
                 str: f.str, size: f.size, depth: f.depth, z: f.z, cube: f.cube, anchor: f.anchor,
                  points: f.points },
        res = [], i, j, a, g, pattern = f.pattern || 'none', cnt, r, st, nx, ny;
    if (pattern === 'circle') {
      cnt = Math.max(1, Math.round(num(f.count, 4)));
      r = Math.max(0, num(f.pcd, 30)) / 2; st = num(f.angle, 0) * PI / 180;
      for (i = 0; i < cnt; i++) {
        a = st + 2 * PI * i / cnt; g = clone(base);
        g.x = num(f.x, 0) + r * Math.cos(a); g.y = num(f.y, 0) + r * Math.sin(a);
        res.push(g);
      }
    } else if (pattern === 'grid') {
      nx = Math.max(1, Math.round(num(f.nx, 2))); ny = Math.max(1, Math.round(num(f.ny, 2)));
      for (i = 0; i < nx; i++) for (j = 0; j < ny; j++) {
        g = clone(base);
        g.x = num(f.x, 0) + (i - (nx - 1) / 2) * num(f.px, 10);
        g.y = num(f.y, 0) + (j - (ny - 1) / 2) * num(f.py, 10);
        res.push(g);
      }
    } else if (pattern === 'mirrorX' || pattern === 'mirrorY') {
      res.push(base); g = clone(base);
      g.x = pattern === 'mirrorX' ? -num(f.x, 0) : num(f.x, 0);
      g.y = pattern === 'mirrorY' ? -num(f.y, 0) : num(f.y, 0);
      g.rot = -num(f.rot, 0); res.push(g);
    } else res.push(base);
    return res;
  }
  function cutPolys(f) { return patternShapes(f); }
  /* Отверстие вдоль X или Y: на каждом Z-слое сечение — прямоугольник */
  function axisHoleSlices(f) {
    var axis = f.axis, dir = num(f.dir, 1) >= 0 ? 1 : -1;
    var r = Math.max(0.01, num(f.d, 10)) / 2, depth = Math.max(0.01, num(f.depth, 5));
    var start = num(f.start, 0), end = start + dir * depth;
    var lo = Math.min(start, end), hi = Math.max(start, end), zc = num(f.z, 0);
    var c = axis === 'x' ? num(f.y, 0) : num(f.x, 0), n = 14, res = [], i, za, zb, zm, hw;
    for (i = 0; i < n; i++) {
      za = zc - r + 2 * r * i / n; zb = zc - r + 2 * r * (i + 1) / n; zm = (za + zb) / 2;
      hw = Math.sqrt(Math.max(0, r * r - (zm - zc) * (zm - zc)));
      if (hw <= 1e-6) continue;
      var poly = axis === 'x'
        ? [[lo, c - hw], [hi, c - hw], [hi, c + hw], [lo, c + hw]]
        : [[c - hw, lo], [c - hw, hi], [c + hw, hi], [c + hw, lo]];
      res.push({ z0: za, z1: zb, poly: clean(poly) });
    }
    return res;
  }

  /* Примитивы Tinkercad-стиля: параллелепипед, цилиндр, призма, конус, сфера */
  function primShape(f) {
    var g = clone(f), side;
    if (f.shape === 'box' || f.shape === 'openbox') {
      g.shape = 'rect';
      side = f.shape === 'box' && f.cube ? Math.max(0.01, num(f.w, 10)) : 0;
      g.w = side || Math.max(0.01, num(f.w, 10));
      g.h = side || Math.max(0.01, num(f.d, 10));
    }
    else if (f.shape === 'prism') { g.shape = 'polygon'; g.d = Math.max(0.01, num(f.d, 10)); g.n = Math.max(3, Math.round(num(f.n, 6))); }
    else { g.shape = 'circle'; g.d = Math.max(0.01, num(f.d, 10)); }
    return g;
  }
  function primitiveSlices(f, z0, z1) {
    var g = primShape(f), res = [], i, n, za, zb, zm, r0, r1, R, zc, rr, dr;
    /* Ящик без верха: дно, стенки, выемки и бортики по верхнему периметру */
    if (f.shape === 'openbox') {
      var ww = Math.max(0.01, num(f.w, 40)), dd = Math.max(0.01, num(f.d, 30));
      var wall = Math.max(0.1, num(f.wall, 2)), hh = z1 - z0;
      var lim = Math.min(ww, dd) * 0.45;
      if (wall > lim) wall = lim;
      /* Толщина каждой стенки: по умолчанию равна общей толщине */
      var wL = Math.max(0.1, f.wallLeft === undefined ? wall : num(f.wallLeft, wall));
      var wR = Math.max(0.1, f.wallRight === undefined ? wall : num(f.wallRight, wall));
      var wF = Math.max(0.1, f.wallFront === undefined ? wall : num(f.wallFront, wall));
      var wB = Math.max(0.1, f.wallBack === undefined ? wall : num(f.wallBack, wall));
      var scX, scY;
      if (wL + wR > ww * 0.96) { scX = ww * 0.96 / (wL + wR); wL *= scX; wR *= scX; }
      if (wF + wB > dd * 0.96) { scY = dd * 0.96 / (wF + wB); wF *= scY; wB *= scY; }
      var edge = f.boxEdge || 'none', es = Math.max(0.1, num(f.boxEdgeSize, 1));
      es = Math.min(es, wall * 0.8, Math.min(ww, dd) * 0.2);
      if (edge === 'chamfer' || edge === 'fillet') { g.corner = edge; g.cornerSize = es; }
      var outer = shapePoly(g);
      var uniform = Math.abs(wL - wall) < 1e-9 && Math.abs(wR - wall) < 1e-9 &&
                    Math.abs(wF - wall) < 1e-9 && Math.abs(wB - wall) < 1e-9;
      var inner = uniform ? offsetPoly(outer, wall) : innerOpenPoly(g, ww, dd, wL, wR, wF, wB, edge, es);
      var bottom = Math.min(wall, hh);
      var rim = f.rim || 'none', rw = Math.max(0.1, num(f.rimWidth, 3)), rh = Math.max(0.1, num(f.rimHeight, 3));
      rw = Math.min(rw, ((rim === 'grooveOut' || rim === 'grooveIn' || rim === 'grooveMid') ? wall * 0.9 : wall), Math.min(ww, dd) * 0.3);
      rh = Math.min(rh, Math.max(0.1, hh * 0.8));
      var ringBetween = function (d1, d2) {
        var bo = offsetPoly(outer, d1), bi = offsetPoly(outer, d2);
        if (!bo.length || !bi.length) return [];
        return subtractConvex(bo, bi);
      };
      var bandPieces = function () {
        return ringBetween((wall - rw) / 2, (wall + rw) / 2);
      };
      var wallStart = z0 + bottom;
      if ((edge === 'chamfer' || edge === 'fillet') && inner.length >= 3) {
        var bt = Math.min(es, hh - bottom - 0.01), kk2, tt, ins, oT, iT;
        if (bt > 0.01) {
          for (kk2 = 0; kk2 < 4; kk2++) {
            tt = (kk2 + 0.5) / 4;
            ins = edge === 'fillet' ? es - Math.sqrt(Math.max(0, es * es - (es - tt * es) * (es - tt * es))) : es * (1 - tt);
            oT = offsetPoly(outer, ins); if (!oT.length) oT = outer;
            res.push({ z0: z0 + bt * kk2 / 4, z1: z0 + bt * (kk2 + 1) / 4, poly: oT });
          }
          if (wallStart > z0 + bt + 1e-6) res.push({ z0: z0 + bt, z1: wallStart, poly: outer });
          for (kk2 = 0; kk2 < 4; kk2++) {
            tt = (kk2 + 0.5) / 4;
            ins = edge === 'fillet' ? es - Math.sqrt(Math.max(0, es * es - (es - tt * es) * (es - tt * es))) : es * (1 - tt);
            iT = offsetPoly(inner, ins); if (!iT.length) iT = inner;
            res.push({ z0: wallStart + bt * kk2 / 4, z1: wallStart + bt * (kk2 + 1) / 4, poly: outer, cutPoly: iT });
          }
          wallStart += bt;
        } else res.push({ z0: z0, z1: wallStart, poly: outer });
      } else res.push({ z0: z0, z1: wallStart, poly: outer });
      if (hh > bottom + 1e-6 && inner.length >= 3) {
        var ws = wallStart, we = z1, bs = Math.max(ws, we - rh), polyTop, cutTop;
        if (rim === 'grooveOut') {
          if (bs > ws + 1e-6) res.push({ z0: ws, z1: bs, poly: outer, cutPoly: inner });
          polyTop = offsetPoly(outer, rw); if (!polyTop.length) polyTop = outer;
          res.push({ z0: bs, z1: we, poly: polyTop, cutPoly: inner });
        } else if (rim === 'grooveIn') {
          if (bs > ws + 1e-6) res.push({ z0: ws, z1: bs, poly: outer, cutPoly: inner });
          cutTop = offsetPoly(inner, -rw); if (!cutTop.length) cutTop = inner;
          res.push({ z0: bs, z1: we, poly: outer, cutPoly: cutTop });
        } else if (rim === 'grooveMid') {
          if (bs > ws + 1e-6) res.push({ z0: ws, z1: bs, poly: outer, cutPoly: inner });
          res.push({ z0: bs, z1: we, poly: outer, cutPoly: inner, cutPolys: bandPieces() });
        } else if (rim === 'rimOut' || rim === 'rimIn' || rim === 'rimMid') {
          res.push({ z0: ws, z1: we, poly: outer, cutPoly: inner });
          var topRing;
          if (rim === 'rimOut') topRing = ringBetween(0, rw);
          else if (rim === 'rimIn') topRing = ringBetween(wall - rw, wall);
          else topRing = bandPieces();
          res.push({ z0: we, z1: we + rh, polys: topRing });
        } else {
          res.push({ z0: ws, z1: we, poly: outer, cutPoly: inner });
        }
      }
      /* Угловые стойки-крепления с вертикальными отверстиями */
      if (f.mount === 'corners') {
        var postW = Math.max(1, num(f.postW, 8)), postD = Math.max(1, num(f.postD, 8));
        var hole = Math.max(0.5, num(f.postHole, 3));
        var maxW = (ww / 2 - wall) * 1.8, maxD = (dd / 2 - wall) * 1.8;
        postW = Math.min(postW, maxW); postD = Math.min(postD, maxD);
        var hx2 = ww / 2 - wall - postW / 2, hy2 = dd / 2 - wall - postD / 2;
        if (hx2 > 0.2 && hy2 > 0.2) {
          hole = Math.min(hole, Math.min(postW, postD) * 0.8);
          var rr3 = num(g.rot, 0) * PI / 180, ca = Math.cos(rr3), sa = Math.sin(rr3);
          var pcx = num(g.x, 0), pcy = num(g.y, 0);
          if (g.anchor === 'start') { pcx += (ww / 2) * ca - (dd / 2) * sa; pcy += (ww / 2) * sa + (dd / 2) * ca; }
          var pmode = f.postHeightMode || 'wall', topZ = z1;
          if (pmode === 'rim') topZ = z1 + ((rim === 'rimOut' || rim === 'rimIn' || rim === 'rimMid') ? rh : 0);
          else if (pmode === 'groove') topZ = z1 - ((rim === 'grooveOut' || rim === 'grooveIn' || rim === 'grooveMid') ? rh : 0);
          else if (pmode === 'custom') topZ = z0 + Math.max(0.1, num(f.postHeight, hh));
          topZ = Math.max(z0 + 0.1, topZ);
          var posts = [], holes = [], offs = [[-hx2, -hy2], [hx2, -hy2], [-hx2, hy2], [hx2, hy2]], oi;
          for (oi = 0; oi < 4; oi++) {
            var ox = offs[oi][0], oy = offs[oi][1];
            var px = pcx + ox * ca - oy * sa, py = pcy + ox * sa + oy * ca;
            posts.push(shapePoly({ shape: 'rect', w: postW, h: postD, x: px, y: py, rot: g.rot, anchor: 'center' }));
            holes.push(shapePoly({ shape: 'circle', d: hole, x: px, y: py, anchor: 'center' }));
          }
          res.push({ z0: z0, z1: topZ, polys: posts, cutPolys: holes, after: true });
        }
      }
      return res;
    }
    if (f.shape === 'torus') {
      R = Math.max(0.1, num(f.d, 30)) / 2; rr = Math.max(0.1, num(f.h, 10)) / 2;
      zc = (z0 + z1) / 2; n = 12;
      for (i = 0; i < n; i++) {
        za = z0 + (z1 - z0) * i / n; zb = z0 + (z1 - z0) * (i + 1) / n; zm = (za + zb) / 2;
        dr = Math.sqrt(Math.max(1e-4, rr * rr - (zm - zc) * (zm - zc)));
        res.push({ z0: za, z1: zb, poly: circlePoly(R + dr, g, 32),
                   cutPoly: circlePoly(Math.max(0.01, R - dr), g, 32) });
      }
      return res;
    }
    if (f.shape !== 'cone' && f.shape !== 'sphere') return [{ z0: z0, z1: z1, poly: shapePoly(g) }];
    n = 10;
    for (i = 0; i < n; i++) {
      za = z0 + (z1 - z0) * i / n; zb = z0 + (z1 - z0) * (i + 1) / n; zm = (za + zb) / 2;
      if (f.shape === 'cone') {
        r0 = Math.max(0.01, num(f.d1, 10)) / 2; r1 = Math.max(0.01, num(f.d2, 2)) / 2;
        rr = r0 + (r1 - r0) * (zm - z0) / (z1 - z0);
      } else {
        R = Math.max(0.01, num(f.d, 10)) / 2; zc = z0 + R;
        rr = Math.sqrt(Math.max(0.0001, R * R - (zm - zc) * (zm - zc)));
      }
      res.push({ z0: za, z1: zb, poly: circlePoly(rr, g, 24) });
    }
    return res;
  }

  /* Компактный шрифт 5×7 для надписей на деталях */
  var FONT = {
    '0':['01110','10001','10011','10101','11001','10001','01110'],
    '1':['00100','01100','00100','00100','00100','00100','01110'],
    '2':['01110','10001','00001','00010','00100','01000','11111'],
    '3':['11111','00010','00100','00010','00001','10001','01110'],
    '4':['00010','00110','01010','10010','11111','00010','00010'],
    '5':['11111','10000','11110','00001','00001','10001','01110'],
    '6':['00110','01000','10000','11110','10001','10001','01110'],
    '7':['11111','00001','00010','00100','01000','01000','01000'],
    '8':['01110','10001','10001','01110','10001','10001','01110'],
    '9':['01110','10001','10001','01111','00001','00010','01100'],
    'A':['01110','10001','10001','11111','10001','10001','10001'],
    'B':['11110','10001','10001','11110','10001','10001','11110'],
    'C':['01111','10000','10000','10000','10000','10000','01111'],
    'D':['11110','10001','10001','10001','10001','10001','11110'],
    'E':['11111','10000','10000','11110','10000','10000','11111'],
    'F':['11111','10000','10000','11110','10000','10000','10000'],
    'G':['01111','10000','10000','10111','10001','10001','01110'],
    'H':['10001','10001','10001','11111','10001','10001','10001'],
    'I':['11111','00100','00100','00100','00100','00100','11111'],
    'J':['00111','00010','00010','00010','00010','10010','01100'],
    'K':['10001','10010','10100','11000','10100','10010','10001'],
    'L':['10000','10000','10000','10000','10000','10000','11111'],
    'M':['10001','11011','10101','10101','10001','10001','10001'],
    'N':['10001','11001','10101','10011','10001','10001','10001'],
    'O':['01110','10001','10001','10001','10001','10001','01110'],
    'P':['11110','10001','10001','11110','10000','10000','10000'],
    'Q':['01110','10001','10001','10001','10101','10010','01101'],
    'R':['11110','10001','10001','11110','10100','10010','10001'],
    'S':['01111','10000','10000','01110','00001','00001','11110'],
    'T':['11111','00100','00100','00100','00100','00100','00100'],
    'U':['10001','10001','10001','10001','10001','10001','01110'],
    'V':['10001','10001','10001','10001','10001','01010','00100'],
    'W':['10001','10001','10001','10101','10101','11011','10001'],
    'X':['10001','10001','01010','00100','01010','10001','10001'],
    'Y':['10001','10001','01010','00100','00100','00100','00100'],
    'Z':['11111','00001','00010','00100','01000','10000','11111'],
    '-':['00000','00000','00000','11111','00000','00000','00000'],
    '.':['00000','00000','00000','00000','00000','01100','01100'],
    ' ':['00000','00000','00000','00000','00000','00000','00000'],
    '?':['01110','10001','00001','00010','00100','00000','00100']
  };
  var CYR = { 'А':'A','В':'B','Е':'E','К':'K','М':'M','Н':'H','О':'O','Р':'P','С':'C','Т':'T','У':'Y','Х':'X','а':'A','в':'B','е':'E','к':'K','м':'M','н':'H','о':'O','р':'P','с':'C','т':'T','у':'Y','х':'X','-':'-','.':'.',' ':' ' };
  function textSlices(f) {
    var str = String(f.str === undefined ? '' : f.str).toUpperCase(), size = Math.max(1, num(f.size, 10)),
        depth = Math.max(0.1, num(f.depth, 1)), cell = size / 7, adv = 6 * cell,
        total = str.length * adv - cell, x0 = num(f.x, 0) - total / 2, y0 = num(f.y, 0) + size / 2,
        z0 = num(f.z, 0), res = [], seenText = {}, i, r, glyph, row, c, c0, run, x1, x2, y1, y2;
    for (i = 0; i < str.length; i++) {
      glyph = FONT[CYR[str.charAt(i)] || str.charAt(i)] || FONT['?'];
      for (r = 0; r < 7; r++) {
        row = glyph[r]; c = 0;
        while (c < 5) {
          if (row.charAt(c) !== '1') { c++; continue; }
          c0 = c; while (c < 5 && row.charAt(c) === '1') c++;
          run = c - c0;
          var eps = Math.max(0.005, cell * 0.02);
          x1 = Math.round((x0 + (i * 6 + c0) * cell - eps) * 1e4) / 1e4;
          x2 = Math.round((x1 + run * cell + 2 * eps) * 1e4) / 1e4;
          y1 = Math.round((y0 - r * cell + eps) * 1e4) / 1e4;
          y2 = Math.round((y1 - cell - 2 * eps) * 1e4) / 1e4;
          var rect = clean([[x1, y1], [x2, y1], [x2, y2], [x1, y2]]);
          var rk = rect.map(function (p) { return p[0] + ',' + p[1]; }).sort().join('|');
          if (!seenText[rk]) { seenText[rk] = 1; res.push({ z0: z0, z1: z0 + depth, poly: rect }); }
        }
      }
    }
    return res;
  }

  /* Проверка меша: незамкнутые рёбра и рёбра с лишними соседями */
  function meshHealth(mesh) {
    var edges = {}, i, t, e, ka, kb, key;
    function k(p) { return Math.round(p[0] * 1e4) + ',' + Math.round(p[1] * 1e4) + ',' + Math.round(p[2] * 1e4); }
    if (!mesh || !mesh.tris) return { edges: 0, open: 0, bad: 0, ok: true };
    for (i = 0; i < mesh.tris.length; i++) {
      t = mesh.tris[i];
      var es = [[t.p, t.q], [t.q, t.r], [t.r, t.p]];
      for (e = 0; e < 3; e++) {
        ka = k(es[e][0]); kb = k(es[e][1]);
        key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
        edges[key] = (edges[key] || 0) + 1;
      }
    }
    var open = 0, bad = 0;
    for (key in edges) { if (edges[key] === 1) open++; else if (edges[key] !== 2) bad++; }
    return { edges: Object.keys(edges).length, open: open, bad: bad, ok: open === 0 && bad === 0 };
  }

  /* Сварка вершин и устранение T-стыков в произвольном меше (JSCAD/STL).
     Возвращает массив треугольников {p,q,r,n}. */
  function weldSplit(tris) {
    var Q = 1e4, pts = [], pmap = {}, i, j, k, t, a, b, out = [], seen = {};
    function key(p) { return Math.round(p[0] * Q) + ',' + Math.round(p[1] * Q) + ',' + Math.round(p[2] * Q); }
    function addPoint(p) {
      var kk = key(p);
      if (pmap[kk] === undefined) { pmap[kk] = pts.length; pts.push(p); }
      return pmap[kk];
    }
    for (i = 0; i < tris.length; i++) { addPoint(tris[i].p); addPoint(tris[i].q); addPoint(tris[i].r); }
    function dist2(p, a, b, tt, l2) {
      var x = p[0] - (a[0] + tt * (b[0] - a[0])), y = p[1] - (a[1] + tt * (b[1] - a[1])), z = p[2] - (a[2] + tt * (b[2] - a[2]));
      return x * x + y * y + z * z;
    }
    for (i = 0; i < tris.length; i++) {
      t = tris[i];
      var V = [t.p, t.q, t.r], ring = [], sp, P, tt, l2, d2;
      for (j = 0; j < 3; j++) {
        a = V[j]; b = V[(j + 1) % 3];
        ring.push([a[0], a[1], a[2]]);
        l2 = Math.pow(b[0] - a[0], 2) + Math.pow(b[1] - a[1], 2) + Math.pow(b[2] - a[2], 2);
        if (l2 < 1e-12) continue;
        sp = [];
        for (k = 0; k < pts.length; k++) {
          P = pts[k];
          tt = ((P[0] - a[0]) * (b[0] - a[0]) + (P[1] - a[1]) * (b[1] - a[1]) + (P[2] - a[2]) * (b[2] - a[2])) / l2;
          if (tt <= 1e-6 || tt >= 1 - 1e-6) continue;
          d2 = dist2(P, a, b, tt, l2);
          if (d2 < 1e-8) sp.push({ p: P, t: tt });
        }
        sp.sort(function (x, y) { return x.t - y.t; });
        for (k = 0; k < sp.length; k++) if (!k || sp[k].t - sp[k - 1].t > 1e-6) ring.push(sp[k].p);
      }
      var cx = 0, cy = 0, cz = 0;
      for (j = 0; j < ring.length; j++) { cx += ring[j][0]; cy += ring[j][1]; cz += ring[j][2]; }
      cx /= ring.length; cy /= ring.length; cz /= ring.length;
      for (j = 0; j < ring.length; j++) {
        a = ring[j]; b = ring[(j + 1) % ring.length];
        var ux = a[0] - cx, uy = a[1] - cy, uz = a[2] - cz,
            vx = b[0] - cx, vy = b[1] - cy, vz = b[2] - cz,
            nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx,
            nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (nl < 1e-12) continue;
        var tri = { p: [cx, cy, cz], q: a, r: b, n: [nx / nl, ny / nl, nz / nl] };
        var fk = [key(tri.p), key(tri.q), key(tri.r)].sort().join('|');
        if (seen[fk]) continue;
        seen[fk] = 1; out.push(tri);
      }
    }
    return out;
  }

  /* Преобразование geom3 JSCAD в наш меш */
  function geomToMesh(geom) {
    var tris = [], i, p, k, v, A, B, C, vol = 0, min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9], arr, d, e;
    for (i = 0; i < geom.polygons.length; i++) {
      v = geom.polygons[i].vertices;
      if (!v || v.length < 3) continue;
      A = v[0];
      for (k = 1; k + 1 < v.length; k++) { B = v[k]; C = v[k + 1]; tris.push({ p: A, q: B, r: C }); }
    }
    tris = weldSplit(tris);
    for (i = 0; i < tris.length; i++) {
      var t = tris[i];
      vol += (t.p[0] * (t.q[1] * t.r[2] - t.q[2] * t.r[1]) + t.p[1] * (t.q[2] * t.r[0] - t.q[0] * t.r[2]) + t.p[2] * (t.q[0] * t.r[1] - t.q[1] * t.r[0])) / 6;
      arr = [t.p, t.q, t.r];
      for (d = 0; d < 3; d++) for (e = 0; e < 3; e++) {
        if (arr[d][e] < min[e]) min[e] = arr[d][e];
        if (arr[d][e] > max[e]) max[e] = arr[d][e];
      }
    }
    if (!tris.length) { min = [0, 0, 0]; max = [0, 0, 0]; }
    return { tris: tris, stats: { triangles: tris.length, volume: Math.abs(vol),
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], min: min, max: max } };
  }

  /* Боковые отверстия (ось X или Y): вычитаем цилиндры JSCAD из готового меша */
  function sideCenterZ(f, r) {
    return f.zStart !== undefined ? num(f.zStart, 0) + r : num(f.z, 0);
  }
  function sidePrismPolys(f, axis, lo, hi, cz) {
    var lf = clone(f); lf.x = 0; lf.y = 0; lf.z = 0;
    var pts = shapePoly(lf), polys = [], bottom = [], top = [], i, j;
    for (i = 0; i < pts.length; i++) {
      if (axis === 'x') {
        bottom.push([lo, num(f.y, 0) + pts[i][0], cz + pts[i][1]]);
        top.push([hi, num(f.y, 0) + pts[i][0], cz + pts[i][1]]);
      } else {
        bottom.push([num(f.x, 0) + pts[i][0], lo, cz + pts[i][1]]);
        top.push([num(f.x, 0) + pts[i][0], hi, cz + pts[i][1]]);
      }
    }
    polys.push({ vertices: bottom.slice().reverse() });
    polys.push({ vertices: top });
    for (i = 0; i < pts.length; i++) {
      j = (i + 1) % pts.length;
      polys.push({ vertices: [bottom[i], bottom[j], top[j], top[i]] });
    }
    return polys;
  }
  var sideHoleCache = { key: '', mesh: null };
  function sideResultKey(mesh, holes) {
    var s = mesh.stats, t = mesh.tris, sig = t.length + ':' + Math.round(s.volume * 100) + ':' +
      vkey3(t[0].p) + ':' + vkey3(t[t.length - 1].r) + ':' + s.min.map(function (v) { return Math.round(v * 100); }).join(',') +
      ':' + s.max.map(function (v) { return Math.round(v * 100); }).join(',');
    var hp = [], i, f;
    for (i = 0; i < holes.length; i++) {
      f = holes[i];
      hp.push([f.id, f.axis, f.shape, f.dir, f.start, f.depth, f.d, f.x, f.y, f.z, f.zStart, f.rot, f.w, f.h, f.len, f.wid, f.n]);
    }
    return sig + '|' + JSON.stringify(hp);
  }
  function applySideHoles(mesh, features, JC) {
    if (!mesh || !mesh.tris || !mesh.tris.length || !JC) return mesh;
    var holes = [], i, f;
    for (i = 0; i < features.length; i++) {
      f = features[i];
      if (f.type === 'cut' && f.enabled !== false && (f.axis === 'x' || f.axis === 'y')) holes.push(f);
    }
    if (!holes.length) return mesh;
    var key = sideResultKey(mesh, holes);
    if (sideHoleCache.key === key && sideHoleCache.mesh) {
      var cached = sideHoleCache.mesh;
      return { tris: cached.tris, stats: cached.stats, slices: mesh.slices, layers: mesh.layers, warns: (mesh.warns || []).slice() };
    }
    try {
      var polys = [], t, cz, halfH;
      for (i = 0; i < mesh.tris.length; i++) {
        t = mesh.tris[i];
        polys.push({ vertices: [[t.p[0], t.p[1], t.p[2]], [t.q[0], t.q[1], t.q[2]], [t.r[0], t.r[1], t.r[2]]] });
      }
      var geom = JC.geometries.geom3.create(polys);
      for (i = 0; i < holes.length; i++) {
        f = holes[i];
        var dep = Math.max(0.01, num(f.depth, 5));
        var dir = num(f.dir, 1) >= 0 ? 1 : -1, st = num(f.start, 0), en = st + dir * dep, mid = (st + en) / 2;
        var tool;
        if (f.shape === 'circle') {
          var r = Math.max(0.01, num(f.d, 10)) / 2;
          cz = sideCenterZ(f, r);
          tool = JC.primitives.cylinder({ radius: r, height: dep, segments: 16, center: [0, 0, 0] });
          if (f.axis === 'x') {
            tool = JC.transforms.rotateY(Math.PI / 2, tool);
            tool = JC.transforms.translate([mid, num(f.y, 0), cz], tool);
          } else {
            tool = JC.transforms.rotateX(Math.PI / 2, tool);
            tool = JC.transforms.translate([num(f.x, 0), mid, cz], tool);
          }
        } else {
          halfH = f.shape === 'rect' ? num(f.h, 10) / 2 : f.shape === 'slot' ? num(f.wid, 10) / 2 : num(f.d, 10) / 2;
          cz = sideCenterZ(f, halfH);
          var lo = Math.min(st, en), hi = Math.max(st, en);
          tool = JC.geometries.geom3.create(sidePrismPolys(f, f.axis, lo, hi, cz));
          if (f.axis === 'x') tool = JC.transforms.translate([mid, 0, 0], tool);
          else tool = JC.transforms.translate([0, mid, 0], tool);
        }
        geom = JC.booleans.subtract(geom, tool);
      }
      var m = geomToMesh(geom);
      m.slices = mesh.slices; m.layers = mesh.layers; m.warns = (mesh.warns || []).slice();
      sideHoleCache = { key: key, mesh: m };
      return m;
    } catch (e) { mesh.warns = (mesh.warns || []).concat(['Боковое отверстие не построено: ' + e.message]); return mesh; }
  }

  /* Разбиение отрезков по вершинам соседних сечений: убирает T-стыки.
     Делается в 2D (быстрее, чем обработка уже готовых треугольников). */
  function refineEdge(a, b, cand) {
    var d = [b[0] - a[0], b[1] - a[1]], l2 = d[0] * d[0] + d[1] * d[1], sp = [], i, P, t, dd, out, last;
    if (l2 < 1e-12) return [a, b];
    for (i = 0; i < cand.length; i++) {
      P = cand[i];
      t = ((P[0] - a[0]) * d[0] + (P[1] - a[1]) * d[1]) / l2;
      if (t <= 1e-6 || t >= 1 - 1e-6) continue;
      dd = Math.pow(P[0] - a[0] - t * d[0], 2) + Math.pow(P[1] - a[1] - t * d[1], 2);
      if (dd < 1e-6) sp.push({ p: P, t: t });
    }
    sp.sort(function (x, y) { return x.t - y.t; });
    out = [a]; last = 0;
    for (i = 0; i < sp.length; i++) if (sp[i].t - last > 1e-6) { out.push(sp[i].p); last = sp[i].t; }
    out.push(b);
    return out;
  }
  function refinePoly(poly, candFn) {
    var out = [], i, e, r;
    for (i = 0; i < poly.length; i++) {
      r = refineEdge(poly[i], poly[(i + 1) % poly.length], candFn(poly[i], poly[(i + 1) % poly.length]));
      for (e = 0; e < r.length - 1; e++) out.push(r[e]);
    }
    return out;
  }
  function vkey3(a) { return Math.round(a[0] * 1e5) + ',' + Math.round(a[1] * 1e5) + ',' + Math.round(a[2] * 1e5); }
  /* Удаление совпадающих граней (внутренние грани между кусками) */
  function dedup(tris) {
    var groups = {}, order = [], removed = [], i, nt, k2, g, opp, keeper;
    for (i = 0; i < tris.length; i++) {
      nt = [vkey3(tris[i].p), vkey3(tris[i].q), vkey3(tris[i].r)].sort().join('|');
      if (!groups[nt]) { groups[nt] = []; order.push(nt); }
      groups[nt].push(i);
    }
    for (i = 0; i < tris.length; i++) removed[i] = false;
    for (i = 0; i < order.length; i++) {
      g = groups[order[i]]; if (g.length < 2) continue;
      opp = -1;
      for (k2 = 1; k2 < g.length; k2++) if (tris[g[0]].n[0] * tris[g[k2]].n[0] + tris[g[0]].n[1] * tris[g[k2]].n[1] + tris[g[0]].n[2] * tris[g[k2]].n[2] < -0.99) { opp = k2; break; }
      if (opp >= 0) { removed[g[0]] = true; removed[g[opp]] = true; }
      keeper = -1;
      for (k2 = 0; k2 < g.length; k2++) if (!removed[g[k2]]) { if (keeper < 0) keeper = g[k2]; else removed[g[k2]] = true; }
    }
    var res = [];
    for (i = 0; i < tris.length; i++) if (!removed[i]) res.push(tris[i]);
    return res;
  }

  /* Триангуляция простого (возможно невыпуклого) полигона ушным отсечением.
     Возвращает список троек индексов исходных точек или null при неудаче. */
  function triangulatePoly(poly) {
    var n0 = poly.length, i, j, idx = [], removed = [];
    if (n0 < 3) return null;
    for (i = 0; i < n0; i++) idx.push(i);
    function cr(a, b, c) { return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); }
    /* Убираем коллинеарные точки (refinePoly добавляет их на прямых рёбрах) */
    var changed = true, guard = 0;
    while (changed && idx.length > 3 && guard++ < 8) {
      changed = false;
      for (i = idx.length - 1; i >= 0 && idx.length > 3; i--) {
        var ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
        var A = poly[ia], B = poly[ib], C = poly[ic];
        if (Math.abs(cr(A, B, C)) > 1e-10) continue;
        var dot = (B[0] - A[0]) * (B[0] - C[0]) + (B[1] - A[1]) * (B[1] - C[1]);
        if (dot <= 0) { removed.push(idx[i]); idx.splice(i, 1); changed = true; }
      }
    }
    if (idx.length < 3) return null;
    var ar = 0;
    for (i = 0; i < idx.length; i++) {
      var p1 = poly[idx[i]], p2 = poly[idx[(i + 1) % idx.length]];
      ar += p1[0] * p2[1] - p2[0] * p1[1];
    }
    if (Math.abs(ar) < 1e-12) return null;
    if (ar < 0) idx.reverse(); /* дальше работаем только с CCW */
    if (idx.length === 3) return [idx.slice()];
    function inTri(P, A, B, C) {
      var d1 = (B[0] - A[0]) * (P[1] - A[1]) - (B[1] - A[1]) * (P[0] - A[0]);
      var d2 = (C[0] - B[0]) * (P[1] - B[1]) - (C[1] - B[1]) * (P[0] - B[0]);
      var d3 = (A[0] - C[0]) * (P[1] - C[1]) - (A[1] - C[1]) * (P[0] - C[0]);
      return d1 > 1e-9 && d2 > 1e-9 && d3 > 1e-9;
    }
    var out = [], steps = 0;
    while (idx.length > 3 && steps++ < 20000) {
      var found = -1;
      for (i = 0; i < idx.length; i++) {
        var iA = idx[(i + idx.length - 1) % idx.length], iB = idx[i], iC = idx[(i + 1) % idx.length];
        var PA = poly[iA], PB = poly[iB], PC = poly[iC];
        if (cr(PA, PB, PC) <= 1e-12) continue; /* рефлексная или вырожденная вершина */
        var blocked = false;
        for (j = 0; j < idx.length; j++) {
          var ij = idx[j];
          if (ij === iA || ij === iB || ij === iC) continue;
          if (inTri(poly[ij], PA, PB, PC)) { blocked = true; break; }
        }
        if (!blocked) { found = i; break; }
      }
      if (found < 0) return null;
      out.push([idx[(found + idx.length - 1) % idx.length], idx[found], idx[(found + 1) % idx.length]]);
      idx.splice(found, 1);
    }
    if (idx.length !== 3) return null;
    out.push(idx.slice());
    /* Возвращаем коллинеарные точки на рёбра треугольников: иначе крышка не
       совпадёт со стенками, разбитыми refinePoly на подотрезки (дырявое ребро) */
    for (var ri = 0; ri < removed.length; ri++) {
      var P = poly[removed[ri]], doneRi = false, ti2, ei, A2, B2, E1, E2, W2, vx, vy, vl;
      for (ti2 = 0; ti2 < out.length && !doneRi; ti2++) {
        var tri = out[ti2];
        for (ei = 0; ei < 3; ei++) {
          E1 = tri[ei]; E2 = tri[(ei + 1) % 3]; W2 = tri[(ei + 2) % 3];
          A2 = poly[E1]; B2 = poly[E2];
          vx = B2[0] - A2[0]; vy = B2[1] - A2[1]; vl = Math.sqrt(vx * vx + vy * vy);
          if (vl < 1e-12) continue;
          var distL = Math.abs(vx * (P[1] - A2[1]) - vy * (P[0] - A2[0])) / vl;
          var dot2 = (P[0] - A2[0]) * (P[0] - B2[0]) + (P[1] - A2[1]) * (P[1] - B2[1]);
          if (distL <= 1e-3 && dot2 < -1e-12) {
            out.splice(ti2, 1, [E1, removed[ri], W2], [removed[ri], E2, W2]);
            doneRi = true; break;
          }
        }
      }
    }
    return out;
  }

  /* Перестроение: слои по Z, сечения — непересекающиеся выпуклые куски */
  function rebuild(doc) {
    var warns = [], fs = doc.features || [], byId = {}, i, j, k;
    var solids = [], cuts = [], inters = [], postSolids = [], postCuts = [], zs = [0], f, sk, z0, h, poly, ps, addSlices, qq;
    for (i = 0; i < fs.length; i++) byId[fs[i].id] = fs[i];
    for (i = 0; i < fs.length; i++) {
      f = fs[i]; if (f.enabled === false) continue;
      if (f.type === 'extrude') {
        sk = byId[f.sketch];
        if (!sk || sk.type !== 'sketch' || sk.enabled === false) { warns.push('Выдавливание «' + f.name + '»: эскиз не найден или выключен'); continue; }
        if (sk.plane && sk.plane !== 'xy') { warns.push('Выдавливание «' + f.name + '»: эскиз на плоскости ' + sk.plane.toUpperCase() + ' — только линии, без тела'); continue; }
        z0 = num(f.z, 0); h = num(f.h, 5);
        if (h <= 0) { warns.push('Выдавливание «' + f.name + '»: высота должна быть больше нуля'); continue; }
        poly = shapePoly(sk);
        if (area(poly) <= 1e-6) { warns.push('Эскиз «' + sk.name + '»: пустой контур'); continue; }
        var slices = makeSlices(sk, f, z0, z0 + h, false);
        for (k = 0; k < slices.length; k++) { slices[k].owner = f.id; solids.push(slices[k]); zs.push(slices[k].z0, slices[k].z1); }
      } else if (f.type === 'cut') {
        z0 = num(f.z, 0); h = num(f.depth, 5);
        if (h <= 0) { warns.push('Отверстие «' + f.name + '»: глубина должна быть больше нуля'); continue; }
        if (f.axis === 'x' || f.axis === 'y') {
          /* Геометрия бокового отверстия вычитается CSG-ядром после сборки */
          if (f.shape !== 'circle') { warns.push('Отверстие «' + f.name + '»: боковое отверстие поддерживается только круглым'); }
          continue;
        }
        if (num(f.dir, 1) < 0) z0 = z0 - h;
        ps = cutPolys(f);
        var threadWarned = false, opf;
        for (k = 0; k < ps.length; k++) {
          opf = f;
          if (k > 0 && (f.thread || 'none') !== 'none') {
            if (!threadWarned) { warns.push('Резьба в массиве применена только к первому отверстию'); threadWarned = true; }
            opf = clone(f); opf.thread = 'none';
          }
          var cslices = makeSlices(ps[k], opf, z0, z0 + h, true);
          for (var q = 0; q < cslices.length; q++) { cslices[q].owner = f.id; cuts.push(cslices[q]); zs.push(cslices[q].z0, cslices[q].z1); }
        }
      } else if (f.type === 'primitive') {
        z0 = num(f.z, 0);
        h = f.shape === 'box' && f.cube ? num(f.w, 10) : num(f.h, 10);
        if (h <= 0) { warns.push('Примитив «' + f.name + '»: высота должна быть больше нуля'); continue; }
        ps = patternShapes(f);
        var mode = f.mode || 'join';
        for (k = 0; k < ps.length; k++) {
          addSlices = primitiveSlices(ps[k], z0, z0 + h);
          for (qq = 0; qq < addSlices.length; qq++) {
            var sl = addSlices[qq], inners = [], ii2;
            if (sl.cutPoly) { inners.push(sl.cutPoly); delete sl.cutPoly; }
            if (sl.cutPolys) { for (ii2 = 0; ii2 < sl.cutPolys.length; ii2++) inners.push(sl.cutPolys[ii2]); delete sl.cutPolys; }
            sl.owner = f.id;
            if (sl.after) {
              postSolids.push(sl);
              for (ii2 = 0; ii2 < inners.length; ii2++) postCuts.push({ z0: sl.z0, z1: sl.z1, poly: inners[ii2], owner: f.id });
            } else {
              if (mode === 'cut' || mode === 'hole') cuts.push(sl);
              else if (mode === 'intersect') inters.push(sl);
              else solids.push(sl);
              for (ii2 = 0; ii2 < inners.length; ii2++) cuts.push({ z0: sl.z0, z1: sl.z1, poly: inners[ii2], owner: f.id });
            }
            zs.push(sl.z0, sl.z1);
          }
        }
      } else if (f.type === 'text') {
        z0 = num(f.z, 0);
        addSlices = textSlices(f);
        for (qq = 0; qq < addSlices.length; qq++) {
          var tl = addSlices[qq];
          tl.owner = f.id;
          if (f.mode === 'engrave') cuts.push(tl); else solids.push(tl);
          zs.push(tl.z0, tl.z1);
        }
      }
    }
    var allSlices = solids.concat(cuts).concat(postSolids).concat(postCuts).concat(inters);
    zs.sort(function (a, b) { return a - b; });
    var uq = [];
    for (i = 0; i < zs.length; i++) if (!uq.length || Math.abs(zs[i] - uq[uq.length - 1]) > 1e-6) uq.push(zs[i]);

    var layers = [], s, c, m, a, b, pieces, next;
    for (i = 0; i + 1 < uq.length; i++) {
      a = uq[i]; b = uq[i + 1]; if (b - a < 1e-6) continue;
      m = (a + b) / 2; pieces = [];
      for (j = 0; j < solids.length; j++) {
        s = solids[j];
        if (m > s.z0 + 1e-9 && m < s.z1 - 1e-9) {
          var sps = slicePolys(s);
          for (k = 0; k < sps.length; k++) pieces = unionSets(pieces, [sps[k]]);
        }
      }
      for (j = 0; j < cuts.length; j++) {
        c = cuts[j];
        if (m > c.z0 + 1e-9 && m < c.z1 - 1e-9) {
          var cps = slicePolys(c);
          for (var ci = 0; ci < cps.length; ci++) {
            var cb = bbox(cps[ci]);
            next = [];
            for (k = 0; k < pieces.length; k++) {
              if (!overlap(bbox(pieces[k]), cb)) { next.push(pieces[k]); continue; }
              next = next.concat(subtractConvex(pieces[k], cps[ci]));
            }
            pieces = next;
          }
        }
      }
      /* Стойки и их отверстия — после вырезания внутренней полости */
      for (j = 0; j < postSolids.length; j++) {
        s = postSolids[j];
        if (m > s.z0 + 1e-9 && m < s.z1 - 1e-9) {
          var pss = slicePolys(s);
          for (k = 0; k < pss.length; k++) pieces = unionSets(pieces, [pss[k]]);
        }
      }
      for (j = 0; j < postCuts.length; j++) {
        c = postCuts[j];
        if (m > c.z0 + 1e-9 && m < c.z1 - 1e-9) {
          var pcb = bbox(c.poly);
          next = [];
          for (k = 0; k < pieces.length; k++) {
            if (!overlap(bbox(pieces[k]), pcb)) { next.push(pieces[k]); continue; }
            next = next.concat(subtractConvex(pieces[k], c.poly));
          }
          pieces = next;
        }
      }
      for (j = 0; j < inters.length; j++) {
        s = inters[j];
        if (m > s.z0 + 1e-9 && m < s.z1 - 1e-9) {
          var isp = slicePolys(s), ni;
          next = [];
          for (k = 0; k < pieces.length; k++) for (ni = 0; ni < isp.length; ni++) {
            var ip = intersectConvex(pieces[k], isp[ni]);
            if (ip.length >= 3 && area(ip) > 1e-6) next.push(ip);
          }
          pieces = next;
        }
      }
      pieces = pieces.filter(function (p) { return area(p) > 1e-6; });
      layers.push({ z0: a, z1: b, pieces: pieces });
    }

    var tris = [], vol = 0, min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
    function v3(x, y, z) { return [x, y, z]; }
    function addTri(p, q, r) {
      var ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2],
          vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2],
          nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx,
          len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (len < 1e-12) return;
      tris.push({ p: p, q: q, r: r, n: [nx / len, ny / len, nz / len] });
    }
    /* Все вершины всех сечений и крышек — общая сетка разбиения рёбер */
    var allPts = [], seen = {}, capsB = [], capsT = [], ii, jj, pp, kk;
    function addPts(polys) {
      for (ii = 0; ii < polys.length; ii++) for (jj = 0; jj < polys[ii].length; jj++) {
        pp = polys[ii][jj]; kk = Math.round(pp[0] * 1e5) + ',' + Math.round(pp[1] * 1e5);
        if (seen[kk] === undefined) { seen[kk] = 1; allPts.push(pp); }
      }
    }
    for (i = 0; i < layers.length; i++) {
      capsB.push(diffSets(layers[i].pieces, i > 0 ? layers[i - 1].pieces : []));
      capsT.push(diffSets(layers[i].pieces, i + 1 < layers.length ? layers[i + 1].pieces : []));
      addPts(layers[i].pieces); addPts(capsB[i]); addPts(capsT[i]);
    }
    /* Решётка для быстрого поиска вершин вблизи ребра */
    var CELL = 5, grid2 = {}, ii2, gk2, cp;
    function kc(ix, iy) { return ix + ',' + iy; }
    for (ii = 0; ii < allPts.length; ii++) {
      cp = allPts[ii]; gk2 = kc(Math.floor(cp[0] / CELL), Math.floor(cp[1] / CELL));
      if (!grid2[gk2]) grid2[gk2] = [];
      grid2[gk2].push(cp);
    }
    function candFor(a, b) {
      var res = [], x0 = Math.floor(Math.min(a[0], b[0]) / CELL), x1 = Math.floor(Math.max(a[0], b[0]) / CELL),
          y0 = Math.floor(Math.min(a[1], b[1]) / CELL), y1 = Math.floor(Math.max(a[1], b[1]) / CELL), ix, iy, arr;
      for (ix = x0; ix <= x1; ix++) for (iy = y0; iy <= y1; iy++) {
        arr = grid2[kc(ix, iy)];
        if (arr) for (ii2 = 0; ii2 < arr.length; ii2++) res.push(arr[ii2]);
      }
      return res;
    }
    function k2(p) { return Math.round(p[0] * 1e5) + ',' + Math.round(p[1] * 1e5); }
    /* Стенки только по внешнему контуру слоя: внутренние рёбра между кусками отбрасываются */
    function addWalls(pieces, z0, z1) {
      var segs = [], smap = {}, i, j, r, e, a, b, ka, kb, key, bi, bj, tj, ti;
      for (i = 0; i < pieces.length; i++) {
        r = refinePoly(pieces[i], candFor);
        for (e = 0; e < r.length; e++) segs.push([r[e], r[(e + 1) % r.length]]);
      }
      for (i = 0; i < segs.length; i++) {
        ka = k2(segs[i][0]); kb = k2(segs[i][1]);
        key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
        if (!smap[key]) smap[key] = 0;
        smap[key]++;
      }
      for (i = 0; i < segs.length; i++) {
        ka = k2(segs[i][0]); kb = k2(segs[i][1]);
        key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
        if (smap[key] !== 1) continue;
        a = segs[i][0]; b = segs[i][1];
        bi = v3(a[0], a[1], z0); bj = v3(b[0], b[1], z0); tj = v3(b[0], b[1], z1); ti = v3(a[0], a[1], z1);
        addTri(bi, bj, tj); addTri(bi, tj, ti);
      }
    }
    function addCaps(polys, z, up) {
      var i, k, r, a, b, c, cen, sx, sy, tris2, t;
      for (i = 0; i < polys.length; i++) {
        r = refinePoly(polys[i], candFor);
        if (r.length < 3) continue;
        /* Веер из средней точки точен и быстр для выпуклых крышек. Для невыпуклых
           (контур по картинке) веер выходит за пределы — берём ушную триангуляцию. */
        var isConvex = area(r) > 0, cvx, cs1, cs2, cs3;
        if (isConvex) {
          for (cvx = 0; cvx < r.length; cvx++) {
            cs1 = r[cvx]; cs2 = r[(cvx + 1) % r.length]; cs3 = r[(cvx + 2) % r.length];
            if ((cs2[0] - cs1[0]) * (cs3[1] - cs2[1]) - (cs2[1] - cs1[1]) * (cs3[0] - cs2[0]) < -1e-9) { isConvex = false; break; }
          }
        }
        tris2 = isConvex ? null : triangulatePoly(r);
        if (tris2) {
          for (k = 0; k < tris2.length; k++) {
            t = tris2[k];
            a = v3(r[t[0]][0], r[t[0]][1], z); b = v3(r[t[1]][0], r[t[1]][1], z); c = v3(r[t[2]][0], r[t[2]][1], z);
            if (up) addTri(a, b, c); else addTri(a, c, b);
          }
          continue;
        }
        sx = 0; sy = 0;
        for (k = 0; k < r.length; k++) { sx += r[k][0]; sy += r[k][1]; }
        cen = v3(sx / r.length, sy / r.length, z);
        /* Запасной вариант: веер из внутренней точки */
        for (k = 0; k < r.length; k++) {
          a = v3(r[k][0], r[k][1], z); b = v3(r[(k + 1) % r.length][0], r[(k + 1) % r.length][1], z);
          if (up) addTri(cen, a, b); else addTri(cen, b, a);
        }
      }
    }
    for (i = 0; i < layers.length; i++) {
      addWalls(layers[i].pieces, layers[i].z0, layers[i].z1);
      addCaps(capsB[i], layers[i].z0, false);
      addCaps(capsT[i], layers[i].z1, true);
    }
    tris = dedup(tris);
    var arr, d, e;
    for (i = 0; i < tris.length; i++) {
      var tt = tris[i];
      vol += (tt.p[0] * (tt.q[1] * tt.r[2] - tt.q[2] * tt.r[1]) + tt.p[1] * (tt.q[2] * tt.r[0] - tt.q[0] * tt.r[2]) + tt.p[2] * (tt.q[0] * tt.r[1] - tt.q[1] * tt.r[0])) / 6;
      arr = [tt.p, tt.q, tt.r];
      for (d = 0; d < 3; d++) for (e = 0; e < 3; e++) {
        if (arr[d][e] < min[e]) min[e] = arr[d][e];
        if (arr[d][e] > max[e]) max[e] = arr[d][e];
      }
    }
    if (!tris.length) { min = [0, 0, 0]; max = [0, 0, 0]; }
    return {
      tris: tris, layers: layers, warns: warns, slices: allSlices,
      stats: {
        triangles: tris.length, volume: Math.abs(vol),
        size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
        min: min, max: max
      }
    };
  }

  /* Меш из готовых треугольников (импорт STL/OBJ): сварка вершин + статистика */
  function trisToMesh(trisIn) {
    var tris = weldSplit(trisIn || []), vol = 0, min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9], i, d, e, arr;
    for (i = 0; i < tris.length; i++) {
      var t = tris[i];
      vol += (t.p[0] * (t.q[1] * t.r[2] - t.q[2] * t.r[1]) + t.p[1] * (t.q[2] * t.r[0] - t.q[0] * t.r[2]) + t.p[2] * (t.q[0] * t.r[1] - t.q[1] * t.r[0])) / 6;
      arr = [t.p, t.q, t.r];
      for (d = 0; d < 3; d++) for (e = 0; e < 3; e++) {
        if (arr[d][e] < min[e]) min[e] = arr[d][e];
        if (arr[d][e] > max[e]) max[e] = arr[d][e];
      }
    }
    if (!tris.length) { min = [0, 0, 0]; max = [0, 0, 0]; }
    return { tris: tris, layers: [], slices: [], warns: [],
      stats: { triangles: tris.length, volume: Math.abs(vol),
        size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], min: min, max: max } };
  }

  function fmtNum(v) { return String(Math.round(v * 1e5) / 1e5); }

  /* Экспорт OBJ (текст): вершины дедуплицируются, нормали — по граням */
  function objText(meshObj, title) {
    var verts = [], vmap = {}, faces = [], normals = [], i, t, tri, idx, k, key, p, ux, uy, uz, vx, vy, vz, nx, ny, nz, nl;
    function vIndex(pt) {
      key = Math.round(pt[0] * 1e5) + ',' + Math.round(pt[1] * 1e5) + ',' + Math.round(pt[2] * 1e5);
      if (vmap[key] === undefined) { vmap[key] = verts.length; verts.push(pt); }
      return vmap[key] + 1;
    }
    for (i = 0; i < meshObj.tris.length; i++) {
      t = meshObj.tris[i];
      tri = [vIndex(t.p), vIndex(t.q), vIndex(t.r)];
      faces.push(tri);
      if (t.n) normals.push(t.n);
      else {
        ux = t.q[0] - t.p[0]; uy = t.q[1] - t.p[1]; uz = t.q[2] - t.p[2];
        vx = t.r[0] - t.p[0]; vy = t.r[1] - t.p[1]; vz = t.r[2] - t.p[2];
        nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
        nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        normals.push([nx / nl, ny / nl, nz / nl]);
      }
    }
    var out = ['o ' + String(title || 'part').replace(/[\r\n]+/g, ' ')];
    for (i = 0; i < verts.length; i++) out.push('v ' + fmtNum(verts[i][0]) + ' ' + fmtNum(verts[i][1]) + ' ' + fmtNum(verts[i][2]));
    for (i = 0; i < normals.length; i++) out.push('vn ' + fmtNum(normals[i][0]) + ' ' + fmtNum(normals[i][1]) + ' ' + fmtNum(normals[i][2]));
    for (i = 0; i < faces.length; i++) {
      var ni = i + 1;
      out.push('f ' + faces[i][0] + '//' + ni + ' ' + faces[i][1] + '//' + ni + ' ' + faces[i][2] + '//' + ni);
    }
    return out.join('\n') + '\n';
  }

  /* CRC32 + минимальный ZIP (stored, без сжатия) — для 3MF без внешних библиотек */
  var CRC_TABLE = null;
  function crc32(bytes) {
    var i, j, c;
    if (!CRC_TABLE) {
      CRC_TABLE = [];
      for (i = 0; i < 256; i++) {
        c = i;
        for (j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[i] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function strToBytes(s) {
    var bin = unescape(encodeURIComponent(String(s))), out = new Uint8Array(bin.length), i;
    for (i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xFF;
    return out;
  }
  function zipStored(entries) {
    var dosDate = ((2024 - 1980) << 9) | (1 << 5) | 1, dosTime = 0;
    var total = 22, i, e;
    for (i = 0; i < entries.length; i++) total += 30 + entries[i].name.length + entries[i].data.length + 46 + entries[i].name.length;
    var buf = new ArrayBuffer(total), dv = new DataView(buf), u8 = new Uint8Array(buf), off = 0, central = [];
    for (i = 0; i < entries.length; i++) {
      e = entries[i];
      var nameBytes = strToBytes(e.name), crc = crc32(e.data), localOff = off;
      dv.setUint32(off, 0x04034b50, true); off += 4;
      dv.setUint16(off, 20, true); dv.setUint16(off + 2, 0x0800, true); dv.setUint16(off + 4, 0, true);
      dv.setUint16(off + 6, dosTime, true); dv.setUint16(off + 8, dosDate, true);
      dv.setUint32(off + 10, crc, true); dv.setUint32(off + 14, e.data.length, true); dv.setUint32(off + 18, e.data.length, true);
      dv.setUint16(off + 22, nameBytes.length, true); dv.setUint16(off + 24, 0, true); off += 26;
      u8.set(nameBytes, off); off += nameBytes.length;
      u8.set(e.data, off); off += e.data.length;
      central.push({ name: nameBytes, crc: crc, size: e.data.length, off: localOff });
    }
    var cdStart = off;
    for (i = 0; i < central.length; i++) {
      e = central[i];
      dv.setUint32(off, 0x02014b50, true); off += 4;
      dv.setUint16(off, 20, true); dv.setUint16(off + 2, 20, true); dv.setUint16(off + 4, 0x0800, true); dv.setUint16(off + 6, 0, true);
      dv.setUint16(off + 8, dosTime, true); dv.setUint16(off + 10, dosDate, true);
      dv.setUint32(off + 12, e.crc, true); dv.setUint32(off + 16, e.size, true); dv.setUint32(off + 20, e.size, true);
      dv.setUint16(off + 24, e.name.length, true); dv.setUint16(off + 26, 0, true); dv.setUint16(off + 28, 0, true);
      dv.setUint16(off + 30, 0, true); dv.setUint16(off + 32, 0, true); dv.setUint32(off + 34, 0, true); dv.setUint32(off + 38, e.off, true);
      off += 42;
      u8.set(e.name, off); off += e.name.length;
    }
    dv.setUint32(off, 0x06054b50, true);
    dv.setUint16(off + 4, 0, true); dv.setUint16(off + 6, 0, true);
    dv.setUint16(off + 8, central.length, true); dv.setUint16(off + 10, central.length, true);
    dv.setUint32(off + 12, off - cdStart, true); dv.setUint32(off + 16, cdStart, true); dv.setUint16(off + 20, 0, true);
    return u8;
  }
  function xmlEscape(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }
  /* Экспорт 3MF: [Content_Types].xml + _rels/.rels + 3D/3dmodel.model */
  function model3mf(meshObj, title) {
    var verts = [], vmap = {}, trisXml = [], i, t, key, idx;
    function vIndex(pt) {
      key = Math.round(pt[0] * 1e5) + ',' + Math.round(pt[1] * 1e5) + ',' + Math.round(pt[2] * 1e5);
      if (vmap[key] === undefined) { vmap[key] = verts.length; verts.push(pt); }
      return vmap[key];
    }
    for (i = 0; i < meshObj.tris.length; i++) {
      t = meshObj.tris[i];
      idx = [vIndex(t.p), vIndex(t.q), vIndex(t.r)];
      trisXml.push('<triangle v1="' + idx[0] + '" v2="' + idx[1] + '" v3="' + idx[2] + '"/>');
    }
    var vertsXml = verts.map(function (p) {
      return '<vertex x="' + fmtNum(p[0]) + '" y="' + fmtNum(p[1]) + '" z="' + fmtNum(p[2]) + '"/>';
    }).join('');
    var model = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<model unit="millimeter" xml:lang="ru-RU" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">' +
      '<metadata name="Title">' + xmlEscape(title || 'part') + '</metadata>' +
      '<resources><object id="2" type="model"><mesh><vertices>' + vertsXml +
      '</vertices><triangles>' + trisXml.join('') + '</triangles></mesh></object></resources>' +
      '<build><item objectid="2"/></build></model>';
    var types = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>';
    var rels = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
    return zipStored([
      { name: '[Content_Types].xml', data: strToBytes(types) },
      { name: '_rels/.rels', data: strToBytes(rels) },
      { name: '3D/3dmodel.model', data: strToBytes(model) }
    ]);
  }

  /* Расход материала по объёму: масса, стоимость, метраж филамента Ø1,75 */
  function materialStats(volumeMm3, density, pricePerKg) {
    var massG = volumeMm3 / 1000 * density;
    var filamentMm = volumeMm3 / (Math.PI * 0.875 * 0.875);
    return { massG: massG, cost: massG / 1000 * pricePerKg, filamentM: filamentMm / 1000 };
  }

  function stlBlob(mesh, title) {
    var tris = mesh.tris, buf = new ArrayBuffer(84 + tris.length * 50), dv = new DataView(buf), i, v, o = 84, t, vals;
    var hdr = 'MiniCAD ' + (title || 'part') + ' ' + tris.length + ' triangles';
    for (i = 0; i < 80; i++) dv.setUint8(i, i < hdr.length ? hdr.charCodeAt(i) & 0xff : 0);
    dv.setUint32(80, tris.length, true);
    for (i = 0; i < tris.length; i++) {
      t = tris[i];
      vals = [t.n[0], t.n[1], t.n[2], t.p[0], t.p[1], t.p[2], t.q[0], t.q[1], t.q[2], t.r[0], t.r[1], t.r[2]];
      for (v = 0; v < 12; v++) dv.setFloat32(o + v * 4, vals[v], true);
      dv.setUint16(o + 48, 0, true); o += 50;
    }
    return new Blob([buf], { type: 'application/octet-stream' });
  }

  return { num: num, evalExpr: evalExpr, setVars: setVars, shapePoly: shapePoly, area: area, triangulatePoly: triangulatePoly,
           intersectConvex: intersectConvex, subtractConvex: subtractConvex, unionSets: unionSets,
           diffSets: diffSets, rebuild: rebuild, stlBlob: stlBlob, meshHealth: meshHealth,
           weldSplit: weldSplit, applySideHoles: applySideHoles,
           trisToMesh: trisToMesh, objText: objText, crc32: crc32, zipStored: zipStored,
           model3mf: model3mf, materialStats: materialStats };
})();
