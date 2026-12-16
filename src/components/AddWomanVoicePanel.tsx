import React, { useRef, useState } from 'react';
import { Mic, Square, Upload, Play, Pause, Check, AlertCircle, Trash2 } from 'lucide-react';
import type { VoiceClarityMetrics, VoiceProfile } from '../types/studio';
import { LiveWavRecorder, normalizeAudioBlobToWav } from '../utils/wavUtils';

interface AddWomanVoicePanelProps {
  profiles: VoiceProfile[];
  activeProfileId: string | null;
  onProfileCreated: (profile: VoiceProfile) => void;
  onSelectProfile: (id: string) => void;
  onDeleteProfile: (id: string) => void;
  onGoToStudio: () => void;
}

const SHONA_DIALECTS = [
  'Zezuru (Standard Shona)',
  'Karanga',
  'Manyika',
  'Ndau',
  'Korekore',
];

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const AddWomanVoicePanel: React.FC<AddWomanVoicePanelProps> = ({
  profiles,
  activeProfileId,
  onProfileCreated,
  onSelectProfile,
  onDeleteProfile,
  onGoToStudio,
}) => {
  const [name, setName] = useState('Chipo - Shona Woman');
  const [dialect, setDialect] = useState(SHONA_DIALECTS[0]);
  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [liveLevel, setLiveLevel] = useState(0);
  const [wavBase64, setWavBase64] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<VoiceClarityMetrics | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const recorderRef = useRef<LiveWavRecorder | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleStartRecord = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const rec = new LiveWavRecorder();
      recorderRef.current = rec;
      setRecordElapsed(0);
      setIsRecording(true);
      await rec.start((rms, elapsed) => {
        setLiveLevel(Math.min(1, rms * 6));
        setRecordElapsed(elapsed);
      });
    } catch (err) {
      setIsRecording(false);
      setErrorMsg(
        err instanceof Error
          ? `Microphone access failed: ${err.message}`
          : 'Unable to access microphone. Please allow mic permission or import a WAV file.'
      );
    }
  };

  const handleStopRecord = async () => {
    if (!recorderRef.current) return;
    try {
      const result = await recorderRef.current.stop();
      setIsRecording(false);
      setLiveLevel(0);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(result.wavBlob));
      setWavBase64(result.base64);
      setMetrics(result.metrics);
      setPeaks(result.peaks);
    } catch (err) {
      setIsRecording(false);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to finalize recording.');
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const normalized = await normalizeAudioBlobToWav(file, 24000);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(normalized.wavBlob));
      setWavBase64(normalized.base64);
      setMetrics(normalized.metrics);
      setPeaks(normalized.peaks);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Could not decode audio file: ${err.message}`
          : 'Please select a clear WAV audio file.'
      );
    }
    e.target.value = '';
  };

  const togglePreview = () => {
    if (!previewUrl) return;
    if (!audioRef.current) {
      audioRef.current = new Audio(previewUrl);
      audioRef.current.onended = () => setIsPlayingPreview(false);
    } else if (audioRef.current.src !== previewUrl) {
      audioRef.current.src = previewUrl;
    }

    if (isPlayingPreview) {
      audioRef.current.pause();
      setIsPlayingPreview(false);
    } else {
      audioRef.current.currentTime = 0;
      audioRef.current.play().then(() => setIsPlayingPreview(true)).catch(() => setIsPlayingPreview(false));
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!name.trim()) {
      setErrorMsg('Please enter a Voice Profile name (e.g. "Chipo - Shona Woman").');
      return;
    }
    if (!wavBase64 || !metrics) {
      setErrorMsg('Record or import a clear Shona woman WAV sample first.');
      return;
    }
    if (metrics.durationSec < 2) {
      setErrorMsg('Sample is too short. Please provide at least 2 seconds (1–2 minutes recommended).');
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch('/api/voices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          dialect,
          audioBase64: wavBase64,
          clarityLabel: metrics.clarityLabel,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save voice profile.');
      }
      onProfileCreated(data.profile);
      setSuccessMsg(`Saved "${data.profile.name}" (Shona · sn). Ready for voice conversion.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save voice profile.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left: Add Woman Voice Form & Audio Capture */}
        <section className="lg:col-span-7 bg-[#151A22] border border-white/[0.08] rounded-xl p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-4 pb-5 border-b border-white/[0.07]">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-white">
                Add Woman Voice
              </h1>
              <p className="mt-1 text-sm text-slate-400">
                Record or import 1–2 minutes of a real Shona woman speaking clear Shona (WAV, low noise) to build a neural voice identity profile.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-400 whitespace-nowrap">
              Language: Shona (sn)
            </span>
          </div>

          <form onSubmit={handleSaveProfile} className="mt-6 space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="vp-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Voice Profile Name
                </label>
                <input
                  id="vp-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Chipo - Shona Woman"
                  className="w-full rounded-lg bg-[#0E1116] border border-white/[0.1] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#E8913A]"
                />
              </div>

              <div>
                <label htmlFor="vp-dialect" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Shona Variant / Dialect
                </label>
                <select
                  id="vp-dialect"
                  value={dialect}
                  onChange={(e) => setDialect(e.target.value)}
                  className="w-full rounded-lg bg-[#0E1116] border border-white/[0.1] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E8913A]"
                >
                  {SHONA_DIALECTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Capture / Import Controls */}
            <div className="pt-2 border-t border-white/[0.07]">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <span className="text-xs font-medium text-slate-300">
                  Reference Voice Sample (WAV, clear, no noise)
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  Recommended: 01:00 – 02:00
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {!isRecording ? (
                  <button
                    type="button"
                    onClick={handleStartRecord}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#E8913A] px-4 py-2.5 text-sm font-medium text-[#0E1116] hover:bg-[#f09e4c] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Mic className="h-4 w-4" />
                    Record Shona Sample
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStopRecord}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-500 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Square className="h-4 w-4" />
                    Stop Recording ({formatDuration(recordElapsed)})
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isRecording}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1B212C] border border-white/[0.1] px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-[#232A38] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="h-4 w-4" />
                  Import WAV File
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".wav,audio/wav,audio/*"
                  onChange={handleFileImport}
                  className="hidden"
                />
              </div>

              {/* Live Recording Meter */}
              {isRecording && (
                <div className="mt-4 rounded-lg bg-[#0E1116] border border-white/[0.08] p-4">
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="text-red-400 font-medium">Recording uncompressed 24kHz PCM WAV</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {formatDuration(recordElapsed)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded bg-[#1B212C] overflow-hidden">
                    <div
                      className="h-full bg-[#E8913A] transition-transform duration-75 origin-left"
                      style={{ transform: `scaleX(${Math.max(0.03, liveLevel)})` }}
                    />
                  </div>
                </div>
              )}

              {/* Decoded Sample Waveform & Clarity Inspection */}
              {metrics && !isRecording && (
                <div className="mt-4 rounded-lg bg-[#0E1116] border border-white/[0.08] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={togglePreview}
                      className="inline-flex items-center gap-2 rounded-md bg-[#1B212C] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#262E3D] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {isPlayingPreview ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {isPlayingPreview ? 'Pause Sample' : 'Preview Sample'}
                    </button>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                      <span>{formatDuration(metrics.durationSec)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{(metrics.sampleRate / 1000).toFixed(1)} kHz</span>
                      <span aria-hidden="true">·</span>
                      <span>SNR {metrics.snrDb} dB</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          metrics.clarityLabel === 'Studio Clear'
                            ? 'text-emerald-400'
                            : metrics.clarityLabel === 'Good'
                              ? 'text-amber-400'
                              : 'text-red-400'
                        }
                      >
                        {metrics.clarityLabel}
                      </span>
                    </div>
                  </div>

                  {/* Waveform bars */}
                  <div className="flex items-center gap-[2px] h-14 px-1">
                    {peaks.map((p, idx) => (
                      <div
                        key={idx}
                        className="flex-1 rounded-sm bg-[#E8913A]/75"
                        style={{ height: `${Math.max(8, Math.round(p * 100))}%` }}
                      />
                    ))}
                  </div>

                  {metrics.durationSec < 45 && (
                    <p className="text-xs text-slate-400">
                      Tip: Sample is {metrics.durationSec.toFixed(1)}s. You can save now for testing, or import 60–120s for richer voice identity capture.
                    </p>
                  )}
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
                <div className="flex items-center gap-2">
                  <Check className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>{successMsg}</span>
                </div>
                <button
                  type="button"
                  onClick={onGoToStudio}
                  className="text-xs font-semibold text-emerald-300 underline hover:text-white whitespace-nowrap cursor-pointer"
                >
                  Open Convert Studio
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-4 pt-4 border-t border-white/[0.07]">
              <span className="text-xs text-slate-400">
                True AI Voice Identity Profiling (no pitch/formant sliders)
              </span>
              <button
                type="submit"
                disabled={isSaving || isRecording || !wavBase64}
                className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-[#0E1116] hover:bg-slate-200 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isSaving ? 'Training Voice Profile...' : 'Save Voice Profile'}
              </button>
            </div>
          </form>
        </section>

        {/* Right: Saved Shona Voice Profiles */}
        <section className="lg:col-span-5 bg-[#151A22] border border-white/[0.08] rounded-xl p-6 flex flex-col">
          <div className="flex items-baseline justify-between pb-5 border-b border-white/[0.07]">
            <h2 className="text-base font-semibold text-white">Saved Voice Profiles</h2>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {profiles.length} {profiles.length === 1 ? 'profile' : 'profiles'}
            </span>
          </div>

          {profiles.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-medium text-slate-300">No Shona woman voice profiles yet</p>
              <p className="mt-1.5 max-w-xs text-xs text-slate-400 leading-relaxed">
                Record or import a clear Shona woman WAV sample on the left to train and save your first target identity such as Chipo.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.07] mt-2">
              {profiles.map((profile) => {
                const isSelected = profile.id === activeProfileId;
                return (
                  <li key={profile.id} className="py-4 first:pt-2 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onSelectProfile(profile.id)}
                        className="text-left group flex-1 min-w-0 cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white group-hover:text-[#E8913A] transition-colors truncate">
                            {profile.name}
                          </span>
                          {isSelected && (
                            <span className="text-xs font-medium text-[#E8913A] shrink-0">
                              Active
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
                          <span>{profile.languageLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatDuration(profile.durationSec)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{profile.clarityLabel}</span>
                        </div>
                        <p className="mt-2 text-xs text-slate-400 line-clamp-2 leading-relaxed">
                          {profile.timbreSummary}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteProfile(profile.id)}
                        aria-label={`Delete ${profile.name}`}
                        className="p-2 text-slate-500 hover:text-red-400 transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
