import { describe as suite, expect, it } from 'vitest';
import { advance, checkWinner, deal, describe, join, lobby, start, violates, vote, type Game } from '../src/game/rules';

const base = lobby('123456', { id: 'a', name: '甲' }, { totalPlayers: 4 });
const dealing = start(base, ['b','c','d']);
const playing = deal(dealing, { civilian: '洗发水', undercover: '沐浴露' }, [3]);
function speak(s: Game) {
  while (s.phase === 'describing') s = describe(s, s.currentPlayerSeat!, '');
  return s;
}
function ballots(s: Game, targets: number[]) {
  return s.players.filter(p => p.alive).reduce((r, p, i) => vote(r, p.seat, targets[i]), s);
}

suite('rounds', () => {
  it('fills only vacant seats and deals without mutating the lobby', () => {
    const joined = join(base, { id: 'b', name: '乙' });
    expect(start(joined, ['c','d']).players.map(p => p.isBot)).toEqual([false,false,true,true]);
    expect(dealing.phase).toBe('dealing');
    expect(playing.players.map(p => p.word)).toEqual(['洗发水','洗发水','洗发水','沐浴露']);
    expect(base.players).toHaveLength(1);
    expect(lobby('234567', { id: 'a', name: '我' }, { totalPlayers: 8 }).config.undercoverCount).toBe(2);
    expect(() => start(playing, [])).toThrow();
    expect(() => join(dealing, { id: 'e', name: '乙' })).toThrow();
  });

  it('allows timeout descriptions, flags words and enforces seat order', () => {
    expect(() => describe(playing, 1, '跳过')).toThrow();
    const s = describe(playing, 0, '像沐 浴的东西');
    expect(s.descriptions[0].violation).toBe(true);
    expect(speak(s).descriptions[1]).toEqual({ seat: 1, content: '', violation: false });
    expect(violates('就是洗发水', '洗发水')).toBe(true);
    expect(violates('浴室里用', '洗发水', '沐浴露')).toBe(false);
    expect(violates('浴露', '洗发水', '沐浴露')).toBe(true);
  });

  it('retries a tie once, skips elimination on a second tie and resets on next round', () => {
    const tied = ballots(speak(playing), [1,0,1,0]);
    expect(tied).toMatchObject({ phase: 'voting', votes: [], isRevote: true });
    const result = ballots(tied, [1,2,3,0]);
    expect(result.phase).toBe('round_result');
    expect(result.players.every(p => p.alive)).toBe(true);
    expect(advance(result)).toMatchObject({ round: 2, isRevote: false, phase: 'describing', votes: [] });
    expect(advance(ballots(tied, [3,3,3,0])).winner).toBe('civilian');
  });

  it('eliminates the undercover and ends with a civilian win', () => {
    const voting = speak(playing);
    expect(() => vote(voting, 0, 0)).toThrow();
    expect(() => vote(vote(voting, 0, 1), 0, 2)).toThrow();
    const result = ballots(voting, [3,3,3,2]);
    expect(result.phase).toBe('round_result');
    expect(advance(result)).toMatchObject({ phase: 'game_over', winner: 'civilian' });
  });

  it('skips dead seats and ends when the undercover reaches parity', () => {
    const r2 = advance(ballots(speak(playing), [3,0,0,0]));
    expect(r2.currentPlayerSeat).toBe(1);
    expect(checkWinner(r2.players)).toBeNull();
    expect(() => vote(speak(r2), 1, 0)).toThrow();
    expect(advance(ballots(speak(r2), [2,1,1]))).toMatchObject({ phase: 'game_over', winner: 'undercover' });
  });
});
