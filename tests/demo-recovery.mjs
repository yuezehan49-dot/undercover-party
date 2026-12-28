import { setTimeout as delay } from 'node:timers/promises';

// Avoid assertion diffs that could print a token, a word, or a full room.
function check(ok, step) {
  if (!ok) throw new Error('录制预检未通过 · ' + step);
}

export async function rehearse(origin, signal) {
  const base = origin + '/api/rooms';
  async function api(path, token, body, expected = 200) {
    const method = body ? 'POST' : 'GET';
    const res = await fetch(base + path, {
      method, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
      // No transport session survives a request. Recovery relies on the saved token alone.
      headers: { connection: 'close', 'content-type': 'application/json',
        ...(token ? { 'X-Player-Token': token } : {}) },
      body: body && JSON.stringify(body),
    });
    check(res.status === expected, method + ' ' + path + ' HTTP ' + res.status);
    check(res.headers.get('cache-control')?.includes('no-store'), '房间响应禁止缓存');
    const seatKey = res.headers.get('X-Player-Token');
    const state = await res.json();
    if (expected !== 200) {
      check(!seatKey && Object.keys(state).join() === 'error', '无效令牌不可读取房间');
      return;
    }
    if (path && !path.endsWith('/join')) check(!seatKey, '恢复和行动不应签发新令牌');
    check(!('history' in state || 'usedHostLines' in state || 'hostLines' in state), '内部快照不外露');
    return { state, seatKey };
  }

  async function fresh(totalPlayers) {
    const { state, seatKey } = await api('', null, { name: '预检甲', config: { totalPlayers } });
    check(seatKey && /^\d{6}$/.test(state.roomCode) && state.phase === 'lobby' && state.round === 0 &&
      state.players.length === 1 && state.players[0].word === '' && !('role' in state.players[0]) &&
      state.descriptions.length === 0 && state.votes.length === 0 && state.phaseEndsAt === null &&
      !state.isRevote && state.report === null && state.winner === null, '空白新房');
    return { code: state.roomCode, token: seatKey, id: state.players[0].id };
  }

  const solo = await fresh(6);
  const start = (await api('/' + solo.code + '/start', solo.token, {})).state;
  check(start.phase === 'describing' && start.round === 1 && start.currentPlayerSeat === 0 &&
    start.players.length === 6 && start.players[0].id === solo.id && start.players[0].word &&
    start.players.slice(1).every(p => p.isBot && !('word' in p || 'role' in p)) &&
    start.phaseEndsAt > Date.now() && start.config.describeSeconds === 45, '1 人 + 5 bot 发词');
  console.log('PASS 新房 → 1 人 + 5 bot，只有本人可见手牌');

  // Four controlled HTTP seats let us hold a turn, force a tie and finish
  // deterministically without editing the rules, deck, clocks or random seed.
  const { code, token, id } = await fresh(4);
  check(code !== solo.code && token !== solo.token && id !== solo.id, '两次开房隔离');
  const prefix = '/' + code + '/';
  const keys = [token];
  for (const name of ['预检乙', '预检丙', '预检丁']) {
    keys.push((await api(prefix + 'join', null, { name })).seatKey);
  }
  check(keys.every(Boolean) && new Set(keys).size === 4, '四席独立令牌');
  await api(prefix + 'state', null, undefined, 401);
  await api(prefix + 'state', solo.token, undefined, 401);
  async function act(seat, action = 'state', body) {
    const { state } = await api(prefix + action, keys[seat], body);
    check(state.roomCode === code && state.players.length === 4 && state.players[0].id === id &&
      state.players.every((p, i) => p.seat === i && ('word' in p) === (i === seat) &&
        ('role' in p) === (i === seat || state.phase === 'game_over')), '同局座位及手牌隔离');
    return state;
  }
  const dealt = await act(0, 'start', {});
  const views = await Promise.all(keys.map((_, i) => act(i)));
  const spy = views.findIndex((s, i) => s.players[i].role === 'undercover');
  check(spy >= 0 && dealt.phase === 'describing', '发牌与身份');
  const clue = '镜头 A7，我的词是' + dealt.players[0].word;
  const before = await act(0, 'describe', { content: clue });
  check(before.descriptions.length === 1 && before.descriptions[0].content === clue &&
    before.descriptions[0].violation && before.currentPlayerSeat === 1, '含原词触发违规标记');
  await delay(250, undefined, { signal });
  const restored = await act(0);
  check(JSON.stringify(restored) === JSON.stringify(before) && restored.phaseEndsAt > Date.now(),
    '原令牌恢复同一发言窗口，截止时间不重置');
  const advanced = await act(1, 'describe', { content: '线索 B2' });
  const resumed = await act(0);
  check(resumed.currentPlayerSeat === 2 && resumed.phaseEndsAt === advanced.phaseEndsAt &&
    resumed.round === before.round && resumed.players[0].word === dealt.players[0].word &&
    JSON.stringify(resumed.descriptions) === JSON.stringify(advanced.descriptions) &&
    resumed.descriptions.length === 2 && resumed.descriptions[0].violation, '离线期间的进度追平');
  console.log('PASS 同局四席 · 违规 → 原令牌 /state 恢复 → 追平新发言，无令牌及跨房令牌均返回 401');

  await act(2, 'describe', { content: '线索 C3' });
  const voting = await act(3, 'describe', { content: '线索 D4' });
  check(voting.phase === 'voting' && !voting.isRevote && voting.votes.length === 0, '进入投票');
  let state = voting;
  for (const [seat, targetSeat] of [1, 0, 1, 0].entries()) {
    state = await act(seat, 'vote', { targetSeat });
    if (seat === 0) {
      const cast = await act(0);
      check(cast.votes.length === 1 && cast.votes[0].targetSeat === 1 &&
        cast.phaseEndsAt === voting.phaseEndsAt, '已投票在重连后保留');
    }
  }
  check(state.phase === 'voting' && state.isRevote && state.votes.length === 0 &&
    state.players.every(p => p.alive) && state.hostLine !== voting.hostLine, '平票清票重投');
  for (let i = 0; i < 4; i++) {
    state = await act(i, 'vote', { targetSeat: i === spy ? (i + 1) % 4 : spy });
  }
  check(state.phase === 'round_result' && !state.isRevote && state.votes.length === 4 &&
    !state.players[spy].alive && state.players.filter(p => p.alive).length === 3, '揭票出局');
  const timeout = Date.now() + 12000;
  while (state.phase === 'round_result' && Date.now() < timeout) {
    await delay(250, undefined, { signal });
    state = await act(0);
  }
  const report = state.report;
  check(state.phase === 'game_over' && state.winner === 'civilian' && state.phaseEndsAt === null &&
    report?.undercoverSeats.length === 1 && report.undercoverSeats[0] === spy &&
    state.players[spy].role === 'undercover' && report.punchline && report.punchline.length <= 30 &&
    report.undercoverTell.length <= 80 && report.undercoverTell.includes(voting.descriptions[spy].content),
    '胜负、身份、金句、卧底破绽');
  check([2, 3].includes(report.quotes.length) && report.quotes.every(q => q.tag && q.text &&
    state.players[q.seat]?.name === q.name &&
    voting.descriptions.some(d => d.seat === q.seat && d.content === q.text)), '引用逐字溯源');
  check(JSON.stringify((await act(0)).report) === JSON.stringify(report), '结案重读');
  console.log('PASS 同局四席 · 投票留存 → 2:2 重投 → 出局 → 揭晓、金句、破绽和原话可复核');
  return code;
}
