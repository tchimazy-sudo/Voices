import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, AlertCircle } from 'lucide-react';
import { AddWomanVoicePanel } from './components/AddWomanVoicePanel';
import { AnimationStage } from './components/AnimationStage';
import { TimelineEditor } from './components/TimelineEditor';
import { VoiceConversionPanel } from './components/VoiceConversionPanel';
import type {
  BoneKeyframe,
  BonePose,
  ConversionResult,
  MouthKeyframe,
  MouthShape,
  StudioTab,
  VoiceProfile,
} from './types/studio';
import { DEFAULT_POSE, getMouthShapeAtTime, interpolateBonePose } from './utils/rigRenderer';
import { exportTimelineVideo } from './utils/videoExporter';
import { base64ToWavBlob } from './utils/wavUtils';

const INITIAL_MOUTH_KEYFRAMES: MouthKeyframe[] = [
  { id: 'mk-1', startMs: 0, endMs: 250, shape: 'REST', syllable: '' },
  { id: 'mk-2', startMs: 250, endMs: 480, shape: 'MBP', syllable: 'Mho' },
  { id: 'mk-3', startMs: 480, endMs: 780, shape: 'OH', syllable: 'ro' },
  { id: 'mk-4', startMs: 780, endMs: 920, shape: 'REST', syllable: '' },
  { id: 'mk-5', startMs: 920, endMs: 1180, shape: 'SH', syllable: 'sha' },
  { id: 'mk-6', startMs: 1180, endMs: 1450, shape: 'MBP', syllable: 'mwa' },
  { id: 'mk-7', startMs: 1450, endMs: 1750, shape: 'AA', syllable: 'ri' },
  { id: 'mk-8', startMs: 1750, endMs: 2200, shape: 'REST', syllable: '' },
];

