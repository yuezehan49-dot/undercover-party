import type { RoomState } from './types';

// While playing, empty entries count completed turns. Once the server has
// confirmed there was no testimony, don't pass timeout markers to the
// legacy dossier fallback. Keep the API response and stored events intact.
export function clientView(room: RoomState): RoomState {
  if (room.phase === 'game_over' && room.report?.quotes?.length === 0 &&
    room.descriptions.length && room.descriptions.every(d => !d.content.trim())) {
    return { ...room, descriptions: [] };
  }
  return room;
}

// Contract §6 describes complete hands in storage. On the wire, the presence
// of "word" identifies the caller even before the deal (empty string).
export function roomView(game: RoomState, id: string): RoomState {
  const dealt = game.phase !== 'lobby' && game.phase !== 'dealing';
  const players = game.players.map(({ role, word, ...player }) => ({
    ...player,
    ...(player.id === id ? { word: dealt ? word : '' } : {}),
    ...(game.phase === 'game_over' || (player.id === id && dealt) ? { role } : {}),
  }));
  return { ...game, players, isRevote: game.phase === 'voting' && game.isRevote } as RoomState;
}
