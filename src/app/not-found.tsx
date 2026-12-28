import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="party-shell flex min-h-dvh items-center justify-center py-10">
      <div className="party-card w-full p-6 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--brand-primary-soft)] text-3xl">
          🕵️
        </div>
        <h1 className="text-[length:var(--text-xl)] font-black text-[var(--text-primary)]">
          这个房间走丢了
        </h1>
        <p className="mt-2 text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          你访问的页面不存在，不如回到首页直接开一局和 AI 玩！
        </p>
        <div className="mt-5">
          <Link href="/" className="party-btn party-btn-primary w-full">
            🎭 返回卧底派对首页
          </Link>
        </div>
      </div>
    </main>
  );
}
