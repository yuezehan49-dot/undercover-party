// Local recording only. No browser automation, credentials or persistent server.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { rehearse } from './demo-recovery.mjs';

const usage = 'bash tests/demo-recording.sh [--port 3000] [--check]\nbash tests/restart-recording.sh [--port 3010]';
let values;
try {
  ({ values } = parseArgs({ options: {
    check: { type: 'boolean' }, restart: { type: 'boolean' }, port: { type: 'string' }, help: { type: 'boolean' },
  } }));
} catch {
  console.error('参数无效，请确认端口和选项。\n' + usage);
  process.exit(1);
}
if (values.help) {
  console.log(usage + '\n默认前台录制，Ctrl-C 停服。--check 只做预检、重置和释放。重启验证自动停服。');
  process.exit(0);
}
values.port ??= values.restart ? '3010' : '3000';
const host = '127.0.0.1';
const address = host + ':' + values.port;
const origin = 'http://' + address;
const root = resolve(import.meta.dirname, '..');
const cancel = new AbortController();
const { signal } = cancel;
for (const event of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(event, () => cancel.abort());

// Check all interfaces for conflicts, then verify both owner and bind address
// before sending a single request. Never kill a PID looked up by port.
function listener() {
  const result = spawnSync('lsof', ['-nP', '-iTCP:' + values.port, '-sTCP:LISTEN', '-Fpn'], { encoding: 'utf8' });
  if (result.status === 1 && !result.stdout && !result.stderr) return '';
  if (result.status !== 0) throw new Error('无法检查端口，请确认 lsof 可用。');
  // macOS also emits an f<descriptor> line even with -Fpn.
  return result.stdout.split('\n').filter(row => /^[pn]/.test(row)).join('\n');
}

function snapshot() {
  if (!existsSync(join(root, 'node_modules/next/dist/bin/next'))) {
    throw new Error('缺少已安装的本地依赖，未尝试联网安装。');
  }
  // Keep this build out of the live dev server and any existing .next output.
  const parent = join(root, 'tests/dist');
  mkdirSync(parent, { recursive: true });
  const tmp = mkdtempSync(join(parent, '.recording-'));
  try {
    // next.mjs regenerates the server's app mirror and shared source links.
    for (const path of ['package.json', 'package-lock.json', 'public', 'src']) {
      cpSync(join(root, path), join(tmp, path), {
        recursive: true,
        filter: file => !basename(file).startsWith('.') && !lstatSync(file).isSymbolicLink() &&
          file !== join(root, 'src/server/app') && !file.endsWith('.tsbuildinfo') &&
          basename(file) !== 'next-env.d.ts' && basename(file) !== 'node_modules',
      });
    }
    symlinkSync(join(root, 'node_modules'), join(tmp, 'node_modules'), 'dir');
    return tmp;
  } catch (error) {
    rmSync(tmp, { recursive: true, force: true });
    throw error;
  }
}

// Start each job in its own process group, including Next's build workers.
async function withJob(cwd, args, run) {
  signal.throwIfAborted();
  const child = spawn(process.execPath, args, {
    cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, LANG: process.env.LANG, HOME: cwd, NEXT_TELEMETRY_DISABLED: '1',
      NEXT_PUBLIC_USE_MOCK: '0', npm_config_offline: 'true' },
  });
  let log = '';
  const capture = chunk => { log = (log + chunk).slice(-2500); };
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  const exit = new Promise((done, reject) => {
    child.once('error', reject);
    child.once('exit', code => done(code));
  });
  const stop = () => {
    if (child.pid && child.exitCode === null && !child.signalCode) {
      try { process.kill(-child.pid, 'SIGTERM'); } catch (err) { if (err.code !== 'ESRCH') throw err; }
    }
  };
  signal.addEventListener('abort', stop, { once: true });
  try {
    return await run(child.pid, exit, () => new Error('Next 进程异常退出。\n' + log));
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
    await exit;
  }
}

