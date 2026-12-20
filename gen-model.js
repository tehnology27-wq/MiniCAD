#!/usr/bin/env node
/* gen-model.js — модель по описанию/картинке файлом проекта MiniCAD.
 *
 *   node gen-model.js --model opencode/muse-ember-1.1-free \
 *       --prompt "шайба Ø50×4, отверстие Ø12, 4×Ø5 по окружности Ø36" --name Шайба
 *   node gen-model.js --model openrouter/... --image foto.jpg --prompt "ширина 80 мм, толщина 4" --stl
 *   node gen-model.js --from-json commands.txt --name Ручная
 *
 * Модель (локальный OpenCode, напр. на Termux) отвечает JSON-командами MiniCAD;
 * скрипт проверяет их, собирает документ проекта и перестраивает геометрию ядром
 * (объём/герметичность в отчёте), затем пишет .json в папку «сохранение» —
 * такой файл открывается в MiniCAD через «Файл → Открыть» (или перетаскиванием).
 * Опционально --stl пишет рядом бинарный STL для слайсера.
 */
'use strict';
var fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
var cp = require('child_process');
var A = require(path.join(__dirname, 'minicad-agent.js'));

function arg(name, dflt) {
  var i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] && process.argv[i + 1].charAt(0) !== '-' ? process.argv[i + 1] : dflt;
}
function hasFlag(name) { return process.argv.indexOf('--' + name) >= 0; }
function die(code, msg) { console.error(msg); process.exit(code); }

var model = arg('model', process.env.MINICAD_AI_MODEL || 'opencode/muse-ember-1.1-free');
var userPrompt = arg('prompt', '');
if (arg('prompt-file')) userPrompt = fs.readFileSync(arg('prompt-file'), 'utf8');
var image = arg('image', null);
var fromJson = arg('from-json', null);
var name = arg('name', null);
var wantStl = hasFlag('stl');

if (!fromJson && !userPrompt && !image) {
  die(2, 'Нужен --prompt "..." или --image путь, либо --from-json файл.\n' +
    'Пример: node gen-model.js --model opencode/muse-ember-1.1-free --prompt "пластина 80x50x6, 4 отверстия d5 по углам" --name Пластина');
}

var commands = null, rawAnswer = '';
if (fromJson) {
  rawAnswer = fs.readFileSync(fromJson, 'utf8');
  commands = A.extractJson(rawAnswer);
  if (!commands) die(2, 'В файле нет JSON команд: ' + fromJson);
} else {
  var prompt = A.SYSTEM_PROMPT + '\n\nЗадание пользователя:\n' +
    (userPrompt || 'Посмотри на прикреплённую картинку и построй изображённую деталь.') +
    (image ? '\nКартинка детали прикреплена к этому сообщению.' : '');
  var tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minicad-gen-'));
  var cmd = ['run', '-m', model, '--archived', '--title', 'MiniCAD gen'];
  if (image) cmd.push('-f', path.resolve(image));
  cmd.push(prompt);
  console.log('Запрашиваю модель ' + model + ' (OpenCode, отдельная сессия)…');
  try {
    rawAnswer = cp.execFileSync('opencode', cmd, {
      cwd: tmpDir, encoding: 'utf8', timeout: 300000, maxBuffer: 8 * 1024 * 1024
    });
  } catch (e) {
    var out = (e.stdout || '') + (e.stderr || '');
    rawAnswer = String(out);
    if (!rawAnswer.trim()) die(2, 'OpenCode не выполнился: ' + e.message + '\nПроверьте: opencode models, и что вы в Termux/на ПК с OpenCode.');
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
  }
  commands = A.extractJson(rawAnswer);
  if (!commands) {
    console.error('Модель не вернула JSON. Сырой ответ (начало):\n' + rawAnswer.slice(0, 1000));
    die(2, 'Попробуйте другую модель (--model) или уточните задание цифрами.');
  }
}

var valid = A.validate(commands);
if (!valid.ok) {
  console.error('Команды отклонены проверкой:\n - ' + valid.errors.join('\n - '));
  console.error('Сырой ответ модели (начало):\n' + rawAnswer.slice(0, 800));
  die(2, 'Исправьте задание или смените модель.');
}

var doc;
try {
  doc = A.buildDocument(commands, name ? { name: name } : {});
} catch (e) {
  die(2, 'Не удалось собрать модель: ' + e.message);
}
if (!name && doc.name) name = doc.name;
name = name || 'Деталь по описанию';
var safeName = name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'detal';
var outPath = arg('out', path.join(__dirname, 'сохранение', safeName + '.json'));

/* Проверка геометрии ядром (как в интерфейсе, но в консоли) */
function loadCore() {
  var ctx = { console: console, Math: Math, JSON: JSON, Blob: Blob, DataView: DataView, ArrayBuffer: ArrayBuffer, Uint8Array: Uint8Array };
  ctx.window = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'jscad-lib.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'minicad-core.js'), 'utf8'), ctx);
  return ctx;
}
var report = '', healthy = true, mesh = null, Ctx = null;
if (doc.jscadMode && doc.jscadScript) {
  report = 'JSCAD-сценарий: проверка — в интерфейсе (откройте проект и нажмите «Построить» в окне JSCAD)';
} else {
  try {
    Ctx = loadCore();
    mesh = Ctx.MiniCAD.rebuild(doc);
    mesh = Ctx.MiniCAD.applySideHoles(mesh, doc.features, Ctx.jscadModeling);
    var health = Ctx.MiniCAD.meshHealth(mesh);
    var s = mesh.stats;
    healthy = health.ok && mesh.tris.length > 0;
    report = 'треугольников: ' + mesh.tris.length +
      ', объём: ' + Math.round(s.volume) + ' мм³ (' + (Math.round(s.volume) / 1000).toFixed(2) + ' см³)' +
      ', габариты: ' + s.size.map(function (v) { return Math.round(v * 10) / 10; }).join('×') + ' мм' +
      ', меш ' + (health.ok ? 'герметичен' : 'НЕ герметичен (открыто рёбер: ' + health.open + ')') +
      (mesh.warns && mesh.warns.length ? ', предупреждения: ' + mesh.warns.join('; ') : '');
  } catch (e) {
    healthy = false;
    report = 'перестроение ядром не удалось: ' + e.message;
  }
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(doc, null, 1), 'utf8');
console.log('Модель: ' + name + ' (операций: ' + doc.features.length + ')');
console.log('Проверка: ' + report);
console.log('Записано: ' + outPath);

function finish() {
  if (wantStl && mesh && Ctx) {
    var stlPath = outPath.replace(/\.json$/i, '.stl');
    Ctx.MiniCAD.stlBlob(mesh, name).arrayBuffer().then(function (buf) {
      fs.writeFileSync(stlPath, Buffer.from(buf));
      console.log('STL: ' + stlPath);
      end();
    });
  } else end();
}
function end() {
  console.log('Откройте файл в MiniCAD: Файл → Открыть (или перетащите в окно программы).');
  process.exit(healthy ? 0 : 3);
}
finish();
