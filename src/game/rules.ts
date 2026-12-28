import type { PlayerState, RoomConfig, RoomState } from '../lib/types';

// A cached room can outlive the module that defined its error constructors.
const ruleError = Symbol.for('undercover-party.RuleError');
export class RuleError extends Error {
  readonly [ruleError] = true;

  static is(error: unknown): error is RuleError {
    return typeof error === 'object' && error !== null && ruleError in error;
  }
}

export function requireRule(ok: unknown, message: string): asserts ok {
  if (!ok) throw new RuleError(message);
}

export type WordPair = { civilian: string; undercover: string };
export type Game = RoomState;
export type Entrant = { id: string; name: string };
const avatars = ['🦊','🐼','🐯','🐙','🐰','🐱','🐸','🐳'];
export const botNames = ['小满','阿圆','七七','栗子','南瓜','阿福','豆包'];

function player({ id, name }: Entrant, seat: number, isBot = false): PlayerState {
  requireRule(typeof name === 'string' && name.trim() && [...name.trim()].length <= 20, '昵称需为 1–20 个字');
  return { id, name: name.trim(), seat, isBot, alive: true, avatar: avatars[seat],
    word: '', role: 'civilian' };
}

export function lobby(roomCode: string, host: Entrant, options: Partial<RoomConfig> = {}): Game {
  requireRule(options && typeof options === 'object' && !Array.isArray(options), '房间配置错误');
  const { totalPlayers = 6, undercoverCount = totalPlayers === 8 ? 2 : 1,
    describeSeconds = 45, voteSeconds = 30 } = options;
  requireRule(Number.isInteger(totalPlayers) && totalPlayers >= 4 && totalPlayers <= 8, '人数应为 4–8 人');
  requireRule([1, 2].includes(undercoverCount) && undercoverCount * 2 < totalPlayers, '卧底人数错误');
  requireRule([describeSeconds, voteSeconds].every(n => Number.isInteger(n) && n >= 1 && n <= 300), '计时范围 1–300 秒');
  return { roomCode, phase: 'lobby', round: 0, players: [player(host, 0)], currentPlayerSeat: null,
    descriptions: [], votes: [], phaseEndsAt: null, isRevote: false, winner: null, report: null,
    config: { totalPlayers, undercoverCount, describeSeconds, voteSeconds } };
}

export function join(s: Game, entrant: Entrant): Game {
  requireRule(s.phase === 'lobby', '游戏已开始');
  requireRule(s.players.length < s.config.totalPlayers, '房间已满');
  return { ...s, players: [...s.players, player(entrant, s.players.length)] };
}

export function start(s: Game, botIds: string[]): Game {
  requireRule(s.phase === 'lobby', '游戏已开始');
  const players = [...s.players];
  requireRule(players.length + botIds.length === s.config.totalPlayers, '补位人数错误');
  for (const id of botIds) players.push(player({ id, name: botNames[players.length - 1] }, players.length, true));
  return { ...s, phase: 'dealing', players };
}

// The server injects randomly sampled seats, IDs and words. No clock, RNG or I/O in reducers.
export function deal(s: Game, words: WordPair, spies: number[]): Game {
  requireRule(s.phase === 'dealing', '当前不能发词');
  requireRule(new Set(spies).size === s.config.undercoverCount && spies.every(i => s.players[i]), '卧底座位错误');
  const players = s.players.map((p): PlayerState => {
    const role = spies.includes(p.seat) ? 'undercover' : 'civilian';
    return { ...p, role, word: words[role] };
  });
  return { ...s, players, phase: 'describing', round: 1, currentPlayerSeat: 0 };
}

export function checkWinner(players: PlayerState[]): 'civilian' | 'undercover' | null {
  const living = players.filter(p => p.alive);
  const spies = living.filter(p => p.role === 'undercover').length;
  if (!spies) return 'civilian';
  return 2 * spies >= living.length ? 'undercover' : null;
}

export function violates(content: string, own: string, other = '') {
  const normalize = (s: string) => s.normalize('NFKC').replace(/[\s\p{P}\p{Cf}]/gu, '').toLowerCase();
  const text = normalize(content);
  const chars = [...normalize(other)];
  return Boolean(own && text.includes(normalize(own))) ||
    chars.slice(1).some((char, i) => text.includes(chars[i] + char));
}

export function describe(s: Game, seat: number, text: string): Game {
  requireRule(s.phase === 'describing' && seat === s.currentPlayerSeat, '未轮到你发言');
  requireRule(typeof text === 'string' && [...text.trim()].length <= 200, '描述最多 200 字');
  const content = text.trim();
  const own = s.players[seat].word;
  const other = s.players.find(p => p.word !== own)?.word;
  const violation = violates(content, own, other);
  const next = s.players.find(p => p.alive && p.seat > seat);
  return { ...s, phase: next ? 'describing' : 'voting', currentPlayerSeat: next?.seat ?? null,
    descriptions: [...s.descriptions, { seat, content, violation }] };
}

export function pendingVoters(s: Game) {
  return s.players.filter(p => p.alive && !s.votes.some(v => v.seat === p.seat));
}

export function vote(s: Game, seat: number, targetSeat: number): Game {
  requireRule(s.phase === 'voting' && pendingVoters(s).some(p => p.seat === seat), '当前不能投票');
  requireRule(Number.isInteger(targetSeat) && s.players[targetSeat]?.alive && targetSeat !== seat, '投票目标无效');
  const votes = [...s.votes, { seat, targetSeat }];
  if (votes.length < s.players.filter(p => p.alive).length) return { ...s, votes };

  const counts = s.players.map(() => 0);
  for (const v of votes) counts[v.targetSeat]++;
  const top = counts.flatMap((n, i) => n === Math.max(...counts) ? [i] : []);
  if (top.length > 1 && !s.isRevote) return { ...s, isRevote: true, votes: [] };
  const players = s.players.map(p => top.length === 1 && p.seat === top[0] ? { ...p, alive: false } : p);
  return { ...s, phase: 'round_result', votes, players, winner: checkWinner(players) };
}

export function advance(s: Game): Game {
  requireRule(s.phase === 'round_result', '尚未结束本轮');
  if (s.winner) return { ...s, phase: 'game_over' };
  return { ...s, round: s.round + 1, phase: 'describing', isRevote: false,
    currentPlayerSeat: s.players.find(p => p.alive)!.seat, descriptions: [], votes: [] };
}
