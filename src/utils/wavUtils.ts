import type { VoiceClarityMetrics } from '../types/studio';

/**
 * Encodes mono Float32 PCM samples into a standard 16-bit RIFF WAV Blob.
 */
export function encodeFloat32ToWavBlob(samples: Float32Array, sampleRate: number): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataByteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM (1)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  return arrayBufferToBase64(arrayBuffer);
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const binary = atob(clean);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function base64ToWavBlob(base64: string): Blob {
  const bytes = base64ToUint8Array(base64);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/wav' });
}

/**
 * Decodes any browser-supported audio file/blob into a clean 16kHz mono 16-bit PCM WAV Blob
 * and computes real acoustic clarity metrics & waveform peaks.
 */
export async function normalizeAudioBlobToWav(
  inputBlob: Blob,
  targetSampleRate = 24000
): Promise<{
  wavBlob: Blob;
  base64: string;
  metrics: VoiceClarityMetrics;
  peaks: number[];
}> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const rawBuffer = await inputBlob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(rawBuffer.slice(0));

    // Mix down to mono
    const length = decoded.length;
    const mono = new Float32Array(length);
    for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
      const channelData = decoded.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        mono[i] += channelData[i] / decoded.numberOfChannels;
      }
    }

    // Resample via OfflineAudioContext if needed
    let finalSamples = mono;
    let finalRate = decoded.sampleRate;
    if (decoded.sampleRate !== targetSampleRate) {
      const targetLen = Math.max(1, Math.round(decoded.duration * targetSampleRate));
      const offline = new OfflineAudioContext(1, targetLen, targetSampleRate);
      const buffer = offline.createBuffer(1, mono.length, decoded.sampleRate);
      buffer.copyToChannel(mono, 0);
      const source = offline.createBufferSource();
      source.buffer = buffer;
      source.connect(offline.destination);
      source.start(0);
      const rendered = await offline.startRendering();
      finalSamples = rendered.getChannelData(0);
      finalRate = targetSampleRate;
    }

    const metrics = computeClarityMetrics(finalSamples, finalRate, decoded.numberOfChannels);
    const peaks = computeWaveformPeaks(finalSamples, 96);
    const wavBlob = encodeFloat32ToWavBlob(finalSamples, finalRate);
    const base64 = await blobToBase64(wavBlob);

    return { wavBlob, base64, metrics, peaks };
  } finally {
    await ctx.close();
  }
}

export function computeClarityMetrics(
  samples: Float32Array,
  sampleRate: number,
  channels = 1
): VoiceClarityMetrics {
  let peak = 0;
  let sumSq = 0;
  let clippedCount = 0;

  // Compute frame-level RMS to estimate noise floor (10th percentile frame energy)
  const frameSize = Math.max(160, Math.floor(sampleRate * 0.02));
  const frameRms: number[] = [];

  for (let i = 0; i < samples.length; i += frameSize) {
    let frameSum = 0;
    const end = Math.min(samples.length, i + frameSize);
    for (let j = i; j < end; j++) {
      const s = samples[j];
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      if (abs >= 0.99) clippedCount++;
      sumSq += s * s;
      frameSum += s * s;
    }
    frameRms.push(Math.sqrt(frameSum / Math.max(1, end - i)));
  }

  frameRms.sort((a, b) => a - b);
  const noiseFloorSample = frameRms[Math.floor(frameRms.length * 0.1)] || 0.0005;
  const speechSample = frameRms[Math.floor(frameRms.length * 0.85)] || 0.01;

  const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
  const peakDb = 20 * Math.log10(Math.max(peak, 1e-5));
  const rmsDb = 20 * Math.log10(Math.max(rms, 1e-5));
  const noiseFloorDb = 20 * Math.log10(Math.max(noiseFloorSample, 1e-5));
  const speechDb = 20 * Math.log10(Math.max(speechSample, 1e-5));
  const snrDb = Math.max(0, Math.round(speechDb - noiseFloorDb));
  const isClipping = clippedCount > samples.length * 0.002;

  let clarityLabel: VoiceClarityMetrics['clarityLabel'] = 'Good';
  if (snrDb >= 20 && !isClipping) {
    clarityLabel = 'Studio Clear';
  } else if (snrDb < 12 || isClipping) {
    clarityLabel = 'Noisy';
  }

  return {
    sampleRate,
    channels,
    bitsPerSample: 16,
    durationSec: samples.length / sampleRate,
    peakDb: Math.round(peakDb * 10) / 10,
    rmsDb: Math.round(rmsDb * 10) / 10,
    noiseFloorDb: Math.round(noiseFloorDb * 10) / 10,
    snrDb,
    isClipping,
    clarityLabel,
  };
}

