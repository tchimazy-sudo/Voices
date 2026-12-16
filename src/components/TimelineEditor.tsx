import React, { useRef } from 'react';
import { Play, Pause, SkipBack, Repeat, Trash2 } from 'lucide-react';
import type { BoneKeyframe, MouthKeyframe, MouthShape } from '../types/studio';

interface TimelineEditorProps {
  durationMs: number;
  currentTimeMs: number;
  isPlaying: boolean;
  isLooping: boolean;
  audioLabel: string | null;
  audioPeaks: number[];
  mouthKeyframes: MouthKeyframe[];
  boneKeyframes: BoneKeyframe[];
  selectedMouthId: string | null;
  onTogglePlay: () => void;
  onRewind: () => void;
  onToggleLoop: () => void;
  onSeek: (timeMs: number) => void;
  onSelectMouthBlock: (kf: MouthKeyframe) => void;
  onDeleteBoneKeyframe: (id: string) => void;
}

const SHAPE_COLORS: Record<MouthShape, string> = {
  REST: 'bg-slate-700/60 text-slate-300 border-slate-600/40',
  MBP: 'bg-amber-500/25 text-amber-200 border-amber-400/40',
  FV: 'bg-sky-500/25 text-sky-200 border-sky-400/40',
  OH: 'bg-orange-500/30 text-orange-200 border-orange-400/50',
  AA: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/40',
  EE: 'bg-cyan-500/25 text-cyan-200 border-cyan-400/40',
  TH: 'bg-rose-500/25 text-rose-200 border-rose-400/40',
  SH: 'bg-yellow-500/25 text-yellow-200 border-yellow-400/40',
};

