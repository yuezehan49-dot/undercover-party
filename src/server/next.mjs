// Next must discover both UI and API inside one real app directory. Keep the generated
// UI mirror inside src/server, with one root package/install and no writes to src/app.
import { existsSync, symlinkSync, lstatSync, mkdirSync, readdirSync, readFileSync,
  writeFileSync, unlinkSync, watch } from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const [command, ...args] = process.argv.slice(2);
const dir = import.meta.dirname;
for (const name of ['components', 'styles', 'lib', 'public']) {
  const source = name === 'public' ? '../../public' : '../' + name;
  if (existsSync(join(dir, source)) && !lstatSync(join(dir, name), { throwIfNoEntry: false })) {
    symlinkSync(source, join(dir, name), 'dir');
  }
}
const ui = join(dir, '../app');
const app = join(dir, 'app');
if (lstatSync(app, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error("Expected a local generated app directory");
function sync(sub = '') {
  const src = join(ui, sub);
  const dest = join(app, sub);
  mkdirSync(dest, { recursive: true });
  const names = existsSync(src) ? readdirSync(src) : [];
  for (const name of new Set([...names, ...readdirSync(dest)])) {
    if (!sub && name === 'api') continue;
    const target = join(dest, name);
    const source = join(src, name);
    if (lstatSync(names.includes(name) ? source : target).isDirectory()) sync(join(sub, name));
    else if (!names.includes(name)) unlinkSync(target);
    else {
      const contents = readFileSync(source);
      if (!existsSync(target) || !contents.equals(readFileSync(target))) writeFileSync(target, contents);
    }
  }
}
sync();
if (command === 'dev' && existsSync(ui)) {
  let timer;
  watch(ui, { recursive: true, persistent: false }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => sync(), 100);
  });
}
require('@next/env').loadEnvConfig(process.cwd(), command === 'dev');
const child = spawn(process.execPath, [require.resolve('next/dist/bin/next'), command, dir,
  ...(command === 'start' ? [] : ['--webpack']), ...args], { stdio: 'inherit' });
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child.kill(signal));
child.on('exit', code => { process.exitCode = code ?? 1; });
