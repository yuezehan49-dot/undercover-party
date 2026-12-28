import { randomInt, randomUUID } from 'node:crypto';
import { genBotDescription, genDeal, genReport, localClue } from '../ai';
import { personaNames } from '../ai/prompts';
import { bank } from '../ai/words';
import { advance, deal, describe, pendingVoters, start, violates, vote, type Game } from '../game/rules';
import { nextHostCue } from '../lib/host-lines';
import type { Snapshot } from './store';

export async function begin(previous: Snapshot): Promise<Snapshot> {
  const { game } = previous;
  const s = start(game, Array.from({ length: game.config.totalPlayers - game.players.length }, () => randomUUID()));
  const seats = s.players.map(p => p.seat);
  const spies = Array.from({ length: s.config.undercoverCount }, () => seats.splice(randomInt(seats.length), 1)[0]);
  const { words, hostLines } = await genDeal();
  return schedule(deal(s, words, spies), previous, Date.now(), hostLines);
}

function botTime(now: number, deadline: number) {
  return Math.min(deadline, now + randomInt(2000, 8001));
}

export function schedule(game: Game, previous?: Snapshot, now = Date.now(), hostLines = previous?.hostLines): Snapshot {
  // Legacy events stored bare strings. Never guess who said them.
  const history = (previous?.history ?? []).filter(d => typeof d !== 'string');
  if (previous && previous.game.round < game.round) {
    history.push(...previous.game.descriptions.filter(d => d.content.trim()));
  }
  const { hostLine, usedHostLines } = nextHostCue(game, previous, hostLines);
  const snapshot = (phaseEndsAt: number | null) => ({
    game: { ...game, phaseEndsAt, hostLine }, history, hostLines, usedHostLines,
  });
  if (game.phase === 'describing') {
    const deadline = now + game.config.describeSeconds * 1000;
    const bot = game.players[game.currentPlayerSeat!].isBot;
    return { ...snapshot(deadline), due: bot ? botTime(now, deadline) : deadline };
  }
  if (game.phase === 'voting') {
    const same = previous?.game.phase === 'voting' && previous.game.isRevote === game.isRevote;
    const deadline = same ? previous.game.phaseEndsAt! : now + game.config.voteSeconds * 1000;
    const ballotTimes: Record<number, number> = {};
    for (const p of pendingVoters(game)) {
      if (p.isBot) ballotTimes[p.seat] = same ? previous.ballotTimes![p.seat] : botTime(now, deadline);
    }
    return { ...snapshot(deadline), ballotTimes,
      due: Math.min(deadline, ...Object.values(ballotTimes)) };
  }
  return { ...snapshot(null), due: game.phase === 'round_result' ? now + 3500 : null };
}

function clueContext({ game, history }: Snapshot) {
  const speaker = game.players[game.currentPlayerSeat!];
  const prior = [...history.slice(-24), ...game.descriptions].map(d => d.content);
  const persona = personaNames[(speaker.seat - 1) % personaNames.length];
  return { speaker, prior, persona };
}

// Start model work during the simulated thinking delay. Never delay a turn past
// its scheduled time waiting for a completion; slow calls use a local clue.
export function prepare(state: Snapshot, onReady: (text: string) => void) {
  const { game } = state;
  if (game.phase !== 'describing' || !game.players[game.currentPlayerSeat!].isBot) return;
  const { speaker, prior, persona } = clueContext(state);
  void genBotDescription(speaker.word, prior, persona).then(onReady);
}

// A voter only uses its own word, public clues and the public list of living seats.
function chooseTarget(game: Game, seat: number) {
  const choices = game.players.filter(p => p.alive && p.seat !== seat);
  const word = game.players[seat].word;
  const row = bank.find(([, a, b]) => word === a || word === b);
  const otherHints = row ? (word === row[1] ? row[4] : row[3]).split('/') : [];
  const score = (target: number) => {
    const d = game.descriptions.find(clue => clue.seat === target);
    const suspicious = d && otherHints.some(hint => d.content.includes(hint));
    const weight = suspicious || d?.violation ? 5 : !d?.content ? 2 : 0;
    return weight + randomInt(8);
  };
  return choices.map(p => ({ seat: p.seat, score: score(p.seat) }))
    .sort((a, b) => b.score - a.score)[0].seat;
}

export async function tick(state: Snapshot, now = Date.now(), prepared?: string): Promise<Game> {
  const { game } = state;
  if (game.phase === 'round_result') {
    const next = advance(game);
    if (next.phase !== 'game_over') return next;
    const report = await genReport({ ...next, descriptions: [...state.history, ...next.descriptions] });
    return { ...next, report };
  }
  if (game.phase === 'describing') {
    const { speaker, prior, persona } = clueContext(state);
    if (!speaker.isBot) return describe(game, speaker.seat, '');
    const other = game.players.find(p => p.word !== speaker.word)?.word;
    const content = prepared && !violates(prepared, speaker.word, other) ?
      prepared : localClue(speaker.word, prior, persona);
    return describe(game, speaker.seat, content);
  }
  let next = game;
  for (const p of pendingVoters(game)) {
    const when = p.isBot ? state.ballotTimes![p.seat] : game.phaseEndsAt!;
    if (now >= when) next = vote(next, p.seat, chooseTarget(game, p.seat));
  }
  return next;
}
