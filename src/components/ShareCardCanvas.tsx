'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RoomState } from '@/lib/game-client';
import { usePreferences } from './PreferencesProvider';
import { resolveDossier } from './report-helpers';

interface ShareCardCanvasProps {
  room: RoomState;
  mySeat: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapChineseLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const chars = Array.from(text);
  const noLineStart = /^[，。！？、；：」”）》】]/;
  const lines: string[] = [];
  let line = '';

  for (const ch of chars) {
    if (ch === '\n') {
      lines.push(line);
      line = '';
      if (lines.length >= maxLines) break;
      continue;
    }
    const next = line + ch;
    if (ctx.measureText(next).width > maxWidth && line.length > 0) {
      if (noLineStart.test(ch)) {
        lines.push(next);
        line = '';
      } else {
        lines.push(line);
        line = ch;
      }
      if (lines.length >= maxLines) break;
    } else {
      line = next;
    }
  }
  if (line && lines.length < maxLines) {
    lines.push(line);
  }
  if (lines.length === maxLines && chars.join('').length > lines.join('').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.slice(0, Math.max(1, last.length - 1)) + '…';
  }
  return lines;
}

async function copyShareText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function ShareCardCanvas({ room, mySeat }: ShareCardCanvasProps) {
  const { showToast } = usePreferences();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copiedText, setCopiedText] = useState(false);

  const myPlayer = room.players.find((p) => p.seat === mySeat);
  const dossier = useMemo(() => resolveDossier(room), [room]);

  const undercoverNames =
    dossier.undercoverSeats
      .map((seat) => {
        const p = room.players.find((pl) => pl.seat === seat);
        return p ? `${p.avatar}${p.seat + 1}号 ${p.name}` : `${seat + 1}号`;
      })
      .join('、') || '神秘卧底';

  const mvpPlayer = room.players.find((p) => p.seat === dossier.mvpSeat) ?? null;
  const featuredQuote = dossier.quotes[0] ?? null;

  const drawPoster = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 750;
    const H = 1040;
    canvas.width = W;
    canvas.height = H;

    // 1. Midnight Detective Lounge Backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#140E29');
    bgGrad.addColorStop(0.5, '#0E0B1A');
    bgGrad.addColorStop(1, '#1C1028');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const orb1 = ctx.createRadialGradient(140, 140, 10, 140, 140, 290);
    orb1.addColorStop(0, 'rgba(255, 77, 121, 0.28)');
    orb1.addColorStop(1, 'rgba(255, 77, 121, 0)');
    ctx.fillStyle = orb1;
    ctx.fillRect(0, 0, W, 460);

    const orb2 = ctx.createRadialGradient(620, 280, 10, 620, 280, 260);
    orb2.addColorStop(0, 'rgba(255, 184, 77, 0.22)');
    orb2.addColorStop(1, 'rgba(255, 184, 77, 0)');
    ctx.fillStyle = orb2;
    ctx.fillRect(280, 0, 470, 560);

    // Outer Gold Case Border
    drawRoundedRect(ctx, 26, 26, W - 52, H - 52, 34);
    ctx.strokeStyle = 'rgba(255, 184, 77, 0.5)';
    ctx.lineWidth = 3;
    ctx.stroke();

    const fontSans =
      '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif';

    // 2. Top Case File Tag & Room Number
    drawRoundedRect(ctx, 54, 54, 330, 46, 23);
    ctx.fillStyle = 'rgba(255, 77, 121, 0.2)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 77, 121, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#FF89A6';
    ctx.font = `800 21px ${fontSans}`;
    ctx.fillText('🕵️ 卧底派对 · AI 侦探结案卷宗', 74, 84);

    ctx.fillStyle = '#C4BCDB';
    ctx.font = `700 20px monospace`;
    ctx.textAlign = 'right';
    ctx.fillText(`CASE #${room.roomCode}`, W - 58, 84);
    ctx.textAlign = 'left';

    // 3. HERO PUNCHLINE BOX (Golden Viral Centerpiece — Punchline First!)
    drawRoundedRect(ctx, 54, 124, W - 108, 300, 28);
    ctx.fillStyle = '#1E1636';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 184, 77, 0.72)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#FFB84D';
    ctx.font = `800 22px ${fontSans}`;
    ctx.fillText('⚡ AI 侦探当庭金句', 86, 168);

    ctx.fillStyle = '#FAF7F2';
    ctx.font = `900 40px ${fontSans}`;
    const punchLines = wrapChineseLines(ctx, `“${dossier.punchline}”`, W - 172, 3);
    punchLines.forEach((ln, idx) => {
      ctx.fillText(ln, 86, 230 + idx * 54);
    });

    // Subtle divider + Undercover Tell inside hero block
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(86, 376, W - 172, 1.5);
    ctx.fillStyle = '#FF7E9D';
    ctx.font = `700 20px ${fontSans}`;
    const tellShort = wrapChineseLines(ctx, `🚨 破绽：${dossier.undercoverTell}`, W - 172, 1)[0] ?? '';
    ctx.fillText(tellShort, 86, 408);

    // 4. Battle Result Strip (战绩)
    const isCivilianWin = room.winner === 'civilian';
    const myRoleLabel = myPlayer?.role === 'undercover' ? '卧底' : '平民';
    const iWon = myPlayer ? myPlayer.role === room.winner : false;

    drawRoundedRect(ctx, 54, 448, W - 108, 128, 24);
    ctx.fillStyle = '#17122B';
    ctx.fill();
    ctx.strokeStyle = isCivilianWin ? 'rgba(53, 226, 195, 0.48)' : 'rgba(255, 77, 121, 0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = isCivilianWin ? '#35E2C3' : '#FF4D79';
    ctx.font = `900 34px ${fontSans}`;
    ctx.fillText(
      isCivilianWin ? '🏆 平民获胜' : '🎭 卧底获胜',
      84,
      500
    );

    ctx.fillStyle = '#C4BCDB';
    ctx.font = `700 21px ${fontSans}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${room.players.length}人局 · 第 ${Math.max(1, room.round)} 轮结案`, W - 84, 498);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#FAF7F2';
    ctx.font = `700 23px ${fontSans}`;
    const myWordSnippet = myPlayer?.word ? ` · 词【${myPlayer.word}】` : '';
    ctx.fillText(
      `${myPlayer?.avatar ?? '🎭'} ${myPlayer?.name ?? '玩家'}（${myRoleLabel}${myWordSnippet}）· ${
        iWon ? '本局大获全胜！' : '差一步就翻盘！'
      }`,
      84,
      546
    );

    // 5. Featured Court Quote + Undercover / MVP Badges
    const quoteBoxY = 598;
    drawRoundedRect(ctx, 54, quoteBoxY, W - 108, 134, 22);
    ctx.fillStyle = '#1B1531';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (featuredQuote) {
      const qPlayer = room.players.find((p) => p.seat === featuredQuote.seat);
      ctx.fillStyle = '#C4BCDB';
      ctx.font = `700 20px ${fontSans}`;
      ctx.fillText(
        `🎙️ ${qPlayer?.avatar ?? '🎭'} ${featuredQuote.seat + 1}号 ${featuredQuote.name}  [${featuredQuote.tag}]`,
        82,
        quoteBoxY + 42
      );

      ctx.fillStyle = '#FAF7F2';
      ctx.font = `700 25px ${fontSans}`;
      const qLines = wrapChineseLines(ctx, `「${featuredQuote.text}」`, W - 168, 2);
      qLines.forEach((ln, idx) => {
        ctx.fillText(ln, 82, quoteBoxY + 82 + idx * 34);
      });
    } else {
      ctx.fillStyle = '#FAF7F2';
      ctx.font = `700 24px ${fontSans}`;
      const sLines = wrapChineseLines(ctx, dossier.summary, W - 168, 2);
      sLines.forEach((ln, idx) => {
        ctx.fillText(ln, 82, quoteBoxY + 56 + idx * 36);
      });
    }

    // Two Compact Award Pills
    const pillY = 752;
    const halfW = (W - 124) / 2;
    drawRoundedRect(ctx, 54, pillY, halfW, 74, 18);
    ctx.fillStyle = 'rgba(255, 77, 121, 0.15)';
    ctx.fill();
    ctx.fillStyle = '#FF7E9D';
    ctx.font = `800 18px ${fontSans}`;
    ctx.fillText('🎭 本局卧底', 76, pillY + 30);
    ctx.fillStyle = '#FAF7F2';
    ctx.font = `800 21px ${fontSans}`;
    ctx.fillText(undercoverNames.slice(0, 12), 76, pillY + 58);

    drawRoundedRect(ctx, 54 + halfW + 16, pillY, halfW, 74, 18);
    ctx.fillStyle = 'rgba(255, 184, 77, 0.15)';
    ctx.fill();
    ctx.fillStyle = '#FFB84D';
    ctx.font = `800 18px ${fontSans}`;
    ctx.fillText('🌟 最佳谜语人', 54 + halfW + 38, pillY + 30);
    ctx.fillStyle = '#FAF7F2';
    ctx.font = `800 21px ${fontSans}`;
    const mvpText = mvpPlayer ? `${mvpPlayer.avatar}${mvpPlayer.seat + 1}号 ${mvpPlayer.name}` : '—';
    ctx.fillText(mvpText.slice(0, 12), 54 + halfW + 38, pillY + 58);

    // 6. Invite Link CTA Footer Box
    drawRoundedRect(ctx, 54, 850, W - 108, 128, 22);
    ctx.fillStyle = '#241B40';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 184, 77, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#FFB84D';
    ctx.font = `900 25px ${fontSans}`;
    ctx.fillText('来一局？看 AI 侦探怎么点破你的破绽 →', 82, 898);

    const inviteUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/room/${room.roomCode}`
        : `房间码 ${room.roomCode}`;
    ctx.fillStyle = '#35E2C3';
    ctx.font = `700 21px monospace`;
    ctx.fillText(inviteUrl.slice(0, 46), 82, 938);

    ctx.fillStyle = '#8F85AD';
    ctx.font = `600 17px ${fontSans}`;
    ctx.fillText('零安装 · 一个人点开也能和 AI 玩「谁是卧底」· 卧底派对', 82, 966);

    try {
      setDataUrl(canvas.toDataURL('image/png'));
    } catch {
      // ignore
    }
  }, [dossier, featuredQuote, myPlayer, mvpPlayer, room.players, room.roomCode, room.round, room.winner, undercoverNames]);

  useEffect(() => {
    drawPoster();
  }, [drawPoster]);

  const handleSaveImage = () => {
    if (!dataUrl) {
      showToast('战绩卡片正在生成，请稍候再试', 'warning');
      return;
    }
    try {
      const link = document.createElement('a');
      link.download = `undercover-party-${room.roomCode}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showToast('结案金句卡已保存！快晒出去拉朋友来玩', 'success');
    } catch {
      showToast('浏览器限制自动下载，可长按上方预览图保存', 'info');
    }
  };

  const handleCopyShare = async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const link = origin ? `${origin}/room/${room.roomCode}` : `/room/${room.roomCode}`;
    const winText = room.winner === 'civilian' ? '平民获胜' : '卧底获胜';
    const text = `🕵️ 我在《卧底派对》被 AI 侦探当庭宣判了：\n“${dossier.punchline}”\n本局战绩：${winText}（房间 ${room.roomCode}）· 破绽：${dossier.undercoverTell}\n一个人点开就能和 AI 玩，看你能撑几轮 → ${link}`;

    const ok = await copyShareText(text);
    if (ok) {
      setCopiedText(true);
      showToast('金句战绩文案已复制！', 'success');
      window.setTimeout(() => setCopiedText(false), 2200);
    } else {
      showToast('复制失败，请手动分享页面链接', 'warning');
    }
  };

  return (
    <div className="party-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[length:var(--text-base)] font-extrabold text-[var(--text-primary)]">
            📸 结案金句分享卡片
          </h3>
          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            金句 + 战绩 + 邀请链接一图打包，晒圈拉朋友来破案
          </p>
        </div>
      </div>

      <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
      {dataUrl ? (
        <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[#0E0B1A]">
          <img
            src={dataUrl}
            alt="卧底派对结案金句战绩分享卡片预览"
            className="block h-auto w-full"
          />
        </div>
      ) : (
        <div className="flex h-40 items-center justify-center rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] text-[length:var(--text-sm)] text-[var(--text-muted)]">
          正在绘制结案分享卡片…
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={handleSaveImage}
          className="party-btn party-btn-gold w-full whitespace-nowrap !text-[length:var(--text-sm)]"
        >
          📸 保存战绩图
        </button>
        <button
          type="button"
          onClick={handleCopyShare}
          className="party-btn party-btn-secondary w-full whitespace-nowrap !text-[length:var(--text-sm)]"
        >
          {copiedText ? '✅ 已复制' : '📋 复制文案'}
        </button>
      </div>
    </div>
  );
}