export function computeWaveformPeaks(samples: Float32Array, barCount = 96): number[] {
  if (samples.length === 0) return new Array(barCount).fill(0.05);
  const step = Math.max(1, Math.floor(samples.length / barCount));
  const peaks: number[] = [];
  for (let i = 0; i < barCount; i++) {
    const start = i * step;
    const end = Math.min(samples.length, start + step);
    let maxVal = 0;
    for (let j = start; j < end; j++) {
      const v = Math.abs(samples[j]);
      if (v > maxVal) maxVal = v;
    }
    peaks.push(Math.max(0.04, Math.min(1, maxVal)));
  }
  return peaks;
}

export async function extractPeaksFromBase64Wav(base64: string, barCount = 96): Promise<{ peaks: number[]; durationMs: number }> {
  const blob = base64ToWavBlob(base64);
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const channel = decoded.getChannelData(0);
    return {
      peaks: computeWaveformPeaks(channel, barCount),
      durationMs: Math.round(decoded.duration * 1000),
    };
  } finally {
    await ctx.close();
  }
}

/**
 * Live Microphone -> 16-bit PCM WAV Recorder with real-time level meter.
 */
export class LiveWavRecorder {
  private audioCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private chunks: Float32Array[] = [];
  private sampleRate = 24000;
  private onLevel?: (rms: number, elapsedSec: number) => void;
  private startTime = 0;

  async start(onLevel?: (rms: number, elapsedSec: number) => void): Promise<void> {
    this.onLevel = onLevel;
    this.chunks = [];
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
        channelCount: 1,
      },
    });
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioCtx = new AudioCtx({ sampleRate: 24000 });
    this.sampleRate = this.audioCtx.sampleRate;
    this.source = this.audioCtx.createMediaStreamSource(this.stream);
    this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);
    this.startTime = performance.now();

    this.processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.chunks.push(copy);

      if (this.onLevel) {
        let sum = 0;
        for (let i = 0; i < input.length; i++) {
          sum += input[i] * input[i];
        }
        const rms = Math.sqrt(sum / input.length);
        const elapsed = (performance.now() - this.startTime) / 1000;
        this.onLevel(rms, elapsed);
      }
    };

    this.source.connect(this.processor);
    this.processor.connect(this.audioCtx.destination);
  }

  async stop(): Promise<{
    wavBlob: Blob;
    base64: string;
    metrics: VoiceClarityMetrics;
    peaks: number[];
  }> {
    if (this.processor) {
      this.processor.disconnect();
      this.processor.onaudioprocess = null;
    }
    if (this.source) {
      this.source.disconnect();
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
    }
    if (this.audioCtx) {
      await this.audioCtx.close();
    }

    const totalLength = this.chunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLength);
    let offset = 0;
    for (const chunk of this.chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    const metrics = computeClarityMetrics(merged, this.sampleRate, 1);
    const peaks = computeWaveformPeaks(merged, 96);
    const wavBlob = encodeFloat32ToWavBlob(merged, this.sampleRate);
    const base64 = await blobToBase64(wavBlob);

    this.chunks = [];
    this.audioCtx = null;
    this.stream = null;
    this.source = null;
    this.processor = null;

    return { wavBlob, base64, metrics, peaks };
  }
}
