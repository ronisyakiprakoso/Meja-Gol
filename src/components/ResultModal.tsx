import { Home, RotateCcw, Trophy } from 'lucide-react';
import type { MatchSummary, SavedStats } from '../game/types';

interface ResultModalProps {
  summary: MatchSummary;
  stats: SavedStats;
  onPlayAgain: () => void;
  onMenu: () => void;
}

export function ResultModal({ summary, stats, onPlayAgain, onMenu }: ResultModalProps) {
  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
      <div className="animate-overlay-in w-full max-w-[390px] rounded-2xl border border-white/14 bg-[#161D19] p-5 shadow-[0_24px_60px_rgba(0,0,0,0.7)] sm:p-6">
        {/* Winner Header */}
        <div className="flex flex-col items-center text-center">
          <div
            className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-lg"
            style={{ backgroundColor: summary.winnerColor }}
          >
            <Trophy className="h-6 w-6" />
          </div>
          <p className="text-xs font-medium text-[#A8B0AA]">
            {summary.arena === 'soccer' ? 'Sepak Bola Meja' : 'Hoki Meja'} · {summary.mode}
          </p>
          <h2 className="mt-0.5 font-[Outfit,system-ui,sans-serif] text-2xl font-extrabold text-[#F8F5EE] sm:text-3xl">
            {summary.winnerLabel}
            {summary.winnerIsAi ? ' (AI)' : ''} Menang
          </h2>
        </div>

        {/* Standings Table */}
        <div className="mt-4 divide-y divide-white/8 overflow-hidden rounded-xl border border-white/10 bg-[#0E1310]">
          {summary.players.map((pl) => {
            const isWinner = pl.id === summary.winnerId;
            return (
              <div
                key={pl.id}
                className={`flex items-center justify-between px-3.5 py-2.5 text-sm ${
                  isWinner ? 'bg-white/6' : ''
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="tabular-nums w-5 text-xs font-bold text-[#A8B0AA]">#{pl.rank}</span>
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: pl.color }}
                    aria-hidden="true"
                  />
                  <span className={`font-semibold ${isWinner ? 'text-white' : 'text-[#D6D3CB]'}`}>
                    {pl.label}
                    {pl.isAi ? ' (AI)' : ''}
                  </span>
                </div>
                <div className="tabular-nums flex items-center gap-3 text-xs font-semibold text-[#C8CEC9]">
                  {summary.mode === '4P' ? (
                    <>
                      <span>{pl.eliminated ? 'Gugur' : `${pl.lives} nyawa`}</span>
                      <span className="text-[#A8B0AA]">·</span>
                      <span className="text-sm font-bold text-white">{pl.score} gol</span>
                    </>
                  ) : (
                    <span className="font-[Outfit,system-ui,sans-serif] text-lg font-extrabold text-white">
                      {pl.score}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Match highlights (clean unboxed metrics separated with borders) */}
        <div className="mt-3.5 grid grid-cols-3 gap-2 border-t border-white/10 pt-3.5 text-center">
          <div>
            <div className="text-[11px] text-[#A8B0AA]">Durasi</div>
            <div className="tabular-nums mt-0.5 font-[JetBrains_Mono,monospace] text-sm font-bold text-[#F5F2EB]">
              {formatDuration(summary.durationSec)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#A8B0AA]">Reli Terbaik</div>
            <div className="tabular-nums mt-0.5 font-[JetBrains_Mono,monospace] text-sm font-bold text-[#F5F2EB]">
              {summary.maxRallyHits}x
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[#A8B0AA]">Puncak Laju</div>
            <div className="tabular-nums mt-0.5 font-[JetBrains_Mono,monospace] text-sm font-bold text-[#D4A359]">
              {summary.maxBallSpeedKmh} km/j
            </div>
          </div>
        </div>

        {/* All-time local win tally */}
        {stats.matchesPlayed > 0 && (
          <div className="mt-3 text-center text-[11px] text-[#A8B0AA]">
            Rekor menang: P1 <span className="tabular-nums text-[#F5F2EB]">{stats.winsByPlayer[0]}</span> · P2{' '}
            <span className="tabular-nums text-[#F5F2EB]">{stats.winsByPlayer[1]}</span>
            {summary.mode === '4P' && (
              <>
                {' '}
                · P3 <span className="tabular-nums text-[#F5F2EB]">{stats.winsByPlayer[2]}</span> · P4{' '}
                <span className="tabular-nums text-[#F5F2EB]">{stats.winsByPlayer[3]}</span>
              </>
            )}
          </div>
        )}

        {/* Primary & Secondary Actions */}
        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={onPlayAgain}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 font-[Outfit,system-ui,sans-serif] text-base font-bold text-white shadow-[0_8px_20px_rgba(220,38,38,0.3)] transition-transform duration-150 hover:bg-[#EF4444] active:scale-[0.985]"
          >
            <RotateCcw className="h-4 w-4" />
            Main Lagi
          </button>
          <button
            type="button"
            onClick={onMenu}
            className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-white/6 px-4 text-sm font-medium text-[#D6D3CB] transition-colors hover:bg-white/12"
          >
            <Home className="h-4 w-4" />
            Ubah Mode
          </button>
        </div>
      </div>
    </div>
  );
}
