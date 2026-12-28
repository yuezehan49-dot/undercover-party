'use client';

import React, { useEffect, useMemo } from 'react';
import type { RoomState } from '@/lib/game-client';
import { ShareCardCanvas } from './ShareCardCanvas';
import { getQuoteTagTone, resolveDossier } from './report-helpers';

interface GameOverViewProps {
  room: RoomState;
  mySeat: number;
  actionPending: boolean;
  onPlayAgain: () => Promise<void>;
  onBackHome: () => void;
}

export function GameOverView({
  room,
  mySeat,
  actionPending,
  onPlayAgain,
  onBackHome,
}: GameOverViewProps) {
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const isCivilianWin = room.winner === 'civilian';
  const myPlayer = room.players.find((p) => p.seat === mySeat) ?? null;
  const didIWin = myPlayer ? myPlayer.role === room.winner : false;
  const dossier = useMemo(() => resolveDossier(room), [room]);

  const mvpPlayer = room.players.find((p) => p.seat === dossier.mvpSeat) ?? null;
  const suspiciousPlayer = room.players.find((p) => p.seat === dossier.suspiciousSeat) ?? null;
  const undercoverPlayers = dossier.undercoverSeats
    .map((seat) => room.players.find((p) => p.seat === seat))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  return (
    <section className="flex flex-col gap-4 pb-8 anim-fade-up">
      {/* 1. AI Detective Case Dossier — Hero Punchline Block (Screenshot-First Vertical Composition) */}
      <article
        aria-label="AI 侦探结案卷宗"
        className={`party-card-elevated anim-pop-in relative overflow-hidden p-5 ${
          isCivilianWin ? 'border-[var(--role-civilian)]' : 'border-[var(--role-undercover)]'
        }`}
      >
        {/* Case File Header Strip */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
          <div className="flex items-center gap-2">
            <span className="text-xl" aria-hidden="true">🕵️</span>
            <div>
              <p className="text-[length:var(--text-xs)] font-black tracking-wider text-[var(--brand-gold)]">
                AI 侦探结案卷宗
              </p>
              <p className="tabular-nums text-[11px] font-semibold text-[var(--text-muted)]">
                CASE #{room.roomCode} · 第 {Math.max(1, room.round)} 轮结案
              </p>
            </div>
          </div>

          <span
            className={`party-badge anim-stamp-out !px-2.5 !py-1 ${
              isCivilianWin
                ? 'border border-[var(--role-civilian)] bg-[var(--role-civilian-bg)] text-[var(--role-civilian)]'
                : 'border border-[var(--role-undercover)] bg-[var(--role-undercover-bg)] text-[var(--role-undercover)]'
            }`}
          >
            {isCivilianWin ? '🏆 平民获胜' : '🎭 卧底获胜'}
          </span>
        </div>

        {/* HERO PUNCHLINE (Big Screenshot Hook) */}
        <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--border-gold)] bg-[var(--bg-surface-muted)] p-4">
          <p className="text-[length:var(--text-xs)] font-extrabold text-[var(--brand-gold)]">
            ⚡ 侦探当庭金句
          </p>
          <h1 className="mt-2 text-[length:var(--text-xl)] font-black leading-[1.35] tracking-tight text-[var(--text-primary)]">
            “{dossier.punchline}”
          </h1>
          {myPlayer ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[length:var(--text-xs)] font-bold text-[var(--text-secondary)]">
              <span>
                你的身份：{myPlayer.role === 'undercover' ? '🎭 卧底' : '🛡️ 平民'}
              </span>
              <span>·</span>
              <span className={didIWin ? 'text-[var(--status-success)]' : 'text-[var(--brand-gold)]'}>
                {didIWin ? '本局获胜' : '惜败一筹'}
              </span>
            </div>
          ) : null}
        </div>

        {/* Undercover Tell (破绽标注区) */}
        <div className="mt-3.5 rounded-[var(--radius-md)] border border-[var(--border-brand)] bg-[var(--role-undercover-bg)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[length:var(--text-xs)] font-black text-[var(--role-undercover)]">
              🚨 卧底破绽标注
            </span>
            <div className="flex flex-wrap gap-1.5">
              {undercoverPlayers.map((p) => (
                <span
                  key={p.id}
                  className="party-badge bg-[var(--role-undercover)] text-white"
                >
                  {p.avatar} {p.seat + 1}号 {p.name}
                </span>
              ))}
            </div>
          </div>
          <p className="mt-2 text-[length:var(--text-sm)] font-bold leading-relaxed text-[var(--text-primary)]">
            {dossier.undercoverTell}
          </p>
        </div>

        {/* Court Quotes (原话引用块 + Tag 标签) */}
        {dossier.quotes.length > 0 ? (
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-[length:var(--text-sm)] font-extrabold text-[var(--text-primary)]">
                🎙️ 当庭证词引用
              </h2>
              <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                引用本局真实原话
              </span>
            </div>

            <div className="flex flex-col gap-2.5">
              {dossier.quotes.map((q, idx) => {
                const speaker = room.players.find((p) => p.seat === q.seat);
                const isMe = q.seat === mySeat;
                return (
                  <blockquote
                    key={`${q.seat}-${idx}`}
                    className="m-0 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[length:var(--text-xs)] font-extrabold text-[var(--text-secondary)]">
                        {speaker?.avatar ?? '🎭'} {q.seat + 1}号 {q.name || speaker?.name || '玩家'}
                        {isMe ? '（你）' : ''}
                      </span>
                      <span className={`party-badge ${getQuoteTagTone(q.tag)}`}>
                        {q.tag}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[length:var(--text-base)] font-bold leading-snug text-[var(--text-primary)]">
                      「{q.text}」
                    </p>
                  </blockquote>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Detective Full Summary + Key Awards */}
        <div className="mt-4 border-t border-[var(--border-subtle)] pt-3.5">
          <p className="text-[length:var(--text-xs)] font-extrabold text-[var(--text-secondary)]">
            📋 侦探复盘笔录
          </p>
          <p className="mt-1.5 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-primary)]">
            {dossier.summary}
          </p>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-gold)] bg-[var(--brand-gold-soft)] px-3 py-2">
              <p className="text-[11px] font-bold text-[var(--brand-gold)]">🌟 最佳谜语人</p>
              <p className="mt-0.5 truncate text-[length:var(--text-sm)] font-extrabold text-[var(--text-primary)]">
                {mvpPlayer ? `${mvpPlayer.avatar} ${mvpPlayer.seat + 1}号 ${mvpPlayer.name}` : '—'}
              </p>
            </div>

            <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--brand-violet-soft)] px-3 py-2">
              <p className="text-[11px] font-bold text-[var(--text-secondary)]">🔎 最可疑玩家</p>
              <p className="mt-0.5 truncate text-[length:var(--text-sm)] font-extrabold text-[var(--text-primary)]">
                {suspiciousPlayer
                  ? `${suspiciousPlayer.avatar} ${suspiciousPlayer.seat + 1}号 ${suspiciousPlayer.name}`
                  : '—'}
              </p>
            </div>
          </div>
        </div>
      </article>

      {/* 2. Full Identity Reveal (§7 aligned: only show word when present) */}
      <div className="party-card p-4">
        <h2 className="mb-3 text-[length:var(--text-base)] font-extrabold text-[var(--text-primary)]">
          🃏 全员身份揭晓
        </h2>
        <div className="flex flex-col gap-2">
          {room.players.map((p) => {
            const isUndercover = p.role === 'undercover';
            const isMe = p.seat === mySeat;
            return (
              <div
                key={p.id}
                className={`flex items-center justify-between gap-2 rounded-[var(--radius-md)] border px-3 py-2.5 ${
                  isUndercover
                    ? 'border-[var(--border-brand)] bg-[var(--role-undercover-bg)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="text-2xl">{p.avatar}</span>
                  <div className="min-w-0">
                    <p className="truncate text-[length:var(--text-sm)] font-extrabold text-[var(--text-primary)]">
                      {p.seat + 1}号 {p.name}
                      {isMe ? '（你）' : ''}
                    </p>
                    <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                      {p.word ? (
                        <>
                          {isMe ? '你的词' : '词语'}：
                          <strong className="text-[var(--text-primary)]">{p.word}</strong> ·{' '}
                        </>
                      ) : null}
                      {!p.alive ? '已出局' : '存活至终局'}
                    </p>
                  </div>
                </div>
                <span
                  className={`party-badge shrink-0 ${
                    isUndercover
                      ? 'bg-[var(--role-undercover)] text-white'
                      : 'bg-[var(--role-civilian-bg)] text-[var(--role-civilian)]'
                  }`}
                >
                  {isUndercover ? '卧底' : '平民'}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Punchline-First Shareable Canvas Battle Card */}
      <ShareCardCanvas room={room} mySeat={mySeat} />

      {/* 4. Bottom Actions */}
      <div className="flex flex-col gap-2.5 pt-1">
        <button
          type="button"
          disabled={actionPending}
          onClick={onPlayAgain}
          className="party-btn party-btn-primary w-full !min-h-[54px] !text-[length:var(--text-lg)]"
        >
          {actionPending ? '正在开启新局…' : '🔄 再来一局（和 AI 玩）'}
        </button>
        <button
          type="button"
          onClick={onBackHome}
          className="party-btn party-btn-secondary w-full"
        >
          🏠 返回首页
        </button>
      </div>
    </section>
  );
}
