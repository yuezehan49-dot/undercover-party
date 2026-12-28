import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HttpGameClient } from '../src/lib/game-client';

beforeEach(() => {
  vi.useFakeTimers();
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: memory.get.bind(memory), setItem: memory.set.bind(memory) });
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function reply(roomCode: string, token?: string, round = 0) {
  return Response.json({ roomCode, round, phase: round ? 'describing' : 'lobby' },
    { headers: token ? { 'X-Player-Token': token } : {} });
}

it('joins once on simultaneous invite loads and restores the correct seat after switching rooms', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(reply('123456', 'seat-one'))
    .mockResolvedValueOnce(reply('654321', 'seat-two'))
    .mockResolvedValueOnce(reply('123456', undefined, 2));
  vi.stubGlobal('fetch', request);
  const client = new HttpGameClient();
  const join = () => client.joinRoom('123456', '客人');
  const results = await Promise.all([join(), join()]);
  expect(results[0]).toEqual(results[1]);
  expect(request).toHaveBeenCalledTimes(1);
  await client.createRoom('房主');
  const restored = await new HttpGameClient().joinRoom('123456', '客人');
  expect(restored.round).toBe(2);
  const [url, options] = request.mock.calls[2];
  expect(url).toBe('/api/rooms/123456/state');
  expect(options.headers.get('X-Player-Token')).toBe('seat-one');
});

it('never creates another player on a temporary network failure, but can replace an invalid token', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(reply('123456', 'seat-one'))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ error: '玩家凭证无效' }, { status: 401 }))
    .mockResolvedValueOnce(reply('123456', 'replacement'));
  vi.stubGlobal('fetch', request);
  const client = new HttpGameClient();
  await client.createRoom('我');
  await expect(client.joinRoom('123456', '我')).rejects.toThrow('offline');
  expect(request.mock.calls[1][1].method).toBe('GET');
  await client.joinRoom('123456', '我');
  expect(request.mock.calls.map(([, options]) => options.method)).toEqual(['POST', 'GET', 'GET', 'POST']);
});

it('retries a failed poll, ignores stale responses during a room switch and stops on unsubscribe', async () => {
  let release!: (r: Response) => void;
  const delayed = new Promise<Response>(resolve => { release = resolve; });
  const request = vi.fn()
    .mockResolvedValueOnce(reply('123456', 'one'))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(reply('123456', undefined, 1))
    .mockReturnValueOnce(delayed)
    .mockResolvedValueOnce(reply('654321', 'two'));
  vi.stubGlobal('fetch', request);
  const client = new HttpGameClient();
  const seen: string[] = [];
  const off = client.subscribe(s => seen.push(s.roomCode + '-' + s.round));
  await client.createRoom('我');
  await vi.advanceTimersByTimeAsync(9000);
  await client.joinRoom('654321', '我');
  release(reply('123456', undefined, 2));
  await vi.advanceTimersByTimeAsync(1);
  off();
  await vi.advanceTimersByTimeAsync(6000);
  expect(request).toHaveBeenCalledTimes(5);
  expect(seen).toEqual(['123456-0', '123456-1', '654321-0']);
});
