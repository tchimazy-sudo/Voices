import type { BoneKeyframe, MouthKeyframe } from '../types/studio';
import { getMouthShapeAtTime, interpolateBonePose, renderCharacterStage } from './rigRenderer';
import { base64ToWavBlob } from './wavUtils';

export interface ExportVideoOptions {
  convertedAudioBase64: string | null;
  durationMs: number;
  mouthKeyframes: MouthKeyframe[];
  boneKeyframes: BoneKeyframe[];
  characterName: string;
  subtitle?: string;
  showBones?: boolean;
  onProgress?: (pct: number) => void;
}

/**
 * Exports a real playable .webm video combining the 2D Bone + Mouth Switch animation
 * with the Converted Woman WAV audio track in frame-accurate sync.
 */
export async function exportTimelineVideo(opts: ExportVideoOptions): Promise<Blob> {
  const {
    convertedAudioBase64,
    durationMs,
    mouthKeyframes,
    boneKeyframes,
    characterName,
    subtitle,
    showBones = false,
    onProgress,
  } = opts;

  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 440;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for video export.');
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  const dest = audioCtx.createMediaStreamDestination();

  let sourceNode: AudioBufferSourceNode | null = null;
  let actualDurationMs = Math.max(1000, durationMs);

  if (convertedAudioBase64) {
    const wavBlob = base64ToWavBlob(convertedAudioBase64);
    const audioBuffer = await audioCtx.decodeAudioData(await wavBlob.arrayBuffer());
    actualDurationMs = Math.max(500, Math.round(audioBuffer.duration * 1000));
    sourceNode = audioCtx.createBufferSource();
    sourceNode.buffer = audioBuffer;
    sourceNode.connect(dest);
  }

  const canvasStream = canvas.captureStream(30);
  const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
  if (convertedAudioBase64) {
    combinedTracks.push(...dest.stream.getAudioTracks());
  }
  const combinedStream = new MediaStream(combinedTracks);

  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
    ? 'video/webm;codecs=vp9,opus'
    : 'video/webm';

  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 3_500_000,
  });

  const recordedChunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      recordedChunks.push(ev.data);
    }
  };

  return new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => {
      audioCtx.close().catch(() => {});
      reject(new Error('Video recording failed during export.'));
    };

    recorder.onstop = () => {
      audioCtx.close().catch(() => {});
      onProgress?.(100);
      resolve(new Blob(recordedChunks, { type: mimeType }));
    };

    // Draw frame 0 immediately
    renderCharacterStage(ctx, {
      width: canvas.width,
      height: canvas.height,
      timeMs: 0,
      pose: interpolateBonePose(boneKeyframes, 0),
      mouthShape: getMouthShapeAtTime(mouthKeyframes, 0),
      showBones,
      characterName,
      subtitle,
    });

    recorder.start(100);
    const startPerf = performance.now();
    if (sourceNode) {
      sourceNode.start(0);
    }

    const tick = () => {
      const elapsedMs = performance.now() - startPerf;
      const clampedMs = Math.min(actualDurationMs, elapsedMs);

      renderCharacterStage(ctx, {
        width: canvas.width,
        height: canvas.height,
        timeMs: clampedMs,
        pose: interpolateBonePose(boneKeyframes, clampedMs),
        mouthShape: getMouthShapeAtTime(mouthKeyframes, clampedMs),
        showBones,
        characterName,
        subtitle,
      });

      onProgress?.(Math.min(99, Math.round((clampedMs / actualDurationMs) * 100)));

      if (elapsedMs < actualDurationMs) {
        requestAnimationFrame(tick);
      } else {
        setTimeout(() => {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        }, 120);
      }
    };

    requestAnimationFrame(tick);
  });
}
