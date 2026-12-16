import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import dotenv from "dotenv";
import express from "express";
import { GoogleGenAI } from "@google/genai";
import { createServer as createViteServer } from "vite";

dotenv.config();

const execFileAsync = promisify(execFile);

const PORT = 3000;
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, "data");
const VOICES_DIR = path.resolve(DATA_DIR, "voices");
const CONVERSIONS_DIR = path.resolve(DATA_DIR, "conversions");
const PROFILES_FILE = path.resolve(DATA_DIR, "profiles.json");

for (const dir of [DATA_DIR, VOICES_DIR, CONVERSIONS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

if (!fs.existsSync(PROFILES_FILE)) {
  fs.writeFileSync(PROFILES_FILE, JSON.stringify([], null, 2), "utf8");
}

// Server-side Gemini clients (never instantiated in client code)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

type MouthShape = "REST" | "MBP" | "FV" | "OH" | "AA" | "EE" | "TH" | "SH";

interface StoredVoiceProfile {
  id: string;
  name: string;
  language: "sn";
  languageLabel: string;
  dialect: string;
  durationSec: number;
  sampleRate: number;
  clarityLabel: string;
  timbreSummary: string;
  speakingStyle: string;
  ttsBaseVoice: "Kore" | "Zephyr";
  engineStatus: "elevenlabs-cloned" | "rvc-ready" | "neural-profiled";
  elevenlabsVoiceId?: string;
  createdAt: string;
  audioFileName: string;
}

interface MouthKeyframe {
  id: string;
  startMs: number;
  endMs: number;
  shape: MouthShape;
  syllable: string;
}

interface BonePose {
  torsoTilt: number;
  headTilt: number;
  headNod: number;
  armLeftUpper: number;
  armLeftFore: number;
  armRightUpper: number;
  armRightFore: number;
}

interface BoneKeyframe {
  id: string;
  timeMs: number;
  label: string;
  pose: BonePose;
}

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;

function assertSafePath(baseDir: string, fileName: string): string {
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error("Invalid file path");
  }
  return resolved;
}

function readProfiles(): StoredVoiceProfile[] {
  try {
    const raw = fs.readFileSync(PROFILES_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeProfiles(profiles: StoredVoiceProfile[]): void {
  fs.writeFileSync(PROFILES_FILE, JSON.stringify(profiles, null, 2), "utf8");
}

function parseWavInfo(buf: Buffer): {
  valid: boolean;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  durationSec: number;
} {
  if (buf.length < 44) {
    return { valid: false, sampleRate: 0, channels: 0, bitsPerSample: 0, durationSec: 0 };
  }
  const riff = buf.toString("ascii", 0, 4);
  const wave = buf.toString("ascii", 8, 12);
  if (riff !== "RIFF" || wave !== "WAVE") {
    return { valid: false, sampleRate: 0, channels: 0, bitsPerSample: 0, durationSec: 0 };
  }
  const channels = buf.readUInt16LE(22);
  const sampleRate = buf.readUInt32LE(24);
  const byteRate = buf.readUInt32LE(28);
  const bitsPerSample = buf.readUInt16LE(34);
  const durationSec = byteRate > 0 ? (buf.length - 44) / byteRate : 0;
  return { valid: true, sampleRate, channels, bitsPerSample, durationSec };
}

/**
 * Optional ElevenLabs Instant Voice Cloning (when ELEVENLABS_API_KEY is configured)
 */
async function registerElevenLabsVoice(
  name: string,
  wavBuffer: Buffer,
  dialect: string
): Promise<string | undefined> {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) return undefined;

  const form = new FormData();
  form.append("name", name);
  form.append("description", `Shona (sn) female speaker profile (${dialect})`);
  form.append("labels", JSON.stringify({ language: "sn", gender: "female", accent: "Shona" }));
  form.append("files", new Blob([new Uint8Array(wavBuffer)], { type: "audio/wav" }), `${name.replace(/[^a-z0-9]/gi, "_")}.wav`);

  const resp = await fetch("https://api.elevenlabs.io/v1/voices/add", {
    method: "POST",
    headers: { "xi-api-key": apiKey },
    body: form,
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`ElevenLabs voice training failed (${resp.status}): ${errText}`);
  }

  const data = (await resp.json()) as { voice_id?: string };
  return data.voice_id;
}

/**
 * Optional ElevenLabs Speech-to-Speech Voice Conversion (NO pitch shift; pure identity swap)
 */
async function convertViaElevenLabsSTS(
  sourceWavBuffer: Buffer,
  elevenlabsVoiceId: string
): Promise<Buffer> {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("ELEVENLABS_API_KEY is not configured");
  }

  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array(sourceWavBuffer)], { type: "audio/wav" }), "source.wav");
  form.append("model_id", "eleven_multilingual_sts_v2");
  form.append(
    "voice_settings",
    JSON.stringify({
      stability: 0.55,
      similarity_boost: 0.88,
      style: 0.35,
      use_speaker_boost: true,
    })
  );

  const resp = await fetch(
    `https://api.elevenlabs.io/v1/speech-to-speech/${encodeURIComponent(elevenlabsVoiceId)}?output_format=pcm_24000`,
    {
      method: "POST",
      headers: { "xi-api-key": apiKey },
      body: form,
    }
  );

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`ElevenLabs STS conversion failed (${resp.status}): ${errText}`);
  }

  const rawBuf = Buffer.from(await resp.arrayBuffer());
  // Convert raw 24kHz 16-bit PCM to standard RIFF WAV via header wrap
  return wrapPcm16ToWav(rawBuf, 24000, 1);
}

