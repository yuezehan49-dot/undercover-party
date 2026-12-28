import type { GameClient, RoomConfig, RoomState } from './game-client';
import { clientView } from './room-view';

type Session = { code: string; token: string };
const key = 'undercover-party:seat';
const tabKey = 'undercover-party:tab-seat';
const expiryKey = 'undercover-party:room-expiry';
const expiryLifetime = 60_000;

// Bind the current document to one confirmed seat without persisting a second
// copy of the credential. The next seat in this tab invalidates any old notice.
function bindTab(code: string): string | undefined {
  try {
    const generation = code + ':' + crypto.getRandomValues(new Uint32Array(4)).join('-');
    sessionStorage.removeItem(expiryKey);
    sessionStorage.setItem(tabKey, generation);
    return generation;
  } catch { /* Storage can be disabled. Never block room entry. */ }
}

function stillExpired(code: string, generation: string) {
  // forget() has already removed only our own seat. A remaining or newly
  // written seat can belong to a different tab, even with the same room code.
  return sessionStorage.getItem(tabKey) === generation &&
    !localStorage.getItem(key + ':' + code) && !localStorage.getItem(key);
}

function signalExpiry(code: string, generation?: string) {
  try {
    if (generation && stillExpired(code, generation)) {
      sessionStorage.setItem(expiryKey, JSON.stringify({ code, generation, at: Date.now() }));
    }
  } catch { /* Navigation must still work if storage is unavailable. */ }
}

/** Consume only a recent, confirmed return from this tab's last live seat. */
export function consumeRoomExpiry(): string | null {
  try {
    const raw = sessionStorage.getItem(expiryKey);
    if (!raw) return null;
    sessionStorage.removeItem(expiryKey);
    const { code, generation, at } = JSON.parse(raw);
    if (typeof code !== 'string' || !/^\d{6}$/.test(code) ||
        typeof generation !== 'string' || !generation.startsWith(code + ':') ||
        !Number.isFinite(at) || Date.now() < at || Date.now() - at > expiryLifetime ||
        !stillExpired(code, generation)) return null;
    sessionStorage.removeItem(tabKey);
    return code;
  } catch { return null; }
}

function saved(code?: string): Session | undefined {
  try {
    const raw = (code && localStorage.getItem(key + ':' + code)) ?? localStorage.getItem(key);
    const s = JSON.parse(raw ?? 'null');
    if (s && /^\d{6}$/.test(s.code) && (!code || s.code === code) &&
      typeof s.token === 'string' && s.token) return s;
  } catch { /* Storage may be unavailable in private browsing. */ }
}

function remember(session: Session) {
  try {
    const data = JSON.stringify(session);
    localStorage.setItem(key, data);
    localStorage.setItem(key + ':' + session.code, data);
  } catch { /* Keep the current seat in memory when storage is unavailable. */ }
}

function forget(seat: Session) {
  // A different tab may already have replaced either entry with a new seat.
  for (const name of [key, key + ':' + seat.code]) {
    try {
      const current = JSON.parse(localStorage.getItem(name) ?? 'null');
      if (current?.code === seat.code && current.token === seat.token) localStorage.removeItem(name);
    } catch { /* Expire the in-memory session even without storage access. */ }
  }
}

export class HttpGameClient implements GameClient {
  private session?: Session;
  private generation?: string;
  private joining?: { code: string; pending: Promise<RoomState> };
  private listeners = new Set<(s: RoomState) => void>();
  private stop?: () => void;
  private sequence = 0;
  private last?: string;
  private mutations = 0;
  private finished = false;

  private async send(action: string, data?: unknown, code?: string): Promise<RoomState> {
    if (action !== 'state') this.mutations++;
    try { return await this.request(action, data, code); }
    finally { if (action !== 'state') this.mutations--; }
  }