async function checkPage(path) {
  const options = { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) };
  const page = await fetch(origin + path, options);
  const html = await page.text();
  if (page.status !== 200 || !html.includes('<title>卧底派对')) throw new Error('页面状态或产品标题不符。');
  // A 200 HTML shell alone doesn't prove the table can load its scripts and styles.
  const assets = new Set(Array.from(html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+\.(?:js|css))"/g), m => m[1]));
  for (const type of ['.js', '.css']) {
    if (![...assets].some(url => url.endsWith(type))) throw new Error('页面缺少 ' + type + ' 资源。');
  }
  await Promise.all([...assets].map(async url => {
    const asset = await fetch(origin + url, { ...options, method: 'HEAD' });
    if (!asset.ok) throw new Error('页面资源不可用，HTTP ' + asset.status);
  }));
}

async function serve(tmp, action) {
  if (listener()) throw new Error('端口 ' + values.port + ' 已被占用，拒绝覆盖。');
  return withJob(tmp, ['node_modules/next/dist/bin/next', 'start', 'src/server', '-H', host, '-p', values.port],
    async (pid, exit, failed) => {
      const deadline = Date.now() + 15000;
      while (true) {
        signal.throwIfAborted();
        const owner = listener();
        if (owner === 'p' + pid + '\nn' + address) break;
        if (owner) throw new Error('监听进程或绑定地址不符，已拒绝接入。');
        if (Date.now() > deadline) throw new Error('等待 Next 监听超时。');
        if (await Promise.race([exit.then(() => true), delay(150, false, { signal })])) throw failed();
      }
      await checkPage('/');
      return action(exit, failed, pid);
    });
}

async function main() {
  if (!/^[1-9]\d{3,4}$/.test(values.port) || +values.port < 1024 || +values.port > 65535) {
    throw new Error('请使用 --port 指定 1024–65535 的端口。');
  }
  if (listener()) throw new Error('端口 ' + values.port + ' 已被占用，未启动或停止任何服务。');
  console.log('准备本机录制版本，使用内存房间和离线模板。');
  const tmp = snapshot();
  try {
    await withJob(tmp, ['src/server/next.mjs', 'build'], async (_, exit, failed) => {
      if (await exit !== 0) throw failed();
    });
    if (values.restart) {
      const { verifyRestart } = await import('./restart-recording.mjs');
      // Each call waits for the supervised process to exit before returning.
      await verifyRestart(tmp, origin, signal, run => serve(tmp, (_, __, pid) => run(pid)));
      return;
    }
    const previous = await serve(tmp, () => rehearse(origin, signal));
    // A new process discards every rehearsal seat, timer and report. An old
    // room must be absent (404), not merely inaccessible with a bad key (401).
    await serve(tmp, async (exit, failed) => {
      const probe = await fetch(origin + '/api/rooms/' + previous + '/state', {
        headers: { 'X-Player-Token': 'reset-check' }, redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      });
      if (probe.status !== 404 || (await probe.json()).error !== '房间不存在') throw new Error('预检房未清空。');
      await checkPage('/room/' + previous);
      console.log('PASS 预检房已清空，首页、房间页、静态资源及 API 就绪，仅监听 ' + address);
      if (values.check) return;
      console.log('READY ' + origin + '/  在同一台电脑打开首页。每次点「立即开玩」新建一局。');
      console.log('同局恢复请刷新当前房间页，保持地址、端口和浏览器资料不变。Ctrl-C 停服清场。');
      await exit;
      if (!signal.aborted) throw failed();
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
    if (listener()) throw new Error('端口 ' + values.port + ' 仍被占用，未操作其他进程。');
    console.log('STOP 已清理本次临时目录，确认端口 ' + values.port + ' 已释放。');
  }
}

try { await main(); }
catch (error) {
  if (error !== signal.reason) {
    console.error('FAIL', error.message);
    process.exitCode = 1;
  }
}
