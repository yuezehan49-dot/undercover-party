'use client';

import React, { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { pickRandomName, useGame } from './GameProvider';
import { usePreferences } from './PreferencesProvider';
import { TopBar } from './TopBar';
import { ErrorBanner } from './StateFeedback';

export function LandingView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    playerName,
    setPlayerName,
    actionPending,
    error,
    passiveExpiredRoom,
    dismissPassiveExpiredRoom,
    checkPassiveReturn,
    clearError,
    quickPlayWithAI,
    createLobbyRoom,
    joinRoomByCode,
  } = useGame();
  const { elderlyMode, toggleElderlyMode, showToast } = usePreferences();

  const [showJoinBox, setShowJoinBox] = useState(false);
  const [joinCode, setJoinCode] = useState('');

  // Show one-time notice and clean stale undercover_session_v1 on passive return from an expired room
  useEffect(() => {
    checkPassiveReturn();
  }, [checkPassiveReturn]);

  // Support invite links like /?join=482916
  useEffect(() => {
    const codeFromUrl = searchParams?.get('join');
    if (codeFromUrl) {
      setJoinCode(codeFromUrl.replace(/\D/g, '').slice(0, 6));
      setShowJoinBox(true);
    }
  }, [searchParams]);

  // Primary CTA: 1 click straight into a 6-player solo vs AI match! (Quality Redline #5: <= 3 clicks)
  const handleQuickPlay = async () => {
    const started = await quickPlayWithAI(playerName, 6);
    if (started) {
      router.push(`/room/${started.roomCode}`);
    }
  };

  // Secondary CTA: Create room in Lobby to share 6-digit code & customize 4-8 players
  const handleInviteFriends = async () => {
    const created = await createLobbyRoom(playerName, 6);
    if (created) {
      router.push(`/room/${created.roomCode}`);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const joined = await joinRoomByCode(joinCode, playerName);
    if (joined) {
      router.push(`/room/${joined.roomCode}`);
    }
  };

  const handleRandomizeName = () => {
    const next = pickRandomName();
    setPlayerName(next);
    showToast(`已换昵称：${next}`, 'info');
  };

  return (
    <div className="min-h-dvh">
      <TopBar />

      <main className="party-shell flex flex-col gap-5 pt-5 pb-10">
        {passiveExpiredRoom ? (
          <div
            role="status"
            aria-live="polite"
            className="anim-fade-up flex items-start justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--status-warning)] bg-[var(--brand-gold-soft)] px-3.5 py-3 text-[length:var(--text-sm)] font-bold text-[var(--text-primary)]"
          >
            <p className="leading-snug">
              ℹ️ 旧房间 {passiveExpiredRoom} 已失效，已为你返回首页，可直接开启新局。
            </p>
            <button
              type="button"
              onClick={dismissPassiveExpiredRoom}
              aria-label="关闭提示"
              className="shrink-0 rounded-lg px-2 py-0.5 text-[length:var(--text-xs)] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              ✕
            </button>
          </div>
        ) : null}

        {error ? <ErrorBanner message={error} onDismiss={clearError} /> : null}

        {/* Hero Section (Aligned with SUBMISSION.md §1) */}
        <section className="party-card-elevated anim-fade-up relative overflow-hidden p-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="party-badge border border-[var(--border-brand)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]">
              🎭 网页版「谁是卧底」
            </span>
            <span className="party-badge bg-[var(--brand-gold-soft)] text-[var(--brand-gold)]">
              AI 主持 · AI 陪玩 · AI 侦探
            </span>
          </div>

          <h1 className="mt-3.5 text-[length:var(--text-hero)] font-black leading-[var(--leading-tight)] tracking-tight text-[var(--text-primary)]">
            一句话，让你露出马脚
          </h1>
          <p className="mt-2.5 text-[length:var(--text-sm)] leading-relaxed text-[var(--text-secondary)]">
            零安装、一个人点开链接就能玩完整局！人数不够 AI 自动补位飙戏，结案时{' '}
            <strong className="text-[var(--text-primary)]">AI 侦探当庭引用你的原话</strong>
            ，点破卧底是怎么露馅的。
          </p>

          {/* Zero-friction prefilled nickname field */}
          <div className="mt-4">
            <label
              htmlFor="landing-nickname"
              className="mb-1.5 block text-[length:var(--text-xs)] font-bold text-[var(--text-secondary)]"
            >
              你的牌桌昵称（已填好，1 次点击直接开玩）
            </label>
            <div className="flex items-stretch gap-2">
              <input
                id="landing-nickname"
                type="text"
                maxLength={12}
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="输入昵称"
                className="party-input flex-1"
              />
              <button
                type="button"
                onClick={handleRandomizeName}
                aria-label="随机换一个昵称"
                title="随机换昵称"
                className="party-btn party-btn-secondary shrink-0 !px-3.5"
              >
                🎲
              </button>
            </div>
          </div>

          {/* Primary CTA (1 click -> instant AI game!) */}
          <div className="mt-4 flex flex-col gap-2.5">
            <button
              type="button"
              disabled={actionPending}
              onClick={handleQuickPlay}
              className="party-btn party-btn-primary w-full !min-h-[56px] !text-[length:var(--text-lg)]"
            >
              {actionPending ? '正在发词入座…' : '🎭 立即开玩（和 AI 玩一局）'}
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={actionPending}
                onClick={handleInviteFriends}
                className="party-btn party-btn-secondary w-full whitespace-nowrap !text-[length:var(--text-sm)]"
              >
                👥 邀请好友
              </button>
              <button
                type="button"
                onClick={() => setShowJoinBox((v) => !v)}
                aria-expanded={showJoinBox}
                className="party-btn party-btn-secondary w-full whitespace-nowrap !text-[length:var(--text-sm)]"
              >
                🔑 输入房码
              </button>
            </div>
          </div>

          {/* Expandable 6-Digit Room Code Join Form */}
          {showJoinBox ? (
            <form
              onSubmit={handleJoinSubmit}
              className="anim-fade-up mt-3 rounded-[var(--radius-md)] border border-[var(--border-gold)] bg-[var(--bg-surface-muted)] p-3"
            >
              <label
                htmlFor="join-room-code"
                className="mb-1.5 block text-[length:var(--text-xs)] font-bold text-[var(--brand-gold)]"
              >
                输入 6 位数字房间码加入好友牌桌
              </label>
              <div className="flex items-stretch gap-2">
                <input
                  id="join-room-code"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="例如 482916"
                  className="party-input tabular-nums flex-1 tracking-[0.2em] font-bold"
                />
                <button
                  type="submit"
                  disabled={actionPending || joinCode.length !== 6}
                  className="party-btn party-btn-gold shrink-0 !px-4"
                >
                  加入
                </button>
              </div>
            </form>
          ) : null}
        </section>

        {/* 3-Step Visual How-to-Play */}
        <section className="party-card p-4" aria-labelledby="how-to-play-heading">
          <h2
            id="how-to-play-heading"
            className="text-[length:var(--text-base)] font-extrabold text-[var(--text-primary)]"
          >
            ⚡ 3 步秒懂怎么玩
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-2.5">
            {[
              {
                step: '1',
                icon: '🃏',
                title: '领词入座，零安装开局',
                desc: '4–8 人同房对战，人数不够 AI 玩家自动补位；平民词与卧底词只差一点点，你的词仅自己可见。',
              },
              {
                step: '2',
                icon: '💬',
                title: '一句话描述（45s）',
                desc: '按座位轮流用一句话暗示自己的词，说漏原词会触发违规提醒，还要听出谁在浑水摸鱼。',
              },
              {
                step: '3',
                icon: '🕵️',
                title: '投票抓卧底 + AI 侦探结案卷宗',
                desc: '30 秒票出最可疑的人！终局由 AI 侦探引用你的原话、标注卧底破绽，一键保存金句分享卡片。',
              },
            ].map((item) => (
              <div
                key={item.step}
                className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface-elevated)] text-xl">
                  {item.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[length:var(--text-sm)] font-extrabold text-[var(--text-primary)]">
                    第 {item.step} 步 · {item.title}
                  </p>
                  <p className="mt-0.5 text-[length:var(--text-xs)] leading-relaxed text-[var(--text-secondary)]">
                    {item.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Product Highlights (SUBMISSION.md §1 评审 30 秒亮点) */}
        <section className="party-card p-4" aria-labelledby="highlights-heading">
          <h2
            id="highlights-heading"
            className="text-[length:var(--text-base)] font-extrabold text-[var(--text-primary)]"
          >
            ✨ 为什么这局不一样
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[
              { icon: '🤖', title: '三层真实 AI', desc: '主持发词 + 四人设陪玩 + 毒舌结案侦探' },
              { icon: '🛡️', title: '权威状态机', desc: '服务端定案 + 断网断 Key 降级兜底可玩' },
              { icon: '📲', title: '金句卷宗卡片', desc: '引用玩家原话点破破绽，一键存图晒圈' },
              { icon: '👴', title: '银发适老友好', desc: '大字高对比暖纸界面 + 普通话语音输入' },
            ].map((h) => (
              <div
                key={h.title}
                className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3"
              >
                <p className="text-[length:var(--text-sm)] font-extrabold text-[var(--text-primary)]">
                  {h.icon} {h.title}
                </p>
                <p className="mt-1 text-[length:var(--text-xs)] leading-snug text-[var(--text-secondary)]">
                  {h.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Silver Economy / Elderly Mode Interactive Spotlight */}
        <section className="party-card border-[var(--border-gold)] p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <span className="party-badge bg-[var(--brand-mint-soft)] text-[var(--role-civilian)]">
                👵 适老化模式 · 银发友好
              </span>
              <h2 className="mt-2 text-[length:var(--text-base)] font-extrabold text-[var(--text-primary)]">
                长辈也能轻松入局
              </h2>
              <p className="mt-1 text-[length:var(--text-xs)] leading-relaxed text-[var(--text-secondary)]">
                一键切换日光暖纸高对比大字界面，支持普通话语音说出描述，告别看不清和打字慢。
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              toggleElderlyMode();
              showToast(
                !elderlyMode ? '已开启长辈大字高对比模式' : '已切换回暗夜派对模式',
                'info'
              );
            }}
            aria-pressed={elderlyMode}
            className={`party-btn mt-3 w-full ${
              elderlyMode ? 'party-btn-primary' : 'party-btn-secondary'
            }`}
          >
            {elderlyMode ? '✅ 已开启长辈大字模式（点击恢复默认）' : '👓 点此一键体验「长辈大字模式」'}
          </button>
        </section>

        {/* Hackathon & Open-Source Footer */}
        <footer className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 p-4 text-center">
          <p className="text-[length:var(--text-xs)] font-extrabold text-[var(--text-primary)]">
            🏆 卧底派对 Undercover Party · THE FIRST 2027 线上黑客松
          </p>
          <p className="mt-1 text-[length:var(--text-xs)] text-[var(--text-muted)]">
            社交推理 × AI Agent × 银发友好 · 一个链接全都有
          </p>
        </footer>
      </main>
    </div>
  );
}
