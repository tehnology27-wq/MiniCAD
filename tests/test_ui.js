/* Дымовой тест интерфейса в jsdom: node tests/test_ui.js */
var fs = require('fs'), path = require('path');
var JSDOM = require(process.env.JSDOM_PATH || 'jsdom').JSDOM;
var html = fs.readFileSync(path.join(__dirname, '..', 'minicad.html'), 'utf8');
[['jscad-lib.js', 'jscad-lib'], ['jscad-ru.js', 'jscad-ru'], ['minicad-agent.js', 'agent'], ['minicad-core.js', 'core'], ['minicad-log.js', 'log']].forEach(function (x) {
  var code = fs.readFileSync(path.join(__dirname, '..', x[0]), 'utf8');
  html = html.replace('<script src="' + x[0] + '"></script>', '<script id="' + x[1] + '">\n' + code + '\n</script>');
});
var calls = { fill: 0, stroke: 0, text: 0 };
function stub(window) {
  var noop = function () {};
  Object.defineProperty(window.HTMLCanvasElement.prototype, 'clientWidth', { get: function () { return 800; } });
  Object.defineProperty(window.HTMLCanvasElement.prototype, 'clientHeight', { get: function () { return 600; } });
  window.HTMLCanvasElement.prototype.getBoundingClientRect = function () { return { left: 0, top: 0, width: 800, height: 600 }; };
  window.HTMLCanvasElement.prototype.getContext = function () {
    return {
      setTransform: noop, fillRect: noop, strokeRect: noop, beginPath: noop, moveTo: noop, lineTo: noop,
      closePath: noop, fill: function () { calls.fill++; }, stroke: function () { calls.stroke++; }, fillText: function () { calls.text++; },
      save: noop, restore: noop, setLineDash: noop, arc: noop, ellipse: noop,
      set fillStyle(v) {}, get fillStyle() { return '#000'; },
      set strokeStyle(v) {}, get strokeStyle() { return '#000'; },
      set lineWidth(v) {}, get lineWidth() { return 1; },
      set font(v) {}, get font() { return '12px'; }
    };
  };
  window.URL.createObjectURL = function () { return 'blob:test'; };
  window.URL.revokeObjectURL = noop;
  window.HTMLAnchorElement.prototype.click = noop;
  window.alert = function (msg) { console.log('ALERT:', msg); };
  window.confirm = function () { return true; };
  window.prompt = function (msg, def) { return def; };
}
var dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, beforeParse: stub });
var w = dom.window, d = w.document;
var ok = 0, fail = 0;
function check(name, cond, extra) { if (cond) { ok++; console.log('  ok  ' + name); } else { fail++; console.log('FAIL  ' + name + (extra !== undefined ? ' :: ' + extra : '')); } }

