import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Rooms } from '../src/server/rooms';
import { MemoryStore } from '../src/server/store';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('ANTHROPIC_API_KEY', '');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function fourSeats() {
  const server = new Rooms(new MemoryStore());
  const host = await server.enter(null, { name: '甲', config: { totalPlayers: 4 } });
  const code = host.state.roomCode;
  const tokens = [host.token];
  for (const name of ['乙', '丙', '丁']) tokens.push((await server.enter(code, { name })).token);
  return (seat: number, action: string, body = {}) => server.act(code, tokens[seat], action, body);
}

it('coalesces concurrent attempts to deal so only one provider request runs', async () => {
  const act = await fourSeats();
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-only');
  const fetch = vi.fn(async () => Response.json({ content: [
    { type: 'text', text: '{"civilian":"西瓜","undercover":"哈密瓜"}' },
  ] }));
  vi.stubGlobal('fetch', fetch);
  const starts = await Promise.allSettled([act(0, 'start'), act(0, 'start')]);
  expect(starts.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await act(0, 'state')).toMatchObject({ round: 1, phase: 'describing', currentPlayerSeat: 0 });
});

it('rejects blank, invalid and oversized manual clues without consuming the turn', async () => {
  const act = await fourSeats();
  const start = await act(0, 'start');
  for (const content of ['', '  ', '字'.repeat(201), null, 1]) {
    await expect(act(0, 'describe', { content })).rejects.toThrow();
  }
  expect(await act(0, 'state')).toEqual(start);
  await vi.advanceTimersByTimeAsync(start.config.describeSeconds * 1000);
  expect((await act(0, 'state')).descriptions).toEqual([{ seat: 0, content: '', violation: false }]);
});

it('accepts distinct concurrent votes but never replays the last vote into a tied revote', async () => {
  const act = await fourSeats();
  await act(0, 'start');
  for (const i of [0, 1, 2, 3]) await act(i, 'describe', { content: '普通的线索' });
  await Promise.all([1, 0, 1].map((targetSeat, i) => act(i, 'vote', { targetSeat })));
  await expect(act(0, 'vote', { targetSeat: 2 })).rejects.toThrow();
  const last = () => act(3, 'vote', { targetSeat: 0 });
  const repeated = await Promise.allSettled([last(), last()]);
  expect(repeated.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(await act(3, 'state')).toMatchObject({ phase: 'voting', isRevote: true, votes: [] });
  expect((await act(3, 'vote', { targetSeat: 2 })).votes).toEqual([{ seat: 3, targetSeat: 2 }]);
});

it('deals AI host lines once and shows only the current cue through a revote and reveal', async () => {
  const act = await fourSeats();
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-only');
  const hostLines = {
    describing: '证词请上桌，答案先藏好。',
    voting: '谁的表情先交了卷？',
    revote: '这回别把默契投平了。',
    round_result: '票箱今天也有戏。',
    game_over: '侦探带着放大镜来了。',
  };
  const text = JSON.stringify({ civilian: '西瓜', undercover: '哈密瓜', hostLines });
  const fetch = vi.fn(async () => Response.json({ content: [{ type: 'text', text }] }));
  vi.stubGlobal('fetch', fetch);
  const play = await act(0, 'start');
  expect(play.hostLine).toBe(hostLines.describing);
  expect(play).not.toHaveProperty('hostLines');
  expect(JSON.stringify(play)).not.toContain(hostLines.game_over);
  let spy = -1;
  for (let seat = 0; seat < 4; seat++) {
    const state = await act(seat, 'state');
    expect(state.hostLine).toBe(hostLines.describing);
    if (state.players[seat].role === 'undercover') spy = seat;
    await act(seat, 'describe', { content: '线索' + seat });
  }
  expect((await act(0, 'state')).hostLine).toBe(hostLines.voting);
  for (const [seat, targetSeat] of [1,0,1,0].entries()) await act(seat, 'vote', { targetSeat });
  expect(await act(0, 'state')).toMatchObject({ isRevote: true, hostLine: hostLines.revote });
  for (let seat = 0; seat < 4; seat++) await act(seat, 'vote', { targetSeat: seat === spy ? (spy + 1) % 4 : spy });
  expect(await act(1, 'state')).toMatchObject({ phase: 'round_result', hostLine: hostLines.round_result });
  expect(fetch).toHaveBeenCalledTimes(1);
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  await vi.advanceTimersByTimeAsync(3500);
  expect(await act(3, 'state')).toMatchObject({ phase: 'game_over', hostLine: hostLines.game_over });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('does not repeat cues across 26 consecutive ties or consume extra lines per seat', async () => {
  const act = await fourSeats();
  const seen = new Set<string>();
  function remember(state: Awaited<ReturnType<typeof act>>) {
    expect(state).not.toHaveProperty('usedHostLines');
    expect(state.hostLine).toBeTruthy();
    expect(seen.has(state.hostLine!)).toBe(false);
    seen.add(state.hostLine!);
  }
  let room = await act(0, 'start');
  for (let round = 1; round <= 26; round++) {
    expect(room).toMatchObject({ phase: 'describing', round });
    remember(room);
    for (const seat of [0,1,2,3]) {
      expect((await act(seat, 'state')).hostLine).toBe(room.hostLine);
      await act(seat, 'describe', { content: '各说各的' });
    }
    for (const isRevote of [false, true]) {
      const voting = await act(0, 'state');
      expect(voting).toMatchObject({ phase: 'voting', isRevote });
      remember(voting);
      for (const [seat, targetSeat] of [1,0,1,0].entries()) {
        expect((await act(seat, 'state')).hostLine).toBe(voting.hostLine);
        await act(seat, 'vote', { targetSeat });
      }
    }
    remember(await act(2, 'state'));
    await vi.advanceTimersByTimeAsync(3500);
    room = await act(1, 'state');
  }
  expect(seen.size).toBe(104);
});