const INITIAL_BONE_KEYFRAMES: BoneKeyframe[] = [
  { id: 'bk-1', timeMs: 0, label: 'Neutral Rest', pose: { ...DEFAULT_POSE } },
  {
    id: 'bk-2',
    timeMs: 450,
    label: 'Greeting Lean',
    pose: {
      torsoTilt: 3,
      headTilt: -6,
      headNod: 2,
      armLeftUpper: 24,
      armLeftFore: -42,
      armRightUpper: -42,
      armRightFore: 68,
    },
  },
  {
    id: 'bk-3',
    timeMs: 1200,
    label: 'Emphasis Accent',
    pose: {
      torsoTilt: -2,
      headTilt: 7,
      headNod: -3,
      armLeftUpper: 34,
      armLeftFore: -58,
      armRightUpper: -54,
      armRightFore: 82,
    },
  },
  { id: 'bk-4', timeMs: 2050, label: 'Settle Pose', pose: { ...DEFAULT_POSE } },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<StudioTab>('stage');
  const [profiles, setProfiles] = useState<VoiceProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);

  const [latestConversion, setLatestConversion] = useState<ConversionResult | null>(null);
  const [audioPeaks, setAudioPeaks] = useState<number[]>([]);
  const [durationMs, setDurationMs] = useState<number>(2200);
  const [currentTimeMs, setCurrentTimeMs] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isLooping, setIsLooping] = useState<boolean>(false);
  const [showBones, setShowBones] = useState<boolean>(true);

  const [mouthKeyframes, setMouthKeyframes] = useState<MouthKeyframe[]>(INITIAL_MOUTH_KEYFRAMES);
  const [boneKeyframes, setBoneKeyframes] = useState<BoneKeyframe[]>(INITIAL_BONE_KEYFRAMES);
  const [selectedMouthId, setSelectedMouthId] = useState<string | null>(null);
  const [manualPose, setManualPose] = useState<BonePose | null>(null);

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [exportError, setExportError] = useState<string | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFramePerfRef = useRef<number>(0);
  const currentTimeMsRef = useRef<number>(0);

  useEffect(() => {
    currentTimeMsRef.current = currentTimeMs;
  }, [currentTimeMs]);

  // Load saved Shona voice profiles on boot
  useEffect(() => {
    fetch('/api/voices')
      .then((r) => r.json())
      .then((data) => {
        const list: VoiceProfile[] = Array.isArray(data.profiles) ? data.profiles : [];
        setProfiles(list);
        if (list.length > 0) {
          setActiveProfileId(list[0].id);
        }
      })
      .catch(() => {});
  }, []);

  // Clean up audio object URL
  useEffect(() => {
    return () => {
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || profiles[0] || null,
    [profiles, activeProfileId]
  );

  const activeCharacterName = activeProfile
    ? activeProfile.name.split(/[\s-]+/)[0] || 'Chipo'
    : 'Chipo';

  const currentPose = useMemo(() => {
    if (manualPose) return manualPose;
    return interpolateBonePose(boneKeyframes, currentTimeMs);
  }, [manualPose, boneKeyframes, currentTimeMs]);

  const currentMouthShape = useMemo(
    () => getMouthShapeAtTime(mouthKeyframes, currentTimeMs),
    [mouthKeyframes, currentTimeMs]
  );

  const stopPlayback = useCallback(() => {
    setIsPlaying(false);
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
  }, []);

  // Playback loop synced strictly to Converted Woman WAV audio clock when available
  useEffect(() => {
    if (!isPlaying) return;

    lastFramePerfRef.current = performance.now();

    const step = (now: number) => {
      const audioEl = audioElRef.current;
      let nextMs: number;

      if (audioEl && latestConversion) {
        nextMs = Math.round(audioEl.currentTime * 1000);
        if (audioEl.ended || nextMs >= durationMs) {
          if (isLooping) {
            audioEl.currentTime = 0;
            audioEl.play().catch(() => {});
            currentTimeMsRef.current = 0;
            setCurrentTimeMs(0);
            rafRef.current = requestAnimationFrame(step);
            return;
          } else {
            currentTimeMsRef.current = 0;
            setCurrentTimeMs(0);
            stopPlayback();
            return;
          }
        }
      } else {
        const dt = now - lastFramePerfRef.current;
        lastFramePerfRef.current = now;
        nextMs = currentTimeMsRef.current + dt;
        if (nextMs >= durationMs) {
          if (isLooping) {
            currentTimeMsRef.current = 0;
            setCurrentTimeMs(0);
            rafRef.current = requestAnimationFrame(step);
            return;
          } else {
            currentTimeMsRef.current = 0;
            setCurrentTimeMs(0);
            stopPlayback();
            return;
          }
        }
      }

      currentTimeMsRef.current = nextMs;
      setCurrentTimeMs(nextMs);
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, isLooping, durationMs, latestConversion, stopPlayback]);

  const handleTogglePlay = () => {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    setManualPose(null);
    if (audioElRef.current && latestConversion) {
      audioElRef.current.currentTime = currentTimeMs / 1000;
      audioElRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(true));
    } else {
      setIsPlaying(true);
    }
  };

  const handleRewind = () => {
    stopPlayback();
    setManualPose(null);
    setCurrentTimeMs(0);
    if (audioElRef.current) {
      audioElRef.current.currentTime = 0;
    }
  };

  const handleSeek = (timeMs: number) => {
    const clamped = Math.max(0, Math.min(durationMs, timeMs));
    setManualPose(null);
    setCurrentTimeMs(clamped);
    if (audioElRef.current) {
      audioElRef.current.currentTime = clamped / 1000;
    }
  };

  const handleProfileCreated = (profile: VoiceProfile) => {
    setProfiles((prev) => [profile, ...prev]);
    setActiveProfileId(profile.id);
  };

  const handleDeleteProfile = async (id: string) => {
    try {
      const res = await fetch(`/api/voices/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (res.ok) {
        setProfiles((prev) => {
          const next = prev.filter((p) => p.id !== id);
          if (activeProfileId === id) {
            setActiveProfileId(next[0]?.id || null);
          }
          return next;
        });
      }
    } catch {
      // ignore network error
    }
  };

  const handleConversionComplete = (result: ConversionResult, peaks: number[]) => {
    stopPlayback();
    setLatestConversion(result);
    setAudioPeaks(peaks);
    setDurationMs(result.convertedDurationMs);
    setMouthKeyframes(result.mouthKeyframes);
    setBoneKeyframes(result.boneKeyframes);
    setManualPose(null);
    setCurrentTimeMs(0);

    // Mount converted WAV into timeline audio element for synced playback
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    const wavBlob = base64ToWavBlob(result.convertedAudioBase64);
    const url = URL.createObjectURL(wavBlob);
    audioUrlRef.current = url;
    const audio = new Audio(url);
    audioElRef.current = audio;
  };

  const handlePoseChange = (nextPose: BonePose) => {
    setManualPose(nextPose);
    // If playhead is right on an existing bone keyframe, update it live
    const near = boneKeyframes.find((k) => Math.abs(k.timeMs - currentTimeMs) < 90);
    if (near) {
      setBoneKeyframes((prev) =>
        prev.map((k) => (k.id === near.id ? { ...k, pose: nextPose } : k))
      );
      setManualPose(null);
    }
  };

  const handleAddBoneKeyframe = () => {
    const poseToSave = manualPose || currentPose;
    const existing = boneKeyframes.find((k) => Math.abs(k.timeMs - currentTimeMs) < 90);
    if (existing) {
      setBoneKeyframes((prev) =>
        prev.map((k) => (k.id === existing.id ? { ...k, pose: poseToSave } : k))
      );
    } else {
      const nextKf: BoneKeyframe = {
        id: `bk_${Date.now()}`,
        timeMs: currentTimeMs,
        label: `Pose ${(currentTimeMs / 1000).toFixed(2)}s`,
        pose: { ...poseToSave },
      };
      setBoneKeyframes((prev) => [...prev, nextKf].sort((a, b) => a.timeMs - b.timeMs));
    }
    setManualPose(null);
  };

  const handleDeleteBoneKeyframe = (id: string) => {
    if (boneKeyframes.length <= 1) return;
    setBoneKeyframes((prev) => prev.filter((k) => k.id !== id));
  };

  const handleSelectMouthOverride = (shape: MouthShape) => {
    const target =
      mouthKeyframes.find((k) => k.id === selectedMouthId) ||
      mouthKeyframes.find((k) => currentTimeMs >= k.startMs && currentTimeMs <= k.endMs);

    if (target) {
      setMouthKeyframes((prev) =>
        prev.map((k) => (k.id === target.id ? { ...k, shape } : k))
      );
      setSelectedMouthId(target.id);
    } else {
      const newKf: MouthKeyframe = {
        id: `mk_${Date.now()}`,
        startMs: currentTimeMs,
        endMs: Math.min(durationMs, currentTimeMs + 180),
        shape,
        syllable: shape,
      };
      setMouthKeyframes((prev) => [...prev, newKf].sort((a, b) => a.startMs - b.startMs));
      setSelectedMouthId(newKf.id);
    }
  };

  const handleSelectMouthBlock = (kf: MouthKeyframe) => {
    setSelectedMouthId(kf.id);
    handleSeek(Math.round((kf.startMs + kf.endMs) / 2));
  };

  const handleExportVideo = async () => {
    setExportError(null);
    stopPlayback();
    setIsExporting(true);
    setExportProgress(0);
    try {
      const videoBlob = await exportTimelineVideo({
        convertedAudioBase64: latestConversion?.convertedAudioBase64 || null,
        durationMs,
        mouthKeyframes,
        boneKeyframes,
        characterName: activeCharacterName,
        subtitle: latestConversion?.transcript || 'Mhoro shamwari',
        showBones: false,
        onProgress: setExportProgress,
      });

      const url = URL.createObjectURL(videoBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeCharacterName.toLowerCase()}_shona_animate.webm`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Video export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0E1116] text-slate-100">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="h-14 border-b border-white/[0.08] bg-[#12161E] px-6 flex items-center justify-between gap-8 shrink-0">
        {/* Zone 1: Single-element Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('stage')}
          className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          App Animate
        </button>

        {/* Zone 2: Clean single-line text nav links */}
        <nav className="flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('stage')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === 'stage'
                ? 'text-white underline underline-offset-8 decoration-[#E8913A] decoration-2'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Studio Stage
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('add-voice')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === 'add-voice'
                ? 'text-white underline underline-offset-8 decoration-[#E8913A] decoration-2'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Add Woman Voice
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('profiles')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeTab === 'profiles'
                ? 'text-white underline underline-offset-8 decoration-[#E8913A] decoration-2'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Voice Profiles
          </button>
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={handleExportVideo}
            disabled={isExporting}
            className="inline-flex items-center gap-2 rounded-lg bg-[#E8913A] px-4 py-2 text-xs font-semibold text-[#0E1116] hover:bg-[#f09e4c] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            {isExporting ? `Exporting ${exportProgress}%` : 'Export Video'}
          </button>
        </div>
      </header>

      {exportError && (
        <div className="bg-red-500/10 border-b border-red-500/30 px-6 py-2 flex items-center gap-2 text-xs text-red-200">
          <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
          <span>{exportError}</span>
        </div>
      )}

      {/* Main Content Area */}
      {activeTab === 'stage' ? (
        <main className="flex-1 mx-auto w-full max-w-[1440px] px-6 py-5 flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
            {/* Primary Anchor: 2D Character Rig & Mouth Switch Stage */}
            <div className="lg:col-span-8">
              <AnimationStage
                timeMs={currentTimeMs}
                pose={currentPose}
                mouthShape={currentMouthShape}
                showBones={showBones}
                onToggleBones={() => setShowBones((v) => !v)}
                onPoseChange={handlePoseChange}
                onAddBoneKeyframe={handleAddBoneKeyframe}
                onSelectMouthOverride={handleSelectMouthOverride}
                characterName={activeCharacterName}
                subtitle={latestConversion?.transcript || 'Mhoro shamwari'}
              />
            </div>

            {/* Right Dock: Voice Conversion (Man -> Real Shona Woman) */}
            <div className="lg:col-span-4">
              <VoiceConversionPanel
                profiles={profiles}
                activeProfileId={activeProfileId}
                onSelectProfile={setActiveProfileId}
                onOpenAddVoice={() => setActiveTab('add-voice')}
                onConversionComplete={handleConversionComplete}
                latestConversion={latestConversion}
              />
            </div>
          </div>

          {/* Bottom Timeline: Synced Audio Track + Mouth Switch + Bone Animation */}
          <TimelineEditor
            durationMs={durationMs}
            currentTimeMs={currentTimeMs}
            isPlaying={isPlaying}
            isLooping={isLooping}
            audioLabel={
              latestConversion
                ? `${activeCharacterName} — "${latestConversion.transcript}"`
                : null
            }
            audioPeaks={audioPeaks}
            mouthKeyframes={mouthKeyframes}
            boneKeyframes={boneKeyframes}
            selectedMouthId={selectedMouthId}
            onTogglePlay={handleTogglePlay}
            onRewind={handleRewind}
            onToggleLoop={() => setIsLooping((v) => !v)}
            onSeek={handleSeek}
            onSelectMouthBlock={handleSelectMouthBlock}
            onDeleteBoneKeyframe={handleDeleteBoneKeyframe}
          />
        </main>
      ) : (
        <main className="flex-1">
          <AddWomanVoicePanel
            profiles={profiles}
            activeProfileId={activeProfileId}
            onProfileCreated={handleProfileCreated}
            onSelectProfile={(id) => {
              setActiveProfileId(id);
              setActiveTab('stage');
            }}
            onDeleteProfile={handleDeleteProfile}
            onGoToStudio={() => setActiveTab('stage')}
          />
        </main>
      )}
    </div>
  );
}
