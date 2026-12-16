export type MouthShape = 'REST' | 'MBP' | 'FV' | 'OH' | 'AA' | 'EE' | 'TH' | 'SH';

export interface VoiceClarityMetrics {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  durationSec: number;
  peakDb: number;
  rmsDb: number;
  noiseFloorDb: number;
  snrDb: number;
  isClipping: boolean;
  clarityLabel: 'Studio Clear' | 'Good' | 'Noisy';
}

export interface VoiceProfile {
  id: string;
  name: string;
  language: 'sn';
  languageLabel: string;
  dialect: string;
  durationSec: number;
  sampleRate: number;
  clarityLabel: string;
  timbreSummary: string;
  speakingStyle: string;
  ttsBaseVoice: 'Kore' | 'Zephyr';
  engineStatus: 'elevenlabs-cloned' | 'rvc-ready' | 'neural-profiled';
  elevenlabsVoiceId?: string;
  createdAt: string;
  audioUrl: string;
}

export interface MouthKeyframe {
  id: string;
  startMs: number;
  endMs: number;
  shape: MouthShape;
  syllable: string;
}

export interface BonePose {
  torsoTilt: number;      // degrees (-15 to 15)
  headTilt: number;       // degrees (-25 to 25)
  headNod: number;        // px vertical (-10 to 10)
  armLeftUpper: number;   // degrees (-90 to 90)
  armLeftFore: number;    // degrees (-110 to 40)
  armRightUpper: number;  // degrees (-90 to 90)
  armRightFore: number;   // degrees (-40 to 110)
}

export interface BoneKeyframe {
  id: string;
  timeMs: number;
  label: string;
  pose: BonePose;
}

export interface ConversionResult {
  id: string;
  voiceProfileId: string;
  voiceProfileName: string;
  language: string;
  transcript: string;
  emotion: string;
  engineUsed: 'ElevenLabs STS v2' | 'RVC / So-VITS-SVC' | 'Gemini Neural Voice Swap';
  sourceDurationMs: number;
  convertedDurationMs: number;
  convertedAudioBase64: string;
  convertedAudioUrl: string;
  mouthKeyframes: MouthKeyframe[];
  boneKeyframes: BoneKeyframe[];
  createdAt: string;
}

export type StudioTab = 'stage' | 'add-voice' | 'profiles';
