'use client';

import React, { useState } from 'react';
import type { RoomState } from '@/lib/game-client';
import { usePreferences } from './PreferencesProvider';

interface LobbyViewProps {
  room: RoomState;
  mySeat: number;
  actionPending: boolean;
  onChangePlayerCount: (count: number) => Promise<unknown>;
  onStartGame: () => Promise<void>;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function LobbyView({
  room,
  mySeat,
  actionPending,
  onChangePlayerCount,
  onStartGame,
}: LobbyViewProps) {
  const { showToast, elderlyMode } = usePreferences();
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const totalPlayers = room.config.totalPlayers;
  const undercoverCount = room.config.undercoverCount;
  const humanCount = room.players.filter((p) => !p.isBot).length;
  const existingBotCount = room.players.filter((p) => p.isBot).length;
  const pendingBotSlots = Math.max(0, totalPlayers - room.players.length);
  const totalBotCount = existingBotCount + pendingBotSlots;
  const isHost = mySeat === 0;
  const spacedCode = room.roomCode.split('').join(' ');

  const handleCopyCode = async () => {
    const ok = await copyText(room.roomCode);
    if (ok) {
      setCopiedCode(true);
      showToast(`房间码 ${room.roomCode} 已复制`, 'success');
      window.setTimeout(() => setCopiedCode(false), 2000);
    } else {
      showToast(`请手动复制房间码：${room.roomCode}`, 'info');
    }
  };

  const handleCopyInviteLink = async () => {
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/room/${room.roomCode}`
        : `/room/${room.roomCode}`;
    const inviteText = `来玩《卧底派对》！房间码 ${room.roomCode}，点开直接入座：${url}`;
    const ok = await copyText(inviteText);
    if (ok) {
      setCopiedLink(true);
      showToast('邀请链接已复制，快发给朋友吧！', 'success');
      window.setTimeout(() => setCopiedLink(false), 2200);
    } else {
      showToast('复制失败，请直接分享浏览器链接', 'warning');
    }
  };

  return (
    <section className="flex flex-col gap-4 pb-6 anim-fade-up">
      {/* Room Code & Share Card */}
      <div className="party-card-elevated p-5 text-center">
        <span className="party-badge border border-[var(--border-gold)] bg-[var(--brand-gold-soft)] text-[var(--brand-gold)]">
          🏠 房间大厅 · 等待开局
        </span>

        <p className="mt-3 text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
          6 位房间码（好友输入即可加入）
        </p>
        <div
          className="tabular-nums mt-1 text-[length:var(--text-hero)] font-black tracking-[0.14em] text-[var(--text-primary)]"
          aria-label={`房间码 ${room.roomCode}`}
        >
          {spacedCode}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleCopyCode}
            className="party-btn party-btn-secondary w-full whitespace-nowrap !text-[length:var(--text-sm)]"
          >
            {copiedCode ? '✅ 已复制' : '📋 复制房码'}
          </button>
          <button
            type="button"
            onClick={handleCopyInviteLink}
            className="party-btn party-btn-gold w-full whitespace-nowrap !text-[length:var(--text-sm)]"
          >
            {copiedLink ? '✅ 已复制' : '🔗 邀请链接'}
          </button>
        </div>
      </div>

      {/* Player Count Config (4-8 players) */}
      <div className="party-card p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[length:var(--text-base)] font-extrabold text-[var(--text-primary)]">
              本局人数设置
            </h2>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              4–8 人可玩，当前配置 {undercoverCount} 名卧底 · 空位自动补 AI 玩家
            </p>
          </div>
          <span className="party-badge tabular-nums bg-[var(--brand-violet-soft)] text-[var(--text-primary)]">
            {totalPlayers} 人局
          </span>
        </div>

        <div className="mt-3 grid grid-cols-5 gap-2" role="group" aria-label="选择本局人数">
          {[4, 5, 6, 7, 8].map((count) => {
            const active = count === totalPlayers;
            return (
              <button
                key={count}
                type="button"
                disabled={actionPending || !isHost}
                onClick={() => onChangePlayerCount(count)}
                aria-pressed={active}
                className={`party-btn !min-h-[44px] !px-0 !py-2 tabular-nums ${
                  active ? 'party-btn-primary' : 'party-btn-secondary'
                }`}
              >
                {count}人
              </button>
            );
          })}
        </div>
      </div>

      {/* Players Seated List */}
      <div className="party-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[length:var(--text-base)] font-extrabold text-[var(--text-primary)]">
            牌桌席位 ({room.players.length}/{totalPlayers})
          </h2>
          <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
            真人 {humanCount} · AI 补位 {totalBotCount}
          </span>
        </div>

        {humanCount <= 1 ? (
          <div className="mb-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2.5 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            🪑 还没有其他好友入座，把房间码发给朋友，或者……直接开局先和 AI 过两招？
          </div>
        ) : null}

        <div className={`grid gap-2.5 ${elderlyMode ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {room.players.map((player) => {
            const isMe = player.seat === mySeat;
            return (
              <div
                key={player.id}
                className={`flex items-center gap-2.5 rounded-[var(--radius-md)] border p-3 ${
                  isMe
                    ? 'border-[var(--border-gold)] bg-[var(--brand-gold-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]'
                }`}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface-elevated)] text-2xl">
                  {player.avatar}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="tabular-nums shrink-0 whitespace-nowrap text-[length:var(--text-xs)] font-bold text-[var(--text-muted)]">
                      {player.seat + 1}号
                    </span>
                    <span className="truncate text-[length:var(--text-sm)] font-extrabold text-[var(--text-primary)]">
                      {player.name}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {isMe && player.seat === 0 ? (
                      <span className="party-badge !px-1.5 !py-0.5 bg-[var(--brand-primary)] text-[var(--text-on-brand)]">
                        你 · 房主
                      </span>
                    ) : player.seat === 0 ? (
                      <span className="party-badge !px-1.5 !py-0.5 bg-[var(--brand-gold)] text-[var(--text-on-gold)]">
                        房主
                      </span>
                    ) : isMe ? (
                      <span className="party-badge !px-1.5 !py-0.5 bg-[var(--brand-primary)] text-[var(--text-on-brand)]">
                        你
                      </span>
                    ) : player.isBot ? (
                      <span className="party-badge !px-1.5 !py-0.5 bg-[var(--brand-violet-soft)] text-[var(--text-secondary)]">
                        🤖 AI 玩家
                      </span>
                    ) : (
                      <span className="party-badge !px-1.5 !py-0.5 bg-[var(--brand-mint-soft)] text-[var(--role-civilian)]">
                        已就绪
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {Array.from({ length: pendingBotSlots }).map((_, idx) => {
            const seatNo = room.players.length + idx + 1;
            return (
              <div
                key={`pending-bot-${seatNo}`}
                className="flex items-center gap-2.5 rounded-[var(--radius-md)] border border-dashed border-[var(--border-default)] bg-[var(--bg-surface-muted)]/60 p-3"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface-elevated)] text-2xl">
                  🤖
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="tabular-nums shrink-0 whitespace-nowrap text-[length:var(--text-xs)] font-bold text-[var(--text-muted)]">
                      {seatNo}号
                    </span>
                    <span className="truncate text-[length:var(--text-sm)] font-bold text-[var(--text-secondary)]">
                      AI 自动补位
                    </span>
                  </div>
                  <div className="mt-0.5">
                    <span className="party-badge !px-1.5 !py-0.5 bg-[var(--brand-violet-soft)] text-[var(--text-secondary)]">
                      开局自动入座
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Start Game CTA */}
      <div className="sticky bottom-0 z-[var(--z-sticky)] -mx-2 rounded-t-2xl border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/95 px-2 pt-3 pb-2 backdrop-blur-md">
        {isHost ? (
          <button
            type="button"
            disabled={actionPending || totalPlayers < 4}
            onClick={onStartGame}
            className="party-btn party-btn-primary w-full !min-h-[54px] !text-[length:var(--text-lg)]"
          >
            {actionPending ? '正在发词开局…' : '🚀 立即开局（发词）'}
          </button>
        ) : (
          <div className="party-card p-3.5 text-center text-[length:var(--text-sm)] font-bold text-[var(--text-secondary)]">
            ⏳ 已入座，等待 1 号房主点击开始游戏…
          </div>
        )}
        <p className="mt-2 text-center text-[length:var(--text-xs)] text-[var(--text-muted)]">
          开局后你的秘密词仅自己可见 · 每轮描述 {room.config.describeSeconds}s · 投票 {room.config.voteSeconds}s
        </p>
      </div>
    </section>
  );
}