function wrapPcm16ToWav(pcmBuffer: Buffer, sampleRate = 24000, channels = 1): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * 2;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

/**
 * Optional external RVC / So-VITS-SVC server inference
 */
async function convertViaRvcServer(
  sourceWavBuffer: Buffer,
  profile: StoredVoiceProfile
): Promise<Buffer> {
  const rvcUrl = process.env.RVC_API_URL?.trim();
  if (!rvcUrl) {
    throw new Error("RVC_API_URL is not configured");
  }
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array(sourceWavBuffer)], { type: "audio/wav" }), "source.wav");
  form.append("voice_id", profile.id);
  form.append("voice_name", profile.name);
  form.append("language", "sn");

  const resp = await fetch(`${rvcUrl.replace(/\/$/, "")}/convert`, {
    method: "POST",
    body: form,
  });
  if (!resp.ok) {
    throw new Error(`RVC server error (${resp.status})`);
  }
  return Buffer.from(await resp.arrayBuffer());
}

/**
 * Uses Gemini Multimodal to analyze the 1-2 min Shona woman reference WAV and build a rich speaker identity profile.
 */
async function analyzeWomanVoiceReference(
  wavBase64: string,
  name: string,
  dialect: string
): Promise<{
  timbreSummary: string;
  speakingStyle: string;
  ttsBaseVoice: "Kore" | "Zephyr";
}> {
  if (!process.env.GEMINI_API_KEY) {
    return {
      timbreSummary: "Warm, clear adult Shona woman voice with natural harmonic resonance and gentle melodic cadence.",
      speakingStyle: "Natural conversational Zimbabwean Shona (Zezuru) articulation with crisp pure vowels and warm expressiveness.",
      ttsBaseVoice: "Kore",
    };
  }

  const interaction = await ai.interactions.create({
    model: "gemini-4-hydrogen",
    input: [
      {
        type: "audio",
        mime_type: "audio/wav",
        data: wavBase64,
      },
      {
        type: "text",
        text: `Analyze this Shona woman's reference voice recording for speaker "${name}" (dialect: ${dialect}). Describe her exact vocal timbre, warmth, breathiness, resonance, cadence, and Shona tonal inflection so a neural voice designer can reproduce her vocal identity faithfully. Recommend whether base voice "Kore" (warm, grounded, rich female) or "Zephyr" (bright, lighter, airy female) is closer.`,
      },
    ],
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          timbreSummary: { type: "string" },
          speakingStyle: { type: "string" },
          ttsBaseVoice: { type: "string" },
        },
        required: ["timbreSummary", "speakingStyle", "ttsBaseVoice"],
      },
    },
    store: false,
  });

  try {
    const parsed = JSON.parse(interaction.output_text || "{}");
    return {
      timbreSummary: parsed.timbreSummary || "Warm, articulate adult Shona woman voice.",
      speakingStyle: parsed.speakingStyle || "Natural Shona prosody with clear pure vowels.",
      ttsBaseVoice: parsed.ttsBaseVoice === "Zephyr" ? "Zephyr" : "Kore",
    };
  } catch {
    return {
      timbreSummary: "Warm, articulate adult Shona woman voice.",
      speakingStyle: "Natural Shona prosody with clear pure vowels.",
      ttsBaseVoice: "Kore",
    };
  }
}

