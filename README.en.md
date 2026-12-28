<p align="center"><img src="public/icons/logo-mark.svg" width="88" alt="Undercover Party detective mark"></p>
<h1 align="center">Undercover Party · 卧底派对</h1>
<p align="center"><a href="README.md">简体中文</a> · <b>English</b></p>
<p align="center">A browser deduction game you can start solo. At the end, a detective brings your own words back as evidence.</p>
<p align="center">Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · <a href="LICENSE">MIT</a></p>

[Quick start](#quick-start) · [How to play](#how-to-play) · [Project map](#project-map) · [Development](#development) · [Limitations](#limitations)

> Seat 2 says the brew is dark. Seat 4 calls it pale. Your word is black tea. Who gets your vote?

| Start solo | Get your word | Cast a vote | Read the case file |
|:---:|:---:|:---:|:---:|
| ![Home](docs/media/home.jpg) | ![Your seat](docs/media/table.jpg) | ![Choose a suspect](docs/media/vote.jpg) | ![Evidence from this round](docs/media/case.jpg) |

These screenshots follow one local game. Open the last image to see what gave seat 4 away.

## Quick start

Use Node.js 22.13 or later and npm. A macOS or Linux environment with symlink support is recommended. Download the repository and run these commands from its root. The first install needs access to npm or a populated cache.

```sh
npm ci
bash docs/demo/playtest.sh
```

The script uses Bash and `lsof` to check port 3000. Open the [local game](http://127.0.0.1:3000) on the same computer. Click **立即开玩（和 AI 玩一局）** to see your secret word and five bot seats. Stop the server with Ctrl+C. If port 3000 is busy, run `npm run dev -- -H 127.0.0.1 -p 3001` and visit port 3001 instead.

## How to play

The interface and game vocabulary are in Simplified Chinese.

1. **Join.** Keep the suggested nickname for a solo game. For a shared game, select **邀请好友** and have friends use **输入房码** on the same accessible server. Bots fill empty seats at a 4–8 player table.
2. **Describe.** Give one clue without saying the word. Use **遮挡防偷看** to hide your hand or **Aa 大字** for larger text and higher contrast.
3. **Vote.** Pick the seat whose story stands out and confirm. The first tie triggers a revote. Continue playing until one side wins.
4. **Review.** The case file compares real statements, voting records and revealed roles. It only quotes available evidence. Use **保存战绩图** to save the result card.

## Project map

| Path | Responsibility |
|---|---|
| [src/game](src/game) · [src/server](src/server) | Game rules, timers, room storage, access control and HTTP API |
| [src/ai](src/ai) · [src/lib](src/lib) | Host, bots, evidence validation and client synchronization |
| [src/app](src/app) · [src/components](src/components) · [src/styles](src/styles) | Pages, table, accessible theme and share card |
| [supabase/migrations](supabase/migrations) · [tests](tests) | Optional database setup and automated checks |

## Development

```sh
npm run typecheck
npm test
npm run build
npm run start -- -H 127.0.0.1 -p 3000
```

For development, run `npm run dev -- -H 127.0.0.1 -p 3000`. The [launcher](src/server/next.mjs) generates the Next.js mirror and symlinks. Edit pages in `src/app`. To check room creation and recovery in an isolated build, run `bash tests/demo-recording.sh --port 3371 --check`.

## Limitations

- The default mode uses in-memory rooms, a local word bank, template bots and evidence-based reports. No model key is required. Refresh can recover a valid session. Restarting the process clears in-memory rooms.
- The browser needs access to the game server. A loopback address works only on the same computer. Dictation and image downloads depend on browser capabilities and permissions.
- To connect Claude or Supabase, see the [configuration example](src/server/.env.example) and [integration checks](docs/CLOUD-CHECKLIST.md). Templates take over if model output is unavailable. Keep model and service role keys on the server.

Released under the [MIT License](LICENSE).
