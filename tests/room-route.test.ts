import type { NextApiRequest, NextApiResponse } from 'next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RuleError } from '../src/game/rules';
import type { RoomState } from '../src/lib/types';
import { ApiError, Rooms } from '../src/server/rooms';
import { MemoryStore } from '../src/server/store';

// Only the Next request/response boundary is simulated. Keep the room service
// alive across a fresh evaluation of the route, as the dev server does.
let store: MemoryStore;
let handler: typeof import('../src/server/pages/api/rooms/[[...path]]').default;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  store = new MemoryStore();
  vi.stubGlobal('partyRooms', new Rooms(store));
  vi.resetModules();
  handler = (await import('../src/server/pages/api/rooms/[[...path]]')).default;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function request(path: string[], body?: object, token?: string) {
  const headers = new Headers();
  let status = 0;
  let payload: unknown;
  const req: Partial<NextApiRequest> = {
    method: body ? 'POST' : 'GET', query: { path }, body, headers: { 'x-player-token': token },
  };
  const res = {
    setHeader(key: string, value: string) { headers.set(key, value); },
    status(code: number) { status = code; return this; },
    json(data: unknown) { payload = data; },
  } as NextApiResponse;
  await handler(req as NextApiRequest, res);
  expect(headers.get('cache-control')).toBe('private, no-store');
  return { status, payload, token: headers.get('x-player-token') };
}

const failure = (status: number, error: string) => ({ status, payload: { error }, token: null });

it('returns the original 400 rule message for invalid room sizes after a reload', async () => {
  expect(await request([], { name: '甲', config: { totalPlayers: 2 } }))
    .toEqual(failure(400, '人数应为 4–8 人'));
  expect(console.error).not.toHaveBeenCalled();
});

it('returns 400 for a self-vote without consuming the ballot', async () => {
  const host = await request([], { name: '甲', config: { totalPlayers: 4 } });
  const code = (host.payload as RoomState).roomCode;
  const tokens = [host.token!];
  for (const name of ['乙', '丙', '丁']) {
    tokens.push((await request([code, 'join'], { name })).token!);
  }
  await request([code, 'start'], {}, tokens[0]);
  for (const token of tokens) await request([code, 'describe'], { content: '线索' }, token);
  expect(await request([code, 'vote'], { targetSeat: 0 }, tokens[0]))
    .toEqual(failure(400, '投票目标无效'));
  expect(await request([code, 'vote'], { targetSeat: 1 }, tokens[0]))
    .toMatchObject({ status: 200, payload: { votes: [{ seat: 0, targetSeat: 1 }] } });
  expect(console.error).not.toHaveBeenCalled();
});

it('preserves service and route 4xx statuses and messages across module copies', async () => {
  const host = await request([], { name: '甲' });
  const code = (host.payload as RoomState).roomCode;
  const guest = await request([code, 'join'], { name: '乙' });
  expect(await request([code, 'state'])).toEqual(failure(401, '请先加入房间'));
  expect(await request([code, 'state'], undefined, 'bad')).toEqual(failure(401, '玩家凭证无效'));
  expect(await request([code, 'start'], {}, guest.token!)).toEqual(failure(403, '仅房主可以开局'));
  expect(await request(['000000', 'state'], undefined, 'bad')).toEqual(failure(404, '房间不存在'));
  expect(await request(['bad', 'state'])).toEqual(failure(404, '路径无效'));
  expect(await request([])).toEqual(failure(405, '请求方法错误'));
  vi.spyOn(store, 'write').mockResolvedValue(false);
  expect(await request([], { name: '丙' })).toEqual(failure(409, '请重试'));
  expect(console.error).not.toHaveBeenCalled();
});

it('recognizes errors originally created by a different module evaluation', async () => {
  const { ApiError: FreshApiError } = await import('../src/server/rooms');
  const { RuleError: FreshRuleError } = await import('../src/game/rules');
  const rule = new RuleError('房间配置错误');
  const api = new ApiError(409, '房间状态已变化，请刷新牌桌');
  expect(rule).not.toBeInstanceOf(FreshRuleError);
  expect(api).not.toBeInstanceOf(FreshApiError);
  vi.spyOn(store, 'read').mockRejectedValueOnce(rule).mockRejectedValueOnce(api);
  expect(await request(['123456', 'state'], undefined, 'test')).toEqual(failure(400, rule.message));
  expect(await request(['123456', 'state'], undefined, 'test')).toEqual(failure(409, api.message));
  expect(console.error).not.toHaveBeenCalled();
});

it('updates legacy dev methods without dropping an existing room, token or timer', async () => {
  const host = await request([], { name: '甲', config: { totalPlayers: 4, describeSeconds: 1 } });
  const code = (host.payload as RoomState).roomCode;
  await request([code, 'start'], {}, host.token!);

  // An already-running process may still have methods from before the tags existed.
  vi.spyOn(Rooms.prototype, 'act').mockRejectedValue(new Error('stale implementation'));
  vi.stubEnv('NODE_ENV', 'development');
  vi.resetModules();
  handler = (await import('../src/server/pages/api/rooms/[[...path]]')).default;
  expect(await request([code, 'state'], undefined, 'bad')).toEqual(failure(401, '玩家凭证无效'));
  await vi.advanceTimersByTimeAsync(1000);
  expect((await store.read(code))?.state.game.currentPlayerSeat).toBe(1);
  expect(await request([code, 'state'], undefined, host.token!))
    .toMatchObject({ status: 200, payload: { roomCode: code, currentPlayerSeat: 1 } });
  expect(console.error).not.toHaveBeenCalled();
});

it('logs unexpected failures server-side and never exposes upstream errors as 4xx', async () => {
  const cause = Object.assign(new Error('internal storage failure'), { name: 'ApiError', status: 401 });
  vi.spyOn(store, 'read').mockRejectedValueOnce(cause);
  expect(await request(['123456', 'state'], undefined, 'private-token'))
    .toEqual(failure(503, '房间服务暂不可用，请稍后重试'));
  expect(console.error).toHaveBeenCalledOnce();
  expect(console.error).toHaveBeenCalledWith(expect.any(String), cause.stack);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('private-token');
});

it('logs the storage code and message without echoing credentials or row details', async () => {
  const problem = { code: 'P0001', message: 'storage rejected request' };
  vi.spyOn(store, 'read').mockRejectedValueOnce({
    ...problem, name: 'RuleError', status: 400, headers: { authorization: 'private' }, details: 'private snapshot',
  });
  expect(await request(['123456', 'state'], undefined, 'private-token'))
    .toEqual(failure(503, '房间服务暂不可用，请稍后重试'));
  expect(console.error).toHaveBeenCalledOnce();
  expect(console.error).toHaveBeenCalledWith(expect.any(String), problem);
});
