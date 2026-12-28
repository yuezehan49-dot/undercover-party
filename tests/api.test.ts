import { afterEach, expect, it, vi } from 'vitest';
import { HttpGameClient } from '../src/lib/game-client';
import { Rooms } from '../src/server/rooms';
import { MemoryStore } from '../src/server/store';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('isolates credentials, restricts start to host and redacts non-owner hands', async () => {
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  const server = new Rooms(new MemoryStore());
  const host = await server.enter(null, { name: '甲' });
  const code = host.state.roomCode;
  const guest = await server.enter(code, { name: '乙' });
  await expect(server.act(code, '', 'state', {})).rejects.toMatchObject({ status: 401 });
  await expect(server.act(code, 'bad', 'vote', { targetSeat: 1 })).rejects.toMatchObject({ status: 401 });
  await expect(server.act(code, guest.token, 'start', {})).rejects.toMatchObject({ status: 403 });
  const mine = await server.act(code, host.token, 'start', {});
  expect(mine.players[0].word).toBeTruthy();
  expect(mine.players[1]).not.toHaveProperty('role');
  expect(mine.players[1]).not.toHaveProperty('word');
  expect(mine.phaseEndsAt).toBeGreaterThan(Date.now());
  const theirs = await server.act(code, guest.token, 'state', {});
  expect(theirs.players[0]).not.toHaveProperty('word');
  expect(theirs.players[1].word).toBeTruthy();
  expect(JSON.stringify(theirs)).not.toContain(host.token);
  await expect(server.act(code, guest.token, 'describe', { content: '抢答' })).rejects.toThrow();
  const next = await server.act(code, host.token, 'describe', { content: mine.players[0].word });
  expect(next.descriptions[0].violation).toBe(true);
  expect(next.currentPlayerSeat).toBe(1);
});

it('identifies a seat before dealing and restarts the server deadline only for a new ballot', async () => {
  vi.useFakeTimers();
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  const server = new Rooms(new MemoryStore());
  const host = await server.enter(null, { name: '同名', config: {
    totalPlayers: 4, describeSeconds: 12, voteSeconds: 9,
  } });
  const code = host.state.roomCode;
  const tokens = [host.token];
  for (let seat = 1; seat < 4; seat++) {
    const guest = await server.enter(code, { name: '同名' });
    tokens.push(guest.token);
    const lobby = guest.state;
    expect(lobby).toMatchObject({ phaseEndsAt: null, isRevote: false });
    expect(lobby.players.filter(p => p.word !== undefined).map(p => p.seat)).toEqual([seat]);
    expect(lobby.players[seat].word).toBe('');
    expect(lobby.players.every(p => !('role' in p))).toBe(true);
  }

  let state = await server.act(code, host.token, 'start', {});
  for (const token of tokens) {
    expect(state.phaseEndsAt).toBe(Date.now() + 12000);
    await vi.advanceTimersByTimeAsync(500);
    state = await server.act(code, token, 'describe', { content: '线索' });
  }
  const deadline = Date.now() + 9000;
  expect(state).toMatchObject({ phase: 'voting', isRevote: false, phaseEndsAt: deadline });
  for (const [seat, targetSeat] of [1, 0, 1, 0].entries()) {
    await vi.advanceTimersByTimeAsync(500);
    expect(state.phaseEndsAt).toBe(deadline);
    state = await server.act(code, tokens[seat], 'vote', { targetSeat });
  }
  expect(state).toMatchObject({ phase: 'voting', isRevote: true, votes: [], phaseEndsAt: deadline + 2000 });
  const reread = await server.act(code, tokens[2], 'state', {});
  expect(reread.phaseEndsAt).toBe(state.phaseEndsAt);
  expect(reread.isRevote).toBe(true);
  for (const [seat, targetSeat] of [1, 2, 3, 0].entries()) {
    state = await server.act(code, tokens[seat], 'vote', { targetSeat });
  }
  expect(state).toMatchObject({ phase: 'round_result', phaseEndsAt: null, isRevote: false });
  expect(state.players.every(p => p.alive)).toBe(true);
});

it('restores the seat via localStorage, polls every 3s and stops on unsubscribe', async () => {
  vi.useFakeTimers();
  const map = new Map();
  vi.stubGlobal('localStorage', { getItem: map.get.bind(map), setItem: map.set.bind(map) });
  const fake = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ roomCode: '123456', phase: 'lobby' }, { headers: { 'X-Player-Token': 'test' } }));
  vi.stubGlobal('fetch', fake);
  const c = new HttpGameClient();
  const off = c.subscribe(() => {});
  await c.createRoom('甲');
  await vi.advanceTimersByTimeAsync(3000);
  expect(fake).toHaveBeenCalledTimes(2);
  off();
  await vi.advanceTimersByTimeAsync(3000);
  expect(fake).toHaveBeenCalledTimes(2);
  await new HttpGameClient().getState();
  const [url, init] = fake.mock.calls[2];
  expect(url).toBe('/api/rooms/123456/state');
  expect(new Headers(init.headers).get('X-Player-Token')).toBe('test');
});

it('closes an all-timeout room without inventing quotes or asking a model to supply them', async () => {
  vi.useFakeTimers();
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  const rooms = new Rooms(new MemoryStore());
  const host = await rooms.enter(null, { name: '甲', config: { totalPlayers: 4, describeSeconds: 1 } });
  const code = host.state.roomCode;
  const tokens = [host.token];
  for (const name of ['乙','丙','丁']) tokens.push((await rooms.enter(code, { name })).token);
  await rooms.act(code, host.token, 'start', {});
  const seats = await Promise.all(tokens.map(t => rooms.act(code, t, 'state', {})));
  const spy = seats.findIndex((s, i) => s.players[i].role === 'undercover');
  await vi.advanceTimersByTimeAsync(4000);
  const voting = await rooms.act(code, host.token, 'state', {});
  expect(voting.phase).toBe('voting');
  expect(voting.descriptions.map(d => d.content)).toEqual(['', '', '', '']);
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-only');
  for (const [seat, token] of tokens.entries()) {
    await rooms.act(code, token, 'vote', { targetSeat: seat === spy ? (spy + 1) % 4 : spy });
  }
  await vi.advanceTimersByTimeAsync(3500);
  const final = await rooms.act(code, host.token, 'state', {});
  expect(final.phase).toBe('game_over');
  expect(final.report?.quotes).toEqual([]);
  expect(final.report?.summary).toContain('原话不足两条');
  expect(final.report?.undercoverTell).toContain((spy + 1) + '号卧底没有留下发言');
  expect(fetch).not.toHaveBeenCalled();
});
