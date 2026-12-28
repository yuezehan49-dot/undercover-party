import { randomInt } from 'node:crypto';
import { violates, type WordPair } from '../game/rules';
import type { HostLines } from '../lib/host-lines';
import { bank, groups } from './words';
import { generate } from './provider';
import { personas, prompts } from './prompts';
export { genReport } from './report';

function object(text: string | null) {
  if (!text) return {};
  try { return JSON.parse(text) ?? {}; } catch { return {}; }
}

function safeHostLines(input: unknown, words: WordPair): HostLines {
  const lines: HostLines = {};
  if (!input || typeof input !== 'object') return lines;
  for (const stage of ['describing','voting','revote','round_result','game_over'] as const) {
    const value = (input as HostLines)[stage];
    if (typeof value !== 'string') continue;
    const line = value.trim();
    if (line.length > 20 || !/^\p{Script=Han}[\p{Script=Han}，、…]+[！。？]?$/u.test(line) ||
      /号|第|平民|卧底|出局|赢|输|淘汰|蠢|笨|傻|废物|白痴/.test(line) ||
      [...words.civilian + words.undercover].some(ch => line.includes(ch))) continue;
    lines[stage] = line;
  }
  return lines;
}

// Generate generic transitions at deal time. Voting and reveals never wait
// for an additional model request, and no player input is needed here.
export async function genDeal(theme?: string, withLines = true): Promise<{ words: WordPair; hostLines: HostLines }> {
  const { civilian, undercover, hostLines } = object(await generate({
    system: withLines ? prompts.deal : prompts.pair, input: { theme: theme || '日常生活' }, maxTokens: withLines ? 256 : 80,
  }));
  const valid = (word: unknown) => typeof word === 'string' && /^\p{Script=Han}{2,6}$/u.test(word);
  if (valid(civilian) && valid(undercover) && !civilian.includes(undercover) && !undercover.includes(civilian)) {
    const words = { civilian, undercover };
    return { words, hostLines: safeHostLines(hostLines, words) };
  }
  const matches = bank.filter(([group]) => group === theme);
  const choices = matches.length ? matches : bank;
  const [, a, b] = choices[randomInt(choices.length)];
  const words = randomInt(2) ? { civilian: a, undercover: b } : { civilian: b, undercover: a };
  return { words, hostLines: {} };
}

export async function genWordPair(theme?: string): Promise<WordPair> {
  return (await genDeal(theme, false)).words;
}

function entry(word: string) {
  const row = bank.find(([, a, b]) => word === a || word === b);
  if (!row) return;
  const [group, a, b, left, right] = row;
  return { other: word === a ? b : a, hints: (word === a ? left : right).split('/'), group };
}

export async function detectViolation(content: string, word: string, other = entry(word)?.other): Promise<boolean> {
  return violates(content, word, other);
}

const voices: Record<string, string[]> = {
  学霸: ['仔细观察，','有个特点，','换个角度看，'],
  话痨: ['跟你们说啊，','我先抢答，','说起来还真是，'],
  社恐: ['嗯，','我猜，','小声说，'],
  复读机: ['重点重点，','听好听好，','没错没错，'],
};

function clean(text: string, word: string, history: string[]) {
  return text.length <= 64 && /\p{Script=Han}/u.test(text) && !/[。！？!?\n].+/u.test(text) &&
    !/[\r\n{}]/.test(text) && ![...word].some(char => text.includes(char)) && !history.includes(text);
}

export function localClue(word: string, history: string[], persona: string): string {
  const data = entry(word);
  const hints = data ? [...data.hints, ...groups[data.group]] : [];
  hints.push('小时候就听过','我在电视里见过','我能想到好几种','日常挺常见','大家应该很熟悉','名字很好记','这个我知道','不算冷门');
  const prefixes = [...(voices[persona] ?? []), ''];
  for (const fresh of [true, false]) {
    for (const hint of hints) {
      if (fresh && history.some(h => h.includes(hint))) continue;
      for (const prefix of prefixes) {
        const text = prefix + hint + '。';
        if (clean(text, word, history) && !violates(text, word, data?.other)) return text;
      }
    }
  }
  return '……';
}

export async function genBotDescription(word: string, history: string[], persona: string): Promise<string> {
  const text = await generate({ system: prompts.description, maxTokens: 60,
    input: { word, history: history.slice(-12), persona: personas[persona as keyof typeof personas] ?? persona } });
  if (text && clean(text, word, history) && !await detectViolation(text, word)) return text;
  return localClue(word, history, persona);
}
