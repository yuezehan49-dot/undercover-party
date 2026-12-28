'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PlayerState, RoomState } from '@/lib/game-client';
import { CountdownBar } from './CountdownBar';
import { VoiceInputButton } from './VoiceInputButton';
import { usePreferences } from './PreferencesProvider';

interface GameTableViewProps {
  room: RoomState;
  mySeat: number;
  myPlayer: PlayerState | null;
  actionPending: boolean;
  lastEliminatedSeats: number[];
  onSubmitDescription: (content: string) => Promise<void>;
  onVote: (targetSeat: number) => Promise<void>;
}

const PHASE_META: Record<
  string,
  { badge: string; title: string; accentClass: string }
> = {
  dealing: {
    badge: '🃏 发词阶段',
    title: '正在发放秘密词，请记住你的词',
    accentClass: 'bg-[var(--brand-violet-soft)] text-[var(--text-primary)]',
  },
  describing: {
    badge: '💬 描述阶段',
    title: '按座位轮流用一句话描述你的词',
    accentClass: 'bg-[var(--brand-gold-soft)] text-[var(--brand-gold)]',
  },
  voting: {
    badge: '🗳️ 投票阶段',
    title: '点击头像，票出你怀疑的卧底',
    accentClass: 'bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]',
  },
  round_result: {
    badge: '📢 本轮结算',
    title: '投票结果已揭晓',
    accentClass: 'bg-[var(--brand-mint-soft)] text-[var(--brand-mint)]',
  },
};

