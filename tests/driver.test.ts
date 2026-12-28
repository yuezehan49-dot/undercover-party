import { afterEach, expect, it, vi } from 'vitest';
import { deal, describe, lobby, start, vote } from '../src/game/rules';
import { mockRoom } from '../src/lib/mock-state';
import { hostLinePool } from '../src/lib/host-lines';
import { schedule, tick } from '../src/server/driver';
import { MemoryStore } from '../src/server/store';
import { Rooms } from '../src/server/rooms';

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const s = deal(start(lobby('123456', { id: 'a', name: '甲' }, { totalPlayers: 4 }),
  ['b','c','d']), { civilian: '奶茶', undercover: '咖啡' }, [3]);

it('keeps attributed evidence across rounds without duplicating it or returning it as current clues', async () => {
  let game = s;
  for (const [seat, clue] of ['', '半糖。', '多加珍珠。', '上班前的救星。'].entries()) {
    game = describe(game, seat, clue);
  }
  for (const [seat, target] of [1, 0, 1, 1].entries()) game = vote(game, seat, target);
  const result = schedule(game);
  const next = schedule(await tick(result), result);
  expect(next.game.round).toBe(2);
  expect(next.game.descriptions).toEqual([]);
  expect(next.game).not.toHaveProperty('history');
  expect(next.history).toEqual(game.descriptions.slice(1));
  const another = schedule(describe(next.game, 0, '可以加冰。'), next);
  expect(another.history).toEqual(next.history);
  expect(another.game.descriptions).toHaveLength(1);
});

it('times out a human, schedules each bot 2–8s later and preserves the ballot deadline', async () => {
  let state = schedule(s, undefined, 0);
  expect(state.due).toBe(45000);
  const afterTimeout = await tick(state, state.due!);
  expect(afterTimeout.descriptions[0].content).toBe('');
  state = schedule(afterTimeout, state, 45000);
  for (let i = 1; i <= 3; i++) {
    const now = state.due!;
    const delay = now - (state.game.phaseEndsAt! - 45000);
    expect(delay).toBeGreaterThanOrEqual(2000);
    expect(delay).toBeLessThanOrEqual(8000);
    state = schedule(await tick(state, now), state, now);
    expect(state.game.descriptions[i].content.length).toBeGreaterThan(1);
  }
  expect(state.game.phase).toBe('voting');
  const deadline = state.game.phaseEndsAt!;
  const partial = schedule(vote(state.game, 0, 1), state, deadline - 27000);
  expect(partial.game.phaseEndsAt).toBe(deadline);
  expect(partial.ballotTimes).toEqual(state.ballotTimes);
  const botsDone = schedule(await tick(state, deadline - 1), state, deadline - 1);
  expect(botsDone.game.votes).toHaveLength(3);
  expect(botsDone.due).toBe(deadline);
  const result = await tick(botsDone, deadline);
  expect(result.phase === 'round_result' || result.isRevote).toBe(true);
});

it('finishes a six-seat offline room entirely on server timers even without polling', async () => {
  vi.useFakeTimers();
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  const store = new MemoryStore();
  const server = new Rooms(store);
  const host = await server.enter(null, { name: '测试' });
  const code = host.state.roomCode;
  const game = await server.act(code, host.token, 'start', {});
  expect(game.players.filter(p => p.isBot)).toHaveLength(5);
  await vi.advanceTimersByTimeAsync(3600000);
  const result = (await store.read(code))!.state.game;
  expect(result.phase).toBe('game_over');
  expect(result.report?.undercoverSeats).toEqual(result.players.filter(p => p.role === 'undercover').map(p => p.seat));
  expect(result.report!.summary.length).toBeLessThanOrEqual(200);
  expect(vi.getTimerCount()).toBe(0);
  const publicResult = await server.act(code, host.token, 'state', {});
  expect(publicResult.players.every(p => p.role)).toBe(true);
  expect(publicResult.players.slice(1).every(p => !('word' in p))).toBe(true);
});

it('quotes an eliminated spy from the first round even when the last spy times out', async () => {
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  const setup = lobby('112233', { id: 'host', name: '甲' }, { totalPlayers: 6, undercoverCount: 2 });
  let game = deal(start(setup, ['b','c','d','e','f']), { civilian: '奶茶', undercover: '咖啡' }, [3,4]);
  for (const [seat, text] of ['我会加冰。', '点单先选甜度。', '', '早上用来提神。', '', ''].entries()) {
    game = describe(game, seat, text);
  }
  for (const p of game.players) game = vote(game, p.seat, p.seat === 3 ? 0 : 3);
  let state = schedule(game);
  state = schedule(await tick(state), state);
  // A second worker can resume the game from the event JSON.
  state = JSON.parse(JSON.stringify(state));
  game = state.game;
  for (const p of game.players.filter(p => p.alive)) game = describe(game, p.seat, p.seat === 0 ? '少糖。' : '');
  for (const p of game.players.filter(p => p.alive)) game = vote(game, p.seat, p.seat === 4 ? 0 : 4);
  const over = await tick(schedule(game, state));
  expect(over.phase).toBe('game_over');
  expect(over.descriptions.some(d => d.seat === 3)).toBe(false);
  expect(over.report?.undercoverSeats).toEqual([3, 4]);
  expect(over.report?.quotes).toContainEqual(expect.objectContaining({ seat: 3, text: '早上用来提神。' }));
  expect(over.report?.undercoverTell).toContain('4号说「早上用来提神。」');
  expect(over.report?.undercoverTell).toContain('5号卧底没有留下发言');
});

