# Optional integrations / 可选外部服务

本地试玩不需要以下配置。仅在获准使用的测试项目中检查外部服务。真实检查可能产生 API 费用、匿名用户与游戏记录。请使用虚构昵称和描述。

Local play works without these services. The optional checks below can create users, rooms and billable requests. Use an authorized test project and fictional data.

- Use [the example settings](../src/server/.env.example) for the server. Keep secrets in ignored local files or the runtime environment. Never send the service role or model key to the browser, commits or logs.
- On a new Supabase project, apply [rooms](../supabase/migrations/202612270001_rooms.sql) and then [word bank](../supabase/migrations/202612270002_word_bank.sql) once. Enable anonymous sign-ins and Realtime Broadcast. Keep row-level security enabled. Configure all three Supabase settings together on the server.
- Run the server on the same computer at port 3271 for the live room check. In a separate shell provide only the project URL, public anon key and `NEXT_PUBLIC_USE_MOCK=0`. The first command checks configuration locally. The second checks authorization and broadcast delivery.
 
```sh
node tests/cloud-check.mjs preflight
node tests/cloud-check.mjs --live rooms
```

For the optional provider test, open a separate shell with only the model key in `ANTHROPIC_API_KEY`. This makes a real request and verifies the evidence in the returned report.

```sh
node --experimental-strip-types tests/cloud-check.mjs --live claude
```

The checks never require a service role in the test shell. If a service is unavailable, unset its configuration and restart the server to play locally. Rooms in memory disappear on restart.
