import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { expect, it, vi } from 'vitest';
import { genReport } from '../src/ai';
import { bank } from '../src/ai/words';
import { schedule } from '../src/server/driver';
import type { Snapshot } from '../src/server/store';
import { advance, deal, describe, lobby, start, vote, type Game } from '../src/game/rules';

it('migrates PostgreSQL, projects a game atomically and isolates hands, credentials and events', async () => {
  const db = new PGlite();
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  try {
    const id = randomUUID();
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql as $$select '${id}'::uuid$$;
    `);
    await db.exec(readFileSync('supabase/migrations/202612270001_rooms.sql', 'utf8'));
    await db.exec(readFileSync('supabase/migrations/202612270002_word_bank.sql', 'utf8'));
    const pairs = await db.query('select * from party_word_bank()');
    expect(pairs.rows).toEqual(bank.map(([theme, civilian, undercover]) => ({ theme, civilian, undercover })));
    let previous: Snapshot | undefined;
    const save = async (game: Game, expected: number) => {
      const state = schedule(game, previous);
      const { rows } = await db.query('select write_room($1,$2,$3,$4) as ok',
        [expected, game.phase, JSON.stringify(state), JSON.stringify({ [id]: 'digest' })]);
      const { ok } = rows[0] as { ok: boolean };
      if (ok) previous = state;
      return ok;
    };
    let g = lobby('112233', { id, name: '玩家' }, { totalPlayers: 4 });
    expect(await save(g, 0)).toBe(true);
    expect(await save(g, 0)).toBe(false);
    g = deal(start(g, [randomUUID(), randomUUID(), randomUUID()]), {civilian: '西瓜', undercover: '哈密瓜'}, [1]);
    expect(await save(g, 1)).toBe(true);
    for (const [i, content] of ['可以冰镇。','表皮像一张网。','切开有红瓤。','很解渴。'].entries()) {
      g = describe(g, i, content);
    }
    for (const [i, target] of [1,0,1,1].entries()) g = vote(g, i, target);
    expect(await save(g, 2)).toBe(true);
    g = advance(g);
    g.report = await genReport(g);
    expect(await save(g, 3)).toBe(true);
    expect((await db.query("select read_room('112233') as room")).rows).toEqual([
      { room: { revision: 4, credentials: { [id]: 'digest' }, state: previous } },
    ]);
    expect(new Set(previous?.usedHostLines).size).toBe(4);
    for (const [table, n] of Object.entries({rooms:1,players:4,rounds:1,descriptions:4,votes:4,events:4,reports:1})) {
      expect((await db.query('select * from ' + table)).rows).toHaveLength(n);
    }
    expect((await db.query('select content from reports')).rows).toEqual([{ content: g.report }]);
    const evidence = await db.query(`
      select p.seat, p.name, d.content as text from descriptions d
      join players p on p.id = d.player_id and p.room_id = d.room_id`);
    for (const { seat, name, text } of g.report.quotes) {
      expect(evidence.rows).toContainEqual({ seat, name, text });
    }
    await db.exec('set role authenticated');
    expect((await db.query('select word, role from players')).rows).toEqual([{ word:'西瓜', role:'civilian' }]);
    for (const q of ['select * from party_word_bank()', 'select token from players', 'select * from events', "select read_room('112233')"]) {
      await expect(db.query(q)).rejects.toThrow(/permission denied/);
    }
    await db.exec('set role anon');
    await expect(db.query('select word from players')).rejects.toThrow(/permission denied/);
  } finally { vi.unstubAllEnvs(); await db.close(); }
}, 15000);
