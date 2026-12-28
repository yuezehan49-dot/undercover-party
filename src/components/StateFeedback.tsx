'use client';

import React from 'react';
import { usePreferences } from './PreferencesProvider';

export function LoadingCard({ title = '正在进入牌桌…', subtitle = 'AI 主持正在准备秘密词' }: { title?: string; subtitle?: string }) {
  return (
    <div className="party-card p-6 text-center anim-fade-up" role="status" aria-live="polite">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--brand-primary-soft)] text-3xl anim-float-gentle">
        🎭
      </div>
      <p className="text-[length:var(--text-lg)] font-extrabold text-[var(--text-primary)]">{title}</p>
      <p className="mt-1.5 text-[length:var(--text-sm)] text-[var(--text-secondary)]">{subtitle}</p>
      <div className="mt-4 flex items-center justify-center gap-2 text-[var(--brand-gold)]" aria-hidden="true">
        <span className="typing-dot" />
        <span className="typing-dot" />
        <span className="typing-dot" />
      </div>
    </div>
  );
}

export function EmptyCard({
  icon = '🪑',
  title,
  description,
  action,
}: {
  icon?: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="party-card p-6 text-center anim-fade-up">
      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-surface-elevated)] text-2xl">
        {icon}
      </div>
      <h3 className="text-[length:var(--text-lg)] font-bold text-[var(--text-primary)]">{title}</h3>
      <p className="mt-1.5 text-[length:var(--text-sm)] text-[var(--text-secondary)]">{description}</p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
  onDismiss,
}: {
  message: string;
  onRetry?: () => void;
  onDismiss?: () => void;
}) {
  return (
    <div
      role="alert"
      className="anim-fade-up rounded-[var(--radius-md)] border border-[var(--status-danger)] bg-[var(--role-undercover-bg)] p-3.5 text-[length:var(--text-sm)] text-[var(--text-primary)]"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold leading-snug">⚠️ {message}</p>
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="关闭提示"
            className="shrink-0 rounded-lg px-2 py-0.5 text-[length:var(--text-xs)] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            ✕
          </button>
        ) : null}
      </div>
      {onRetry ? (
        <div className="mt-2.5">
          <button type="button" onClick={onRetry} className="party-btn party-btn-secondary !min-h-[38px] !py-1.5 !text-[length:var(--text-xs)]">
            🔄 重试同步
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function ReconnectBanner({
  isOffline,
  reconnecting,
  onRetry,
}: {
  isOffline: boolean;
  reconnecting: boolean;
  onRetry: () => void;
}) {
  if (!isOffline && !reconnecting) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="mb-3 flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--status-warning)] bg-[var(--brand-gold-soft)] px-3.5 py-2.5 text-[length:var(--text-xs)] font-bold text-[var(--text-primary)]"
    >
      <span>{isOffline ? '📡 当前网络断开，等待恢复重连…' : '🔄 正在重新连接房间…'}</span>
      {!reconnecting ? (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1 text-[length:var(--text-xs)] font-bold"
        >
          重连
        </button>
      ) : null}
    </div>
  );
}

export function ToastViewport() {
  const { toasts, dismissToast } = usePreferences();
  if (toasts.length === 0) return null;

  const toneStyles: Record<string, string> = {
    info: 'border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]',
    success: 'border-[var(--status-success)] bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]',
    warning: 'border-[var(--status-warning)] bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]',
    error: 'border-[var(--status-danger)] bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]',
  };

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-16 z-[var(--z-toast)] mx-auto flex w-full max-w-[var(--app-max-width)] flex-col gap-2 px-4"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => dismissToast(t.id)}
          className={`pointer-events-auto anim-fade-up w-full rounded-[var(--radius-md)] border px-4 py-2.5 text-left text-[length:var(--text-sm)] font-bold shadow-[var(--shadow-floating)] ${toneStyles[t.tone]}`}
        >
          {t.message}
        </button>
      ))}
    </div>
  );
}
