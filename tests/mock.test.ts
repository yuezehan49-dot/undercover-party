import { afterEach, expect, it, vi } from 'vitest';
import { MockGameClient, mockLobby, mockDescribing, mockGameOver } from '../src/lib/game-client';

afterEach(() => { vi.useRealTimers(); });

it('masks mock actions, reads and notifications like the server through the reveal', async () => {
  vi.useFakeTimers();
  const client = new MockGameClient();
  const off = client.subscribe(s => {
    expect(s.hostLine).toBeTruthy();
    expect(s.hostLine!.length).toBeLessThanOrEqual(20);
    expect(s.players.filter(p => p.word !== undefined).map(p => p.seat)).toEqual([0]);
    for (const other of s.players.slice(1)) {
      expect('role' in other).toBe(s.phase === 'game_over');
    }
  });
  const lobby = await client.createRoom('我');
  expect(lobby.players[0].word).toBe('');
  expect(lobby.players[0]).not.toHaveProperty('role');
  const play = await client.startGame();
  expect(play.players[0].word).toBeTruthy();
  expect(play.players[1]).not.toHaveProperty('word');
  expect((await client.getState()).players[1]).not.toHaveProperty('role');
  await client.submitDescription('喝的');
  await vi.runAllTimersAsync();
  await client.vote(3);
  await vi.runAllTimersAsync();
  const over = await client.getState();
  expect(over.players[3].role).toBe('undercover');
  expect(over.players[3]).not.toHaveProperty('word');
  off();
});

it('allows a solo mock game from room creation to report and unsubscribes', async () => {
  vi.useFakeTimers();
  const client = new MockGameClient();
  const phases: string[] = [];
  const off = client.subscribe(s => phases.push(s.phase));
  expect((await client.createRoom('我')).players).toHaveLength(6);
  expect((await client.startGame()).currentPlayerSeat).toBe(0);
  await client.submitDescription('喝的');
  await vi.runAllTimersAsync();
  expect((await client.getState()).descriptions).toHaveLength(6);
  await client.vote(3);
  await vi.runAllTimersAsync();
  expect((await client.getState()).report?.undercoverSeats).toEqual([3]);
  off();
  expect((await client.joinRoom('123456', '乙')).roomCode).toBe('123456');
  expect([...new Set(phases)]).toEqual(['lobby','describing','voting','round_result','game_over']);
  expect([mockLobby, mockDescribing, mockGameOver].map(s => s.phase))
    .toEqual(['lobby','describing','game_over']);
});

it.each([4, 5, 6, 7, 8])('quotes actual mock testimony and the final spy in a %i-seat room', async totalPlayers => {
  vi.useFakeTimers();
  const client = new MockGameClient();
  await client.createRoom('侦探甲', { totalPlayers });
  let room = await client.startGame();
  for (let round = 1; round <= room.config.undercoverCount; round++) {
    await client.submitDescription('第' + round + '次我会加一份椰果。');
    await vi.runAllTimersAsync();
    await client.vote(1);
    await vi.runAllTimersAsync();
    room = await client.getState();
  }
  expect(room.phase).toBe('game_over');
  const report = room.report!;
  expect(report.quotes).toHaveLength(3);
  expect(report.quotes.find(q => q.seat === 0)?.name).toBe('侦探甲');
  for (const q of report.quotes) {
    expect(q.name).toBe(room.players[q.seat].name);
    expect(room.descriptions).toContainEqual(expect.objectContaining({ seat: q.seat, content: q.text }));
  }
  const spy = report.quotes.find(q => room.players[q.seat].role === 'undercover')!;
  expect(report.undercoverTell).not.toContain('没有留下发言');
  expect(report.undercoverTell).toContain('「' + spy.text + '」');
  expect(report.undercoverTell.length).toBeLessThanOrEqual(80);
  expect(report.punchline.length).toBeLessThanOrEqual(30);
});

it('keeps mock cues stable on reads and resets their history for a new game', async () => {
  vi.useFakeTimers();
  const client = new MockGameClient();
  await client.createRoom('甲', { totalPlayers: 8 });
  const first = await client.startGame();
  await client.submitDescription('第一句');
  await vi.runAllTimersAsync();
  const vote = await client.getState();
  expect(vote.hostLine).not.toBe(first.hostLine);
  expect((await client.getState()).hostLine).toBe(vote.hostLine);
  await client.vote(3);
  await vi.runAllTimersAsync();
  const second = await client.getState();
  expect(second.hostLine).not.toBe(first.hostLine);
  expect(second).not.toHaveProperty('usedHostLines');
  await client.createRoom('乙', { totalPlayers: 8 });
  expect((await client.startGame()).hostLine).toBe(first.hostLine);
});
