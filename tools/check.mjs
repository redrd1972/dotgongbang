// 모듈 검사: 문법, 없는 이름을 가져오는 곳, 순환 참조. 실행: npm run check

import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const files = {};
const walk = (dir) => {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = posix.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (p.endsWith('.js')) files[p] = readFileSync(p, 'utf8');
  }
};
walk('src');

const problems = [];
const exported = {};
const imported = {};
for (const [p, s] of Object.entries(files)) {
  try {
    new vm.SourceTextModule(s, { identifier: p });
  } catch (e) {
    problems.push(`${p}: ${e.stack.split('\n').slice(0, 5).join('\n')}`);
  }
  exported[p] = new Set([...s.matchAll(/^export (?:async )?(?:function\*?|const|let|class) ([\w$]+)/gm)].map((m) => m[1]));
  for (const m of s.matchAll(/^export \{([^}]+)\};/gm)) for (const n of m[1].split(',')) exported[p].add(n.trim());
  imported[p] = [...s.matchAll(/^import \{([\s\S]*?)\} from '([^']+)';/gm)].map((m) => ({
    names: m[1].split(',').map((x) => x.trim()).filter(Boolean),
    from: posix.join(posix.dirname(p), m[2]),
  }));
  if ((s.match(/^import /gm) ?? []).length !== imported[p].length) problems.push(`${p}: 묶을 수 없는 import 문이 있습니다`);
  const body = s.replace(/^import \{[\s\S]*?\} from '[^']+';/gm, '');
  for (const { names, from } of imported[p]) {
    for (const n of names) {
      if (!files[from]) problems.push(`${p}: 없는 파일 ${from}`);
      if (!new RegExp(`(^|[^\\w$.]|\\.\\.\\.)${n.replace('$', '\\$')}(?![\\w$])`).test(body)) problems.push(`${p}: 쓰지 않는 이름 ${n}`);
    }
  }
}
for (const [p, list] of Object.entries(imported)) {
  for (const { names, from } of list) for (const n of names) if (exported[from] && !exported[from].has(n)) problems.push(`${p}: ${from}에 ${n}이(가) 없습니다`);
}
const seen = {};
const visit = (p, trail) => {
  if (seen[p] === 2) return;
  if (seen[p] === 1) {
    problems.push(`순환 참조: ${[...trail, p].join(' → ')}`);
    return;
  }
  seen[p] = 1;
  for (const { from } of imported[p] ?? []) visit(from, [...trail, p]);
  seen[p] = 2;
};
Object.keys(files).forEach((p) => visit(p, []));

if (problems.length) {
  console.log(problems.join('\n'));
  process.exitCode = 1;
} else console.log(`모듈 ${Object.keys(files).length}개 이상 없음`);
