import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HttpGameClient } from '../src/lib/game-client';

const realtime = vi.hoisted(() => ({
  create: vi.fn(), channel: vi.fn(), on: vi.fn(), subscribe: vi.fn(), remove: vi.fn(),
}));
vi.mock('@supabase/supabase-js', () => ({ createClient: realtime.create }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.invalid');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'local-test');
  const channel = { on: realtime.on, subscribe: realtime.subscribe };
  realtime.on.mockReturnValue(channel);
  realtime.subscribe.mockReturnValue(channel);
  realtime.channel.mockReturnValue(channel);
  realtime.remove.mockResolvedValue('ok');
  realtime.create.mockReturnValue({ channel: realtime.channel, removeChannel: realtime.remove });
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function responses() {
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ roomCode: '123456', phase: 'lobby' },
      { headers: { 'X-Player-Token': 'private-session' } }))
    .mockResolvedValueOnce(Response.json({ roomCode: '123456', phase: 'describing' }))
    .mockResolvedValueOnce(Response.json({ roomCode: '123456', phase: 'game_over' }));
  vi.stubGlobal('fetch', request);
  return request;
}

it('uses broadcast as an invalidation and polls missed updates until the report', async () => {
  const request = responses();
  const client = new HttpGameClient();
  const phases: string[] = [];
  const off = client.subscribe(s => phases.push(s.phase));
  await client.createRoom('甲');
  await vi.dynamicImportSettled();
  expect(realtime.channel).toHaveBeenCalledWith('room:123456');
  expect(realtime.on).toHaveBeenCalledWith('broadcast', { event: 'changed' }, expect.any(Function));
  const notify = realtime.on.mock.calls[0][2];
  await notify({ payload: { phase: 'untrusted' } });
  expect(request.mock.calls[1][0]).toBe('/api/rooms/123456/state');
  expect(request.mock.calls[1][1].headers.get('X-Player-Token')).toBe('private-session');
  expect(phases).toEqual(['lobby', 'describing']);
  await vi.advanceTimersByTimeAsync(3000);
  expect(phases).toEqual(['lobby', 'describing', 'game_over']);
  expect(realtime.remove).toHaveBeenCalledTimes(1);
  off();
  const offAgain = client.subscribe(() => {});
  await notify();
  await vi.advanceTimersByTimeAsync(6000);
  expect(request).toHaveBeenCalledTimes(3);
  offAgain();
});

it('keeps a single polling loop if the channel fails to subscribe', async () => {
  realtime.subscribe.mockImplementation(() => { throw new Error('channel down'); });
  const request = responses();
  const client = new HttpGameClient();
  const phases: string[] = [];
  const off = client.subscribe(s => phases.push(s.phase));
  const second = client.subscribe(() => {});
  await client.createRoom('甲');
  await vi.dynamicImportSettled();
  expect(realtime.remove).toHaveBeenCalledTimes(1);
  second();
  await vi.advanceTimersByTimeAsync(2999);
  expect(request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3001);
  expect(phases).toEqual(['lobby', 'describing', 'game_over']);
  off();
  expect(vi.getTimerCount()).toBe(0);
});
