// No browser, server or actual storage. Exercise the provider callbacks used by
// LandingView and RoomClientShell, with the HTTP fixture from http-recovery.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GameProvider, useGame } from '../src/components/GameProvider';
import { consumeRoomExpiry, HttpGameClient } from '../src/lib/game-client';
import { mockLobby } from '../src/lib/mock-state';
import { Rooms } from '../src/server/rooms';
import { MemoryStore } from '../src/server/store';

const prefs = { playSound: vi.fn(), showToast: vi.fn() };
let client: HttpGameClient;
vi.mock('../src/components/PreferencesProvider', () => ({ usePreferences: () => prefs }));
vi.mock('@/lib/game-client', () => ({
  get gameClient() { return client; },
  consumeRoomExpiry: () => consumeRoomExpiry(),
}));

const ui = 'undercover_session_v1';
const seat = 'undercover-party:seat';
const notice = 'undercover-party:room-expiry';
const old = '123456';
const fresh = '654321';
const origin = 'https://game.invalid';
const roomUrl = origin + '/room/' + old;
const request = vi.fn();
let root: Root;
let game: ReturnType<typeof useGame>;

// A null-rendering child uses real React state, refs, subscriptions and effects.
// The event target is only a mount point. No HTML, browser or network is needed.
function Probe() {
  game = useGame();
  return null;
}

function storage() {
  const entries = new Map<string, string>();
  return {
    getItem: (k: string) => entries.get(k) ?? null,
    setItem: (k: string, v: string) => entries.set(k, v),
    removeItem: (k: string) => entries.delete(k),
  };
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
  vi.stubGlobal('fetch', request.mockReset());
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('navigator', { onLine: true });
  const location = { origin, pathname: '/', replace: vi.fn() };
  const doc = Object.assign(new EventTarget(), { nodeType: 9, referrer: roomUrl });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    document, location, HTMLIFrameElement: class {}, localStorage, sessionStorage,
  }));
  vi.stubGlobal('location', location);
  await mount();
});

async function mount() {
  client = new HttpGameClient();
  const host = Object.assign(new EventTarget(), {
    nodeType: 1, tagName: 'DIV', ownerDocument: document, namespaceURI: 'http://www.w3.org/1999/xhtml',
  });
  root = createRoot(host as unknown as HTMLElement);
  await act(async () => root.render(createElement(GameProvider, { children: createElement(Probe) })));
}

async function returnHome() {
  window.dispatchEvent(new Event('pagehide'));
  await act(async () => root.unmount());
  window.location.pathname = '/';
  await mount();
  await landing();
}

