// Two real Next processes. Keep one subscribed HTTP client alive through the gap.
// Only browser storage and navigation are in memory. Never log hands or sessions.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function loadApp(tmp) {
  // Render the home route with the actual providers from the same build snapshot.
  // Only the probe's temporary copy maps Next's @/ imports to relative paths.
  const out = join(tmp, 'probe');
  for (const dir of ['lib', 'components', 'app']) {
    const src = join(tmp, 'src', dir);
    mkdirSync(join(out, dir), { recursive: true });
    for (const file of readdirSync(src).filter(name => /\.tsx?$/.test(name))) {
      const source = readFileSync(join(src, file), 'utf8').replaceAll("from '@/", "from '../");
      const { outputText } = ts.transpileModule(source, {
        fileName: file,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
      });
      writeFileSync(join(out, dir, file.replace(/\.tsx?$/, '.js')), outputText);
    }
  }
  const require = createRequire(join(out, 'index.js'));
  const { gameClient: client, HttpGameClient } = require('./lib/game-client');
  check(client instanceof HttpGameClient, '未使用真实 HTTP 客户端');
  const { AppProviders } = require('./components/AppProviders');
  const { default: Home } = require('./app/page');
  const { AppRouterContext } = require('next/dist/shared/lib/app-router-context.shared-runtime');
  return {
    client, actionClient: new HttpGameClient(),
    home: () => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} },
      createElement(AppProviders, null, createElement(Home)))),
  };
}

