/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Music, Pause, Volume2, VolumeX } from 'lucide-react';
import { PauseModal } from './components/PauseModal';
import { ResultModal } from './components/ResultModal';
import { TitleOverlay } from './components/TitleOverlay';
import { TableHockeyEngine } from './game/engine';
import {
  loadConfig,
  loadStats,
  saveConfig,
  saveStats,
  type GameConfig,
  type GameScreen,
  type MatchSummary,
  type SavedStats,
} from './game/types';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<TableHockeyEngine | null>(null);

  const [config, setConfig] = useState<GameConfig>(() => loadConfig());
  const [stats, setStats] = useState<SavedStats>(() => loadStats());
  const [screen, setScreen] = useState<GameScreen>('TITLE');
  const [summary, setSummary] = useState<MatchSummary | null>(null);

  // Initialize isolated 60fps Canvas engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const initialConfig = loadConfig();
    const engine = new TableHockeyEngine(canvas, initialConfig, {
      onMatchEnd: (matchSummary) => {
        setSummary(matchSummary);
        setScreen('GAME_OVER');
        setStats((prev) => {
          const nextWins = [...prev.winsByPlayer] as [number, number, number, number];
          if (matchSummary.winnerId >= 0 && matchSummary.winnerId < 4 && !matchSummary.winnerIsAi) {
            nextWins[matchSummary.winnerId] += 1;
          }
          const nextFastest =
            matchSummary.fastestGoalSec !== null &&
            (prev.fastestGoalSec === null || matchSummary.fastestGoalSec < prev.fastestGoalSec)
              ? matchSummary.fastestGoalSec
              : prev.fastestGoalSec;
          const updated: SavedStats = {
            matchesPlayed: prev.matchesPlayed + 1,
            winsByPlayer: nextWins,
            fastestGoalSec: nextFastest,
            bestRally: Math.max(prev.bestRally, matchSummary.maxRallyHits),
          };
          saveStats(updated);
          return updated;
        });
      },
    });
    engineRef.current = engine;
    engine.start();

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const updateConfig = useCallback((patch: Partial<GameConfig>) => {
    setConfig((prev) => {
      const next: GameConfig = { ...prev, ...patch };
      saveConfig(next);
      if (engineRef.current) {
        engineRef.current.playClick();
        engineRef.current.setConfig(next);
      }
      return next;
    });
  }, []);

  const toggleMute = useCallback(() => {
    setConfig((prev) => {
      const next: GameConfig = { ...prev, muted: !prev.muted };
      saveConfig(next);
      engineRef.current?.setMuted(next.muted);
      return next;
    });
  }, []);

  const toggleMusic = useCallback(() => {
    setConfig((prev) => {
      const next: GameConfig = { ...prev, musicMuted: !prev.musicMuted };
      saveConfig(next);
      engineRef.current?.playClick();
      engineRef.current?.setMusicMuted(next.musicMuted);
      return next;
    });
  }, []);

  const handleStart = useCallback(() => {
    setSummary(null);
    setScreen('PLAYING');
    engineRef.current?.startMatch();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.pause();
    setScreen('PAUSED');
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.resume();
    setScreen('PLAYING');
  }, []);

  const handleMenu = useCallback(() => {
    setSummary(null);
    setScreen('TITLE');
    engineRef.current?.returnToTitle();
  }, []);

  // Global keyboard shortcuts (Enter/Space to start/restart, Esc/P to pause/resume)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (screen === 'PLAYING') {
          e.preventDefault();
          handlePause();
        } else if (screen === 'PAUSED') {
          e.preventDefault();
          handleResume();
        }
      } else if (e.code === 'Enter' || e.code === 'Space') {
        if (screen === 'TITLE' || screen === 'GAME_OVER') {
          e.preventDefault();
          handleStart();
        } else if (screen === 'PAUSED') {
          e.preventDefault();
          handleResume();
        }
      } else if (e.code === 'KeyM') {
        toggleMute();
      } else if (e.code === 'KeyB') {
        toggleMusic();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, handlePause, handleResume, handleStart, toggleMute, toggleMusic]);

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#121614]">
      {/* Isolated full-viewport game canvas container */}
      <div className="fixed inset-0">
        <canvas ref={canvasRef} className="game-canvas" aria-label="Arena Meja Gol" />
      </div>

      {/* Minimal low-occlusion perimeter HUD during active play */}
      {screen === 'PLAYING' && (
        <div className="pointer-events-none fixed inset-0 z-10 flex items-start justify-between p-3 sm:p-4">
          <button
            type="button"
            onClick={handlePause}
            aria-label="Jeda permainan"
            className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-[#161D19]/80 text-[#F5F2EB] transition-colors hover:bg-[#232E28] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A359]"
          >
            <Pause className="h-5 w-5" />
          </button>

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMusic}
              aria-label={config.musicMuted ? 'Nyalakan musik' : 'Matikan musik'}
              aria-pressed={!config.musicMuted}
              className={`relative flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-[#161D19]/80 transition-colors hover:bg-[#232E28] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A359] ${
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
              onClick={toggleMute}
              aria-label={config.muted ? 'Nyalakan suara' : 'Bisukan suara'}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-[#161D19]/80 text-[#F5F2EB] transition-colors hover:bg-[#232E28] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A359]"
            >
              {config.muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
            </button>
          </div>
        </div>
      )}

      {/* Title Screen overlay floating over live AI exhibition */}
      {screen === 'TITLE' && (
        <TitleOverlay config={config} stats={stats} onChangeConfig={updateConfig} onStart={handleStart} />
      )}

      {/* Pause Modal */}
      {screen === 'PAUSED' && (
        <PauseModal
          muted={config.muted}
          musicMuted={config.musicMuted}
          onToggleMute={toggleMute}
          onToggleMusic={toggleMusic}
          onResume={handleResume}
          onRestart={handleStart}
          onMenu={handleMenu}
        />
      )}

      {/* Victory / Match Summary Modal */}
      {screen === 'GAME_OVER' && summary && (
        <ResultModal summary={summary} stats={stats} onPlayAgain={handleStart} onMenu={handleMenu} />
      )}
    </main>
  );
}