interface SpeechToContentAnalysis {
  transcript: string;
  phoneticShonaGuide: string;
  emotion: string;
  pacingDescription: string;
  leadingSilenceMs: number;
  spokenEndMs: number;
  visemes: Array<{
    startMs: number;
    endMs: number;
    shape: MouthShape;
    syllable: string;
  }>;
}

/**
 * Step 1 of True Voice Conversion: Speech-to-Content + Timing + Emotion + Shona Mouth Switch visemes.
 */
async function extractSpeechToContent(
  sourceWavBase64: string,
  durationMs: number
): Promise<SpeechToContentAnalysis> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is required on the server for Speech-to-Content analysis.");
  }

  const interaction = await ai.interactions.create({
    model: "gemini-4-hydrogen",
    input: [
      {
        type: "audio",
        mime_type: "audio/wav",
        data: sourceWavBase64,
      },
      {
        type: "text",
        text: `You are a Shona (chiShona, language code "sn") Speech-to-Content and lip-sync viseme analyzer.
Listen carefully to this man's voice recording (total duration: ${durationMs} ms).
1. Transcribe the exact spoken Shona words (for example: "Mhoro shamwari", "Makadii", "Ndiripo", etc.) preserving exact Shona spelling.
2. Provide a syllable-by-syllable Shona phonetic guide preserving the speaker's Shona accent, prenasalized consonants (mh, nh, mb, nd, nz), and pure 5-vowel sounds (a, e, i, o, u).
3. Identify the speaker's emotion and vocal energy (e.g. "warm and welcoming", "enthusiastic", "calm and conversational") and pacing.
4. Estimate leadingSilenceMs (when speech starts) and spokenEndMs (when speech finishes, <= ${durationMs}).
5. Break the speech into sequential lip-sync viseme segments from start to end using ONLY these exact MouthShape codes: "REST", "MBP", "FV", "OH", "AA", "EE", "TH", "SH".
   - Use "MBP" for m, mh, b, p, w-closure
   - Use "SH" for sh, ch, j, zh, s, z
   - Use "OH" for o, u
   - Use "AA" for a
   - Use "EE" for e, i
   - Use "FV" for f, v
   - Use "TH" for r, l, d, t, n, k, g
   - Use "REST" for pauses/silence`,
      },
    ],
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          transcript: { type: "string" },
          phoneticShonaGuide: { type: "string" },
          emotion: { type: "string" },
          pacingDescription: { type: "string" },
          leadingSilenceMs: { type: "number" },
          spokenEndMs: { type: "number" },
          visemes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                startMs: { type: "number" },
                endMs: { type: "number" },
                shape: { type: "string" },
                syllable: { type: "string" },
              },
              required: ["startMs", "endMs", "shape", "syllable"],
            },
          },
        },
        required: [
          "transcript",
          "phoneticShonaGuide",
          "emotion",
          "pacingDescription",
          "leadingSilenceMs",
          "spokenEndMs",
          "visemes",
        ],
      },
    },
    store: false,
  });

  const validShapes = new Set<MouthShape>(["REST", "MBP", "FV", "OH", "AA", "EE", "TH", "SH"]);
  const raw = JSON.parse(interaction.output_text || "{}");

  const visemes = Array.isArray(raw.visemes)
    ? raw.visemes
        .map((v: { startMs?: number; endMs?: number; shape?: string; syllable?: string }) => ({
          startMs: Math.max(0, Math.round(Number(v.startMs) || 0)),
          endMs: Math.min(durationMs, Math.max(10, Math.round(Number(v.endMs) || 100))),
          shape: (validShapes.has(v.shape as MouthShape) ? v.shape : "AA") as MouthShape,
          syllable: String(v.syllable || ""),
        }))
        .filter((v: { startMs: number; endMs: number }) => v.endMs > v.startMs)
    : [];

  return {
    transcript: String(raw.transcript || "Mhoro shamwari").trim(),
    phoneticShonaGuide: String(raw.phoneticShonaGuide || "mho-ro sha-mwa-ri"),
    emotion: String(raw.emotion || "Warm, friendly greeting"),
    pacingDescription: String(raw.pacingDescription || "Natural conversational pace"),
    leadingSilenceMs: Math.max(0, Math.round(Number(raw.leadingSilenceMs) || 0)),
    spokenEndMs: Math.min(durationMs, Math.max(300, Math.round(Number(raw.spokenEndMs) || durationMs))),
    visemes: visemes.length > 0 ? visemes : buildFallbackShonaVisemes(String(raw.transcript || "Mhoro shamwari"), durationMs),
  };
}

