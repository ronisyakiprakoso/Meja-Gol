import { Home, Music, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';

interface PauseModalProps {
  muted: boolean;
  musicMuted: boolean;
  onToggleMute: () => void;
  onToggleMusic: () => void;
  onResume: () => void;
  onRestart: () => void;
  onMenu: () => void;
}

export function PauseModal({
  muted,
  musicMuted,
  onToggleMute,
  onToggleMusic,
  onResume,
  onRestart,
  onMenu,
}: PauseModalProps) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4">
      <div className="animate-overlay-in w-full max-w-[340px] rounded-2xl border border-white/14 bg-[#161D19] p-6 text-center shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
        <h2 className="font-[Outfit,system-ui,sans-serif] text-2xl font-bold tracking-tight text-[#F8F5EE]">
          Permainan Dijeda
        </h2>
        <p className="mt-1 text-xs text-[#A8B0AA]">Tekan Esc atau Lanjut untuk kembali bertanding</p>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4A359] px-4 text-sm font-bold text-[#141916] transition-transform duration-150 hover:bg-[#E2B66E] active:scale-[0.985]"
          >
            <Play className="h-4 w-4 fill-current" />
            Lanjut Main
          </button>

          <button
            type="button"
            onClick={onRestart}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-white/8 px-4 text-sm font-semibold text-[#F5F2EB] transition-colors hover:bg-white/14"
          >
            <RotateCcw className="h-4 w-4" />
            Ulangi Laga
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onToggleMusic}
              className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-white/6 px-3 text-xs font-medium transition-colors hover:bg-white/12 ${
                musicMuted || muted ? 'text-[#8C948E]' : 'text-[#D4A359]'
              }`}
            >
              <Music className="h-4 w-4" />
              {musicMuted ? 'Musik: Mati' : 'Musik: Nyala'}
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-white/6 px-3 text-xs font-medium text-[#D6D3CB] transition-colors hover:bg-white/12"
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              {muted ? 'Suara: Mati' : 'Suara: Nyala'}
            </button>
          </div>

          <button
            type="button"
            onClick={onMenu}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium text-[#A8B0AA] transition-colors hover:bg-white/6 hover:text-white"
          >
            <Home className="h-4 w-4" />
            Menu Utama
          </button>
        </div>
      </div>
    </div>
  );
}
