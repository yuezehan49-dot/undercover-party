import type { Phase, RoomState } from './types';

type Stage = Phase | 'revote';
export type HostLines = Partial<Record<Stage, string>>;

// Keep the on-stage lines separate from the detective's post-game word clues.
// The shared reserve is safe to use at any stage of a particularly long game.
export const hostLinePool: Record<Stage | 'shared', readonly string[]> = {
  lobby: ['先入座，演技一会儿查。'],
  dealing: ['请收好词，也收好表情。'],
  describing: [
    '说得太明白，可就没悬念了。',
    '换条线索，别让嘴走老路。',
    '再说一句，看看谁先圆不回去。',
    '话说七分，留三分给侦探。',
    '请让线索露个脸，答案先别来。',
    '各位演员，台词请自己编。',
    '说个特点，别把谜底也捎上。',
    '从生活里找个小细节吧。',
    '这回听听谁最会打比方。',
    '一句话的戏，别演成连续剧。',
    '说点具体的，让猜的人有活干。',
    '大胆开口，小心交底。',
    '这一圈，听听谁的角度最刁钻。',
    '挑个小习惯，说不定能破案。',
    '先想好再说，嘴可没有撤回键。',
    '这句要是太稳，也挺可疑。',
    '来点新鲜的，别只给上句点头。',
    '开口之前，先把答案藏好。',
    '请把谜面端上桌，谜底留后厨。',
    '打个比方，考考邻座的耳朵。',
    '说到刚好让同伴听懂就行。',
    '这回试试只讲一个画面。',
    '给个生活场景，别报大名。',
    '下一份证词，谁来开个好头？',
  ],
  voting: [
    '刚才拼口才，现在拼眼光。',
    '直觉交卷，友情暂停三秒。',
    '证词听完了，轮到手指表态。',
    '想好了吗？票箱可在等你。',
    '听了这么久，哪句最不对劲？',
    '把怀疑写进票里吧。',
    '谁把话说圆了，却没说对？',
    '现在轮到沉默的选票发言。',
    '票箱开门，欢迎直觉入场。',
    '别光看表情，回想一下原话。',
    '这一票，给最让你挠头的那位。',
    '耳朵负责听，手指负责推理。',
    '哪两句最难拼到一块儿？',
    '把刚才那点犹豫投出去。',
    '让选票替你问个为什么。',
    '心里有名字了？可以投了。',
    '证词暂时封存，请各位落票。',
    '破绽藏在哪句？投票见。',
    '这次相信直觉，还是相信细节？',
    '挑出那句听着有点歪的。',
    '大家都像自己人？这票难了。',
    '翻翻发言记录，再下手也不迟。',
    '请给你的推理签个名。',
    '本桌侦探们，该交答卷了。',
  ],
  revote: [
    '默契用错地方了，再投一次！',
    '票数打成平手，再想想？',
    '这票平得真巧，请再投一回。',
    '两边都不让，票箱要加班了。',
    '平票加赛，谁要改主意？',
    '怀疑也能打平，再给一次机会。',
    '刚才没分出来，再听听直觉。',
    '票箱说太整齐了，请重来。',
    '这次平手，下一票可就难说了。',
    '再投一遍，看看谁先动摇。',
    '平局刚好够再想一遍。',
    '选票撞车，麻烦各位再走一趟。',
    '又到了考验第二直觉的时候。',
    '票数齐步走，再来一次自由发挥。',
    '平票了，翻翻刚才那几句吧。',
    '第一遍没结论，请再交一次卷。',
    '票箱申请重数，请大家重新投。',
    '谁都没说服谁？再投一轮！',
  ],
  round_result: [
    '票箱开口了，听听它怎么说。',
    '这轮的戏，票数来收尾。',
    '揭票时间，表情先借我看看。',
    '这一轮，谁的直觉最灵？',
    '票数亮相，猜得准吗？',
    '选票到齐，来对个答案。',
    '本轮收工，先看票往哪儿跑。',
    '台词说完了，票数还有话说。',
    '这份成绩单，可没人能改了。',
    '来看看大家的怀疑有多一致。',
    '看清票型，别急着下结论。',
    '数完了，跟你想的一样吗？',
    '选票排好队了，请查收。',
    '这一轮的悬念，交给计票员。',
    '票箱揭晓，心跳先别抢戏。',
    '各位的直觉，已经统计完毕。',
    '谜面各不同，票数可算清了。',
    '看看谁和你想到一块儿去了。',
    '本轮票数到账，欢迎对账。',
    '证词先放一边，看数字说话。',
    '选票翻面，轮到表情说话。',
    '判完这一轮，给推理打个分。',
    '这一桌的心思，都在票里了。',
    '先看票数，再决定要不要惊讶。',
  ],
  game_over: ['演出谢幕，侦探来拆台了。', '全员卸妆，侦探来交卷了。'],
  shared: [
    '别眨眼，细节可不等人。',
    '桌上很安静，脑子里挺热闹。',
    '这桌人的心思，够写一出戏。',
    '侦探的小本本又翻了一页。',
    '别急，推理也需要喘口气。',
    '这场戏，连停顿都值得琢磨。',
    '今天这桌，个个都有两把刷子。',
    '越想越有道理，也越想越奇怪。',
    '有时候，直觉比台词跑得快。',
    '大家的表情比剧情还精彩。',
    '谁先笑场，谁就多份嫌疑。',
    '这桌要是拍成戏，谁来当导演？',
    '听懂一句容易，串起来可难了。',
    '侦探扶了扶眼镜，继续观察。',
    '我先喝口水，你们接着推理。',
    '这么多心眼，桌子快坐不下了。',
  ],
};

type PhaseView = Pick<RoomState, 'phase' | 'round' | 'isRevote' | 'hostLine'>;
export type HostProgress = { game: PhaseView; usedHostLines?: string[] };

function stage(s: PhaseView): Stage {
  return s.phase === 'voting' && s.isRevote ? 'revote' : s.phase;
}

// An AI suggestion and a template differing only in punctuation are one joke.
const key = (line: string) => line.normalize('NFKC').replace(/[\s\p{P}]/gu, '');

export function hostLine(s: RoomState, lines?: HostLines, used: readonly string[] = []): string {
  const seen = new Set(used.map(key));
  const available = (line: string) => line.length <= 20 && !!key(line) && !seen.has(key(line)) &&
    !s.players.some(p => p.word && line.includes(p.word));
  const ai = lines?.[stage(s)];
  if (ai && available(ai)) return ai;

  // Vary the starting point by room, but let the recorded history decide
  // what can actually be said. Exhaustion hides the optional row.
  for (const pool of [hostLinePool[stage(s)], hostLinePool.shared]) {
    const offset = (Number(s.roomCode) || 0) + Math.max(0, s.round - 1);
    for (let i = 0; i < pool.length; i++) {
      const line = pool[(offset + i) % pool.length];
      if (available(line)) return line;
    }
  }
  return '';
}

export function nextHostCue(game: RoomState, previous?: HostProgress, lines?: HostLines) {
  const last = previous?.game;
  // Rooms saved before the history existed still know their current line.
  const used = previous?.usedHostLines ?? (last?.hostLine ? [last.hostLine] : []);
  if (last?.hostLine !== undefined && last.round === game.round && stage(last) === stage(game)) {
    return { hostLine: last.hostLine, usedHostLines: used };
  }
  const line = hostLine(game, lines, used);
  return { hostLine: line, usedHostLines: line ? [...used, line] : used };
}
