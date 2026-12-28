import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '../..');
export default {
  turbopack: { root },
  outputFileTracingRoot: root,
  agentRules: false,
  experimental: { agentUpgrade: false, externalDir: true },
  env: {
    NEXT_PUBLIC_SUPABASE_URL: process.env.SUPABASE_URL || '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || '',
  },
  devIndicators: false,
};
