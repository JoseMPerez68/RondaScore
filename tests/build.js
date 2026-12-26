// Prepara index.html después de editarlo:  npm run build
// 1. Compila las plantillas (#app-tpl y #mesa-tpl) y deja el resultado en el script #plantillas.
//    Así Vue no compila en el teléfono y la página no necesita el permiso 'unsafe-eval'.
// 2. Anota en la política de seguridad (CSP) la huella de cada script de la página: solo se ejecutan esos.
// Con --check no escribe nada: falla si index.html o privacy.html no están preparados (lo usa la revisión automática).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { compile } = require('@vue/compiler-dom');
const { minify } = require('terser');
const ROOT = path.resolve(__dirname, '..');

const tpl = (html, id) => {
  const m = html.match(new RegExp('<script type="text/x-template" id="' + id + '">([\\s\\S]*?)</script>'));
  if (!m) throw new Error('Falta la plantilla ' + id);
  return m[1];
};

// El tablero de la partida (entre las marcas) es el mismo en la app y en la mesa compartida
const board = app => {
  const m = app.match(/<!-- tablero -->\s*([\s\S]*?)\s*<!-- \/tablero -->/);
  if (!m || !m[1].includes('id="game-board"')) throw new Error('Falta el tablero entre las marcas');
  return m[1].replace(/ v-else(?=[ >])/, ' v-if="hasGame"');
};

async function render(name, template) {
  const { code } = compile(template, {
    mode: 'function', prefixIdentifiers: true, hoistStatic: true, comments: false,
    onError: e => { throw e; },
  });
  const { code: min } = await minify('const ' + name + '=(function(){' + code + '})();', { compress: { passes: 1 }, mangle: true });
  return min.replace(/<\/script/gi, '<\\/script');
}

function sealScripts(html) {
  const hashes = [...html.matchAll(/<script(?![^>]*\b(?:src|type="text\/x-template"))[^>]*>([\s\S]*?)<\/script>/g)]
    .map(m => "'sha256-" + crypto.createHash('sha256').update(m[1], 'utf8').digest('base64') + "'");
  return html.replace(/(<meta http-equiv="Content-Security-Policy" content="[^"]*?script-src)((?: [^ ;"]+)*)/, (_, a, list) =>
    a + list.split(' ').filter(x => x && !x.startsWith("'sha256-")).concat(hashes).map(x => ' ' + x).join(''));
}

async function build(file) {
  let html = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
  if (file === 'index.html') {
    const app = tpl(html, 'app-tpl');
    const code = await render('RENDER_APP', app) + '\n' + await render('RENDER_MESA', tpl(html, 'mesa-tpl').replace('<!-- aquí va el tablero -->', () => board(app)));
    html = html.replace(/(<script id="plantillas">)[\s\S]*?(<\/script>)/, (_, a, b) => a + '\n' + code + '\n' + b);
  }
  return sealScripts(html);
}

module.exports = { build };
if (require.main === module) (async () => {
  const check = process.argv.includes('--check');
  for (const file of ['index.html', 'privacy.html']) {
    const now = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
    const out = await build(file);
    if (out === now) { console.log(file + ': al día'); continue; }
    if (check) { console.error(file + ': falta ejecutar "npm run build" en tests/'); process.exitCode = 1; continue; }
    fs.writeFileSync(path.join(ROOT, file), out);
    console.log(file + ': preparado');
  }
})().catch(e => { console.error(e); process.exit(1); });
