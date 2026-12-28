import { cite, quote, selectQuotes, silence, statements, type Statement } from '../lib/report-evidence';
import type { Report, RoomState } from '../lib/types';
import { caseNotes } from './case-notes';
import { prompts } from './prompts';
import { generate } from './provider';
import { bank } from './words';

type Clue = Statement & { hint?: string };
type Quote = Report['quotes'][number];

function sentence(clue: Clue) {
  const line = cite(clue);
  return /[。！？!?]」$/.test(line) ? line : line + '。';
}

function evidence(s: RoomState) {
  const clues: Clue[] = statements(s);
  for (const d of clues) {
    const row = bank.find(([, a, b]) => [a,b].includes(d.player.word));
    const hints = row && (d.player.word === row[1] ? row[3] : row[4]).split('/');
    d.hint = hints?.find(h => d.content.includes(h));
  }
  // Prefer revealing details from earlier rounds over a generic last line.
  return clues.sort((a, b) => Number(!!b.hint) - Number(!!a.hint) ||
    Number(a.violation) - Number(b.violation));
}

function verdict(s: RoomState, top: number, counts: number[], clues: Clue[]) {
  const won = s.winner === 'civilian';
  const result = '第' + s.round + '轮，' + (won ? '平民破案。' : '卧底胜出。');
  const runnerUp = Math.max(...counts.filter((_, seat) => seat !== top));
  const margin = counts[top] - runnerUp;
  const tally = margin > 0 ? '末轮' + s.votes.length + '票里，' + counts[top] + '票指向' + (top + 1) +
    '号，' + (margin === 1 ? '只领先一票，' : '') + (won ? '最后一名卧底交出了工牌。' : '出局的却是平民。') : '';
  if (clues.length < 2) return result + tally + '能核对的原话不足两条，侦探只收录现场留下的证词。';
  if (clues.every(c => c.player.role !== 'undercover')) return result + tally + '卧底全程沉默，侦探只能翻票根。';
  const hostVote = s.votes.find(v => v.seat === 0);
  if (!hostVote || margin <= 0) return result + tally + '回看开场的线索，结局早就有了伏笔。';
  const target = hostVote.targetSeat;
  const vote = '1号的票投给了' + (target + 1) + '号，';
  const comment = s.players[0].role === 'undercover' ?
    (won ? '这张票也没能扭转局面。' : '这一票过后，卧底席还留着人。') :
    s.players[target].role === 'undercover' ?
      (won ? '这一票正中靶心。' : '方向猜对了，可惜票数没跟上。') :
      (won ? '差点替卧底打了掩护。' : '这张票给卧底打了掩护。');
  return result + tally + vote + comment;
}

function explain(spy: Clue, other: Clue | undefined, clues: Clue[], contrast?: string) {
  const opening = sentence(spy);
  if (spy.violation) return opening + '这句触发了泄词提醒，谜面里差点连答案都印上了。';
  const copy = clues.find(c => c.seat !== spy.seat && c.content === spy.content);
  if (copy) return opening + '和' + (copy.seat + 1) + '号一字不差。两张嘴只交了一份证词，值得重听。';
  if (!other) return opening + '缺一份平民证词来对照，没法单靠这一句定案。';
  if (contrast && spy.hint && other.hint) return opening + sentence(other) + contrast;
  if (spy.content.length < 4 || /见过|很常见|知道|都熟|不冷门/.test(spy.content)) {
    return opening + '换个题目也说得通，最安全的部分恰好最可疑。';
  }
  return opening + sentence(other) + '两句各自都通，拼在一起却像在说两样东西。';
}

