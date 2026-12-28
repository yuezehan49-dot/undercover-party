'use client';

import React, { useEffect, useState } from 'react';

interface CountdownBarProps {
  totalSeconds: number;
  phaseEndsAt?: number | null;
  resetKey: string;
  active: boolean;
  label?: string;
}

function calcRemaining(totalSeconds: number, phaseEndsAt?: number | null): number {
  if (typeof phaseEndsAt === 'number' && Number.isFinite(phaseEndsAt)) {
    return Math.max(0, Math.ceil((phaseEndsAt - Date.now()) / 1000));
  }
  return totalSeconds;
}

export function CountdownBar({
  totalSeconds,
  phaseEndsAt,
  resetKey,
  active,
  label,
}: CountdownBarProps) {
  const [remaining, setRemaining] = useState(() => calcRemaining(totalSeconds, phaseEndsAt));

  useEffect(() => {
    setRemaining(calcRemaining(totalSeconds, phaseEndsAt));
  }, [totalSeconds, phaseEndsAt, resetKey]);

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      setRemaining((prev) => {
        if (typeof phaseEndsAt === 'number' && Number.isFinite(phaseEndsAt)) {
          return Math.max(0, Math.ceil((phaseEndsAt - Date.now()) / 1000));
        }
        return prev > 0 ? prev - 1 : 0;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [active, phaseEndsAt, resetKey]);

  const pct = totalSeconds > 0 ? Math.max(0, Math.min(100, (remaining / totalSeconds) * 100)) : 0;
  const isUrgent = active && remaining <= 8;
  const isWarning = active && remaining > 8 && remaining <= 15;

  const barColor = isUrgent
    ? 'bg-[var(--status-danger)]'
    : isWarning
      ? 'bg-[var(--status-warning)]'
      : 'bg-[var(--brand-mint)]';

  return (
    <div className="w-full" aria-label={label ?? '倒计时'}>
      <div className="mb-1 flex items-center justify-between text-[length:var(--text-xs)] font-bold">
        <span className="text-[var(--text-secondary)]">{label ?? '剩余时间'}</span>
        <span
          className={`tabular-nums ${
            isUrgent
              ? 'text-[var(--status-danger)] anim-timer-urgent'
              : isWarning
                ? 'text-[var(--status-warning)]'
                : 'text-[var(--text-primary)]'
          }`}
        >
          {remaining}s
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
        <div
          className={`h-full rounded-full transition-[width] duration-700 ease-linear ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
