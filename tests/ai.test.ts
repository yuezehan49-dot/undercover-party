import { afterEach, expect, it, vi } from 'vitest';
import { detectViolation, genBotDescription, genReport, genWordPair, localClue } from '../src/ai';
import { bank } from '../src/ai/words';
import { personaNames } from '../src/ai/prompts';
import { generate } from '../src/ai/provider';
import { mockGameOver } from '../src/lib/mock-state';
import { violates } from '../src/game/rules';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('ships at least 100 distinct pairs with safe, varied clues for each side and persona', () => {
  expect(new Set(bank.map(([, a, b]) => [a, b].sort().join(':'))).size).toBeGreaterThanOrEqual(100);
  for (const [, a, b] of bank) {
    for (const [word, other] of [[a,b],[b,a]]) {
      const history: string[] = [];
      for (let n = 0; n < 7; n++) {
        const clue = localClue(word, history, personaNames[n % 4]);
        expect(clue, word).not.toBe('……');
        expect(history).not.toContain(clue);
        expect(violates(clue, word, other)).toBe(false);
        expect([...word].some(c => clue.includes(c))).toBe(false);
        history.push(clue);
      }
    }
  }
});

it('runs offline without an API key, including the two-character rule', async () => {
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const pair = await genWordPair('饮品');
  expect(bank.some(([group, a, b]) => group === '饮品' && [a,b].includes(pair.civilian))).toBe(true);
  expect(await detectViolation('有点像浴露', '洗发水')).toBe(true);
  expect(await detectViolation('水', '洗发水')).toBe(false);
  expect(await genBotDescription('奶茶', [], '社恐')).toContain('嗯');
  const report = await genReport(mockGameOver);
  expect(report.summary.length).toBeLessThanOrEqual(200);
  expect(report.undercoverSeats).toEqual([3]);
  expect(fetch).not.toHaveBeenCalled();
});

it('sends bounded Claude requests and accepts well-formed outputs', async () => {
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-only');
  const aiReport = { ...mockGameOver.report!, summary: '这回是吸管破了案。' };
  const results = ['{"civilian":"大海","undercover":"湖泊"}', '远处有白帆。', JSON.stringify(aiReport)];
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ content: [{ type: 'text', text: results.shift() }] }));
  vi.stubGlobal('fetch', fetch);
  expect(await genWordPair()).toEqual({ civilian: '大海', undercover: '湖泊' });
  expect(await genBotDescription('大海', ['能游泳'], '学霸')).toBe('远处有白帆。');
  expect(await genReport(mockGameOver)).toEqual(aiReport);
  const specs = fetch.mock.calls.map(([, init]) => JSON.parse(init.body as string));
  expect(specs.map(s => s.max_tokens)).toEqual([80,60,400]);
  expect(specs[1].messages[0].content).toContain('能游泳');
});

it('rejects word leaks, bad reports, HTTP errors and stalled providers', async () => {
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-only');
  const reply = (text: string) => Response.json({ content: [{ type: 'text', text }] });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply('奶茶真好喝。'))
    .mockResolvedValueOnce(reply('{"summary":"假报告","mvpSeat":999}'))
    .mockResolvedValueOnce(new Response(null, { status: 503 })));
  expect(await genBotDescription('奶茶', [], '社恐')).not.toMatch(/[奶茶]/);
  expect((await genReport(mockGameOver)).undercoverSeats).toEqual([3]);
  expect((await genWordPair()).civilian).toBeTruthy();
  vi.useFakeTimers();
  let aborted = false;
  const result = generate({ system: '', input: {}, maxTokens: 60 }, {
    complete(_, signal) { signal.addEventListener('abort', () => { aborted = true; }); return new Promise(() => {}); },
  });
  await vi.advanceTimersByTimeAsync(7999);
  expect(aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await result).toBeNull();
  expect(aborted).toBe(true);
});
