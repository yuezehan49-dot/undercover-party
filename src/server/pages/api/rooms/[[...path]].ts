import type { NextApiRequest, NextApiResponse } from 'next';
import { RuleError } from '../../../../game/rules';
import { ApiError, Rooms } from '../../../rooms';
import { createStore } from '../../../store';

const runtime = globalThis as typeof globalThis & { partyRooms?: Rooms };

// Next reloads this module but keeps globalThis. Run the current methods even
// on pre-update rooms, preserving their store, in-flight actions and timers.
if (process.env.NODE_ENV === 'development' && runtime.partyRooms) {
  Object.setPrototypeOf(runtime.partyRooms, Rooms.prototype);
}

function diagnostics(error: unknown) {
  if (typeof error !== 'object' || error === null) return error;
  // Preserve the stack in Next's dev log. Don't dump upstream request headers
  // or private row details when a storage client rejects with a plain object.
  if ('stack' in error && typeof error.stack === 'string') return error.stack;
  return {
    code: 'code' in error && typeof error.code === 'string' ? error.code : undefined,
    message: 'message' in error && typeof error.message === 'string' ? error.message : 'Unknown error',
  };
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const path = req.query.path ?? [];
    const [code, action] = path;
    if (path.length && (path.length !== 2 || !/^\d{6}$/.test(code) ||
      !['join','start','describe','vote','state'].includes(action))) throw new ApiError(404, '路径无效');
    if (req.method !== (action === 'state' ? 'GET' : 'POST')) throw new ApiError(405, '请求方法错误');
    const rooms = runtime.partyRooms ??= new Rooms(createStore());
    if (!code || action === 'join') {
      const result = await rooms.enter(code ?? null, req.body ?? {});
      res.setHeader('X-Player-Token', result.token);
      return res.status(200).json(result.state);
    }
    const token = req.headers['x-player-token'];
    res.status(200).json(await rooms.act(code, typeof token === 'string' ? token : '', action, req.body ?? {}));
  } catch (e) {
    if (RuleError.is(e)) return res.status(400).json({ error: e.message });
    if (ApiError.is(e)) return res.status(e.status).json({ error: e.message });
    console.error('[rooms] Unexpected room API failure', diagnostics(e));
    res.status(503).json({ error: '房间服务暂不可用，请稍后重试' });
  }
}