function local(s: RoomState, clues: Clue[], undercoverSeats: number[], absent: string): Report {
  const counts = s.players.map(() => 0);
  for (const v of s.votes) counts[v.targetSeat]++;
  const suspiciousSeat = counts.indexOf(Math.max(...counts));
  const spy = clues.find(c => c.player.role === 'undercover');
  const civilians = clues.filter(c => c.player.role === 'civilian');
  const pair = bank.find(([, a, b]) => (a === spy?.player.word && b === civilians[0]?.player.word) ||
    (b === spy?.player.word && a === civilians[0]?.player.word));
  const notes = pair && caseNotes[pair[1]];
  const mvp = civilians.find(c => c.hint && !c.violation) ??
    civilians.find(c => !c.violation) ?? civilians[0] ?? spy;
  const mvpSeat = mvp?.seat ?? s.players.find(p => p.alive)!.seat;
  const quotes = selectQuotes(clues, spy, mvp);
  const civilianWin = s.winner === 'civilian';
  const summary = verdict(s, suspiciousSeat, counts, clues);
  const punchline = !spy ? '卧底把台词留白，大家替他写满了推理。' :
    notes?.[0] ?? (civilianWin ? '卧底藏了整张脸，偏偏忘了藏嘴。' : '破绽坐在桌上，选票绕了个弯。');
  let undercoverTell = absent + '侦探只能从选票里找线索。';
  if (spy) {
    const other = mvp === spy ? undefined : mvp;
    undercoverTell = explain(spy, other, clues, notes?.[1]);
    // For a long pair of citations, keep the spy's words and the contrast,
    // leaving room for the other spy's explicit silence notice.
    if (undercoverTell.length + absent.length > 80) {
      undercoverTell = sentence(spy) + (spy.hint && other?.hint && notes ? notes[1] : '这句和另一边的线索对不上。');
    }
    undercoverTell += absent;
  }
  return { undercoverSeats, mvpSeat, suspiciousSeat, summary, punchline, quotes, undercoverTell };
}

function prose(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max && /\p{Script=Han}/u.test(value) &&
    !/[\r\n「」『』“”‘’"'{}]|傻[子逼]|蠢货|废物|智障|白痴|脑残|笨蛋/.test(value);
}

export async function genReport(s: RoomState): Promise<Report> {
  const clues = evidence(s);
  const undercoverSeats = s.players.filter(p => p.role === 'undercover').map(p => p.seat);
  const absent = silence(undercoverSeats, clues);
  const fallback = local(s, clues, undercoverSeats, absent);
  // One authentic candidate per seat keeps the model's output small and
  // unambiguous. It supplies tags, never the actual text or the player's name.
  const candidates = clues.filter((d, i) => clues.findIndex(c => c.seat === d.seat) === i);
  const spy = candidates.find(c => c.player.role === 'undercover');
  if (!spy || absent || !candidates.some(c => c.player.role === 'civilian')) return fallback;
  const opening = cite(spy);
  const guest = s.players.filter(p => !p.isBot).length === 1 ? candidates.find(c => !c.player.isBot) : undefined;
  const { winner, round, votes } = s;
  const result = await generate({ system: prompts.report, maxTokens: 400, input: {
    winner, round, votes, undercoverSeats: fallback.undercoverSeats, opening, spySeat: spy.seat, guestSeat: guest?.seat,
    descriptions: candidates.map(({ seat, content, violation }) => ({ seat, content, violation })),
  } });
  if (!result) return fallback;
  try {
    const data = JSON.parse(result);
    const seatOk = (n: number) => s.players.some(p => p.seat === n);
    if (!seatOk(data.mvpSeat) || !seatOk(data.suspiciousSeat) ||
      JSON.stringify(data.undercoverSeats) !== JSON.stringify(fallback.undercoverSeats) ||
      !prose(data.summary, 200) || !prose(data.punchline, 30) ||
      typeof data.undercoverTell !== 'string' || data.undercoverTell.length > 80 ||
      !data.undercoverTell.startsWith(opening) || !prose(data.undercoverTell.slice(opening.length), 80) ||
      !Array.isArray(data.quotes) || ![2,3].includes(data.quotes.length)) return fallback;

    const quotes: Quote[] = [];
    for (const q of data.quotes) {
      const c = candidates.find(d => d.seat === q.seat);
      if (!c || quotes.some(item => item.seat === q.seat) || !prose(q.tag, 10) ||
        ('text' in q && q.text !== c.content) || ('name' in q && q.name !== c.player.name)) return fallback;
      quotes.push(quote(c, q.tag.trim()));
    }
    if (!quotes.some(q => q.seat === spy.seat)) return fallback;
    // Give the solo player's real line a place on the card even when the
    // model picked only bots. Preserve both the tell and the MVP if present.
    if (guest && !quotes.some(q => q.seat === guest.seat)) {
      const index = quotes.length === 2 ? 2 : quotes.findIndex(q => q.seat !== spy.seat && q.seat !== data.mvpSeat);
      quotes[index] = quote(guest, '关键证词');
    }
    return { undercoverSeats: fallback.undercoverSeats, mvpSeat: data.mvpSeat, suspiciousSeat: data.suspiciousSeat,
      summary: data.summary.trim(), punchline: data.punchline.trim(), quotes, undercoverTell: data.undercoverTell.trim() };
  } catch { return fallback; }
}
