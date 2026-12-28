import { afterEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { genDeal } from '../src/ai';
import { GameTableView } from '../src/components/GameTableView';
import { PreferencesProvider } from '../src/components/PreferencesProvider';
import { hostLine, hostLinePool, nextHostCue } from '../src/lib/host-lines';
import { mockRoom } from '../src/lib/mock-state';
import { mockDescribing } from '../src/lib/game-client';
import { roomView } from '../src/lib/room-view';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it('has 110 different short cues even when punctuation is ignored', () => {
  const pool = Object.values(hostLinePool).flat();
  expect(pool).toHaveLength(110);
  expect(new Set(pool.map(line => line.replace(/[\s\p{P}]/gu, ''))).size).toBe(110);
  for (const line of pool) {
    expect(line).toMatch(/\p{Script=Han}/u);
    expect(line.length).toBeLessThanOrEqual(20);
  }
});

it('uses shared cues after the stage pool runs out and stays quiet instead of repeating', () => {
  const s = { ...mockDescribing, round: 40 };
  const usedHostLines = [...hostLinePool.describing];
  const reserve = nextHostCue(s, { game: mockRoom(), usedHostLines });
  expect(hostLinePool.shared).toContain(reserve.hostLine);
  const exhausted = Object.values(hostLinePool).flat();
  const empty = nextHostCue(s, { game: mockRoom(), usedHostLines: exhausted });
  expect(empty.hostLine).toBe('');
  expect(empty.usedHostLines).toEqual(exhausted);
  expect(nextHostCue(s).hostLine).toBeTruthy();
});

it('hides the host row for absent or blank cues and renders a 20-character cue intact', () => {
  function render(line?: string) {
    const input = line === undefined ? mockDescribing : { ...mockDescribing, hostLine: line };
    const room = roomView(input, input.players[0].id);
    const table = createElement(GameTableView, {
      room, mySeat: 0, myPlayer: room.players[0], actionPending: false, lastEliminatedSeats: [],
      onSubmitDescription: async () => {}, onVote: async () => {},
    });
    return renderToStaticMarkup(createElement(PreferencesProvider, { children: table }));
  }
  const noLine = render();
  expect(noLine).not.toContain('AI 主持');
  expect(render('')).toBe(noLine);
  expect(render('  ')).toBe(noLine);
  const longest = '说'.repeat(20);
  expect(render(longest)).toContain(longest);
});

it('keeps each offline phase concise and changes cues on ties and new rounds', () => {
  const room = mockRoom();
  const cues = new Set<string>();
  for (const phase of ['lobby','dealing','describing','voting','round_result','game_over'] as const) {
    for (let round = 1; round <= 3; round++) {
      const line = hostLine({ ...room, phase, round });
      expect(line.length).toBeGreaterThan(0);
      expect(line.length).toBeLessThanOrEqual(20);
      if (round === 1) cues.add(line);
    }
  }
  const revote = hostLine({ ...room, phase: 'voting', isRevote: true });
  expect(revote.length).toBeLessThanOrEqual(20);
  cues.add(revote);
  expect(cues.size).toBe(7);
  expect(hostLine({ ...room, phase: 'describing', round: 2 })).not.toBe(hostLine({ ...room, phase: 'describing', round: 1 }));
});

it('drops only unsafe or malformed model cues, including hints about either hand', async () => {
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-only');
  const hostLines = { describing: '话说一半，最让人抓心。', voting: '快投三号卧底！', revote: '来杯咖啡吧！',
    round_result: '奶茶好喝。', game_over: '猜'.repeat(21), extra: '私有数据' };
  const words = { civilian: '奶茶', undercover: '咖啡' };
  const text = JSON.stringify({ ...words, hostLines });
  vi.stubGlobal('fetch', async () => Response.json({ content: [{ type: 'text', text }] }));
  const game = await genDeal();
  expect(game.words).toEqual(words);
  expect(game.hostLines).toEqual({ describing: hostLines.describing });
  const voting = { ...mockRoom(), phase: 'voting' as const };
  expect(hostLine(voting, game.hostLines)).toBe(hostLine(voting));
});
