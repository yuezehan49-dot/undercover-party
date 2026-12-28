import { cite, selectQuotes, silence, statements } from './report-evidence';
import type { PlayerState, Report, RoomConfig, RoomState } from './types';

export const mockClues = [
  '逛街时常常会顺手买一杯。', '我喜欢少冰三分糖。', '加点小料才有灵魂。',
  '早八全靠它续命。', '经常要插一根粗吸管。', '和闺蜜一起点很划算。',
  '隔着杯盖就能闻到香味。', '我最爱现磨的。',
];

export function mockRoom(name = '小鱼', config: Partial<RoomConfig> = {}): RoomState {
  const totalPlayers = config.totalPlayers ?? 6;
  const undercoverCount = config.undercoverCount ?? (totalPlayers === 8 ? 2 : 1);
  const spies = undercoverCount === 2 ? [3, totalPlayers - 1] : [3];
  const players: PlayerState[] = ['🐠','🐼','🐱','🦊','🐯','🐸','🐰','🦉']
    .slice(0, totalPlayers).map((avatar, seat) => ({
      id: 'mock-' + seat, name: [name,'圆圆','卷毛','阿橘','虎子','泡泡','小白','夜猫'][seat],
      isBot: seat !== 0, seat, alive: true, avatar,
      role: spies.includes(seat) ? 'undercover' : 'civilian',
      word: spies.includes(seat) ? '咖啡' : '奶茶',
    }));
  return {
    roomCode: '482916', phase: 'lobby', phaseEndsAt: null, isRevote: false, round: 0, players, currentPlayerSeat: null,
    descriptions: [], votes: [], winner: null, report: null,
    config: { describeSeconds: 45, voteSeconds: 30, ...config, totalPlayers, undercoverCount },
  };
}

// The mock plays a fixed case, but the guest's name and testimony are live.
export function mockReport(s: RoomState): Report {
  const undercoverSeats = s.players.filter(p => p.role === 'undercover').map(p => p.seat);
  const clues = statements(s);
  const spy = clues.find(d => d.player.role === 'undercover');
  const civilians = clues.filter(d => d.player.role === 'civilian');
  const mvp = civilians.find(d => d.seat === 4) ?? civilians.find(d => d.seat === 2) ?? civilians[0];
  const mvpSeat = mvp?.seat ?? spy?.seat ?? 0;
  const quotes = selectQuotes(clues, spy, mvp);
  const absent = silence(undercoverSeats, clues);
  const hasScript = (seat: number) => clues.some(d => d.seat === seat && d.content === mockClues[seat]);
  if (!spy || absent || !hasScript(1) || !hasScript(2) || !hasScript(mvpSeat) ||
    spy.content !== mockClues[spy.seat === 3 ? 3 : 7]) {
    return {
      undercoverSeats, mvpSeat, suspiciousSeat: spy?.seat ?? undercoverSeats[0], quotes,
      punchline: spy ? '少了一份口供，侦探多喝了一杯。' : '卧底把台词留白，侦探只好翻票根。',
      undercoverTell: spy ? cite(spy) + '这杯的来历，还得靠别的证词核对。' + absent : absent + '没有原话可供比对。',
      summary: clues.length < 2 ? '可核对的原话不足两条，卷宗只收录真实发言。' : '本局按实际发言归档，没说过的话不算证词。',
    };
  }
  const early = spy.seat === 3;
  return {
    undercoverSeats, mvpSeat, suspiciousSeat: spy.seat, quotes,
    punchline: early ? '别人点的是甜度，阿橘点的是生存率。' : '磨得够细了，还是让人喝出了破绽。',
    undercoverTell: (spy.seat + 1) + '号说「' + spy.content + '」' + (early
      ? '圆圆在挑甜度，卷毛在挑小料，只有这杯得负责叫人起床。'
      : '圆圆给杯子加冰，卷毛往里加料，这位却得先找台磨豆机。'),
    summary: '第' + s.round + '轮，平民破案。' + (mvpSeat === 4
      ? '虎子没报菜单，只递来一根粗吸管。它能吸得起小料，也能捞出卧底。'
      : '卷毛只提了一嘴小料，圆圆的三分糖就有了搭档。两份证词拼出了同一张订单。'),
  };
}

export const mockLobby = mockRoom();
export const mockDescribing: RoomState = {
  ...mockRoom(), round: 1, phase: 'describing', currentPlayerSeat: 2,
  descriptions: mockClues.slice(0, 2).map((content, seat) => ({ content, seat, violation: false })),
};
const finished: RoomState = {
  ...mockRoom(), round: 1, phase: 'game_over', winner: 'civilian',
  players: mockRoom().players.map(p => ({ ...p, alive: p.seat !== 3 })),
  descriptions: mockClues.slice(0, 6).map((content, seat) => ({ content, seat, violation: false })),
  votes: mockRoom().players.map(({ seat }) => ({ seat, targetSeat: seat === 3 ? 1 : 3 })),
};
export const mockGameOver: RoomState = { ...finished, report: mockReport(finished) };
