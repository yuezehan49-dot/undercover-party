'use client';

import React from 'react';
import { usePreferences } from './PreferencesProvider';

interface TopBarProps {
  roomCode?: string;
  onBack?: () => void;
  backLabel?: string;
}

export function TopBar({ roomCode, onBack, backLabel = '退出' }: TopBarProps) {
  const { elderlyMode, toggleElderlyMode, soundMuted, toggleSoundMuted, showToast } = usePreferences();

  const handleToggleElderly = () => {
    toggleElderlyMode();
    showToast(!elderlyMode ? '已开启长辈大字高对比模式' : '已切换回暗夜派对模式', 'info');
  };

  const handleToggleSound = () => {
    toggleSoundMuted();
    showToast(!soundMuted ? '已静音提示音效' : '已开启派对音效', 'info');
  };

  return (
    <header className="sticky top-0 z-[var(--z-header)] border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/92 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-[var(--app-max-width)] items-center justify-between gap-2 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="party-btn party-btn-ghost !min-h-[40px] !px-2.5 !py-1.5 !text-[length:var(--text-xs)] shrink-0"
              aria-label={backLabel}
            >
              ← {backLabel}
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <img
                src="/icons/logo-mark.svg"
                alt="卧底派对"
                width={32}
                height={32}
                className="h-8 w-8 shrink-0 rounded-lg"
              />
              <span className="truncate text-[length:var(--text-base)] font-extrabold tracking-tight text-[var(--text-primary)]">
                卧底派对
              </span>
            </div>
          )}

          {roomCode ? (
            <span className="party-badge tabular-nums border border-[var(--border-default)] bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]">
              房 {roomCode}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleElderly}
            aria-pressed={elderlyMode}
            title="切换适老化大字高对比模式"
            className={`party-btn !min-h-[40px] !px-2.5 !py-1.5 !text-[length:var(--text-xs)] ${
              elderlyMode
                ? 'party-btn-primary'
                : 'party-btn-ghost'
            }`}
          >
            <span>{elderlyMode ? 'Aa 大字开' : 'Aa 大字'}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleSound}
            aria-pressed={soundMuted}
            aria-label={soundMuted ? '开启音效' : '静音音效'}
            title={soundMuted ? '已静音，点击开启音效' : '音效已开，点击静音'}
            className="party-btn party-btn-ghost !min-h-[40px] !min-w-[40px] !px-2.5 !py-1.5 !text-[length:var(--text-sm)]"
          >
            {soundMuted ? '🔇' : '🔊'}
          </button>
        </div>
      </div>
    </header>
  );
}
