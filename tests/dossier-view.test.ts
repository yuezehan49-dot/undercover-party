import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { genReport } from '../src/ai';
import { GameOverView } from '../src/components/GameOverView';
import { PreferencesProvider } from '../src/components/PreferencesProvider';
import { HttpGameClient, MockGameClient, mockGameOver, type RoomState } from '../src/lib/game-client';
import { roomView } from '../src/lib/room-view';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function dossier(room: RoomState) {
  const view = createElement(GameOverView, {
    room, mySeat: 0, actionPending: false, onPlayAgain: async () => {}, onBackHome: () => {},
  });
  return renderToStaticMarkup(createElement(PreferencesProvider, { children: view }));
}

it.each([0, 1])('renders exactly %i cards after timeouts on a fresh read or reconnect', async count => {
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  const room = structuredClone(mockGameOver);
  for (const d of room.descriptions) if (d.seat >= count) d.content = '';
  room.report = await genReport(room);
  const wire = roomView(room, room.players[0].id);
  vi.stubGlobal('fetch', async () => Response.json(wire));
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ code: room.roomCode, token: 'test-only' }) });
  const http = new HttpGameClient();
  const onChange = vi.fn();
  const off = http.subscribe(onChange);
  const restored = await http.getState();
  off();
  expect(onChange).toHaveBeenCalledWith(restored);
  const mock = new MockGameClient(room);
  for (const state of [restored, await mock.getState()]) {
    expect(state.report).toEqual(wire.report);
    const html = dossier(state);
    expect(html.match(/<blockquote\b/g) ?? []).toHaveLength(count);
    expect(html).toContain('4号卧底没有留下发言');
    if (count) expect(html).toContain(room.descriptions[0].content);
  }
  expect(wire.descriptions).toHaveLength(6);
});
