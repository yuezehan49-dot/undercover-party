import { HttpGameClient } from './http-client';
import { nextHostCue, type HostProgress } from './host-lines';
export { HttpGameClient };
export { consumeRoomExpiry } from './http-client';
import { mockClues, mockReport, mockRoom } from './mock-state';
import { clientView, roomView } from './room-view';
import type { RoomConfig, RoomState } from './types';
export type * from './types';
export { mockLobby, mockDescribing, mockGameOver } from './mock-state';

export interface GameClient {
  getState(): Promise<RoomState>;
  createRoom(name: string, config?: Partial<RoomConfig>): Promise<RoomState>;
  joinRoom(code: string, name: string): Promise<RoomState>;
  startGame(): Promise<RoomState>;
  submitDescription(content: string): Promise<RoomState>;
  vote(targetSeat: number): Promise<RoomState>;
  subscribe(cb: (s: RoomState) => void): () => void;
}

export class MockGameClient implements GameClient {
  private room: RoomState;
  private hostProgress?: HostProgress;
  private history: RoomState['descriptions'] = [];
  private listeners = new Set<(s: RoomState) => void>();
  private timer?: ReturnType<typeof setTimeout>;

  constructor(initial = mockRoom()) {
    this.room = structuredClone(initial);
  }

  private snapshot() {
    const { hostLine, usedHostLines } = nextHostCue(this.room, this.hostProgress);
    const game = { ...this.room, hostLine };
    this.hostProgress = { game, usedHostLines };
    const state = roomView(game, this.room.players[0].id);
    return structuredClone(clientView(state));
  }

  private publish() {
    const snapshot = this.snapshot();
    for (const cb of this.listeners) cb(structuredClone(snapshot));
    return snapshot;
  }

  async getState() { return this.snapshot(); }

  async createRoom(name: string, config?: Partial<RoomConfig>) {
    clearTimeout(this.timer);
    this.hostProgress = undefined;
    this.history = [];
    this.room = mockRoom(name, config);
    return this.publish();
  }

  async joinRoom(code: string, name: string) {
    clearTimeout(this.timer);
    this.hostProgress = undefined;
    this.history = [];
    this.room = { ...mockRoom(name), roomCode: code };
    return this.publish();
  }

  async startGame() {
    if (this.room.phase !== 'lobby') throw new Error('游戏已开始');
    this.room = { ...this.room, phase: 'describing', round: 1, phaseEndsAt: Date.now() + this.room.config.describeSeconds * 1000, currentPlayerSeat: 0 };
    return this.publish();
  }

  private nextBot() {
    const s = this.room;
    const seat = s.players.find(p => p.alive && !s.descriptions.some(d => d.seat === p.seat))?.seat;
    s.currentPlayerSeat = seat ?? null;
    s.phaseEndsAt = Date.now() + 1000 * (seat === undefined ? s.config.voteSeconds : s.config.describeSeconds);
    if (seat === undefined) s.phase = 'voting';
    else this.timer = setTimeout(() => {
      const content = s.players[seat].role === 'undercover' && seat !== 3 ? mockClues[7] : mockClues[seat];
      s.descriptions.push({ seat, content, violation: false });
      this.nextBot();
      this.publish();
    }, 700);
  }

  async submitDescription(content: string) {
    const s = this.room;
    if (s.phase !== 'describing' || s.currentPlayerSeat !== 0) throw new Error('未轮到你发言');
    s.descriptions.push({ seat: 0, content, violation: /奶茶|咖啡/.test(content) });
    this.nextBot();
    return this.publish();
  }

  async vote(targetSeat: number) {
    const s = this.room;
    const bots = s.players.filter(p => p.alive && p.isBot);
    if (s.phase !== 'voting' || !bots.some(p => p.seat === targetSeat)) throw new Error('无法投票');
    const out = bots.find(p => p.role === 'undercover')!;
    s.votes = [{ seat: 0, targetSeat }, ...bots.map(({ seat }) => ({
      seat, targetSeat: seat === out.seat ? 0 : out.seat,
    }))];
    out.alive = false;
    s.phase = 'round_result';
    s.phaseEndsAt = null;
    this.timer = setTimeout(() => {
      if (bots.some(p => p.alive && p.role === 'undercover')) {
        this.history.push(...s.descriptions);
        this.room = { ...s, round: s.round + 1, phaseEndsAt: Date.now() + s.config.describeSeconds * 1000, phase: 'describing', currentPlayerSeat: 0,
          descriptions: [], votes: [] };
      } else {
        s.phase = 'game_over';
        s.winner = 'civilian';
        s.report = mockReport({ ...s, descriptions: [...s.descriptions, ...this.history] });
      }
      this.publish();
    }, 1200);
    return this.publish();
  }

  subscribe(cb: (s: RoomState) => void) {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  }
}

export function createGameClient(): GameClient {
  return process.env.NEXT_PUBLIC_USE_MOCK === '1' ? new MockGameClient() : new HttpGameClient();
}
export const gameClient = createGameClient();
