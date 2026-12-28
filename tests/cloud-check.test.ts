// These tests use synthetic HTTP and channel responses only. No credentials.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkClaude, checkRooms, modelKey, projectUrl, publicKey } from './cloud-check.mjs';
import { prompts } from '../src/ai/prompts';

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

it('rejects server-only keys in the public slot before building a client', () => {
  const fake = (role: string) => 'test.' + Buffer.from(JSON.stringify({ role })).toString('base64url') + '.fixture';
  expect(publicKey(fake('anon'))).toBe(true);
  expect(publicKey('sb_publishable_test')).toBe(true);
  for (const key of [fake('service_role'), 'sb_secret_test', 'sb_publishable_', 'invalid', '']) {
    expect(publicKey(key)).toBe(false);
  }
  expect(modelKey('fixture')).toBe(true);
  for (const key of [fake('service_role'), fake('anon'), 'sb_secret_test', 'sb_publishable_test', '']) {
    expect(modelKey(key)).toBe(false);
  }
  expect(projectUrl('https://example.invalid/')).toBe(true);
  for (const url of ['http://example.invalid', 'https://example.invalid?key=test', 'https://test@example.invalid',
    'https://example.invalid/rest/v1', 'invalid']) expect(projectUrl(url)).toBe(false);
});

function setup(payload?: unknown, status = 'SUBSCRIBED') {
  let deliver: (event: { payload: unknown }) => void;
  const channel = {
    on(kind: string, filter: { event: string }, cb: typeof deliver) {
      expect([kind, filter.event]).toEqual(['broadcast', 'changed']);
      deliver = cb;
    },
    subscribe(cb: (s: string) => void) { cb(status); },
  };
  const db = { channel: vi.fn(() => channel), removeChannel: vi.fn() };
  const reply = (token: string) => Response.json({ roomCode: '123456' }, { headers: { 'x-player-token': token } });
  const view = (me: number) => Response.json({ roomCode: '123456', phase: 'lobby',
    players: [0,1].map(seat => seat === me ? { seat, word: '' } : { seat }) });
  const fetch = vi.fn()
    .mockResolvedValueOnce(reply('private-host'))
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockImplementationOnce(async () => {
      if (payload) deliver({ payload });
      return reply('private-guest');
    })
    .mockResolvedValueOnce(view(0))
    .mockResolvedValueOnce(view(1));
  vi.stubGlobal('fetch', fetch);
  return { db, fetch };
}

it('requires the join event, re-reads both hands, and never prints either seat token', async () => {
  const { db, fetch } = setup({ revision: 2 });
  await checkRooms(db);
  expect(db.channel).toHaveBeenCalledWith('room:123456');
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(db.removeChannel).toHaveBeenCalledOnce();
  expect(console.log).toHaveBeenCalledWith('PASS Realtime changed revision=2');
  expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain('private-');
});

it('checks both seats independently when the Realtime subscription fails', async () => {
  const { db, fetch } = setup(undefined, 'CHANNEL_ERROR');
  await expect(checkRooms(db)).rejects.toThrow('CHANNEL_ERROR');
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining('PASS API'));
  expect(console.log).not.toHaveBeenCalledWith(expect.stringContaining('PASS Realtime'));
  expect(db.removeChannel).toHaveBeenCalledOnce();
});

it('does not pass on stale, oversized or missing broadcasts even if the API works', async () => {
  for (const payload of [{ revision: 1 }, { revision: 2, word: '敏感信息' }]) {
    const { db } = setup(payload);
    await expect(checkRooms(db)).rejects.toThrow('Unexpected changed payload');
    expect(db.removeChannel).toHaveBeenCalledOnce();
  }
  vi.useFakeTimers();
  const { db } = setup();
  const result = expect(checkRooms(db)).rejects.toThrow('No changed broadcast');
  await vi.advanceTimersByTimeAsync(12001);
  await result;
  expect(db.removeChannel).toHaveBeenCalledOnce();
});

it('distinguishes a provider answer from no result, malformed JSON and forged words', async () => {
  const report = {
    undercoverSeats: [3], mvpSeat: 2, suspiciousSeat: 3, summary: '三票投中四号。',
    punchline: '别人点单，四号打卡。',
    undercoverTell: '4号说「早八全靠它续命。」别人说的是配料，他却只惦记提神。',
  };
  const answer = (quotes: unknown[]) => JSON.stringify({ ...report, quotes });
  const tags = [{ seat: 3, tag: '卧底发言' }, { seat: 0, tag: '关键证词' }];
  for (const value of [null, 'bad json', answer([...tags, null]), answer([tags[0], tags[0]]),
    answer([{ ...tags[0], name: '假名' }, tags[1]]), answer([{ ...tags[0], text: '假证词' }, tags[1]])]) {
    await expect(checkClaude(async () => value, prompts)).rejects.toThrow('Claude');
  }
  const generate = vi.fn(async () => answer(tags));
  await checkClaude(generate, prompts);
  expect(generate).toHaveBeenCalledWith(expect.objectContaining({ system: prompts.report, maxTokens: 400 }));
});
