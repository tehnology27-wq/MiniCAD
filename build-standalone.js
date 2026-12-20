/* Сборка однофайловой версии: node build-standalone.js */
var fs = require('fs'), path = require('path');
var dir = __dirname;
var html = fs.readFileSync(path.join(dir, 'minicad.html'), 'utf8');
var files = [
  { tag: '<script src="jscad-lib.js"></script>', file: 'jscad-lib.js', id: 'jscad-lib' },
  { tag: '<script src="jscad-ru.js"></script>', file: 'jscad-ru.js', id: 'jscad-ru' },
  { tag: '<script src="minicad-agent.js"></script>', file: 'minicad-agent.js', id: 'agent' },
  { tag: '<script src="minicad-core.js"></script>', file: 'minicad-core.js', id: 'core' },
  { tag: '<script src="minicad-log.js"></script>', file: 'minicad-log.js', id: 'log' }
];
files.forEach(function (f) {
  if (html.indexOf(f.tag) < 0) throw new Error('не найдена ссылка: ' + f.tag);
  var code = fs.readFileSync(path.join(dir, f.file), 'utf8');
  if (/<\/script>/i.test(code)) throw new Error(f.file + ' содержит </script>');
  html = html.replace(f.tag, '<script id="' + f.id + '">\n' + code + '\n</script>');
});
fs.writeFileSync(path.join(dir, 'minicad-standalone.html'), html);
console.log('Готово: minicad-standalone.html (' + fs.statSync(path.join(dir, 'minicad-standalone.html')).size + ' байт)');
