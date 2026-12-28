'use client';

import React from 'react';
import Link from 'next/link';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="party-shell flex min-h-dvh items-center justify-center py-10">
      <div className="party-card w-full p-6 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--role-undercover-bg)] text-3xl">
          ⚠️
        </div>
        <h1 className="text-[length:var(--text-xl)] font-black text-[var(--text-primary)]">
          牌桌出了点小状况
        </h1>
        <p className="mt-2 text-[length:var(--text-sm)] text-[var(--text-secondary)]">
          {error.message || '页面加载遇到了临时错误，请重试或返回首页。'}
        </p>
        <div className="mt-5 flex flex-col gap-2.5">
          <button type="button" onClick={reset} className="party-btn party-btn-primary w-full">
            🔄 重新加载
          </button>
          <Link href="/" className="party-btn party-btn-secondary w-full">
            🏠 返回首页
          </Link>
        </div>
      </div>
    </main>
  );
}