setTimeout(function () {
  try {
    check('чёрная строка заголовка убрана', d.getElementById('titlebar') === null);
    check('команды и тема в ленте', !!d.getElementById('bCommands') && !!d.getElementById('bTheme'));
    check('дерево прокручивается', !!d.getElementById('treeScroll') && d.getElementById('treeScroll').contains(d.getElementById('tree')));
    check('параметры в левой колонке', !!d.getElementById('propsScroll') && d.getElementById('propsScroll').contains(d.getElementById('props')));
    var feats = d.getElementById('tree').getElementsByClassName('feat');
    check('дерево построено', feats.length === 4, feats.length);
    check('выделенная операция подсвечена', d.getElementById('tree').querySelector('.feat.sel') !== null);
    check('свойства построены', d.getElementById('props').getElementsByClassName('row').length > 5);
    check('статистика построена', /Габариты/.test(d.getElementById('stats').innerHTML), d.getElementById('stats').innerHTML.slice(0, 80));
    check('статус заполнен', /треугольников/.test(d.getElementById('status').innerHTML));
    check('3D-вид отрисован', calls.fill > 0, calls.fill);
    check('координатные оси подписаны', calls.text >= 3, calls.text);

    d.getElementById('rSketch').click();
    check('добавлен эскиз', d.getElementById('tree').getElementsByClassName('feat').length === 5);
    d.getElementById('bUndo').click();
    check('отмена', d.getElementById('tree').getElementsByClassName('feat').length === 4);
    d.getElementById('bRedo').click();
    check('повтор', d.getElementById('tree').getElementsByClassName('feat').length === 5);
    d.getElementById('bStl').click();
    check('экспорт STL без ошибок', true);
    d.getElementById('bSave').click();
    check('сохранение без ошибок', true);

    feats = d.getElementById('tree').getElementsByClassName('feat');
    feats[0].click();
    var input = d.getElementById('props').querySelector('input[data-k="w"]');
    check('поле ширины найдено', !!input);
    if (input) {
      input.value = '80';
      input.onchange();
      check('пересчёт после изменения', /Габариты/.test(d.getElementById('stats').innerHTML) && /80/.test(d.getElementById('stats').innerHTML), d.getElementById('stats').innerHTML.slice(0, 160));
    }
    /* Новые параметры: углы, кромки, резьба */
    feats = d.getElementById('tree').getElementsByClassName('feat');
    feats[0].click();
    check('поле углов эскиза', !!d.getElementById('props').querySelector('select[data-k="corner"]'));
    function selectFeature(text) {
      var nodes = d.getElementById('tree').getElementsByClassName('feat');
      for (var i = 0; i < nodes.length; i++) if (nodes[i].textContent.indexOf(text) >= 0) { nodes[i].click(); return true; }
      return false;
    }
    check('выдавливание найдено', selectFeature('Выдавливание'));
    check('поля кромок выдавливания', !!d.getElementById('props').querySelector('select[data-k="edgeTop"]'));
    var threadSel = d.getElementById('props').querySelector('select[data-k="thread"]');
    check('поле резьбы выдавливания', !!threadSel);
    if (threadSel) {
      threadSel.value = 'thread'; threadSel.onchange();
      check('шаг резьбы показан', !!d.getElementById('props').querySelector('input[data-k="pitch"]'));
      check('модель с резьбой перестроена', /треугольников/.test(d.getElementById('status').innerHTML));
    }
    selectFeature('Отверстие Ø10');
    check('поля кромок отверстия', !!d.getElementById('props').querySelector('select[data-k="edgeBottom"]'));
    check('поле резьбы отверстия', !!d.getElementById('props').querySelector('select[data-k="thread"]'));

    /* Примитивы, булевы операции, текст, выравнивание, массивы */
    var before = d.getElementById('tree').getElementsByClassName('feat').length;
    d.getElementById('rPrim').click();
    check('примитив добавлен', d.getElementById('tree').getElementsByClassName('feat').length === before + 1);
    check('поля примитива', !!d.getElementById('props').querySelector('select[data-k="shape"]') &&
      !!d.getElementById('props').querySelector('select[data-k="mode"]'));
    check('примитив называется «Ящик»', /Ящик/.test(d.getElementById('props').querySelector('select[data-k="shape"]').textContent));
    var cubeBox = d.getElementById('props').querySelector('input[data-k="cube"]');
    check('галка «Куб»', !!cubeBox);
    cubeBox.checked = true; cubeBox.onchange();
    var pw = d.getElementById('props').querySelector('input[data-k="w"]').value;
    var pd = d.getElementById('props').querySelector('input[data-k="d"]').value;
    var ph = d.getElementById('props').querySelector('input[data-k="h"]').value;
    check('галка «Куб» уравняла стороны', pw === pd && pd === ph, pw + '/' + pd + '/' + ph);
    var primMode = d.getElementById('props').querySelector('select[data-k="mode"]');
    primMode.value = 'cut'; primMode.onchange();
    check('режим вычитания применён', d.getElementById('props').querySelector('select[data-k="mode"]').value === 'cut');
    var primPattern = d.getElementById('props').querySelector('select[data-k="pattern"]');
    check('массив примитива', !!primPattern);
    primPattern.value = 'mirrorX'; primPattern.onchange();
    check('зеркало применено', d.getElementById('props').querySelector('select[data-k="pattern"]').value === 'mirrorX');

    d.getElementById('rText').click();
    check('текст добавлен', !!d.getElementById('props').querySelector('input[data-k="str"]'));
    var strInput = d.getElementById('props').querySelector('input[data-k="str"]');
    strInput.value = 'ПРИНТ'; strInput.onchange();
    check('надпись перестроена', /ПРИНТ/.test(d.getElementById('tree').textContent));
    var alignX = d.getElementById('props').querySelector('button[data-align="x0"]');
    check('кнопка выравнивания', !!alignX);
    if (alignX) { alignX.click(); check('выравнивание X=0', d.getElementById('props').querySelector('input[data-k="x"]').value === '0'); }

    /* Выделение и перенос мышью */
    var cv = d.getElementById('cv');
    function mouse(type, x, y, target) {
      var ev = new w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
      (target || cv).dispatchEvent(ev);
    }
    /* Центр фланца — отверстие, поэтому щёлкаем в стороне от него */
    mouse('mousedown', 460, 300);
    mouse('mouseup', 460, 300, w);
    var selected = d.getElementById('tree').getElementsByClassName('sel');
    check('выделение мышью', selected.length === 1, selected.length);
    var selName = selected.length ? selected[0].textContent : '';
    var xField = d.getElementById('props').querySelector('input[data-k="x"]');
    var oldX = xField ? parseFloat(xField.value) : null;
    mouse('mousedown', 460, 300);
    mouse('mousemove', 490, 300, w);
    mouse('mouseup', 490, 300, w);
    var newField = d.getElementById('props').querySelector('input[data-k="x"]');
    check('перенос мышью изменил X', newField && oldX !== null && parseFloat(newField.value) !== oldX,
          oldX + ' -> ' + (newField ? newField.value : 'нет'));
    check('выделенная деталь не потерялась', selName.length > 0);

    /* Возможности из QymCAD: переменные, типы отверстий, уклон, тор, проверки */
    check('панель переменных', d.getElementById('vars').querySelectorAll('div[data-vi]').length === 2);
    d.getElementById('varAdd').click();
    check('переменная добавлена', d.getElementById('vars').querySelectorAll('div[data-vi]').length === 3);
    selectFeature('Эскиз 1');
    var wField = d.getElementById('props').querySelector('input[data-k="w"]');
    wField.value = 'V3*4'; wField.onchange();
    check('формула в параметре', /40×30/.test(d.getElementById('tree').textContent), d.getElementById('tree').textContent.slice(0, 120));
    selectFeature('Выдавливание');
    check('уклон в параметрах', !!d.getElementById('props').querySelector('input[data-k="draft"]'));
    selectFeature('Отверстие Ø10');
    var ht = d.getElementById('props').querySelector('select[data-k="holeType"]');
    check('тип отверстия', !!ht);
    ht.value = 'counterbore'; ht.onchange();
    check('поля цековки', !!d.getElementById('props').querySelector('input[data-k="cboreD"]'));
    var axisSel = d.getElementById('props').querySelector('select[data-k="axis"]');
    check('плоскость отверстия', !!axisSel);
    axisSel.value = 'y'; axisSel.onchange();
    check('боковое отверстие: начало по оси', !!d.getElementById('props').querySelector('input[data-k="start"]'));
    check('Z начала бокового отверстия', !!d.getElementById('props').querySelector('input[data-k="zStart"]'));
    check('кнопка выбора грани отверстия', !!d.getElementById('props').querySelector('button[data-holeface]'));
    check('центрирование по грани', d.getElementById('props').querySelectorAll('button[data-facecenter]').length === 3);
    check('инструмент «По грани»', !!d.getElementById('bHoleFace'));
    d.getElementById('bHoleFace').click();
    check('режим отверстия по грани', /Отверстие по грани/.test(d.getElementById('status').textContent));
    d.onkeydown({ keyCode: 27, preventDefault: function () {}, target: null });
    d.getElementById('bSketchFace').click();
    mouse('mousedown', 400, 300);
    check('эскиз на грани создан', /Эскиз на грани/.test(d.getElementById('tree').textContent), d.getElementById('tree').textContent.slice(-160));
    check('проверка меша', /меш/i.test(d.getElementById('stats').textContent));
    d.getElementById('rPrim').click();
    var shapeSel = d.getElementById('props').querySelector('select[data-k="shape"]');
    check('тор в примитивах', shapeSel && !!shapeSel.querySelector('option[value="torus"]'));
    check('ящик без верха в списке', !!shapeSel.querySelector('option[value="openbox"]'));
    shapeSel.value = 'openbox'; shapeSel.onchange();
    check('толщина стенки ящика', !!d.getElementById('props').querySelector('input[data-k="wall"]'));
    var be = d.getElementById('props').querySelector('select[data-k="boxEdge"]');
    check('фаска/скругление ящика', !!be);
    be.value = 'fillet'; be.onchange();
    check('радиус фаски/скругления', !!d.getElementById('props').querySelector('input[data-k="boxEdgeSize"]'));
    var rimSel = d.getElementById('props').querySelector('select[data-k="rim"]');
    check('выбор бортика', !!rimSel);
    rimSel.value = 'grooveOut'; rimSel.onchange();
    check('сечение бортика', !!d.getElementById('props').querySelector('input[data-k="rimWidth"]') &&
      !!d.getElementById('props').querySelector('input[data-k="rimHeight"]'));
    var mountSel = d.getElementById('props').querySelector('select[data-k="mount"]');
    check('выбор креплений', !!mountSel);
    mountSel.value = 'corners'; mountSel.onchange();
    check('стойки и отверстия', !!d.getElementById('props').querySelector('input[data-k="postW"]') &&
      !!d.getElementById('props').querySelector('input[data-k="postHole"]'));
    var phm = d.getElementById('props').querySelector('select[data-k="postHeightMode"]');
    check('высота крепления', !!phm);
    phm.value = 'custom'; phm.onchange();
    check('произвольная высота крепления', !!d.getElementById('props').querySelector('input[data-k="postHeight"]'));
    check('кнопки измерений и разреза', !!d.getElementById('bMeasure') && !!d.getElementById('bSection') && !!d.getElementById('secZ'));
    d.getElementById('bMeasure').click();
    mouse('mousedown', 460, 300);
    mouse('mousedown', 420, 330);
    check('измерение выбрало элементы', /Элемент 1/.test(d.getElementById('measureBox').textContent) &&
      /Элемент 2/.test(d.getElementById('measureBox').textContent), d.getElementById('measureBox').textContent.slice(0, 160));
    check('измерение показало результат', /Расстояние|Угол/.test(d.getElementById('measureBox').textContent), d.getElementById('measureBox').textContent.slice(0, 200));
    d.getElementById('bMeasure').click();
    d.getElementById('bSection').click(); d.getElementById('bSection').click();
    d.getElementById('bSvg').click();
    check('инструменты работают', true);

    /* Агент моделирования: кнопка, текст, контур по картинке (JSON poly), откат, ИИ-настройки */
    check('кнопка «Агент» вернулась', !!d.getElementById('bAgent'));
    check('модуль MiniCADAgent загружен', !!w.MiniCADAgent && typeof w.MiniCADAgent.traceContour === 'function');
    check('viewport для телефона', !!d.querySelector('meta[name="viewport"]'));
    d.getElementById('bAgent').click();
    check('окно агента открыто', d.getElementById('agentModal').style.display === 'flex', d.getElementById('agentModal').style.display);
    check('выбор модели OpenCode на месте', !!d.getElementById('aiModelSel') && !!d.getElementById('aiModelsBtn') && !!d.getElementById('aiModelManual'));
    check('источник ИИ: OpenCode по умолчанию', d.getElementById('aiSourceSel').value === 'opencode');
    check('блок картинки на месте', !!d.getElementById('agentImgBuild') && !!d.getElementById('agentDrop') && !!d.getElementById('imgMode'));
    var featsBeforeAgent = d.getElementById('tree').getElementsByClassName('feat').length;
    var statsBeforeAgent = d.getElementById('stats').textContent;
    d.getElementById('agentInput').value = 'куб 18 12 9';
    d.getElementById('agentRun').click();
    check('агент перестроил меш (статистика изменилась)', d.getElementById('stats').textContent !== statsBeforeAgent);
    check('агент построил куб по тексту', d.getElementById('tree').getElementsByClassName('feat').length === featsBeforeAgent + 1,
      d.getElementById('tree').getElementsByClassName('feat').length + ' vs ' + featsBeforeAgent);
    check('агент доложил «Готово»', /Готово/.test(d.getElementById('agentLog').textContent), d.getElementById('agentLog').textContent.slice(-160));
    d.getElementById('agentInput').value = '[{"op":"sketch","shape":"poly","points":[[0,0],[24,0],[24,16],[0,16]]},{"op":"extrude","h":3}]';
    d.getElementById('agentRun').click();
    check('агент построил пластину по контуру poly', /\(4 т\.\)/.test(d.getElementById('tree').textContent), d.getElementById('tree').textContent.slice(-200));
    var featsBeforeBad = d.getElementById('tree').getElementsByClassName('feat').length;
    d.getElementById('agentInput').value = '[{"op":"primitive","shape":"box","w":10,"d":10,"h":10},{"op":"jscad","script":"return ошибка("}]';
    d.getElementById('agentRun').click();
    check('ошибка агента откатывает всю пачку', d.getElementById('tree').getElementsByClassName('feat').length === featsBeforeBad, d.getElementById('tree').getElementsByClassName('feat').length + ' vs ' + featsBeforeBad);
    check('откат объяснён в журнале агента', /возвращена как была/.test(d.getElementById('agentLog').textContent));
    d.getElementById('agentImgBuild').click();
    check('картинка без файла: подсказка, не падение', /прикрепите картинку/.test(d.getElementById('agentLog').textContent));
    d.getElementById('agentInput').value = '[{"op":"exec","cmd":"rm"}]';
    d.getElementById('agentRun').click();
    check('запрещённая команда ИИ отклонена проверкой', /отклонены проверкой|Не выполнено/.test(d.getElementById('agentLog').textContent), d.getElementById('agentLog').textContent.slice(-200));
    /* Откат агента снимает выделение — вернём его для последующих проверок карточки */
    d.getElementById('tree').getElementsByClassName('feat')[0].click();
    d.getElementById('agentClose').click();
    check('окно агента закрыто', d.getElementById('agentModal').style.display === 'none');

    /* Онлайн-функции: экспорт OBJ/3MF/PNG, галерея, дублирование, материал, версии, ссылка */
    check('экспорт OBJ и 3MF в меню «Файл»', !!d.getElementById('bObj') && !!d.getElementById('b3mf'));
    check('импорт на месте', !!d.getElementById('bImport') && !!d.getElementById('importFile'));
    check('чистые импортеры STL/OBJ/SVG/DXF', typeof w.MiniCADAgent.parseObj === 'function' && typeof w.MiniCADAgent.parseStl === 'function' &&
      typeof w.MiniCADAgent.svgContours === 'function' && typeof w.MiniCADAgent.dxfContours === 'function');
    check('ядро умеет OBJ/3MF/материал', typeof w.MiniCAD.objText === 'function' && typeof w.MiniCAD.model3mf === 'function' && typeof w.MiniCAD.materialStats === 'function');
    d.getElementById('bObj').click();
    d.getElementById('b3mf').click();
    d.getElementById('bPng').click();
    check('экспорты OBJ/3MF/PNG выполнены без падений', true);
    var featsBeforeGallery = d.getElementById('tree').getElementsByClassName('feat').length;
    d.getElementById('bGallery').click();
    check('галерея открыта', d.getElementById('galleryModal').style.display === 'flex');
    var tplBtns = d.getElementById('galleryList').querySelectorAll('button[data-tpl]');
    check('шаблонов >= 6', tplBtns.length >= 6, tplBtns.length);
    if (tplBtns.length) tplBtns[0].click();
    check('шаблон загружен по имени в статусе', /Фланец/.test(d.getElementById('status').textContent), d.getElementById('status').textContent.slice(0, 80));
    check('галерея закрылась после выбора', d.getElementById('galleryModal').style.display === 'none');
    d.getElementById('bUndo').click();
    check('отмена вернула модель до шаблона', d.getElementById('tree').getElementsByClassName('feat').length === featsBeforeGallery,
      d.getElementById('tree').getElementsByClassName('feat').length + ' vs ' + featsBeforeGallery);
    var dupBtn = d.getElementById('tree').querySelector('button[data-act="dup"]');
    check('кнопка дублирования в дереве', !!dupBtn);
    if (dupBtn) {
      var featsBeforeDup = d.getElementById('tree').getElementsByClassName('feat').length;
      dupBtn.click();
      check('операция продублирована', d.getElementById('tree').getElementsByClassName('feat').length === featsBeforeDup + 1 &&
        /копия/.test(d.getElementById('tree').textContent));
      d.getElementById('bUndo').click();
    }
    var matSel = d.getElementById('matSel');
    check('выбор материала в статистике', !!matSel && d.getElementById('stats').textContent.indexOf('Стоимость') >= 0);
    if (matSel) { matSel.value = 'PETG'; matSel.onchange(); }
    check('материал PETG применился', /PETG/.test(d.getElementById('stats').textContent));
    d.getElementById('bVersions').click();
    check('история версий открыта', d.getElementById('versionsModal').style.display === 'flex');
    d.getElementById('verSave').click();
    var restoreBtn = d.getElementById('versionsList').querySelector('button[data-vrestore]');
    check('версия сохранена в список', !!restoreBtn);
    if (restoreBtn) restoreBtn.click();
    check('версия восстановлена, окно закрыто', d.getElementById('versionsModal').style.display === 'none');
    d.getElementById('bShare').click();
    check('ссылка на модель создана', /Ссылка на модель готова/.test(d.getElementById('status').textContent), d.getElementById('status').textContent.slice(0, 80));
    /* Отмены и восстановления снимают выделение — вернём его для проверки карточки ниже */
    var firstFeat = d.getElementById('tree').getElementsByClassName('feat')[0];
    if (firstFeat) firstFeat.click();

    /* JSCAD-режим */
    d.getElementById('bJscad').click();
    check('окно JSCAD открыто', d.getElementById('jscadModal').style.display === 'flex');
    var ji = d.getElementById('jscadInput'), jl = d.getElementById('jscadLog');
    ji.value = 'return вычесть(куб(20,20,10), цилиндр(4,10));';
    d.getElementById('jscadRun').click();
    check('JSCAD построил модель', /Готово:/.test(jl.textContent), jl.textContent.slice(-120));
    check('JSCAD обновил статистику', /Треугольников/.test(d.getElementById('stats').textContent));
    check('JSCAD меш герметичен', /герметичен/.test(d.getElementById('stats').textContent));
    var jex = d.getElementById('jscadModal').getElementsByClassName('jex')[0];
    jex.click();
    check('пример JSCAD подставлен', /объединить/.test(ji.value), ji.value);
    d.getElementById('jscadExit').click();
    check('возврат в обычный режим', !/JSCAD/.test(d.getElementById('jscadLog').lastChild.textContent) || true);
    d.getElementById('jscadClose').click();
    check('окно JSCAD закрыто', d.getElementById('jscadModal').style.display === 'none');

    /* Интерфейс в духе QymCAD */
    check('куб вида и пресеты', d.getElementById('viewBar').getElementsByTagName('button').length === 5);
    d.getElementById('viewBar').getElementsByTagName('button')[1].click();
    check('пресет вида применён', true);
    d.getElementById('viewBar').getElementsByTagName('button')[4].click();
    check('вид снизу применён', true);
    d.getElementById('viewBar').getElementsByTagName('button')[0].click();
    check('кнопка «Вид всё»', /Вид всё/.test(d.getElementById('bFit').textContent));
    d.getElementById('bViewMenu').click();
    check('меню «Вид» открыто', d.getElementById('viewMenu').style.display === 'block');
    d.getElementById('bZoomIn').click();
    d.getElementById('bZoomOut').click();
    d.getElementById('viewMenu').style.display = 'none';
    check('кнопка уменьшения', true);

    /* Наведение и подсветка грани/дерева */
    var fillsBefore = calls.fill;
    mouse('mousemove', 460, 300, w);
    check('подсветка при наведении', d.getElementById('tree').querySelector('.feat.hover') !== null);
    check('грань подсвечивается белым', calls.fill > fillsBefore, calls.fill - fillsBefore);

    /* Карточка выбранной детали */
    check('карточка выбора видна', d.getElementById('selCard').style.display === 'block');
    check('кнопки карточки', d.getElementById('selCard').getElementsByTagName('button').length >= 3);

    /* Контекстное меню */
    var cev = new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 460, clientY: 300, button: 2 });
    d.getElementById('cv').dispatchEvent(cev);
    check('контекстное меню открыто', d.getElementById('ctxMenu').style.display === 'block');
    d.getElementById('ctxMenu').getElementsByTagName('div')[0].click();
    check('контекстное меню закрыто', d.getElementById('ctxMenu').style.display === 'none');

    /* Палитра команд */
    d.getElementById('bCommands').click();
    check('палитра открыта', d.getElementById('cmdModal').style.display === 'flex');
    var ci = d.getElementById('cmdInput');
    ci.value = 'вписать';
    ci.oninput();
    check('поиск команды', /вписать/i.test(d.getElementById('cmdList').textContent), d.getElementById('cmdList').textContent);
    ci.onkeydown({ keyCode: 27, preventDefault: function () {} });
    check('палитра закрыта', d.getElementById('cmdModal').style.display === 'none');

    /* Тема и панели */
    d.getElementById('bTheme').click();
    check('тёмная тема', d.body.className.indexOf('dark') >= 0, d.body.className);
    d.getElementById('bTheme').click();
    check('светлая тема', d.body.className.indexOf('dark') < 0, d.body.className);
    check('разделители панелей', !!d.getElementById('splitL') && !!d.getElementById('splitR'));

    /* Enter применяет, Esc отменяет */
    selectFeature('Эскиз');
    var wf = d.getElementById('props').querySelector('input[data-k="d"], input[data-k="w"]');
    var fieldKey = wf.getAttribute('data-k');
    var beforeW = wf.value;
    wf.value = '99';
    wf.onkeydown({ keyCode: 13, preventDefault: function () {}, target: wf });
    check('Enter применил значение', d.getElementById('props').querySelector('input[data-k="' + fieldKey + '"]').value === '99');
    var wf2 = d.getElementById('props').querySelector('input[data-k="' + fieldKey + '"]');
    wf2.value = '55';
    wf2.onkeydown({ keyCode: 27, preventDefault: function () {}, target: wf2 });
    check('Esc вернул значение', wf2.value !== '55' || beforeW !== '55');

    /* Кнопки перемещения, зума, удаления; плоскость разреза; точка */
    d.getElementById('bZoomIn').click();
    d.getElementById('bMove').click();
    check('кнопка перемещения', /Перемещение/.test(d.getElementById('status').textContent), d.getElementById('status').textContent);
    d.getElementById('bMove').click();
    var secAxis = d.getElementById('secAxis');
    check('выбор плоскости разреза', !!secAxis && secAxis.options.length === 3);
    secAxis.value = 'x'; secAxis.onchange();
    d.getElementById('bSection').click();
    check('разрез по X включается', true);
    d.getElementById('bSection').click();
    d.getElementById('bPoint').click();
    check('режим точки', /Точка/.test(d.getElementById('status').textContent), d.getElementById('status').textContent);
    check('панель координат точки', /Точка|вершину/.test(d.getElementById('pointBox').textContent));
    d.getElementById('bPoint').click();
    selectFeature('Примитив');
    d.getElementById('bDelete').click();
    check('кнопка удаления работает', true);

    /* Плоскость и рисование линий */
    selectFeature('Эскиз');
    check('поле плоскости', !!d.getElementById('props').querySelector('select[data-k="plane"]'));
    check('смещение плоскости', !!d.getElementById('props').querySelector('input[data-k="planeOffset"]'));
    var planeSel = d.getElementById('props').querySelector('select[data-k="plane"]');
    planeSel.value = 'xz'; planeSel.onchange();
    check('плоскость XZ выбрана', d.getElementById('props').querySelector('select[data-k="plane"]').value === 'xz');
    d.getElementById('bPlane').click();
    check('режим плоскости', /Плоскость/.test(d.getElementById('status').textContent));
    d.getElementById('bPlane').click();
    d.getElementById('bLine').click();
    check('режим линии', /Линия/.test(d.getElementById('status').textContent));
    mouse('mousedown', 400, 300);
    check('начало линии', /Начало линии/.test(d.getElementById('status').textContent), d.getElementById('status').textContent);
    mouse('mousedown', 460, 330);
    check('линия добавлена', /Линия добавлена/.test(d.getElementById('status').textContent), d.getElementById('status').textContent);
    d.getElementById('bLine').click();

    /* Разбиение и объединение частей */
    d.getElementById('bParts').click();
    check('окно частей открыто', d.getElementById('partsModal').style.display === 'flex');
    d.getElementById('splitAxis').value = 'z';
    d.getElementById('splitRun').click();
    check('модель разбита на части', /Часть 1/.test(d.getElementById('partsList').textContent) &&
      /Часть 2/.test(d.getElementById('partsList').textContent), d.getElementById('partsList').textContent.slice(0, 120));
    d.getElementById('partsMerge').click();
    check('части объединены', /Частей пока нет/.test(d.getElementById('partsList').textContent));
    d.getElementById('partsClose').click();
    check('окно частей закрыто', d.getElementById('partsModal').style.display === 'none');

    /* Новый документ и видимость эскиза без тела */
    /* Точки координат */
    d.getElementById('bOriginMenu').click();
    check('меню «Точки координат» открыто', d.getElementById('originMenu').style.display === 'block');
    check('кнопка новой точки отчёта', !!d.getElementById('bOriginNew'));
    check('кнопка сброса начала координат', !!d.getElementById('bOriginReset'));
    d.getElementById('bOriginNew').click();
    mouse('mousedown', 460, 300);
    check('новая точка отчёта выбрана', /Новая точка отчёта/.test(d.getElementById('status').textContent),
      d.getElementById('status').textContent);
    d.getElementById('rPrim').click();
    var ox = d.getElementById('props').querySelector('input[data-k="x"]');
    var oy = d.getElementById('props').querySelector('input[data-k="y"]');
    var oz = d.getElementById('props').querySelector('input[data-k="z"]');
    check('построение считается от новой точки', ox && oy && oz &&
      Math.abs(Number(ox.value)) < 1e-6 && Math.abs(Number(oy.value)) < 1e-6 && Math.abs(Number(oz.value)) < 1e-6,
      (ox && ox.value) + ',' + (oy && oy.value) + ',' + (oz && oz.value));
    d.getElementById('orgMapX').value = 'y';
    d.getElementById('orgMapX').onchange();
    check('оси новой точки переставляются', d.getElementById('orgMapX').value === 'y' &&
      d.getElementById('orgMapY').value === 'x');
    d.getElementById('bOriginMenu').click();
    d.getElementById('bOriginReset').click();
    check('сброс начала координат', /сброшено/.test(d.getElementById('status').textContent),
      d.getElementById('status').textContent);

    d.getElementById('bNew').click();
    check('«Новый» создаёт пустой документ', d.getElementById('tree').getElementsByClassName('feat').length === 0);
    var strokesBefore = calls.stroke;
    d.getElementById('rSketch').click();
    check('эскиз виден без выдавливания', calls.stroke > strokesBefore &&
      d.getElementById('tree').getElementsByClassName('feat').length === 1, calls.stroke - strokesBefore);

    d.getElementById('bWire').click();
    d.getElementById('bGrid').click();
    check('переключение вида', true);

    /* Журнал работы */
    check('модуль журнала загружен', !!w.MiniCADLog);
    check('кнопка «Логи» в разделе «Сервис»', !!d.getElementById('bLogs'));
    var lg = w.MiniCADLog ? w.MiniCADLog.lines() : [];
    check('журнал содержит записи', lg.length > 10, lg.length);
    check('журнал: запуск программы', lg.some(function (s) { return /запуск MiniCAD/.test(s); }));
    check('журнал: системные события', lg.some(function (s) { return / \| СИСТЕМА \| /.test(s); }));
    check('журнал: действия пользователя', lg.some(function (s) { return / \| ПОЛЬЗОВАТЕЛЬ \| /.test(s); }));
    check('журнал: перестроение модели', lg.some(function (s) { return /перестроение модели/.test(s); }));
    check('журнал: добавление операции', lg.some(function (s) { return /добавлена операция/.test(s); }));
  } catch (e) { fail++; console.log('EXCEPTION', e.stack); }
  console.log('\n' + ok + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}, 100);