function formatTimecode(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const centis = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export const TimelineEditor: React.FC<TimelineEditorProps> = ({
  durationMs,
  currentTimeMs,
  isPlaying,
  isLooping,
  audioLabel,
  audioPeaks,
  mouthKeyframes,
  boneKeyframes,
  selectedMouthId,
  onTogglePlay,
  onRewind,
  onToggleLoop,
  onSeek,
  onSelectMouthBlock,
  onDeleteBoneKeyframe,
}) => {
  const tracksAreaRef = useRef<HTMLDivElement | null>(null);
  const safeDuration = Math.max(1000, durationMs);
  const playheadPct = Math.min(100, Math.max(0, (currentTimeMs / safeDuration) * 100));

  const handleScrub = (clientX: number) => {
    const el = tracksAreaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onSeek(Math.round(ratio * safeDuration));
  };

  return (
    <section className="bg-[#151A22] border border-white/[0.08] rounded-xl overflow-hidden">
      {/* Transport Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-2.5 border-b border-white/[0.07]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRewind}
            title="Rewind to start"
            className="rounded-md bg-[#0E1116] border border-white/[0.08] p-2 text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#E8913A] px-3.5 py-1.5 text-xs font-semibold text-[#0E1116] hover:bg-[#f09e4c] transition-colors whitespace-nowrap cursor-pointer"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>

          <button
            type="button"
            onClick={onToggleLoop}
            title="Toggle Loop"
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              isLooping
                ? 'bg-[#E8913A]/15 border-[#E8913A]/40 text-[#E8913A]'
                : 'bg-[#0E1116] border-white/[0.08] text-slate-400 hover:text-white'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
            Loop
          </button>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
          <span className="text-white">
            {formatTimecode(currentTimeMs)} <span className="text-slate-500">/ {formatTimecode(safeDuration)}</span>
          </span>
          <span className="text-slate-400">24 fps</span>
        </div>
      </div>

      {/* Multi-Track Grid */}
      <div className="flex">
        {/* Track Headers */}
        <div className="w-44 shrink-0 border-r border-white/[0.07] bg-[#12161E] divide-y divide-white/[0.07] text-xs">
          <div className="h-7 px-3 flex items-center text-[11px] font-mono text-slate-500">
            TIMELINE
          </div>
          <div className="h-16 px-3 flex flex-col justify-center">
            <span className="font-medium text-emerald-400 truncate">Audio Track</span>
            <span className="text-[11px] text-slate-400 truncate">
              {audioLabel || 'Converted WAV'}
            </span>
          </div>
          <div className="h-14 px-3 flex flex-col justify-center">
            <span className="font-medium text-[#E8913A]">Mouth Switch</span>
            <span className="text-[11px] text-slate-400">Synced visemes</span>
          </div>
          <div className="h-14 px-3 flex flex-col justify-center">
            <span className="font-medium text-[#38BDF8]">Bone Animation</span>
            <span className="text-[11px] text-slate-400 font-mono tabular-nums">
              {boneKeyframes.length} keyframes
            </span>
          </div>
        </div>

        {/* Scrubbable Tracks Canvas */}
        <div
          ref={tracksAreaRef}
          onMouseDown={(e) => handleScrub(e.clientX)}
          className="relative flex-1 overflow-hidden select-none cursor-pointer divide-y divide-white/[0.07] bg-[#0E1116]"
        >
          {/* Ruler */}
          <div className="h-7 relative flex items-center justify-between px-2 text-[10px] font-mono tabular-nums text-slate-500">
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
              <span key={frac}>{formatTimecode(Math.round(safeDuration * frac))}</span>
            ))}
          </div>

          {/* Track 1: Audio Track */}
          <div className="h-16 relative px-1 flex items-center">
            {audioPeaks.length > 0 ? (
              <div className="w-full h-11 rounded bg-emerald-500/10 border border-emerald-500/25 px-1.5 flex items-center gap-[2px]">
                {audioPeaks.map((p, idx) => (
                  <div
                    key={idx}
                    className="flex-1 rounded-sm bg-emerald-400/75"
                    style={{ height: `${Math.max(10, Math.round(p * 100))}%` }}
                  />
                ))}
              </div>
            ) : (
              <div className="w-full h-11 rounded border border-dashed border-white/[0.08] flex items-center justify-center text-xs text-slate-500">
                Convert a man WAV to auto-add Chipo's converted woman WAV here
              </div>
            )}
          </div>

          {/* Track 2: Mouth Switch Viseme Blocks */}
          <div className="h-14 relative">
            {mouthKeyframes.map((kf) => {
              const leftPct = (kf.startMs / safeDuration) * 100;
              const widthPct = Math.max(1.5, ((kf.endMs - kf.startMs) / safeDuration) * 100);
              const isSelected = kf.id === selectedMouthId;
              return (
                <button
                  key={kf.id}
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => onSelectMouthBlock(kf)}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  title={`${kf.shape}${kf.syllable ? ` (${kf.syllable})` : ''}`}
                  className={`absolute top-2 bottom-2 rounded border px-1 flex flex-col items-center justify-center overflow-hidden transition-colors cursor-pointer ${
                    SHAPE_COLORS[kf.shape]
                  } ${isSelected ? 'ring-1 ring-white' : ''}`}
                >
                  <span className="text-[10px] font-mono font-semibold leading-none">
                    {kf.shape}
                  </span>
                  {kf.syllable && (
                    <span className="text-[9px] opacity-75 truncate max-w-full leading-tight">
                      {kf.syllable}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Track 3: Bone Keyframe Diamonds */}
          <div className="h-14 relative">
            <div className="absolute inset-x-0 top-1/2 h-px bg-white/[0.08]" />
            {boneKeyframes.map((kf) => {
              const leftPct = Math.min(98.5, Math.max(1.5, (kf.timeMs / safeDuration) * 100));
              const isNearPlayhead = Math.abs(kf.timeMs - currentTimeMs) < 90;
              return (
                <div
                  key={kf.id}
                  style={{ left: `${leftPct}%` }}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 group flex items-center gap-1"
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onSeek(kf.timeMs)}
                    title={`${kf.label} (${formatTimecode(kf.timeMs)})`}
                    className={`h-3.5 w-3.5 rotate-45 border transition-transform hover:scale-125 cursor-pointer ${
                      isNearPlayhead
                        ? 'bg-[#E8913A] border-white'
                        : 'bg-[#38BDF8] border-[#0E1116]'
                    }`}
                  />
                  {boneKeyframes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteBoneKeyframe(kf.id)}
                      title={`Delete keyframe ${kf.label}`}
                      className="opacity-0 group-hover:opacity-100 p-0.5 rounded bg-[#151A22] text-slate-400 hover:text-red-400 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Playhead Needle */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#E8913A] z-10"
          >
            <div className="h-2.5 w-2.5 -translate-x-1/2 bg-[#E8913A] rotate-45" />
          </div>
        </div>
      </div>
    </section>
  );
};