  private async request(action: string, data?: unknown, code?: string, fresh = false): Promise<RoomState> {
    const entering = action === 'create' || action === 'join';
    if (!entering) {
      this.session ??= saved();
      if (!this.session) throw new Error('请先加入房间');
      code = this.session.code;
    }
    if (action !== 'create' && (!code || !/^\d{6}$/.test(code))) throw new Error('请输入六位房间码');
    const sequence = ++this.sequence;
    // An invite can also be a returning player's way back into an ongoing game.
    const restore = action === 'join' && !fresh
      ? (this.session?.code === code ? this.session : saved(code)) : undefined;
    // A subscription poll uses the same authenticated GET as a manual read.
    // Only the poll can hand a passive-return notice to the landing page.
    const operation = restore || action === 'poll' ? 'state' : action;
    const headers = new Headers({ 'Content-Type': 'application/json' });
    const seat = entering ? restore : this.session;
    if (seat) headers.set('X-Player-Token', seat.token);
    const res = await fetch('/api/rooms' + (code ? '/' + code + '/' + operation : ''), {
      method: operation === 'state' ? 'GET' : 'POST', headers, cache: 'no-store',
      signal: AbortSignal.timeout(operation === 'state' ? 12000 : 20000),
      body: operation === 'state' || data === undefined ? undefined : JSON.stringify(data),
    });
    // A timeout, network error or 5xx must never turn a reconnect into a new seat.
    if (restore && res.status === 401 && sequence === this.sequence) {
      return this.request(action, data, code, true);
    }
    const payload = await res.json();
    if (!res.ok) {
      if (sequence === this.sequence && seat && res.status === 404 && payload.error === '房间不存在') {
        this.expire(seat, action);
      }
      throw new Error(payload.error || '房间请求失败');
    }
    const state = clientView(payload);
    if (sequence !== this.sequence) return state;
    if (entering) {
      const token = restore?.token ?? res.headers.get('X-Player-Token');
      if (!token) throw new Error('未收到玩家凭证');
      this.stop?.();
      this.session = { code: state.roomCode, token };
      remember(this.session);
    }
    // Includes the first successful state read after a document reload.
    if (entering || this.last === undefined) this.generation = bindTab(state.roomCode);
    this.finished = state.phase === 'game_over';
    if (this.finished) this.stop?.();
    else this.watch();
    const snapshot = JSON.stringify(state);
    if (this.last !== snapshot) {
      this.last = snapshot;
      this.listeners.forEach(cb => cb(state));
    }
    return state;
  }

  private expire(seat: Session, action: string) {
    forget(seat);
    if (seat !== this.session) return;
    this.stop?.();
    this.session = undefined;
    const hadRoom = this.last !== undefined;
    this.last = undefined;
    // Cold links and rejected player actions show the UI's missing-room card.
    // Background state reads have no error listener to retire a mounted table.
    if ((action === 'state' || action === 'poll') && hadRoom && typeof window !== 'undefined' &&
        window.location.pathname.replace(/\/$/, '') === '/room/' + seat.code) {
      if (action === 'poll') signalExpiry(seat.code, this.generation);
      window.location.replace('/');
    }
    this.generation = undefined;
  }

  private watch() {
    if (this.finished || !this.session || this.stop || !this.listeners.size) return;
    const { code } = this.session;
    let active = true;
    let busy = false;
    const refresh = async () => {
      if (!active || busy || this.mutations || this.joining) return;
      busy = true;
      try { await this.request('poll'); } catch { /* Retry on the next poll. */ }
      finally { busy = false; }
    };
    const timer = setInterval(refresh, 3000);
    let remove: (() => void) | undefined;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (url && anon) {
      void import('@supabase/supabase-js').then(({ createClient }) => {
        if (!active) return;
        const db = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
        const channel = db.channel('room:' + code);
        remove = () => { void db.removeChannel(channel).catch(() => {}); };
        channel.on('broadcast', { event: 'changed' }, refresh).subscribe();
      }).catch(() => {
        // A channel that failed partway through subscription should not leak
        // a socket or interfere with the independent poll timer.
        remove?.();
        remove = undefined;
      });
    }
    this.stop = () => {
      active = false;
      clearInterval(timer);
      remove?.();
      this.stop = undefined;
    };
  }

  getState() { return this.joining?.pending ?? this.send('state'); }
  createRoom(name: string, config?: Partial<RoomConfig>) { return this.send('create', { name, config }); }
  joinRoom(code: string, name: string) {
    const room = code.trim();
    if (this.joining?.code === room) return this.joining.pending;
    const pending = this.send('join', { name }, room).finally(() => {
      if (this.joining?.pending === pending) this.joining = undefined;
    });
    this.joining = { code: room, pending };
    return pending;
  }
  startGame() { return this.send('start'); }
  submitDescription(content: string) { return this.send('describe', { content }); }
  vote(targetSeat: number) { return this.send('vote', { targetSeat }); }

  subscribe(cb: (s: RoomState) => void) {
    this.listeners.add(cb);
    this.watch();
    return () => {
      this.listeners.delete(cb);
      if (!this.listeners.size) this.stop?.();
    };
  }
}
