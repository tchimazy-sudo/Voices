import React, { useEffect, useRef } from 'react';
import { Eye, EyeOff, RotateCcw, Plus } from 'lucide-react';
import type { BonePose, MouthShape } from '../types/studio';
import { DEFAULT_POSE, renderCharacterStage } from '../utils/rigRenderer';

interface AnimationStageProps {
  timeMs: number;
  pose: BonePose;
  mouthShape: MouthShape;
  showBones: boolean;
  onToggleBones: () => void;
  onPoseChange: (nextPose: BonePose) => void;
  onAddBoneKeyframe: () => void;
  onSelectMouthOverride: (shape: MouthShape) => void;
  characterName: string;
  subtitle?: string;
}

const MOUTH_SHAPES: MouthShape[] = ['REST', 'MBP', 'FV', 'OH', 'AA', 'EE', 'TH', 'SH'];

export const AnimationStage: React.FC<AnimationStageProps> = ({
  timeMs,
  pose,
  mouthShape,
  showBones,
  onToggleBones,
  onPoseChange,
  onAddBoneKeyframe,
  onSelectMouthOverride,
  characterName,
  subtitle,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderCharacterStage(ctx, {
      width: canvas.width,
      height: canvas.height,
      timeMs,
      pose,
      mouthShape,
      showBones,
      characterName,
      subtitle,
    });
  }, [timeMs, pose, mouthShape, showBones, characterName, subtitle]);

  return (
    <div className="bg-[#151A22] border border-white/[0.08] rounded-xl overflow-hidden flex flex-col">
      {/* Stage Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-white/[0.07]">
        <div className="flex items-center gap-3">
          <h2 className="text-xs font-semibold text-white">2D Stage · Bone Rig & Mouth Switch</h2>
          <span className="text-xs font-mono tabular-nums text-slate-400">720 × 440</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleBones}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              showBones
                ? 'bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/30'
                : 'bg-[#0E1116] text-slate-300 border border-white/[0.08] hover:text-white'
            }`}
          >
            {showBones ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {showBones ? 'Hide Bones' : 'Show Bones'}
          </button>

          <button
            type="button"
            onClick={onAddBoneKeyframe}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0E1116] border border-white/[0.08] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-[#E8913A] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 text-[#E8913A]" />
            Key Bone Pose
          </button>

          <button
            type="button"
            onClick={() => onPoseChange({ ...DEFAULT_POSE })}
            title="Reset bone pose"
            className="inline-flex items-center gap-1 rounded-md bg-[#0E1116] border border-white/[0.08] px-2 py-1.5 text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas Viewport */}
      <div className="relative bg-[#0C0F14] flex items-center justify-center">
        <canvas
          ref={canvasRef}
          width={720}
          height={440}
          className="w-full h-auto max-h-[420px] object-contain block"
        />
      </div>

      {/* Bone Pose & Mouth Switch Controls Strip */}
      <div className="grid grid-cols-1 gap-4 px-4 py-3 border-t border-white/[0.07] md:grid-cols-2">
        {/* Bone Angle Sliders */}
        <div className="space-y-2">
          <span className="block text-xs font-medium text-slate-300">Bone Controls (At Playhead)</span>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            <label className="flex items-center justify-between gap-2 text-slate-400">
              <span className="shrink-0">Head Tilt</span>
              <input
                type="range"
                min={-25}
                max={25}
                value={Math.round(pose.headTilt)}
                onChange={(e) => onPoseChange({ ...pose, headTilt: Number(e.target.value) })}
                className="w-24 accent-[#E8913A]"
              />
            </label>
            <label className="flex items-center justify-between gap-2 text-slate-400">
              <span className="shrink-0">Torso</span>
              <input
                type="range"
                min={-15}
                max={15}
                value={Math.round(pose.torsoTilt)}
                onChange={(e) => onPoseChange({ ...pose, torsoTilt: Number(e.target.value) })}
                className="w-24 accent-[#E8913A]"
              />
            </label>
            <label className="flex items-center justify-between gap-2 text-slate-400">
              <span className="shrink-0">Arm L</span>
              <input
                type="range"
                min={-80}
                max={80}
                value={Math.round(pose.armLeftUpper)}
                onChange={(e) => onPoseChange({ ...pose, armLeftUpper: Number(e.target.value) })}
                className="w-24 accent-[#E8913A]"
              />
            </label>
            <label className="flex items-center justify-between gap-2 text-slate-400">
              <span className="shrink-0">Arm R</span>
              <input
                type="range"
                min={-80}
                max={80}
                value={Math.round(pose.armRightUpper)}
                onChange={(e) => onPoseChange({ ...pose, armRightUpper: Number(e.target.value) })}
                className="w-24 accent-[#E8913A]"
              />
            </label>
          </div>
        </div>

        {/* Mouth Switch Selector */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Mouth Switch Layer</span>
            <span className="font-mono text-slate-400">Active: {mouthShape}</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {MOUTH_SHAPES.map((shape) => {
              const active = mouthShape === shape;
              return (
                <button
                  key={shape}
                  type="button"
                  onClick={() => onSelectMouthOverride(shape)}
                  className={`rounded-md py-1.5 text-xs font-mono font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#E8913A] text-[#0E1116]'
                      : 'bg-[#0E1116] border border-white/[0.08] text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  {shape}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
