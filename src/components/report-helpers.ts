import type { Report, RoomState } from '@/lib/game-client';

export interface ReportQuote {
  seat: number;
  name: string;
  text: string;
  tag: string;
}

export type EnrichedReport = Report & {
  punchline?: string;
  quotes?: ReportQuote[];
  undercoverTell?: string;
};

export interface ResolvedDossier {
  punchline: string;
  quotes: ReportQuote[];
  undercoverTell: string;
  summary: string;
  undercoverSeats: number[];
  mvpSeat: number;
  suspiciousSeat: number;
}

/**
 * Resolves P3.5 Dossier fields (punchline / quotes / undercoverTell) from Report.
 * Uses real backend values whenever present, and derives grounded fallbacks from
 * actual room descriptions & players if an older/transitional payload omits them.
 */
export function resolveDossier(room: RoomState): ResolvedDossier {
  const report = room.report as EnrichedReport | null;
  const undercoverSeats =
    report?.undercoverSeats && report.undercoverSeats.length > 0
      ? report.undercoverSeats
      : room.players.filter((p) => p.role === 'undercover').map((p) => p.seat);
  const mvpSeat = report?.mvpSeat ?? room.players[0]?.seat ?? 0;
  const suspiciousSeat = report?.suspiciousSeat ?? undercoverSeats[0] ?? 0;

  const findPlayer = (seat: number) => room.players.find((p) => p.seat === seat);
  const ucPlayer = findPlayer(undercoverSeats[0] ?? suspiciousSeat);
  const ucName = ucPlayer ? `${ucPlayer.seat + 1}号 ${ucPlayer.name}` : '卧底';
  const mvpPlayer = findPlayer(mvpSeat);
  const mvpName = mvpPlayer ? `${mvpPlayer.seat + 1}号 ${mvpPlayer.name}` : '全场最佳';

  const summary =
    report?.summary?.trim() ||
    `第 ${Math.max(1, room.round)} 轮结案！${room.winner === 'civilian' ? '平民阵营识破破绽拿下胜利' : '卧底稳住节奏笑到最后'}。`;

  const punchline =
    report?.punchline?.trim() ||
    (room.winner === 'civilian'
      ? `第 ${Math.max(1, room.round)} 轮就该票你了，${ucName}，一句话直接露馅！`
      : `${ucName}影帝附体，全场硬是没听出破绽！`);

  const ucDesc = room.descriptions.find((d) => undercoverSeats.includes(d.seat));
  const undercoverTell =
    report?.undercoverTell?.trim() ||
    (ucDesc
      ? `${ucName}脱口而出「${ucDesc.content}」，与平民阵营的共同线索明显偏轨，成了破案关键突破口。`
      : `${ucName}在关键轮次的描述与大部队节奏脱节，引发全场集中怀疑。`);

  let quotes: ReportQuote[] = Array.isArray(report?.quotes)
    ? report.quotes.filter((q) => q && typeof q.text === 'string' && q.text.trim().length > 0)
    : [];

  // Fallback grounded ONLY in actual room.descriptions (never fabricated quotes)
  if (quotes.length === 0 && room.descriptions.length > 0) {
    const picked: ReportQuote[] = [];
    const usedSeats = new Set<number>();

    const tryAdd = (seat: number, tag: string) => {
      if (usedSeats.has(seat)) return;
      const d = room.descriptions.find((item) => item.seat === seat);
      const p = findPlayer(seat);
      if (d && p) {
        usedSeats.add(seat);
        picked.push({ seat: p.seat, name: p.name, text: d.content, tag });
      }
    };

    if (undercoverSeats[0] !== undefined) tryAdd(undercoverSeats[0], '最像卧底发言');
    tryAdd(mvpSeat, '最佳谜语人');
    tryAdd(suspiciousSeat, '最迷惑发言');

    for (const d of room.descriptions) {
      if (picked.length >= 2) break;
      if (!usedSeats.has(d.seat)) {
        const p = findPlayer(d.seat);
        if (p) {
          usedSeats.add(d.seat);
          picked.push({ seat: p.seat, name: p.name, text: d.content, tag: '关键证词' });
        }
      }
    }
    quotes = picked.slice(0, 3);
  }

  return {
    punchline,
    quotes,
    undercoverTell,
    summary,
    undercoverSeats,
    mvpSeat,
    suspiciousSeat,
  };
}

export function getQuoteTagTone(tag: string): string {
  if (/卧底|露馅|破绽|可疑|嫌疑/.test(tag)) {
    return 'bg-[var(--role-undercover-bg)] text-[var(--role-undercover)] border border-[var(--border-brand)]';
  }
  if (/最佳|谜语|MVP|全场|高光/.test(tag)) {
    return 'bg-[var(--brand-gold-soft)] text-[var(--brand-gold)] border border-[var(--border-gold)]';
  }
  if (/迷惑|离谱|反转|神/.test(tag)) {
    return 'bg-[var(--brand-violet-soft)] text-[var(--text-primary)] border border-[var(--border-default)]';
  }
  return 'bg-[var(--brand-mint-soft)] text-[var(--role-civilian)] border border-[var(--border-subtle)]';
}
