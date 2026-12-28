import type { PlayerState, Report, RoomState } from './types';

export type Statement = RoomState['descriptions'][number] & { player: PlayerState };

// The same rules apply to stored rounds and mock rooms. Use trim only to
// recognize timeouts, never on the text returned to the player.
export function statements(room: RoomState): Statement[] {
  const result: Statement[] = [];
  for (const d of room.descriptions) {
    const player = room.players.find(p => p.seat === d.seat);
    if (player && typeof d.content === 'string' && d.content.trim()) result.push({ ...d, player });
  }
  return result;
}

export function quote(d: Statement, tag: string): Report['quotes'][number] {
  return { seat: d.seat, name: d.player.name, text: d.content, tag };
}

export function selectQuotes(clues: Statement[], spy?: Statement, mvp?: Statement) {
  const picks: Statement[] = [];
  const guest = clues.find(d => !d.player.isBot);
  for (const d of [spy, mvp, guest, ...clues]) {
    if (!d || picks.some(p => p.seat === d.seat)) continue;
    picks.push(d);
    if (picks.length === 3) break;
  }
  // Two different rounds may have just one speaker. A second card must
  // still come from a second recorded statement.
  if (picks.length === 1) {
    const another = clues.find(d => d !== picks[0]);
    if (another) picks.push(another);
  }
  return picks.map(d => quote(d, d.player.role === 'undercover' ? '卧底自白' :
    d === mvp ? '最佳谜语人' : d.violation ? '危险发言' : '关键证词'));
}

export function silence(seats: number[], clues: Statement[]) {
  const missing = seats.filter(seat => !clues.some(c => c.seat === seat));
  return missing.length ? missing.map(n => (n + 1) + '号').join('、') + '卧底没有留下发言。' : '';
}

// Only the short citation in the analysis is excerpted. Quote cards always
// contain the entire stored description, including punctuation and spacing.
export function cite({ seat, content, hint, player, violation }: Statement & { hint?: string }) {
  let excerpt = '';
  for (const ch of content) {
    if (excerpt.length + ch.length > 22) break;
    excerpt += ch;
  }
  const detail = violation && player.word && content.includes(player.word) ? player.word : hint;
  if (detail && !excerpt.includes(detail)) excerpt = detail;
  return (seat + 1) + '号说「' + excerpt + '」';
}
