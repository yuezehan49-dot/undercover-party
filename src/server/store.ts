import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { Game } from '../game/rules';
import type { HostLines } from '../lib/host-lines';

export interface Snapshot {
  game: Game;
  due: number | null;
  // Private evidence from completed rounds. The public game only shows this round.
  history: Game['descriptions'];
  hostLines?: HostLines;
  usedHostLines?: string[];
  ballotTimes?: Record<number, number>;
}

export interface Room {
  revision: number;
  state: Snapshot;
  credentials: Record<string, string>;
}

export interface Store {
  playerId(): Promise<string>;
  read(code: string): Promise<Room | null>;
  // Compare-and-swap against the supplied revision, incrementing on success.
  write(room: Room, kind: string): Promise<boolean>;
}

export class MemoryStore implements Store {
  private readonly rooms = new Map<string, Room>();
  async playerId() { return randomUUID(); }
  async read(code: string) { return this.rooms.get(code) ?? null; }
  async write(room: Room) {
    const code = room.state.game.roomCode;
    if ((this.rooms.get(code)?.revision ?? 0) !== room.revision) return false;
    this.rooms.set(code, { ...room, revision: room.revision + 1 });
    return true;
  }
}

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

export function createStore(): Store {
  const { SUPABASE_URL: url, SUPABASE_ANON_KEY: anon, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
  if (!url && !anon && !key) return new MemoryStore();
  if (!url || !anon || !key) throw new Error('Supabase configuration is incomplete');
  const db = createClient(url, key, options);
  return {
    async playerId() {
      // One anonymous principal per seat. The API issues a separate room-scoped bearer token.
      const { data, error } = await createClient(url, anon, options).auth.signInAnonymously();
      if (error || !data.user) throw new Error('Anonymous sign-in failed');
      return data.user.id;
    },
    async read(code) {
      const { data, error } = await db.rpc('read_room', { p_code: code });
      if (error) throw error;
      return data as Room | null;
    },
    async write({ revision, state, credentials }, kind) {
      const { data, error } = await db.rpc('write_room', {
        p_expected: revision, p_kind: kind, p_state: state, p_credentials: credentials,
      });
      if (error) throw error;
      if (!data) return false;
      // Broadcast only an invalidation. Each recipient must re-fetch their own view.
      const channel = db.channel('room:' + state.game.roomCode);
      try {
        await channel.httpSend('changed', { revision: revision + 1 }, { timeout: 1000 });
      } catch {
        // Clients also poll. A failed notification cannot roll back a committed move.
      } finally { await db.removeChannel(channel).catch(() => {}); }
      return true;
    },
  };
}
