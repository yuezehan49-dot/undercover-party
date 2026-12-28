export type Role = 'civilian' | 'undercover';
export type Phase =
  | 'lobby' | 'dealing' | 'describing' | 'voting' | 'round_result' | 'game_over';
export type Winner = 'civilian' | 'undercover' | null;

export interface RoomConfig {
  totalPlayers: number;      // 4–8，含 bot
  undercoverCount: number;   // 默认：totalPlayers >= 8 ? 2 : 1
  describeSeconds: number;   // 默认 45
  voteSeconds: number;       // 默认 30
}

export interface PlayerState {
  id: string;
  name: string;
  isBot: boolean;
  seat: number;
  alive: boolean;
  role: Role;                // 他人视角可脱敏，见 game-client
  word: string;              // 仅本人可见，他人视角为 undefined
  avatar: string;            // emoji，如 "🦊"
}

export interface RoomState {
  roomCode: string;
  phase: Phase;
  round: number;
  players: PlayerState[];
  currentPlayerSeat: number | null;
  descriptions: { seat: number; content: string; violation: boolean }[];
  votes: { seat: number; targetSeat: number }[];   // 当前轮
  winner: Winner;
  config: RoomConfig;
  report: Report | null;
  phaseEndsAt: number | null;   // 当前阶段服务端倒计时截止（epoch ms）；无计时阶段为 null
  isRevote: boolean;            // 当前投票是否为平票重投
  hostLine?: string;            // 主持串场吐槽 ≤20 字；空/缺省时 UI 隐藏（增补 2026-12-27，Codex 提议采纳）
}

export interface Report {
  undercoverSeats: number[];
  mvpSeat: number;           // 最佳谜语人
  suspiciousSeat: number;    // 最可疑
  summary: string;           // AI 复盘文本（中文，≤ 200 字）
  punchline: string;         // 金句 ≤30 字（截图转发点，毒舌不刻薄）
  quotes: {                  // 2–3 条玩家原话引用（必须来自本局真实描述）
    seat: number;
    name: string;
    text: string;
    tag: string;             // 如「最佳谜语人」「最像卧底发言」「最迷惑发言」「全场最佳」
  }[];
  undercoverTell: string;    // 点名卧底破绽，引用其原话，≤ 80 字
}