afterEach(async () => {
  await act(async () => root.unmount());
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function reply(code: string, token?: string) {
  return Response.json({ ...mockLobby, roomCode: code }, {
    headers: token ? { 'X-Player-Token': token } : {},
  });
}

async function openFirst() {
  window.location.pathname = '/room/' + old;
  request.mockResolvedValueOnce(reply(old, 'fake-first'));
  await act(async () => { await client.createRoom('甲'); });
  expect(snapshot(old).every(Boolean)).toBe(true);
  expect(localStorage.getItem(ui)).toContain(old);
  return client;
}

// A different HTTP client shares localStorage, with its own provider's UI entry.
async function replaceFromOtherTab(code: string) {
  const firstTab = sessionStorage;
  const otherTab = storage();
  try {
    vi.stubGlobal('sessionStorage', otherTab);
    Object.assign(window, { sessionStorage: otherTab });
    request.mockResolvedValueOnce(reply(code, 'fake-second'));
    await new HttpGameClient().createRoom('乙');
    localStorage.setItem(ui, JSON.stringify({ roomCode: code, playerName: '乙' }));
    expect(consumeRoomExpiry()).toBeNull();
  } finally {
    vi.stubGlobal('sessionStorage', firstTab);
    Object.assign(window, { sessionStorage: firstTab });
  }
  const stored = snapshot(code);
  expect(stored.slice(1).every(raw => raw?.includes('fake-second'))).toBe(true);
  return stored;
}

function snapshot(code: string) {
  return [ui, seat, seat + ':' + code].map(k => localStorage.getItem(k));
}

async function landing() {
  await act(async () => { await game.checkPassiveReturn(); });
}

it('A: a valid room and matching same-origin referrer do not imply expiry', async () => {
  await openFirst();
  const before = snapshot(old);
  request.mockImplementation(() => Promise.resolve(reply(old)));
  await expect(client.getState()).resolves.toMatchObject({ roomCode: old });
  await returnHome();
  expect.soft(game.passiveExpiredRoom).toBeNull();
  expect.soft(prefs.showToast).not.toHaveBeenCalled();
  expect(snapshot(old)).toEqual(before);
});

it('A: direct home visit without referrer preserves an active room', async () => {
  await openFirst();
  const before = snapshot(old);
  Object.assign(document, { referrer: '' });
  await returnHome();
  expect(game.passiveExpiredRoom).toBeNull();
  expect(prefs.showToast).not.toHaveBeenCalled();
  expect(snapshot(old)).toEqual(before);
});

it('A: the room header home button exits the view without discarding a valid session', async () => {
  await openFirst();
  const before = snapshot(old);
  await act(async () => game.leaveRoom());
  window.location.pathname = '/';
  await landing();
  expect(game.room).toBeNull();
  expect(game.passiveExpiredRoom).toBeNull();
  expect(prefs.showToast).not.toHaveBeenCalled();
  expect(snapshot(old)).toEqual(before);
});

function holdResponse() {
  const pending = Promise.withResolvers<Response>();
  request.mockReturnValueOnce(pending.promise);
  return pending;
}

const missing = () => Response.json({ error: '房间不存在' }, { status: 404 });

it('B: a late 404 for tab one cannot delete the new room of tab two', async () => {
  const tabOne = await openFirst();
  const pending = holdResponse();
  const reading = tabOne.getState();
  const before = await replaceFromOtherTab(fresh);
  pending.resolve(missing());
  await expect(reading).rejects.toThrow('房间不存在');
  expect(window.location.replace).toHaveBeenCalledWith('/');
  expect(localStorage.getItem(seat + ':' + old)).toBeNull();
  expect(snapshot(fresh)).toEqual(before);
  await returnHome();
  expect(game.passiveExpiredRoom).not.toBe(fresh);
  expect(snapshot(fresh)).toEqual(before);
});

it('positive control: one confirmed passive expiry can surface once and clear its own stale entry', async () => {
  await openFirst();
  request.mockResolvedValueOnce(missing());
  await vi.advanceTimersByTimeAsync(3000);
  expect(request.mock.calls.at(-1)?.[0]).toBe('/api/rooms/' + old + '/state');
  expect(window.location.replace).toHaveBeenCalledWith('/');
  expect(JSON.parse(sessionStorage.getItem(notice) ?? 'null')).toEqual({
    code: old, generation: expect.stringMatching(/^123456:\d+(-\d+){3}$/), at: Date.now(),
  });
  // The confirmed event, not a referrer or a second HTTP probe, explains this return.
  Object.assign(document, { referrer: '' });
  await returnHome();
  expect(game.passiveExpiredRoom).toBe(old);
  expect(consumeRoomExpiry()).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
  expect(snapshot(old)).toEqual([null, null, null]);
  await act(async () => game.dismissPassiveExpiredRoom());
  await landing();
  expect(game.passiveExpiredRoom).toBeNull();
  await returnHome();
  expect(game.passiveExpiredRoom).toBeNull();
});

it('A: missing seat keys alone are not proof that an active room has expired', async () => {
  const tab = await openFirst();
  localStorage.removeItem(seat);
  localStorage.removeItem(seat + ':' + old);
  const before = snapshot(old);
  request.mockImplementation(() => Promise.resolve(reply(old)));
  await expect(tab.getState()).resolves.toMatchObject({ roomCode: old });
  expect(sessionStorage.getItem(notice)).toBeNull();
  await returnHome();
  expect.soft(game.passiveExpiredRoom).toBeNull();
  expect.soft(prefs.showToast).not.toHaveBeenCalled();
  expect(snapshot(old)).toEqual(before);
});

it.each([fresh, old])('B: a late action 404 cannot clear a replacement session for %s', async code => {
  await openFirst();
  const pending = holdResponse();
  let before: ReturnType<typeof snapshot> = [];
  await act(async () => {
    const voting = game.castVote(1);
    before = await replaceFromOtherTab(code);
    pending.resolve(missing());
    await voting;
  });
  expect(game.error).toContain('房间不存在');
  expect(window.location.replace).not.toHaveBeenCalled();
  expect(consumeRoomExpiry()).toBeNull();
  expect(snapshot(code)).toEqual(before);
});

it('B: leaving an older room cannot delete another tab’s new session', async () => {
  await openFirst();
  const before = await replaceFromOtherTab(fresh);
  await act(async () => game.leaveRoom());
  expect(snapshot(fresh)).toEqual(before);
});

it('a state read without a seat returns 401 even when the room does not exist', async () => {
  const rooms = new Rooms(new MemoryStore());
  await expect(rooms.act(old, '', 'state', {})).rejects.toMatchObject({ status: 401, message: '请先加入房间' });
  await expect(rooms.act(old, 'fake-first', 'state', {})).rejects.toMatchObject({ status: 404, message: '房间不存在' });
});

it.each([
  [401, '玩家凭证无效'],
  [404, '路径无效'],
  [503, '房间服务暂不可用'],
] as const)('a %i %s state error does not retire a seat or create an expiry notice', async (status, error) => {
  const tab = await openFirst();
  const before = snapshot(old);
  request.mockImplementation(() => Promise.resolve(Response.json({ error }, { status })));
  await expect(tab.getState()).rejects.toThrow(error);
  await vi.advanceTimersByTimeAsync(3000);
  expect(sessionStorage.getItem(notice)).toBeNull();
  expect(window.location.replace).not.toHaveBeenCalled();
  await returnHome();
  expect(game.passiveExpiredRoom).toBeNull();
  expect(prefs.showToast).not.toHaveBeenCalled();
  expect(snapshot(old)).toEqual(before);
});

it('B: a cold-link 404 after another tab opened a new room preserves its session', async () => {
  const pending = holdResponse();
  let before: ReturnType<typeof snapshot> = [];
  await act(async () => {
    const loading = game.ensureRoomLoaded(old);
    // Give ensureRoomLoaded time to reach the join request after missing credentials.
    await vi.advanceTimersByTimeAsync(0);
    expect(request.mock.calls[0][0]).toBe('/api/rooms/' + old + '/join');
    before = await replaceFromOtherTab(fresh);
    pending.resolve(missing());
    await loading;
  });
  expect(game.error).toContain('房间不存在');
  expect(snapshot(fresh)).toEqual(before);
});

it.each(['before the old 404', 'after the old 404'])(
  'B: a same-code replacement %s survives both poll expiry and notice consumption',
  async timing => {
    await openFirst();
    const pending = holdResponse();
    await vi.advanceTimersByTimeAsync(3000);
    expect(request.mock.calls.at(-1)?.[0]).toBe('/api/rooms/' + old + '/state');
    let replacement = timing === 'before the old 404' ? await replaceFromOtherTab(old) : null;
    pending.resolve(missing());
    await vi.advanceTimersByTimeAsync(0);
    expect(window.location.replace).toHaveBeenCalledWith('/');
    if (replacement) {
      expect(sessionStorage.getItem(notice)).toBeNull();
    } else {
      expect(sessionStorage.getItem(notice)).not.toBeNull();
      replacement = await replaceFromOtherTab(old);
    }
    await returnHome();
    expect(game.passiveExpiredRoom).toBeNull();
    expect(prefs.showToast).not.toHaveBeenCalled();
    expect(snapshot(old)).toEqual(replacement);
    expect(consumeRoomExpiry()).toBeNull();
  },
);
