import React, { useRef, useState } from 'react';
import { Mic, Square, Upload, Play, Pause, Download, ArrowRight, AlertCircle, UserPlus } from 'lucide-react';
import type { ConversionResult, VoiceClarityMetrics, VoiceProfile } from '../types/studio';
import { LiveWavRecorder, base64ToWavBlob, extractPeaksFromBase64Wav, normalizeAudioBlobToWav } from '../utils/wavUtils';

interface VoiceConversionPanelProps {
  profiles: VoiceProfile[];
  activeProfileId: string | null;
  onSelectProfile: (id: string) => void;
  onOpenAddVoice: () => void;
  onConversionComplete: (result: ConversionResult, convertedPeaks: number[]) => void;
  latestConversion: ConversionResult | null;
}

export const VoiceConversionPanel: React.FC<VoiceConversionPanelProps> = ({
  profiles,
  activeProfileId,
  onSelectProfile,
  onOpenAddVoice,
  onConversionComplete,
  latestConversion,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [liveLevel, setLiveLevel] = useState(0);
  const [sourceWavBase64, setSourceWavBase64] = useState<string | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sourceMetrics, setSourceMetrics] = useState<VoiceClarityMetrics | null>(null);
  const [sourcePeaks, setSourcePeaks] = useState<number[]>([]);
  const [convertedPeaks, setConvertedPeaks] = useState<number[]>([]);
  const [playingTrack, setPlayingTrack] = useState<'source' | 'converted' | null>(null);
  const [isConverting, setIsConverting] = useState(false);
  const [conversionStage, setConversionStage] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recorderRef = useRef<LiveWavRecorder | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) || profiles[0] || null;
  const targetShortName = activeProfile ? activeProfile.name.split(/[\s-]+/)[0] || 'Chipo' : 'Chipo';

  const handleStartRecord = async () => {
    setErrorMsg(null);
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
          ? `Microphone error: ${err.message}`
          : 'Unable to access microphone. Allow mic access or import a man WAV file.'
      );
    }
  };

  const handleStopRecord = async () => {
    if (!recorderRef.current) return;
    try {
      const res = await recorderRef.current.stop();
      setIsRecording(false);
      setLiveLevel(0);
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      setSourceUrl(URL.createObjectURL(res.wavBlob));
      setSourceWavBase64(res.base64);
      setSourceMetrics(res.metrics);
      setSourcePeaks(res.peaks);
    } catch (err) {
      setIsRecording(false);
      setErrorMsg(err instanceof Error ? err.message : 'Recording failed.');
    }
  };

  const handleImportManWav = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const normalized = await normalizeAudioBlobToWav(file, 24000);
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      setSourceUrl(URL.createObjectURL(normalized.wavBlob));
      setSourceWavBase64(normalized.base64);
      setSourceMetrics(normalized.metrics);
      setSourcePeaks(normalized.peaks);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not decode audio file.');
    }
    e.target.value = '';
  };

  const playClip = (which: 'source' | 'converted') => {
    const url =
      which === 'source'
        ? sourceUrl
        : latestConversion
          ? URL.createObjectURL(base64ToWavBlob(latestConversion.convertedAudioBase64))
          : null;

    if (!url) return;

    if (playingTrack === which && audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      setPlayingTrack(null);
      return;
    }

    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
    }

    const audio = new Audio(url);
    audioPlayerRef.current = audio;
    audio.onended = () => setPlayingTrack(null);
    audio.play().then(() => setPlayingTrack(which)).catch(() => setPlayingTrack(null));
  };

  const handleConvert = async () => {
    setErrorMsg(null);
    if (!activeProfile) {
      setErrorMsg('Please add and select a Shona woman voice profile first.');
      return;
    }
    if (!sourceWavBase64) {
      setErrorMsg('Record or import the man voice WAV (e.g. "Mhoro shamwari") first.');
      return;
    }

    setIsConverting(true);
    setConversionStage('Speech-to-Content: keeping Shona words, timing & emotion...');

    const stageTimer = window.setTimeout(() => {
      setConversionStage(`Voice Identity Swap: replacing with ${targetShortName}'s real Shona voice...`);
    }, 1400);

    try {
      const resp = await fetch('/api/convert-voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voiceProfileId: activeProfile.id,
          audioBase64: sourceWavBase64,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Voice conversion failed.');
      }

      const conversion: ConversionResult = data.conversion;
      const { peaks } = await extractPeaksFromBase64Wav(conversion.convertedAudioBase64, 96);
      setConvertedPeaks(peaks);
      onConversionComplete(conversion, peaks);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Voice conversion failed.');
    } finally {
      window.clearTimeout(stageTimer);
      setIsConverting(false);
      setConversionStage('');
    }
  };

  const handleDownloadConvertedWav = () => {
    if (!latestConversion) return;
    const blob = base64ToWavBlob(latestConversion.convertedAudioBase64);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${targetShortName.toLowerCase()}_shona_converted.wav`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-[#151A22] border border-white/[0.08] rounded-xl p-5 flex flex-col gap-5">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
        <div>
          <h2 className="text-sm font-semibold text-white">Voice Conversion</h2>
          <p className="text-xs text-slate-400">Man to Real Shona Woman · Identity Swap</p>
        </div>
        <button
          type="button"
          onClick={onOpenAddVoice}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E8913A] hover:text-[#f5aa5d] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <UserPlus className="h-3.5 w-3.5" />
          Add Woman Voice
        </button>
      </div>

      {/* Step 1: Source Man Recording */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-200">1. Record or Import Man Voice</span>
          <span className="text-slate-400">e.g. "Mhoro shamwari"</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isRecording ? (
            <button
              type="button"
              onClick={handleStartRecord}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B212C] border border-white/[0.1] px-3 py-2 text-xs font-medium text-white hover:bg-[#242C3A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Mic className="h-3.5 w-3.5 text-[#E8913A]" />
              Record Man WAV
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStopRecord}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-500 px-3 py-2 text-xs font-medium text-white hover:bg-red-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="h-3.5 w-3.5" />
              Stop ({recordElapsed.toFixed(1)}s)
            </button>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isRecording}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E1116] border border-white/[0.08] px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:border-white/20 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            Import WAV
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".wav,audio/wav,audio/*"
            onChange={handleImportManWav}
            className="hidden"
          />
        </div>

        {isRecording && (
          <div className="rounded-lg bg-[#0E1116] border border-white/[0.08] p-2.5">
            <div className="h-1.5 w-full rounded bg-[#1B212C] overflow-hidden">
              <div
                className="h-full bg-[#E8913A] transition-transform duration-75 origin-left"
                style={{ transform: `scaleX(${Math.max(0.04, liveLevel)})` }}
              />
            </div>
          </div>
        )}

        {sourceMetrics && !isRecording && (
          <div className="rounded-lg bg-[#0E1116] border border-white/[0.08] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => playClip('source')}
                className="inline-flex items-center gap-1.5 text-slate-200 hover:text-white font-medium cursor-pointer"
              >
                {playingTrack === 'source' ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                Original Man WAV
              </button>
              <span className="font-mono tabular-nums text-slate-400">
                {sourceMetrics.durationSec.toFixed(2)}s
              </span>
            </div>
            <div className="flex items-center gap-[1.5px] h-8">
              {sourcePeaks.map((p, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-sm bg-slate-500/70"
                  style={{ height: `${Math.max(10, Math.round(p * 100))}%` }}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Step 2: Target Shona Woman Profile + Convert CTA */}
      <div className="space-y-3 pt-3 border-t border-white/[0.07]">
        <label htmlFor="target-profile" className="block text-xs font-medium text-slate-200">
          2. Target Shona Woman Profile
        </label>

        {profiles.length === 0 ? (
          <button
            type="button"
            onClick={onOpenAddVoice}
            className="w-full rounded-lg border border-dashed border-white/20 bg-[#0E1116] px-3 py-3 text-xs text-slate-300 hover:border-[#E8913A] hover:text-white transition-colors cursor-pointer"
          >
            No woman voice profile saved yet — Click to Add Woman Voice
          </button>
        ) : (
          <select
            id="target-profile"
            value={activeProfile?.id || ''}
            onChange={(e) => onSelectProfile(e.target.value)}
            className="w-full rounded-lg bg-[#0E1116] border border-white/[0.1] px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E8913A]"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.languageLabel}
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          onClick={handleConvert}
          disabled={isConverting || isRecording || !sourceWavBase64 || !activeProfile}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#E8913A] px-4 py-2.5 text-sm font-semibold text-[#0E1116] hover:bg-[#f09e4c] disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
        >
          <span>{isConverting ? 'Converting Voice...' : `Convert to ${targetShortName}`}</span>
          <ArrowRight className="h-4 w-4" />
        </button>

        {isConverting && conversionStage && (
          <p className="text-xs text-[#E8913A] leading-relaxed">{conversionStage}</p>
        )}
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Step 3: Converted Woman WAV Output */}
      {latestConversion && (
        <div className="space-y-3 pt-3 border-t border-white/[0.07]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-emerald-400">
              Converted Woman WAV Ready
            </span>
            <span className="text-xs font-mono text-slate-400">
              {latestConversion.engineUsed}
            </span>
          </div>

          <div className="rounded-lg bg-[#0E1116] border border-white/[0.08] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => playClip('converted')}
                className="inline-flex items-center gap-1.5 text-white hover:text-[#E8913A] font-medium cursor-pointer"
              >
                {playingTrack === 'converted' ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {targetShortName} Woman WAV
              </button>
              <button
                type="button"
                onClick={handleDownloadConvertedWav}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Save WAV
              </button>
            </div>

            <div className="flex items-center gap-[1.5px] h-9">
              {(convertedPeaks.length > 0 ? convertedPeaks : sourcePeaks).map((p, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-sm bg-emerald-400/80"
                  style={{ height: `${Math.max(10, Math.round(p * 100))}%` }}
                />
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
              <div>
                <span className="text-slate-500 block">Words (sn)</span>
                <span className="text-slate-200 font-medium">"{latestConversion.transcript}"</span>
              </div>
              <div>
                <span className="text-slate-500 block">Emotion & Timing</span>
                <span className="text-slate-200 font-mono tabular-nums">
                  {latestConversion.emotion} · {(latestConversion.convertedDurationMs / 1000).toFixed(2)}s
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