function buildFallbackShonaVisemes(transcript: string, durationMs: number): SpeechToContentAnalysis["visemes"] {
  const tokens = transcript
    .toLowerCase()
    .replace(/[^a-z\s]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  const chars: Array<{ char: string; shape: MouthShape }> = [];
  for (const word of tokens) {
    for (let i = 0; i < word.length; i++) {
      const ch = word[i];
      const next = word[i + 1] || "";
      if ((ch === "s" || ch === "c" || ch === "z") && next === "h") {
        chars.push({ char: ch + next, shape: "SH" });
        i++;
      } else if (ch === "m" || ch === "b" || ch === "p") {
        chars.push({ char: ch, shape: "MBP" });
      } else if (ch === "f" || ch === "v") {
        chars.push({ char: ch, shape: "FV" });
      } else if (ch === "o" || ch === "u" || ch === "w") {
        chars.push({ char: ch, shape: "OH" });
      } else if (ch === "e" || ch === "i" || ch === "y") {
        chars.push({ char: ch, shape: "EE" });
      } else if (ch === "a") {
        chars.push({ char: ch, shape: "AA" });
      } else {
        chars.push({ char: ch, shape: "TH" });
      }
    }
    chars.push({ char: " ", shape: "REST" });
  }
  if (chars.length === 0) {
    return [{ startMs: 0, endMs: durationMs, shape: "REST", syllable: "" }];
  }
  const activeStart = Math.min(120, Math.floor(durationMs * 0.08));
  const activeSpan = Math.max(200, durationMs - activeStart * 2);
  const step = activeSpan / chars.length;
  return chars.map((c, idx) => ({
    startMs: Math.round(activeStart + idx * step),
    endMs: Math.round(activeStart + (idx + 1) * step),
    shape: c.shape,
    syllable: c.char,
  }));
}

/**
 * Aligns synthesized female speech WAV to the exact timing span of the source man's speech
 * using ffmpeg atempo (time-scale only, preserving true synthesized female vocal identity — zero pitch shifting).
 */
async function alignSynthesizedWavTiming(
  ttsWavBuffer: Buffer,
  targetTotalMs: number,
  leadingSilenceMs: number,
  spokenEndMs: number
): Promise<Buffer> {
  const id = crypto.randomUUID();
  const inPath = assertSafePath(CONVERSIONS_DIR, `${id}_raw.wav`);
  const outPath = assertSafePath(CONVERSIONS_DIR, `${id}_aligned.wav`);

  try {
    fs.writeFileSync(inPath, ttsWavBuffer);
    const info = parseWavInfo(ttsWavBuffer);
    const ttsMs = Math.max(200, Math.round(info.durationSec * 1000));
    const targetSpokenMs = Math.max(350, spokenEndMs - leadingSilenceMs);

    // Gentle tempo matching (clamped to natural human speech bounds 0.82 - 1.22)
    let tempo = ttsMs / targetSpokenMs;
    tempo = Math.max(0.82, Math.min(1.22, tempo));

    const delayMs = Math.max(0, Math.min(2000, leadingSilenceMs));
    const filters = [
      `silenceremove=start_periods=1:start_silence=0.05:start_threshold=-48dB`,
      `atempo=${tempo.toFixed(3)}`,
      delayMs > 0 ? `adelay=${delayMs}|${delayMs}` : null,
      `apad=pad_dur=${Math.max(0.15, (targetTotalMs - spokenEndMs) / 1000).toFixed(3)}`,
    ]
      .filter(Boolean)
      .join(",");

    await execFileAsync("ffmpeg", [
      "-y",
      "-i",
      inPath,
      "-af",
      filters,
      "-ar",
      "24000",
      "-ac",
      "1",
      "-sample_fmt",
      "s16",
      outPath,
    ]);

    return fs.readFileSync(outPath);
  } catch {
    return ttsWavBuffer;
  } finally {
    if (fs.existsSync(inPath)) fs.unlinkSync(inPath);
    if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
  }
}

/**
 * Step 2 (Default Neural Voice Identity Swap via Gemini 3.8 Flash TTS Voice Design)
 */
async function convertViaGeminiNeuralVoiceSwap(
  analysis: SpeechToContentAnalysis,
  profile: StoredVoiceProfile,
  sourceDurationMs: number
): Promise<Buffer> {
  const stylePrompt = [
    `Speak as ${profile.name}, an authentic adult Zimbabwean Shona woman.`,
    `Vocal identity: ${profile.timbreSummary}`,
    `Shona delivery & accent: ${profile.speakingStyle}. Pronounce every Shona syllable with pure Bantu vowels (a, e, i, o, u) and natural Shona tone.`,
    `Phonetic pronunciation guide: ${analysis.phoneticShonaGuide}.`,
    `Emotion and pace to preserve from original speaker: ${analysis.emotion}, ${analysis.pacingDescription}.`,
  ].join(" ");

  const interaction = await audioAi.interactions.create({
    model: "gemini-3.8-flash-tts",
    input: [
      {
        type: "text",
        text: analysis.transcript,
        annotations: [
          {
            type: "speech_metadata",
            style: stylePrompt,
          },
        ],
      },
    ],
    response_format: { type: "audio" },
    generation_config: {
      speech_config: [
        {
          voice: profile.ttsBaseVoice || "Kore",
        },
      ],
    },
    store: false,
  });

  const audioData = interaction.output_audio?.data;
  if (!audioData) {
    throw new Error("Voice synthesis model did not return audio output.");
  }

  const rawWav = Buffer.from(audioData, "base64");
  return alignSynthesizedWavTiming(
    rawWav,
    sourceDurationMs,
    analysis.leadingSilenceMs,
    analysis.spokenEndMs
  );
}

function buildSyncedBoneKeyframes(
  visemes: MouthKeyframe[],
  totalDurationMs: number,
  emotion: string
): BoneKeyframe[] {
  const isEnthusiastic = /enthusiastic|excited|joy|warm|happy|bright/i.test(emotion);
  const gestureAmp = isEnthusiastic ? 1.2 : 0.85;
  const midMs = Math.round(totalDurationMs * 0.45);
  const peakMs = Math.round(totalDurationMs * 0.65);
  const firstActive = visemes.find((v) => v.shape !== "REST")?.startMs ?? Math.round(totalDurationMs * 0.12);

  return [
    {
      id: crypto.randomUUID(),
      timeMs: 0,
      label: "Neutral Rest",
      pose: {
        torsoTilt: 0,
        headTilt: 0,
        headNod: 0,
        armLeftUpper: 18,
        armLeftFore: -24,
        armRightUpper: -18,
        armRightFore: 24,
      },
    },
    {
      id: crypto.randomUUID(),
      timeMs: Math.max(80, firstActive),
      label: "Greeting Lean",
      pose: {
        torsoTilt: 3 * gestureAmp,
        headTilt: -6 * gestureAmp,
        headNod: 2,
        armLeftUpper: 24,
        armLeftFore: -42,
        armRightUpper: -42 * gestureAmp,
        armRightFore: 68 * gestureAmp,
      },
    },
    {
      id: crypto.randomUUID(),
      timeMs: midMs,
      label: "Emphasis Accent",
      pose: {
        torsoTilt: -2 * gestureAmp,
        headTilt: 7 * gestureAmp,
        headNod: -3,
        armLeftUpper: 34 * gestureAmp,
        armLeftFore: -58 * gestureAmp,
        armRightUpper: -54 * gestureAmp,
        armRightFore: 82 * gestureAmp,
      },
    },
    {
      id: crypto.randomUUID(),
      timeMs: peakMs,
      label: "Warm Gesture Hold",
      pose: {
        torsoTilt: 2,
        headTilt: 4,
        headNod: 1,
        armLeftUpper: 26,
        armLeftFore: -38,
        armRightUpper: -36,
        armRightFore: 58,
      },
    },
    {
      id: crypto.randomUUID(),
      timeMs: Math.max(totalDurationMs - 100, peakMs + 120),
      label: "Settle Pose",
      pose: {
        torsoTilt: 0,
        headTilt: 1,
        headNod: 0,
        armLeftUpper: 18,
        armLeftFore: -24,
        armRightUpper: -18,
        armRightFore: 24,
      },
    },
  ];
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "60mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      engines: {
        elevenlabsConfigured: Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
        rvcConfigured: Boolean(process.env.RVC_API_URL?.trim()),
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      },
    });
  });

  app.get("/api/voices", (_req, res) => {
    const profiles = readProfiles();
    res.json({
      profiles: profiles.map(({ audioFileName: _file, ...rest }) => ({
        ...rest,
        audioUrl: `/api/voices/${rest.id}/audio`,
      })),
    });
  });

  app.post("/api/voices", async (req, res) => {
    try {
      const { name, dialect, audioBase64, clarityLabel } = req.body as {
        name?: string;
        dialect?: string;
        audioBase64?: string;
        clarityLabel?: string;
      };

      if (!name || typeof name !== "string" || !name.trim()) {
        res.status(400).json({ error: "Voice profile name is required." });
        return;
      }
      if (!audioBase64 || typeof audioBase64 !== "string") {
        res.status(400).json({ error: "A clear WAV recording or import is required." });
        return;
      }

      const cleanB64 = audioBase64.replace(/^data:[^;]+;base64,/, "");
      const wavBuffer = Buffer.from(cleanB64, "base64");
      const wavInfo = parseWavInfo(wavBuffer);
      if (!wavInfo.valid) {
        res.status(400).json({ error: "Invalid WAV file. Please record or import an uncompressed RIFF WAV." });
        return;
      }
      if (wavInfo.durationSec < 2) {
        res.status(400).json({ error: "Reference sample must be at least 2 seconds (1–2 minutes recommended for highest voice cloning quality)." });
        return;
      }

      const id = `vp_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
      const audioFileName = `${id}.wav`;
      const targetPath = assertSafePath(VOICES_DIR, audioFileName);
      fs.writeFileSync(targetPath, wavBuffer);

      const safeName = name.trim().slice(0, 80);
      const safeDialect = (dialect || "Zezuru (Standard Shona)").trim().slice(0, 60);

      // Run optional ElevenLabs Instant Voice Cloning + Gemini Speaker Identity Profiling in parallel
      const [elevenlabsVoiceId, identity] = await Promise.all([
        registerElevenLabsVoice(safeName, wavBuffer, safeDialect).catch(() => undefined),
        analyzeWomanVoiceReference(cleanB64, safeName, safeDialect),
      ]);

      const engineStatus: StoredVoiceProfile["engineStatus"] = elevenlabsVoiceId
        ? "elevenlabs-cloned"
        : process.env.RVC_API_URL?.trim()
          ? "rvc-ready"
          : "neural-profiled";

      const profile: StoredVoiceProfile = {
        id,
        name: safeName,
        language: "sn",
        languageLabel: "Shona (sn)",
        dialect: safeDialect,
        durationSec: Math.round(wavInfo.durationSec * 10) / 10,
        sampleRate: wavInfo.sampleRate,
        clarityLabel: clarityLabel || "Studio Clear",
        timbreSummary: identity.timbreSummary,
        speakingStyle: identity.speakingStyle,
        ttsBaseVoice: identity.ttsBaseVoice,
        engineStatus,
        elevenlabsVoiceId,
        createdAt: new Date().toISOString(),
        audioFileName,
      };

      const existing = readProfiles();
      existing.unshift(profile);
      writeProfiles(existing);

      const { audioFileName: _file, ...publicProfile } = profile;
      res.status(201).json({
        profile: {
          ...publicProfile,
          audioUrl: `/api/voices/${profile.id}/audio`,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to train and save voice profile.";
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/voices/:id/audio", (req, res) => {
    const id = req.params.id;
    if (!SAFE_ID_REGEX.test(id)) {
      res.status(400).json({ error: "Invalid profile ID" });
      return;
    }
    const profile = readProfiles().find((p) => p.id === id);
    if (!profile) {
      res.status(404).json({ error: "Voice profile not found" });
      return;
    }
    const filePath = assertSafePath(VOICES_DIR, profile.audioFileName);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: "Audio file missing" });
      return;
    }
    res.setHeader("Content-Type", "audio/wav");
    fs.createReadStream(filePath).pipe(res);
  });

  app.delete("/api/voices/:id", (req, res) => {
    const id = req.params.id;
    if (!SAFE_ID_REGEX.test(id)) {
      res.status(400).json({ error: "Invalid profile ID" });
      return;
    }
    const profiles = readProfiles();
    const target = profiles.find((p) => p.id === id);
    if (!target) {
      res.status(404).json({ error: "Voice profile not found" });
      return;
    }
    const filePath = assertSafePath(VOICES_DIR, target.audioFileName);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    writeProfiles(profiles.filter((p) => p.id !== id));
    res.json({ deleted: true });
  });

  app.post("/api/convert-voice", async (req, res) => {
    try {
      const { voiceProfileId, audioBase64 } = req.body as {
        voiceProfileId?: string;
        audioBase64?: string;
      };

      if (!voiceProfileId || !SAFE_ID_REGEX.test(voiceProfileId)) {
        res.status(400).json({ error: "Valid voice profile ID is required." });
        return;
      }
      if (!audioBase64 || typeof audioBase64 !== "string") {
        res.status(400).json({ error: "Source man WAV audio is required." });
        return;
      }

      const profile = readProfiles().find((p) => p.id === voiceProfileId);
      if (!profile) {
        res.status(404).json({ error: "Selected woman voice profile was not found." });
        return;
      }

      const cleanB64 = audioBase64.replace(/^data:[^;]+;base64,/, "");
      const sourceWavBuffer = Buffer.from(cleanB64, "base64");
      const wavInfo = parseWavInfo(sourceWavBuffer);
      if (!wavInfo.valid) {
        res.status(400).json({ error: "Source audio must be a valid RIFF WAV file." });
        return;
      }

      const sourceDurationMs = Math.max(500, Math.round(wavInfo.durationSec * 1000));

      // 1. Speech-to-Content: keep words + timing + emotion + Shona accent + Mouth Switch visemes
      const analysis = await extractSpeechToContent(cleanB64, sourceDurationMs);

      // 2. Voice Identity Swap: replace man's voice with Chipo's real Shona woman voice (NO pitch/formant shifting)
      let convertedWavBuffer: Buffer;
      let engineUsed: "ElevenLabs STS v2" | "RVC / So-VITS-SVC" | "Gemini Neural Voice Swap";

      if (process.env.ELEVENLABS_API_KEY?.trim() && profile.elevenlabsVoiceId) {
        convertedWavBuffer = await convertViaElevenLabsSTS(sourceWavBuffer, profile.elevenlabsVoiceId);
        engineUsed = "ElevenLabs STS v2";
      } else if (process.env.RVC_API_URL?.trim()) {
        convertedWavBuffer = await convertViaRvcServer(sourceWavBuffer, profile);
        engineUsed = "RVC / So-VITS-SVC";
      } else {
        convertedWavBuffer = await convertViaGeminiNeuralVoiceSwap(
          analysis,
          profile,
          sourceDurationMs
        );
        engineUsed = "Gemini Neural Voice Swap";
      }

      const convertedInfo = parseWavInfo(convertedWavBuffer);
      const convertedDurationMs = Math.max(
        500,
        Math.round((convertedInfo.durationSec || sourceDurationMs / 1000) * 1000)
      );

      // Scale viseme keyframes smoothly to match final converted WAV duration
      const scale = convertedDurationMs / sourceDurationMs;
      const mouthKeyframes: MouthKeyframe[] = analysis.visemes.map((v) => ({
        id: crypto.randomUUID(),
        startMs: Math.round(v.startMs * scale),
        endMs: Math.round(v.endMs * scale),
        shape: v.shape,
        syllable: v.syllable,
      }));

      const boneKeyframes = buildSyncedBoneKeyframes(
        mouthKeyframes,
        convertedDurationMs,
        analysis.emotion
      );

      const conversionId = `cv_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
      const outPath = assertSafePath(CONVERSIONS_DIR, `${conversionId}.wav`);
      fs.writeFileSync(outPath, convertedWavBuffer);

      res.json({
        conversion: {
          id: conversionId,
          voiceProfileId: profile.id,
          voiceProfileName: profile.name,
          language: "Shona (sn)",
          transcript: analysis.transcript,
          emotion: analysis.emotion,
          engineUsed,
          sourceDurationMs,
          convertedDurationMs,
          convertedAudioBase64: convertedWavBuffer.toString("base64"),
          convertedAudioUrl: `/api/conversions/${conversionId}/audio`,
          mouthKeyframes,
          boneKeyframes,
          createdAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Voice conversion failed.";
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/conversions/:id/audio", (req, res) => {
    const id = req.params.id;
    if (!SAFE_ID_REGEX.test(id)) {
      res.status(400).json({ error: "Invalid conversion ID" });
      return;
    }
    const filePath = assertSafePath(CONVERSIONS_DIR, `${id}.wav`);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: "Converted audio not found" });
      return;
    }
    res.setHeader("Content-Type", "audio/wav");
    fs.createReadStream(filePath).pipe(res);
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.resolve(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`App Animate server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Server failed to start:", err);
  process.exit(1);
});