const key = 'undercover-party:seat';
export async function verifyRestart(tmp, origin, signal, serve) {
  const { client, actionClient, home } = loadApp(tmp);
  const storage = new Map([['undercover_muted', '1']]);
  const routes = [];
  const location = { pathname: '/', replace(path) { routes.push(path); this.pathname = path; } };
  const browser = {
    getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k),
  };
  const originalFetch = globalThis.fetch;
  const requests = [];
  const globals = {
    window: { location, localStorage: browser }, localStorage: browser,
    async fetch(url, options) {
      if (url.startsWith(origin + '/')) return originalFetch(url, options); // Supervisor probes
      check(url.startsWith('/api/rooms'), '客户端请求超出测试范围');
      const response = await originalFetch(origin + url, {
        ...options, redirect: 'error', signal: AbortSignal.any([options.signal, signal]),
      });
      requests.push({ url, status: response.status });
      return response;
    },
  };
  const saved = new Map();
  for (const [name, value] of Object.entries(globals)) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const readSeat = () => JSON.parse(browser.getItem(key));
  async function state(code, token) {
    return originalFetch(origin + '/api/rooms/' + code + '/state', {
      headers: { 'X-Player-Token': token }, redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
  }

  let latest;
  const unsubscribe = client.subscribe(room => { latest = room; });
  try {
    const first = await serve(async pid => {
      const room = await client.createRoom('甲', { totalPlayers: 6 });
      location.pathname = '/room/' + room.roomCode;
      await client.startGame();
      await client.submitDescription('这一局刚刚开始');
      const active = await client.getState();
      const otherTab = await actionClient.getState();
      const seat = readSeat();
      check(seat?.token && seat.code === room.roomCode && storage.get(key) === storage.get(key + ':' + seat.code) &&
        active.phase === 'describing' && otherTab.roomCode === seat.code &&
        latest.roomCode === seat.code && latest.descriptions[0]?.seat === 0,
        '进程 A 未建立有效的局中会话');
      console.log('PASS 进程 A 在 ' + origin + ' 开局，原令牌读取局中 /state 为 200');
      return { ...seat, pid, id: active.players[0].id };
    });

    // withJob sent SIGTERM and awaited exit. A transport failure alone is recoverable.
    const offline = await client.getState().then(() => null, error => error.cause?.code);
    check(offline === 'ECONNREFUSED' && readSeat()?.token === first.token && !routes.length,
      '停服空窗应拒绝连接并保留原座位');
    console.log('PASS 进程 A 已退出，停服期间拒绝连接，客户端保留座位且未跳转');
    const before = requests.length;
    await serve(async pid => {
      check(pid !== first.pid, '未切换服务进程');
      const gone = await state(first.code, first.token);
      check(gone.status === 404 && (await gone.json()).error === '房间不存在' &&
        !gone.headers.has('X-Player-Token'), '旧房失效语义错误，HTTP ' + gone.status);
      console.log('PASS 进程 B 同端口、不同 PID，旧房原令牌 /state 为 404「房间不存在」');

      // No manual refresh or client recreation. Let the real subscription observe the 404.
      const deadline = Date.now() + 6500;
      while (!routes.length && Date.now() < deadline) await delay(100, undefined, { signal });
      const poll = requests[before];
      check(poll?.url === '/api/rooms/' + first.code + '/state' && poll.status === 404,
        '旧客户端未轮询到旧房 404');
      check(routes.length === 1 && routes[0] === '/', '客户端收到旧房 404 后未退出旧局回首页');
      check(!storage.has(key) && !storage.has(key + ':' + first.code) && storage.get('undercover_muted') === '1',
        '旧座位清理或偏好保留失败');
      const error = await client.getState().then(() => null, err => err.message);
      check(error === '请先加入房间', '内存仍持有旧座位');
      await delay(3200, undefined, { signal });
      check(requests.length === before + 1 && routes.length === 1, '仍在轮询旧房、自动入座或重复跳转');
      console.log('PASS 客户端自动轮询识别失效，清除旧座位、停止轮询并触发一次首页替换导航');
      const html = home();
      check(/<button\b(?![^>]*disabled)[^>]*>[^<]*立即开玩/.test(html) && !html.includes(first.code),
        '首页未提供可操作的开局入口或仍显示旧房');
      console.log('PASS React 首页静态渲染有可用的「立即开玩」按钮，无旧房号');

      const room = await client.createRoom('乙', { totalPlayers: 6, describeSeconds: 1, voteSeconds: 2 });
      const next = readSeat();
      check(next?.code === room.roomCode && next.code !== first.code && next.token && next.token !== first.token &&
        room.phase === 'lobby' && room.round === 0 && room.players.length === 1 && room.players[0].id !== first.id &&
        !room.descriptions.length && !room.votes.length && !room.winner && !room.report, '新房不干净或座位未更换');
      const wrong = await state(next.code, first.token);
      check(wrong.status === 401 && (await wrong.json()).error === '玩家凭证无效', '新房未拒绝旧令牌');
      console.log('PASS 同一客户端重开空白新房，房号、玩家与令牌均更新，旧令牌访问新房为 401');
      // An old foreground tab still holds its own seat. Its failed action must
      // reach the UI's expired-room card and must not erase the new tab's token.
      location.pathname = '/room/' + first.code;
      const message = await actionClient.vote(1).then(() => null, err => err.message);
      check(message === '房间不存在' && requests.at(-1).status === 404 &&
        routes.length === 1 && readSeat()?.token === next.token, '旧页操作未保留失效提示或误清新房凭证');
      console.log('PASS 旧页投票明确返回「房间不存在」，未强制跳转或误清新房凭证');
      location.pathname = '/room/' + next.code;
      await play(client, next.code, signal);
      check(latest.roomCode === next.code && latest.phase === 'game_over' && routes.length === 1,
        '订阅未收到新局终态或被旧导航干扰');
    });
  } finally {
    unsubscribe();
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}

async function play(client, code, signal) {
  let game = await client.startGame();
  check(game.phase === 'describing' && game.round === 1 && game.currentPlayerSeat === 0 &&
    game.players.length === 6 && !game.players[0].isBot && game.players[0].word &&
    game.players.slice(1).every(p => p.isBot && !('word' in p || 'role' in p)), '新局发牌或脱敏错误');
  const deadline = Date.now() + 150000;
  const clues = new Set();
  let spoke = false;
  let voted = false;
  let result = false;
  while (game.phase !== 'game_over') {
    signal.throwIfAborted();
    check(Date.now() < deadline && game.roomCode === code, '新局超时或串房');
    for (const d of game.descriptions) if (d.content) clues.add(d.seat + ':' + d.content);
    if (game.phase === 'describing' && game.currentPlayerSeat === 0) {
      game = await client.submitDescription('换个角度看也很有意思' + game.round);
      spoke = true;
    } else if (game.phase === 'voting' && game.players[0].alive && !game.votes.some(v => v.seat === 0)) {
      const target = game.players.find(p => p.alive && p.seat !== 0);
      game = await client.vote(target.seat);
      voted = true;
    } else {
      if (game.phase === 'round_result') result = true;
      await delay(200, undefined, { signal });
      game = await client.getState();
    }
  }
  const report = game.report;
  check(spoke && voted && result && game.winner && game.roomCode === code &&
    report?.summary && report.punchline && report.undercoverTell && report.quotes.length >= 2 &&
    report.quotes.every(q => clues.has(q.seat + ':' + q.text)), '新局互动、胜负或报告引文不完整');
  const final = await client.getState();
  check(final.phase === 'game_over' && final.winner === game.winner &&
    JSON.stringify(final.report) === JSON.stringify(report), '新局终态无法稳定回读');
  console.log('PASS 新局 1 人 + 5 bot 发言、投票、轮次结算、终局胜负及报告回读通过，' +
    game.round + ' 轮，' + report.quotes.length + ' 条引文均匹配新局原话');
}