it.each(['ready', 'unavailable', 'timeout'])('finishes a solo game when the report provider is %s', async status => {
  vi.useFakeTimers();
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-only');
  let reports = 0;
  let botCalls = 0;
  const punchline = '一张合影拍出两种天气。';
  const reply = (text: string) => Response.json({ content: [{ type: 'text', text }] });
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const request = JSON.parse(init.body as string);
    const input = JSON.parse(request.messages[0].content);
    if (input.theme) return reply(JSON.stringify({
      civilian: '彩虹', undercover: '极光', hostLines: { describing: '大家收好表情。', game_over: '卷宗来啦。' },
    }));
    if (input.word) {
      botCalls++;
      return reply('我的第' + botCalls + '张照片在' + (input.word === '极光' ? '夜里' : '白天') + '拍的。');
    }
    reports++;
    if (status === 'unavailable') return new Response(null, { status: 503 });
    if (status === 'timeout') return new Promise<Response>(() => {});
    const { spySeat, opening, undercoverSeats } = input;
    const other = spySeat === 0 ? 1 : 0;
    return reply(JSON.stringify({
      undercoverSeats, mvpSeat: other, suspiciousSeat: spySeat, summary: '侦探对了对拍照时间，留意到了分歧。',
      punchline, undercoverTell: opening + '对照其他照片，拍摄时间是分歧所在。',
      quotes: [{ seat: spySeat, tag: '卧底自白' }, { seat: other, tag: '最佳谜语人' }],
    }));
  });
  const store = new MemoryStore();
  const server = new Rooms(store);
  const host = await server.enter(null, { name: '拍照的人' });
  const code = host.state.roomCode;
  const first = await server.act(code, host.token, 'start', {});
  expect(first.hostLine).toBe('大家收好表情。');
  const content = first.players[0].word === '极光' ? '我会等天黑再拍。' : '天亮了我就准备好相机。';
  await server.act(code, host.token, 'describe', { content });
  await vi.advanceTimersByTimeAsync(3600000);
  const result = await server.act(code, host.token, 'state', {});
  expect(result.phase).toBe('game_over');
  expect(result.hostLine).toBe('卷宗来啦。');
  expect(result.report?.punchline).toBe(status === 'ready' ? punchline : '滤镜选得挺像，天亮天黑没对上。');
  expect(result.report?.quotes.find(q => q.seat === 0)?.text).toBe(content);
  const history = (await store.read(code))!.state.history;
  for (const q of result.report!.quotes) {
    expect([...history, ...result.descriptions]).toContainEqual(expect.objectContaining({ seat: q.seat, content: q.text }));
  }
  expect(botCalls).toBeGreaterThanOrEqual(5);
  expect(reports).toBe(1);
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps a phase stable through a saved snapshot and skips repeated AI and template cues', () => {
  const room = mockRoom();
  const line = hostLinePool.voting[0];
  const ai = { describing: line, voting: line.replace('。','！'), revote: line, round_result: line };
  const initial = schedule({ ...room, phase: 'describing', round: 1, currentPlayerSeat: 0 }, undefined, 0, ai);
  expect(initial.game.hostLine).toBe(line);
  const resumed = schedule({ ...initial.game, currentPlayerSeat: 1 }, JSON.parse(JSON.stringify(initial)));
  expect(resumed.game.hostLine).toBe(line);
  expect(resumed.usedHostLines).toEqual([line]);
  const voting = schedule({ ...resumed.game, currentPlayerSeat: null, phase: 'voting' }, resumed);
  const revote = schedule({ ...voting.game, isRevote: true }, voting);
  const result = schedule({ ...revote.game, phase: 'round_result' }, revote);
  const next = schedule({ ...result.game, phase: 'describing', round: 2, currentPlayerSeat: 0, isRevote: false }, result);
  expect(new Set(next.usedHostLines?.map(item => item.replace(/[。！]/gu, ''))).size).toBe(5);
  expect(initial.usedHostLines).toEqual([line]);
  expect(next.game).not.toHaveProperty('usedHostLines');
  const legacy = schedule(voting.game, { ...initial, usedHostLines: undefined });
  expect(legacy.usedHostLines).toEqual([line, voting.game.hostLine]);
});