export function GameTableView({
  room,
  mySeat,
  myPlayer,
  actionPending,
  lastEliminatedSeats,
  onSubmitDescription,
  onVote,
}: GameTableViewProps) {
  const { elderlyMode } = usePreferences();
  const [wordHidden, setWordHidden] = useState(false);
  const [draft, setDraft] = useState('');
  const [selectedVoteSeat, setSelectedVoteSeat] = useState<number | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  // Reset local selection when phase or round changes
  useEffect(() => {
    setSelectedVoteSeat(null);
  }, [room.phase, room.round]);

  // Auto-scroll description feed to newest clue
  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [room.descriptions.length, room.currentPlayerSeat]);

  const phaseInfo = PHASE_META[room.phase] ?? PHASE_META.describing;
  const hostLine =
    typeof (room as RoomState & { hostLine?: string }).hostLine === 'string'
      ? (room as RoomState & { hostLine?: string }).hostLine?.trim()
      : '';
  const currentSpeaker =
    room.currentPlayerSeat !== null
      ? room.players.find((p) => p.seat === room.currentPlayerSeat) ?? null
      : null;

  const isMyTurnToDescribe =
    room.phase === 'describing' &&
    room.currentPlayerSeat === mySeat &&
    Boolean(myPlayer?.alive);

  const isBotThinking =
    room.phase === 'describing' &&
    Boolean(currentSpeaker?.isBot) &&
    Boolean(currentSpeaker?.alive);

  const myVote = useMemo(
    () => room.votes.find((v) => v.seat === mySeat) ?? null,
    [room.votes, mySeat]
  );

  const voteCountsBySeat = useMemo(() => {
    const map = new Map<number, number>();
    for (const v of room.votes) {
      map.set(v.targetSeat, (map.get(v.targetSeat) ?? 0) + 1);
    }
    return map;
  }, [room.votes]);

  const eliminatedPlayersThisRound = useMemo(() => {
    if (lastEliminatedSeats.length > 0) {
      return room.players.filter((p) => lastEliminatedSeats.includes(p.seat));
    }
    if (room.phase === 'round_result' && room.votes.length > 0) {
      return room.players.filter((p) => !p.alive && (voteCountsBySeat.get(p.seat) ?? 0) > 0);
    }
    return [];
  }, [lastEliminatedSeats, room.phase, room.players, room.votes.length, voteCountsBySeat]);

  const handleDescribeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || actionPending || !isMyTurnToDescribe) return;
    const text = draft.trim();
    setDraft('');
    await onSubmitDescription(text);
  };

  const handleConfirmVote = async () => {
    if (selectedVoteSeat === null || actionPending || myVote) return;
    await onVote(selectedVoteSeat);
  };

  const countdownSeconds =
    room.phase === 'voting' ? room.config.voteSeconds : room.config.describeSeconds;
  const countdownKey = `${room.round}-${room.phase}-${room.currentPlayerSeat ?? 'none'}`;
  const showCountdown = room.phase === 'describing' || room.phase === 'voting';

  return (
    <section className="flex flex-col gap-3.5 pb-4 anim-fade-up">
      {/* 1. Phase & Countdown Banner */}
      <div className="party-card p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="party-badge tabular-nums bg-[var(--bg-surface-elevated)] text-[var(--text-primary)]">
              第 {Math.max(1, room.round)} 轮
            </span>
            <span className={`party-badge ${phaseInfo.accentClass}`}>
              {room.phase === 'voting' && room.isRevote ? '⚖️ 平票重投' : phaseInfo.badge}
            </span>
          </div>
          {room.phase === 'describing' && currentSpeaker ? (
            <span className="text-[length:var(--text-xs)] font-bold text-[var(--brand-gold)]">
              {currentSpeaker.seat === mySeat
                ? '✨ 轮到你发言！'
                : `轮到 ${currentSpeaker.seat + 1}号 ${currentSpeaker.name}`}
            </span>
          ) : null}
        </div>

        <p className="mt-1.5 text-[length:var(--text-sm)] font-semibold text-[var(--text-secondary)]">
          {room.phase === 'voting' && room.isRevote
            ? '上轮投票出现平票，请重新投票决出出局者'
            : phaseInfo.title}
        </p>

        {hostLine ? (
          <p className="mt-1.5 rounded-[var(--radius-sm)] border border-[var(--border-gold)] bg-[var(--brand-gold-soft)] px-2.5 py-1.5 text-[length:var(--text-xs)] font-extrabold text-[var(--text-primary)]">
            🎤 AI 主持：{hostLine}
          </p>
        ) : null}

        {showCountdown ? (
          <div className="mt-2.5">
            <CountdownBar
              totalSeconds={countdownSeconds}
              phaseEndsAt={room.phaseEndsAt}
              resetKey={countdownKey}
              active={showCountdown}
              label={
                room.phase === 'voting'
                  ? room.isRevote
                    ? '重投倒计时'
                    : '投票倒计时'
                  : '本位发言倒计时'
              }
            />
          </div>
        ) : null}
      </div>

      {/* 2. Secret Word Card (ONLY visible to me; tap to shield from onlookers) */}
      <div
        className={`party-card-elevated anim-card-deal relative overflow-hidden p-4 ${
          myPlayer && !myPlayer.alive ? 'opacity-75' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[length:var(--text-xs)] font-bold text-[var(--text-secondary)]">
                🔒 你的秘密词（仅本人可见）
              </span>
              {myPlayer && !myPlayer.alive ? (
                <span className="party-badge bg-[var(--status-out-bg)] text-[var(--status-out)]">
                  已出局
                </span>
              ) : null}
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-[length:var(--text-2xl)] font-black tracking-wide text-[var(--brand-gold)]">
                {wordHidden ? '● ● ● ●' : myPlayer?.word || '发词中…'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setWordHidden((v) => !v)}
            aria-pressed={wordHidden}
            className="party-btn party-btn-secondary shrink-0 !min-h-[42px] !px-3 !py-1.5 !text-[length:var(--text-xs)]"
          >
            {wordHidden ? '👁️ 显示词' : '🙈 遮挡防偷看'}
          </button>
        </div>
      </div>

      {/* 3. Round Result Spotlight (when phase === 'round_result') */}
      {room.phase === 'round_result' ? (
        <div className="party-card anim-pop-in border-[var(--border-brand)] bg-[var(--role-undercover-bg)] p-4 text-center">
          {eliminatedPlayersThisRound.length > 0 ? (
            <>
              <p className="text-[length:var(--text-xs)] font-bold text-[var(--brand-primary)]">
                🚨 本轮投票出局
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
                {eliminatedPlayersThisRound.map((p) => (
                  <div key={p.id} className="flex items-center gap-2">
                    <span className="text-3xl">{p.avatar}</span>
                    <span className="text-[length:var(--text-xl)] font-black text-[var(--text-primary)]">
                      {p.seat + 1}号 {p.name}
                    </span>
                    <span className="party-badge anim-stamp-out border border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white">
                      已出局
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <p className="text-[length:var(--text-base)] font-extrabold text-[var(--text-primary)]">
                ⚖️ 本轮平票，无人出局
              </p>
              <p className="mt-1 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                准备进入下一轮较量…
              </p>
            </>
          )}
          <p className="mt-2 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            正在判定胜负，请稍候…
          </p>
        </div>
      ) : null}

      {/* 4. Players Seat Grid (4-8 seats, 375px friendly) */}
      <div className="party-card p-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-[length:var(--text-sm)] font-extrabold text-[var(--text-primary)]">
            牌桌座位（按号发言）
          </h2>
          <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
            存活 {room.players.filter((p) => p.alive).length}/{room.players.length}
          </span>
        </div>

        <div className={`grid gap-2 ${elderlyMode ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'}`}>
          {room.players.map((player) => {
            const isMe = player.seat === mySeat;
            const isSpeaking =
              room.phase === 'describing' && room.currentPlayerSeat === player.seat && player.alive;
            const hasSpoken = room.descriptions.some((d) => d.seat === player.seat);
            const canVoteTarget =
              room.phase === 'voting' &&
              Boolean(myPlayer?.alive) &&
              player.alive &&
              !isMe &&
              !myVote;
            const isSelected = selectedVoteSeat === player.seat || myVote?.targetSeat === player.seat;
            const votesReceived = voteCountsBySeat.get(player.seat) ?? 0;

            return (
              <button
                key={player.id}
                type="button"
                disabled={!canVoteTarget}
                onClick={() => {
                  if (canVoteTarget) setSelectedVoteSeat(player.seat);
                }}
                aria-pressed={isSelected}
                aria-label={`${player.seat + 1}号 ${player.name}${!player.alive ? '，已出局' : ''}${canVoteTarget ? '，点击选择投票' : ''}`}
                className={`relative flex flex-col items-start rounded-[var(--radius-md)] border p-2.5 text-left transition ${
                  !player.alive
                    ? 'border-[var(--border-subtle)] bg-[var(--status-out-bg)] opacity-60'
                    : isSelected
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-soft)] ring-2 ring-[var(--brand-primary)]'
                      : isSpeaking
                        ? 'border-[var(--brand-gold)] bg-[var(--brand-gold-soft)] anim-speaker-pulse'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]'
                } ${canVoteTarget ? 'cursor-pointer hover:border-[var(--brand-primary)]' : 'cursor-default'}`}
              >
                <div className="flex w-full items-center gap-2">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface-elevated)] text-xl">
                    {player.avatar}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="tabular-nums shrink-0 whitespace-nowrap text-[length:var(--text-xs)] font-bold text-[var(--text-muted)]">
                        {player.seat + 1}号
                      </span>
                      <span className="truncate text-[length:var(--text-sm)] font-extrabold text-[var(--text-primary)]">
                        {player.name}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      {isMe ? (
                        <span className="text-[11px] font-bold text-[var(--brand-gold)]">你</span>
                      ) : player.isBot ? (
                        <span className="text-[11px] font-semibold text-[var(--text-muted)]">AI</span>
                      ) : null}

                      {isSpeaking ? (
                        <span className="text-[11px] font-bold text-[var(--brand-gold)]">
                          {player.isBot ? '思考中…' : '发言中'}
                        </span>
                      ) : hasSpoken && room.phase === 'describing' && player.alive ? (
                        <span className="text-[11px] font-bold text-[var(--brand-mint)]">✓ 已发言</span>
                      ) : canVoteTarget ? (
                        <span className="text-[11px] font-bold text-[var(--brand-primary)]">
                          {isSelected ? '✓ 已选' : '点此投票'}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Eliminated Stamp */}
                {!player.alive ? (
                  <span className="anim-stamp-out pointer-events-none absolute right-2 top-2 rounded-md border border-[var(--status-danger)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] font-black text-[var(--status-danger)]">
                    已出局
                  </span>
                ) : null}

                {/* Vote Count Pill */}
                {votesReceived > 0 && (room.phase === 'voting' || room.phase === 'round_result') ? (
                  <span className="party-badge tabular-nums absolute right-2 top-2 bg-[var(--brand-primary)] text-white">
                    {votesReceived} 票
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* 5. Descriptions Log */}
      <div className="party-card p-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-[length:var(--text-sm)] font-extrabold text-[var(--text-primary)]">
            本轮描述记录
          </h2>
          <span className="tabular-nums text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {room.descriptions.length}/
            {Math.max(room.descriptions.length, room.players.filter((p) => p.alive).length)} 条
          </span>
        </div>

        <div className="flex max-h-[260px] flex-col gap-2 overflow-y-auto pr-1">
          {room.descriptions.length === 0 && !isBotThinking ? (
            <div className="rounded-[var(--radius-sm)] bg-[var(--bg-surface-muted)] px-3 py-4 text-center text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              还没有人发言。轮到你时，用一句话含蓄形容你的秘密词吧！
            </div>
          ) : null}

          {room.descriptions.map((desc, idx) => {
            const speaker = room.players.find((p) => p.seat === desc.seat);
            const isMine = desc.seat === mySeat;
            return (
              <div
                key={`${room.round}-${desc.seat}-${idx}`}
                className={`rounded-[var(--radius-md)] border px-3 py-2.5 ${
                  desc.violation
                    ? 'anim-violation-shake border-[var(--status-violation)] bg-[var(--status-violation-bg)]'
                    : isMine
                      ? 'border-[var(--border-gold)] bg-[var(--brand-gold-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[length:var(--text-xs)] font-extrabold text-[var(--text-secondary)]">
                    {speaker?.avatar ?? '🎭'} {desc.seat + 1}号 {speaker?.name ?? '玩家'}
                    {isMine ? '（你）' : ''}
                  </span>
                  {desc.violation ? (
                    <span className="party-badge bg-[var(--status-violation)] text-white">
                      ⚠️ 违规提醒
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                  「{desc.content}」
                </p>
                {desc.violation ? (
                  <p className="mt-1 text-[length:var(--text-xs)] font-bold text-[var(--status-violation)]">
                    描述疑似包含原词或关联字，已被主持标红提醒！
                  </p>
                ) : null}
              </div>
            );
          })}

          {/* Bot Typing Indicator */}
          {isBotThinking && currentSpeaker ? (
            <div
              className="anim-fade-up flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2.5 text-[length:var(--text-sm)] text-[var(--text-secondary)]"
              role="status"
              aria-live="polite"
            >
              <span>
                {currentSpeaker.avatar} {currentSpeaker.seat + 1}号 {currentSpeaker.name} 正在组织语言
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--brand-gold)]" aria-hidden="true">
                <span className="typing-dot" />
                <span className="typing-dot" />
                <span className="typing-dot" />
              </span>
            </div>
          ) : null}

          <div ref={feedEndRef} />
        </div>
      </div>

      {/* 6. Sticky Bottom Action Dock */}
      <div className="sticky bottom-2 z-[var(--z-sticky)]">
        {room.phase === 'describing' ? (
          isMyTurnToDescribe ? (
            <form onSubmit={handleDescribeSubmit} className="party-card-elevated p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <label
                  htmlFor="clue-input"
                  className="text-[length:var(--text-xs)] font-extrabold text-[var(--brand-gold)]"
                >
                  ✨ 轮到你发言！用一句话描述你的词
                </label>
                <span className="tabular-nums text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {draft.length}/40
                </span>
              </div>

              <div className="flex items-stretch gap-2">
                <VoiceInputButton
                  disabled={actionPending}
                  onTranscript={(spoken) =>
                    setDraft((prev) => `${prev ? prev + ' ' : ''}${spoken}`.slice(0, 40))
                  }
                />
                <input
                  id="clue-input"
                  type="text"
                  maxLength={40}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="别说出原词，形容它的特点…"
                  className="party-input flex-1"
                  autoComplete="off"
                />
                <button
                  type="submit"
                  disabled={actionPending || !draft.trim()}
                  className="party-btn party-btn-primary shrink-0 !px-4"
                >
                  {actionPending ? '发送中' : '发送'}
                </button>
              </div>
            </form>
          ) : (
            <div className="party-card p-3 text-center text-[length:var(--text-sm)] font-bold text-[var(--text-secondary)]">
              {myPlayer && !myPlayer.alive
                ? '你已出局，静候本局揭晓 AI 侦探报告…'
                : currentSpeaker
                  ? `⏳ 正在等待 ${currentSpeaker.seat + 1}号 ${currentSpeaker.name} 发言…`
                  : '⏳ 正在准备进入投票阶段…'}
            </div>
          )
        ) : room.phase === 'voting' ? (
          <div className="party-card-elevated p-3">
            {myPlayer && !myPlayer.alive ? (
              <p className="text-center text-[length:var(--text-sm)] font-bold text-[var(--text-secondary)]">
                你已出局，等待存活玩家完成投票…
              </p>
            ) : myVote ? (
              <p className="text-center text-[length:var(--text-sm)] font-bold text-[var(--brand-mint)]">
                ✅ 你已投票给 {myVote.targetSeat + 1}号{' '}
                {room.players.find((p) => p.seat === myVote.targetSeat)?.name ?? ''}，等待开票…
              </p>
            ) : selectedVoteSeat !== null ? (
              <button
                type="button"
                disabled={actionPending}
                onClick={handleConfirmVote}
                className="party-btn party-btn-primary w-full !min-h-[52px]"
              >
                {actionPending
                  ? '正在计票…'
                  : `🗳️ 确认投票给 ${selectedVoteSeat + 1}号 ${
                      room.players.find((p) => p.seat === selectedVoteSeat)?.name ?? ''
                    }`}
              </button>
            ) : (
              <p className="text-center text-[length:var(--text-sm)] font-bold text-[var(--brand-primary)]">
                👆 请在上方牌桌点选你怀疑是卧底的玩家头像
              </p>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
