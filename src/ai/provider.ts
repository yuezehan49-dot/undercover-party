export type RequestSpec = { system: string; input: unknown; maxTokens: number };
export interface Provider {
  complete(request: RequestSpec, signal: AbortSignal): Promise<string>;
}

const claude: Provider = {
  async complete({ system, input, maxTokens }, signal) {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error('Offline');
    const base = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');
    const res = await fetch(base + '/v1/messages', {
      method: 'POST', signal, redirect: 'error', cache: 'no-store',
      headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': key },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || 'claude-haiku-4-5', max_tokens: maxTokens,
        temperature: 0.65, system, messages: [{ role: 'user', content: JSON.stringify(input) }],
      }),
    });
    if (!res.ok) throw new Error('AI unavailable');
    const data = await res.json();
    const text = data.content?.find((block: { type: string }) => block.type === 'text')?.text;
    if (typeof text !== 'string' || !text.trim()) throw new Error('No AI response');
    return text.trim();
  },
};

// Race the entire operation, including parsing a stalled response body.
export async function generate(spec: RequestSpec, provider = claude): Promise<string | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      provider.complete(spec, controller.signal),
      new Promise<null>(resolve => {
        timer = setTimeout(() => { controller.abort(); resolve(null); }, 8000);
      }),
    ]);
  } catch { return null; }
  finally { clearTimeout(timer); }
}
