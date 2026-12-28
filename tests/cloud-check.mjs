// Manual smoke checks for docs/CLOUD-CHECKLIST.md. No network on import or
// without an explicit --live argument. Never print keys, room tokens or bodies.
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';

class CheckFailure extends Error {}
function check(ok, message) {
  if (!ok) throw new CheckFailure(message);
}

export function publicKey(key) {
  if (/^sb_publishable_[\w-]+$/.test(key)) return true;
  try {
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) return false;
    const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
    return claims.role === 'anon';
  } catch { return false; }
}

export function projectUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value.replace(/\/$/, '');
  } catch { return false; }
}

// Do not forward a misplaced Supabase credential to another service.
export function modelKey(key) {
  return !!key && !/^sb_|^[\w-]+\.[\w-]+\.[\w-]+$/.test(key);
}

async function within(promise, reason) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new CheckFailure(reason)), 12000);
    })]);
  } finally { clearTimeout(timer); }
}

async function roomRequest(path, name, token, status = 200) {
  const res = await fetch('http://127.0.0.1:3271/api/rooms' + path, {
    method: name ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'content-type': 'application/json', ...(token ? { 'X-Player-Token': token } : {}) },
    body: name ? JSON.stringify({ name }) : undefined,
  });
  check(res.status === status, 'Room API HTTP ' + res.status + ', expected ' + status);
  return { room: await res.json(), token: res.headers.get('X-Player-Token') };
}

export async function checkRooms(db) {
  const host = await roomRequest('', '验收甲');
  const code = host.room.roomCode;
  check(host.token && /^\d{6}$/.test(code), 'Missing host token or room code');
  console.log('ROOM ' + code);
  await roomRequest('/' + code + '/state', null, null, 401);
  const channel = db.channel('room:' + code);
  try {
    let receive;
    const changed = new Promise(resolve => { receive = resolve; });
    channel.on('broadcast', { event: 'changed' }, ({ payload }) => receive(payload));
    const subscriptionError = await within(new Promise((resolve, reject) => {
      channel.subscribe(status => {
        if (status === 'SUBSCRIBED') resolve();
        if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) reject(new CheckFailure(status));
      });
    }), 'Realtime subscription timed out').catch(error => error);
    // Still exercise both anonymous seats when the WebSocket is unavailable.
    const guest = await roomRequest('/' + code + '/join', '验收乙');
    check(guest.token && host.token !== guest.token, 'Guest token missing or reused');
    for (const [seat, token] of [host.token, guest.token].entries()) {
      const { room } = await roomRequest('/' + code + '/state', null, token);
      check(room.roomCode === code && room.phase === 'lobby' && room.players.length === 2 &&
        room.players.every((p, i) => p.seat === i && (seat === i ? p.word === '' : !('word' in p)) &&
          !('role' in p)), 'Incorrect lobby hand visibility');
    }
    console.log('PASS API 401/200, two seats (verify anonymous users in SQL)');
    if (subscriptionError) throw subscriptionError;
    // This observer has no polling loop. Only a real broadcast can resolve it.
    const payload = await within(changed, 'No changed broadcast for join');
    check(payload?.revision === 2 && Object.keys(payload).length === 1, 'Unexpected changed payload');
    console.log('PASS Realtime changed revision=2');
  } finally { await db.removeChannel(channel); }
}

export async function checkClaude(generate, prompts) {
  const input = {
    winner: 'civilian', round: 1, undercoverSeats: [3], spySeat: 3, guestSeat: 0,
    descriptions: ['可以加小料。', '我喜欢少冰。', '我会用粗吸管。', '早八全靠它续命。']
      .map((content, seat) => ({ seat, content, violation: false })),
    votes: [3,3,3,1].map((targetSeat, seat) => ({ seat, targetSeat })),
    opening: '4号说「早八全靠它续命。」',
  };
  // Call the actual provider below the template layer. null cannot pass.
  const answer = await generate({ system: prompts.report, input, maxTokens: 400 });
  check(answer, 'Claude returned no usable response in the provider budget');
  let report;
  try { report = JSON.parse(answer); } catch { throw new CheckFailure('Claude returned invalid JSON'); }
  const seats = Array.isArray(report?.quotes) ? report.quotes.map(q => q?.seat) : [];
  const prose = (s, n) => typeof s === 'string' && s.length <= n && /\p{Script=Han}/u.test(s);
  check(JSON.stringify(report?.undercoverSeats) === '[3]' && [0,1,2,3].includes(report.mvpSeat) &&
    [0,1,2,3].includes(report.suspiciousSeat) && prose(report.summary, 200) && prose(report.punchline, 30) &&
    prose(report.undercoverTell, 80) && report.undercoverTell.startsWith(input.opening) &&
    prose(report.undercoverTell.slice(input.opening.length), 80) &&
    [2,3].includes(seats.length) && new Set(seats).size === seats.length && seats.includes(0) && seats.includes(3) &&
    report.quotes.every(q => input.descriptions.some(d => d.seat === q?.seat && !('name' in q) &&
      (!('text' in q) || q.text === d.content)) &&
      prose(q.tag, 10)), 'Claude responded but failed report validation');
  console.log('PASS Claude provider, report JSON and evidence references');
}

async function main() {
  const { SUPABASE_URL: url, SUPABASE_ANON_KEY: anon, ANTHROPIC_API_KEY: key } = process.env;
  const mode = process.argv.slice(2).join(' ');
  check(!process.env.SUPABASE_SERVICE_ROLE_KEY, 'Keep service_role only in the server process');
  if (mode === 'preflight' || mode === '--live rooms') {
    check(!key && publicKey(anon) && projectUrl(url), 'Use only the project URL and public key');
    check(process.env.NEXT_PUBLIC_USE_MOCK === '0', 'Set NEXT_PUBLIC_USE_MOCK=0');
    if (mode === 'preflight') {
      console.log('PASS public configuration shape (offline)');
      return;
    }
    const db = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    await checkRooms(db);
  } else if (mode === '--live claude') {
    check(modelKey(key) && !process.env.ANTHROPIC_BASE_URL, 'Use the official Claude endpoint and a server API key');
    const { generate } = await import('../src/ai/provider.ts');
    const { prompts } = await import('../src/ai/prompts.ts');
    await checkClaude(generate, prompts);
  } else throw new CheckFailure('Choose preflight, --live rooms, or --live claude');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error('FAIL', error instanceof CheckFailure ? error.message : 'Check runtime, connectivity and provider status');
    process.exitCode = 1;
  });
}
