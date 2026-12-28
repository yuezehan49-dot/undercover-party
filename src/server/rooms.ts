import { createHash, randomBytes, randomInt } from 'node:crypto';
import { describe, join, lobby, requireRule, vote, type Game } from '../game/rules';
import type { RoomConfig, RoomState } from '../lib/types';
import { roomView as view } from '../lib/room-view';
import { begin, prepare, schedule, tick } from './driver';
import type { Room, Store } from './store';

const apiError = Symbol.for('undercover-party.ApiError');
export class ApiError extends Error {
  readonly [apiError] = true;

  constructor(readonly status: number, message: string) { super(message); }

  static is(error: unknown): error is ApiError {
    return typeof error === 'object' && error !== null && apiError in error;
  }
}

type Input = { name?: string; config?: Partial<RoomConfig>; content?: string; targetSeat?: number };
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export { view };

export class Rooms {
  private starting = new Set<string>();
  private prepared = new Map<string, { revision: number; text?: string }>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private ticking = new Map<string, Promise<void>>();

  constructor(private store: Store) {}

  private async read(code: string) {
    const room = await this.store.read(code);
    if (!room) throw new ApiError(404, '房间不存在');
    return room;
  }

  private arm({ state, revision }: Room) {
    const { game: { roomCode: code }, due } = state;
    this.prepared.delete(code);
    clearTimeout(this.timers.get(code));
    this.timers.delete(code);
    if (due === null) return;
    if (state.game.phase === 'describing') {
      const pending: { revision: number; text?: string } = { revision };
      this.prepared.set(code, pending);
      prepare(state, text => { pending.text = text; });
    }
    const timer = setTimeout(() => {
      this.timers.delete(code);
      void this.runDue(code).catch(() => { /* The next state request retries a missed timer. */ });
    }, Math.max(0, due - Date.now()));
    timer.unref?.();
    this.timers.set(code, timer);
  }

  private async write(room: Room, kind: string) {
    if (!await this.store.write(room, kind)) return false;
    this.arm({ ...room, revision: room.revision + 1 });
    return true;
  }

  private runDue(code: string) {
    const running = this.ticking.get(code);
    if (running) return running;
    const step = async () => {
      const room = await this.read(code);
      const s = room.state;
      if (s.due === null || s.due > Date.now()) return this.arm(room);
      const ready = this.prepared.get(code);
      const game = await tick(s, Date.now(), ready?.revision === room.revision ? ready.text : undefined);
      await this.write({ ...room, state: schedule(game, s) }, 'timer');
    };
    const promise = step().finally(() => this.ticking.delete(code));
    this.ticking.set(code, promise);
    return promise;
  }

  async enter(code: string | null, body: Input) {
    const token = randomBytes(32).toString('base64url');
    const name = body.name!;
    requireRule(typeof name === 'string' && name.trim(), '请填写昵称');
    let id: string | undefined;
    for (let attempt = 0; attempt < 8; attempt++) {
      const room = code ? await this.read(code) : null;
      if (room) requireRule(room.state.game.phase === 'lobby' &&
        room.state.game.players.length < room.state.game.config.totalPlayers, '房间已满或已开局');
      id ??= await this.store.playerId();
      const entrant = { id, name };
      const game = room ? join(room.state.game, entrant) :
        lobby(String(randomInt(100000, 1000000)), entrant, body.config);
      const next = { state: schedule(game, room?.state), revision: room?.revision ?? 0,
        credentials: { ...room?.credentials, [id]: digest(token) } };
      if (await this.write(next, room ? 'join' : 'create')) return { token, state: view(next.state.game, id) };
    }
    throw new ApiError(409, '请重试');
  }

  private async start(room: Room, playerId: string): Promise<RoomState> {
    const { game } = room.state;
    if (game.players[0].id !== playerId) throw new ApiError(403, '仅房主可以开局');
    if (this.starting.has(game.roomCode)) throw new ApiError(409, '正在发词，请稍候');
    this.starting.add(game.roomCode);
    try {
      const state = await begin(room.state);
      // Another worker or a late join can change the roster while the model runs.
      if (!await this.write({ ...room, state }, 'start')) {
        throw new ApiError(409, '房间状态已变化，请刷新后重试');
      }
      return view(state.game, playerId);
    } finally {
      this.starting.delete(game.roomCode);
    }
  }

  async act(code: string, token: string, action: string, body: Input): Promise<RoomState> {
    if (!token) throw new ApiError(401, '请先加入房间');
    const credential = digest(token);
    let initial: Game | undefined;
    for (let attempt = 0; attempt < 10; attempt++) {
      const room = await this.read(code);
      const s = room.state;
      const player = s.game.players.find(p => room.credentials[p.id] === credential);
      if (!player) throw new ApiError(401, '玩家凭证无效');
      // Concurrent votes can safely retry within a ballot, never across a
      // timeout, revote or round boundary.
      initial ??= s.game;
      if (action !== 'state' && (s.game.round !== initial.round || s.game.phase !== initial.phase ||
        s.game.isRevote !== initial.isRevote || s.game.currentPlayerSeat !== initial.currentPlayerSeat)) {
        throw new ApiError(409, '本次发言或投票已结束，请刷新牌桌');
      }
      if (s.due !== null && s.due <= Date.now()) {
        await this.runDue(code);
        continue;
      }
      if (action === 'state') {
        if (!this.timers.has(code)) this.arm(room);
        return view(s.game, player.id);
      }
      if (action === 'start') return this.start(room, player.id);
      let game: Game;
      if (action === 'describe') {
        requireRule(typeof body.content === 'string' && body.content.trim(), '描述不能为空');
        game = describe(s.game, player.seat, body.content);
      } else if (action === 'vote') {
        game = vote(s.game, player.seat, body.targetSeat!);
      } else throw new ApiError(404, '操作不存在');
      const state = schedule(game, s);
      if (await this.write({ ...room, state }, action)) return view(state.game, player.id);
    }
    throw new ApiError(409, '房间状态已变化，请重试');
  }
}
