// 묶기: 모듈과 스타일을 dist/index.html 한 파일로 합친다. 실행: npm run build
// 이 파일은 서버 없이 더블클릭으로 열 수 있다. GitHub Pages가 보여 주는 docs/index.html도 같은 내용으로 만든다.
//
// --test를 붙이면 파일을 만드는 대신, 브라우저 점검(tests/ui-smoke.js)까지 넣은 페이지를 표준 출력으로 내보낸다.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const withTest = process.argv.includes('--test');
const entries = withTest ? ['src/main.js', 'tests/ui-smoke.js'] : ['src/main.js'];

const IMPORT = /^import \{([\s\S]*?)\} from '([^']+)';\n?/gm;
const names = (list) => list.split(',').map((n) => n.trim()).filter(Boolean);
const order = [];
const state = new Map();

/** 불러오는 모듈이 먼저 오도록 차례를 정하고, 모듈마다 함수 하나로 감싼다. */
function add(path, trail = []) {
  if (state.get(path) === 'done') return;
  if (state.has(path)) throw new Error(`순환 참조: ${[...trail, path].join(' → ')}`);
  state.set(path, 'open');
  const source = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
  const imports = [];
  let body = source.replace(IMPORT, (_, list, from) => {
    const target = posix.join(posix.dirname(path), from);
    add(target, [...trail, path]);
    imports.push(`  const { ${names(list).join(', ')} } = $[${JSON.stringify(target)}];`);
    return '';
  });
  if (/^import\b/m.test(body)) throw new Error(`${path}: 묶을 수 없는 import 문`);
  const out = [];
  body = body.replace(/^export \{([^}]+)\};\n?/gm, (_, list) => {
    out.push(...names(list));
    return '';
  });
  body = body.replace(/^export ((?:async )?(?:function\*?|const|class) ([\w$]+))/gm, (_, head, name) => {
    out.push(name);
    return head;
  });
  if (/^export\b/m.test(body)) throw new Error(`${path}: 묶을 수 없는 export 문`);
  order.push(`// ── ${path}\n$[${JSON.stringify(path)}] = (() => {\n${imports.join('\n')}\n${body.trim()}\n\n  return { ${out.join(', ')} };\n})();`);
  state.set(path, 'done');
}

for (const entry of entries) add(entry);

const script = `(() => {
'use strict';
const $ = {};

${order.join('\n\n')}
${withTest ? "\nwindow.smoke = $['tests/ui-smoke.js'].run;\n" : ''}})();`;
new vm.Script(script, { filename: 'bundle.js' });

const css = readFileSync('styles.css', 'utf8').replace(/\r\n/g, '\n');
if (/<\/style/i.test(css)) throw new Error('styles.css에 </style이 들어 있습니다');
const page = readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');
const swap = (html, from, to) => {
  if (html.split(from).length !== 2) throw new Error(`index.html에서 찾지 못했습니다: ${from}`);
  return html.replace(from, () => to);
};
// 글자열 안에 있더라도 HTML이 스크립트의 끝으로 읽지 않게 한다.
const safe = script.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
let html = swap(page, '<link rel="stylesheet" href="styles.css">', `<style>\n${css.trim()}\n</style>`);
html = swap(html, '<script type="module" src="src/main.js"></script>', `<script>\n${safe}\n</script>`);

if (withTest) process.stdout.write(html);
else {
  for (const folder of ['dist', 'docs']) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(`${folder}/index.html`, html);
  }
  console.log(`dist/index.html, docs/index.html  ${Math.round(Buffer.byteLength(html) / 1024)}KB, 모듈 ${order.length}개`);
}
