// 화면 없는 엣지나 크롬을 띄워 페이지를 열고 식을 실행하는 도우미. 점검 스크립트가 함께 쓴다.
// 임시 프로필을 쓰므로 평소 쓰는 브라우저의 설정이나 자료는 건드리지 않는다.

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const programs = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
const PATHS = {
  edge: programs.map((p) => join(p, 'Microsoft/Edge/Application/msedge.exe')),
  chrome: programs.map((p) => join(p, 'Google/Chrome/Application/chrome.exe')),
};

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** fn이 참인 값을 돌려줄 때까지 기다린다. */
export async function until(what, fn, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(50)) {
    const out = await fn().catch(() => null);
    if (out) return out;
  }
  throw new Error(`${what}을(를) 기다리다 그만둡니다`);
}

/** 크롬 개발자 프로토콜로 명령을 보내는 함수를 만든다. */
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((ok, no) => {
    socket.onopen = ok;
    socket.onerror = () => no(new Error('브라우저에 연결하지 못했습니다'));
  });
  const calls = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => {
    const { id: at, result, error } = JSON.parse(data);
    if (!calls.has(at)) return;
    const [ok, no] = calls.get(at);
    calls.delete(at);
    if (error) no(new Error(error.message));
    else ok(result);
  };
  return (method, params = {}, sessionId = undefined) =>
    new Promise((ok, no) => {
      calls.set(++id, [ok, no]);
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
}

/** @param {string | undefined} which 'edge' 또는 'chrome'. 없으면 엣지, 엣지가 없으면 크롬. */
export async function openBrowser(which) {
  const exe = (which ? [which] : ['edge', 'chrome']).flatMap((name) => PATHS[name] ?? []).find((p) => existsSync(p));
  if (!exe) throw new Error('엣지나 크롬을 찾지 못했습니다.');
  const folder = mkdtempSync(join(tmpdir(), 'dotgongbang-'));
  const child = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${folder}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });

  const close = async () => {
    const gone = new Promise((r) => child.once('exit', r));
    child.kill();
    await Promise.race([gone, wait(3000)]);
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      console.warn(`임시 폴더가 남았습니다: ${folder}`);
    }
  };

  try {
    const [port, path] = await until('브라우저', async () => readFileSync(join(folder, 'DevToolsActivePort'), 'utf8').trim().split('\n'));
    const call = await connect(`ws://127.0.0.1:${port}${path}`);
    return {
      name: basename(exe, '.exe'),
      /** 브라우저가 떠 있는 동안만 있는 임시 폴더 */
      folder,
      close,
      /** 저장 공간이 따로인 환경(시크릿 창처럼) */
      newContext: async () => (await call('Target.createBrowserContext')).browserContextId,
      async open(url, browserContextId, { width = 1000, height = 640 } = {}) {
        const { targetId } = await call('Target.createTarget', { url, browserContextId, newWindow: true, width, height });
        const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
        // 막 띄운 창은 조금 뒤에 크기가 바뀌기도 한다. 자리를 잰 뒤에 화면이 움직이지 않게 못박는다.
        await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
        return {
          async evaluate(expression) {
            const { result, exceptionDetails: wrong } = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
            if (wrong) throw new Error(wrong.exception?.description ?? wrong.text);
            return result.value;
          },
          send: (method, params) => call(method, params, sessionId),
          close: () => call('Target.closeTarget', { targetId }),
        };
      },
    };
  } catch (e) {
    await close();
    throw e;
  }
}
