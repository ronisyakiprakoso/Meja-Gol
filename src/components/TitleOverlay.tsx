import { Music, Volume2, VolumeX } from 'lucide-react';
import type { AiDifficulty, ArenaType, GameConfig, PlayerMode, SavedStats } from '../game/types';

interface TitleOverlayProps {
  config: GameConfig;
  stats: SavedStats;
  onChangeConfig: (patch: Partial<GameConfig>) => void;
  onStart: () => void;
}

export function TitleOverlay({ config, stats, onChangeConfig, onStart }: TitleOverlayProps) {
  const modes: Array<{ value: PlayerMode; label: string }> = [
    { value: '1P', label: '1P vs AI' },
    { value: '2P', label: '2 Pemain' },
    { value: '4P', label: '4 Pemain' },
  ];

  const arenas: Array<{ value: ArenaType; label: string }> = [
    { value: 'soccer', label: 'Sepak Bola' },
    { value: 'hockey', label: 'Hoki Meja' },
  ];

  const difficulties: Array<{ value: AiDifficulty; label: string }> = [
    { value: 'easy', label: 'Santai' },
    { value: 'normal', label: 'Normal' },
    { value: 'hard', label: 'Pro' },
  ];

  const targetUnit = config.mode === '4P' ? 'Nyawa' : 'Gol';

  return (
    <div className="fixed inset-0 z-20 flex flex-col items-center justify-center p-4 sm:p-6">
      {/* Soft radial scrim over live AI exhibition canvas for guaranteed legibility */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at center, rgba(12, 16, 14, 0.72) 0%, rgba(12, 16, 14, 0.56) 58%, rgba(10, 14, 12, 0.78) 100%)',
        }}
      />

      {/* Audio buttons in top-right perimeter */}
      <div className="absolute top-4 right-4 z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChangeConfig({ musicMuted: !config.musicMuted })}
          aria-label={config.musicMuted ? 'Nyalakan musik' : 'Matikan musik'}
          aria-pressed={!config.musicMuted}
          className={`relative flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-[#161D19]/85 transition-colors hover:bg-[#232E28] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A359] ${
            config.musicMuted || config.muted ? 'text-[#7F8881]' : 'text-[#D4A359]'
          }`}
        >
          <Music className="h-5 w-5" />
          {(config.musicMuted || config.muted) && (
            <span aria-hidden="true" className="absolute h-6 w-0.5 rotate-45 rounded-full bg-current" />
          )}
        </button>
        <button
          type="button"
          onClick={() => onChangeConfig({ muted: !config.muted })}
          aria-label={config.muted ? 'Nyalakan suara' : 'Bisukan suara'}
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-[#161D19]/85 text-[#F5F2EB] transition-colors hover:bg-[#232E28] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A359]"
        >
          {config.muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
        </button>
      </div>

      {/* Main Centered Lockup & Compact Setup Panel */}
      <div className="animate-overlay-in relative z-20 flex max-h-full w-full max-w-[430px] flex-col items-center overflow-y-auto py-2">
        {/* Bespoke inline SVG Title Lockup */}
        <svg
          viewBox="0 0 360 112"
          className="mb-2 h-auto w-[280px] sm:w-[320px] drop-shadow-[0_6px_18px_rgba(0,0,0,0.6)]"
          role="img"
          aria-label="Meja Gol"
        >
          <defs>
            <linearGradient id="brassGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F5D99B" />
              <stop offset="55%" stopColor="#D4A359" />
              <stop offset="100%" stopColor="#9C6E2E" />
            </linearGradient>
          </defs>
          {/* Minimal tabletop crest emblem */}
          <rect
            x="148"
            y="6"
            width="64"
            height="22"
            rx="11"
            fill="none"
            stroke="url(#brassGrad)"
            strokeWidth="2.5"
          />
          <line x1="180" y1="6" x2="180" y2="28" stroke="url(#brassGrad)" strokeWidth="2" />
          <circle cx="180" cy="17" r="5" fill="#F5F2EB" />
          <circle cx="163" cy="17" r="4" fill="#DC2626" />
          <circle cx="197" cy="17" r="4" fill="#2563EB" />

          {/* Bold geometric athletic display wordmark */}
          <text
            x="180"
            y="84"
            textAnchor="middle"
            fontFamily="Outfit, system-ui, sans-serif"
            fontWeight="800"
            fontSize="60"
            letterSpacing="2"
            fill="#F8F5EE"
            stroke="#0F1412"
            strokeWidth="4"
            paintOrder="stroke fill"
          >
            MEJA <tspan fill="url(#brassGrad)">GOL</tspan>
          </text>
          <line x1="78" y1="98" x2="282" y2="98" stroke="url(#brassGrad)" strokeWidth="2" strokeOpacity="0.65" />
        </svg>

        <p className="mb-5 text-center text-sm font-medium text-[#D6D3CB]">
          Main bersamaan di satu layar — geser pemukul, cetak gol!
        </p>

        {/* Clean single-level walnut-slate setup card */}
        <div className="w-full space-y-3.5 rounded-2xl border border-white/12 bg-[#161D19]/92 p-4 shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
          {/* Player Mode */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-[#A8B0AA]">
              <span>Jumlah Pemain</span>
              {stats.matchesPlayed > 0 && (
                <span className="tabular-nums text-[#D4A359]">
                  {stats.matchesPlayed} laga selesai
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0E1310] p-1">
              {modes.map((m) => {
                const active = config.mode === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => onChangeConfig({ mode: m.value })}
                    className={`min-h-[42px] whitespace-nowrap rounded-lg px-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#D4A359] text-[#141916] shadow-sm'
                        : 'text-[#C8CEC9] hover:bg-white/6 hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Arena Surface */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[#A8B0AA]">Jenis Meja</div>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0E1310] p-1">
              {arenas.map((a) => {
                const active = config.arena === a.value;
                return (
                  <button
                    key={a.value}
                    type="button"
                    onClick={() => onChangeConfig({ arena: a.value })}
                    className={`min-h-[42px] whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${
                      active
                        ? a.value === 'soccer'
                          ? 'bg-[#1B7A43] text-white shadow-sm'
                          : 'bg-[#2563EB] text-white shadow-sm'
                        : 'text-[#C8CEC9] hover:bg-white/6 hover:text-white'
                    }`}
                  >
                    {a.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Target Score & Extra Ball Row */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#A8B0AA]">Target {targetUnit}</div>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0E1310] p-1">
                {[3, 5, 7].map((val) => {
                  const active = config.targetScore === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onChangeConfig({ targetScore: val })}
                      className={`tabular-nums min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                        active
                          ? 'bg-[#F5F2EB] text-[#141916]'
                          : 'text-[#C8CEC9] hover:bg-white/6 hover:text-white'
                      }`}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#A8B0AA]">Jumlah Bola</div>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0E1310] p-1">
                <button
                  type="button"
                  onClick={() => onChangeConfig({ doubleBall: false })}
                  className={`min-h-[38px] whitespace-nowrap rounded-lg text-xs font-semibold transition-colors ${
                    !config.doubleBall
                      ? 'bg-[#F5F2EB] text-[#141916]'
                      : 'text-[#C8CEC9] hover:bg-white/6 hover:text-white'
                  }`}
                >
                  1 Bola
                </button>
                <button
                  type="button"
                  onClick={() => onChangeConfig({ doubleBall: true })}
                  className={`min-h-[38px] whitespace-nowrap rounded-lg text-xs font-semibold transition-colors ${
                    config.doubleBall
                      ? 'bg-[#DC2626] text-white'
                      : 'text-[#C8CEC9] hover:bg-white/6 hover:text-white'
                  }`}
                >
                  2 Bola
                </button>
              </div>
            </div>
          </div>

          {/* Conditional AI Difficulty (only for 1P mode) */}
          {config.mode === '1P' && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#A8B0AA]">Tingkat AI</div>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0E1310] p-1">
                {difficulties.map((d) => {
                  const active = config.aiDifficulty === d.value;
                  return (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() => onChangeConfig({ aiDifficulty: d.value })}
                      className={`min-h-[38px] whitespace-nowrap rounded-lg text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[#F5F2EB] text-[#141916]'
                          : 'text-[#C8CEC9] hover:bg-white/6 hover:text-white'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Primary Start CTA */}
          <button
            type="button"
            onClick={onStart}
            className="mt-1 flex min-h-[50px] w-full items-center justify-center rounded-xl bg-[#DC2626] px-6 font-[Outfit,system-ui,sans-serif] text-base font-bold tracking-wide text-white shadow-[0_8px_24px_rgba(220,38,38,0.35)] transition-transform duration-150 hover:bg-[#EF4444] active:scale-[0.985] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5D99B]"
          >
            Mulai Main
          </button>
        </div>

        {/* Single flat control hint line */}
        <p className="mt-4 text-center text-xs text-[#AEB5AF]">
          Sentuh &amp; geser di sisi masing-masing · Enter Mulai · Esc Jeda
        </p>
      </div>
    </div>
  );
}
