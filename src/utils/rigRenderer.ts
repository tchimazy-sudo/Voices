import type { BoneKeyframe, BonePose, MouthKeyframe, MouthShape } from '../types/studio';

export const DEFAULT_POSE: BonePose = {
  torsoTilt: 0,
  headTilt: 0,
  headNod: 0,
  armLeftUpper: 18,
  armLeftFore: -24,
  armRightUpper: -18,
  armRightFore: 24,
};

export function interpolateBonePose(keyframes: BoneKeyframe[], timeMs: number): BonePose {
  if (keyframes.length === 0) return { ...DEFAULT_POSE };
  const sorted = [...keyframes].sort((a, b) => a.timeMs - b.timeMs);
  if (timeMs <= sorted[0].timeMs) return { ...sorted[0].pose };
  if (timeMs >= sorted[sorted.length - 1].timeMs) return { ...sorted[sorted.length - 1].pose };

  for (let i = 0; i < sorted.length - 1; i++) {
    const k1 = sorted[i];
    const k2 = sorted[i + 1];
    if (timeMs >= k1.timeMs && timeMs <= k2.timeMs) {
      const span = Math.max(1, k2.timeMs - k1.timeMs);
      const rawT = (timeMs - k1.timeMs) / span;
      // Smooth cubic ease-in-out
      const t = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
      return {
        torsoTilt: lerp(k1.pose.torsoTilt, k2.pose.torsoTilt, t),
        headTilt: lerp(k1.pose.headTilt, k2.pose.headTilt, t),
        headNod: lerp(k1.pose.headNod, k2.pose.headNod, t),
        armLeftUpper: lerp(k1.pose.armLeftUpper, k2.pose.armLeftUpper, t),
        armLeftFore: lerp(k1.pose.armLeftFore, k2.pose.armLeftFore, t),
        armRightUpper: lerp(k1.pose.armRightUpper, k2.pose.armRightUpper, t),
        armRightFore: lerp(k1.pose.armRightFore, k2.pose.armRightFore, t),
      };
    }
  }
  return { ...DEFAULT_POSE };
}

export function getMouthShapeAtTime(keyframes: MouthKeyframe[], timeMs: number): MouthShape {
  for (const kf of keyframes) {
    if (timeMs >= kf.startMs && timeMs <= kf.endMs) {
      return kf.shape;
    }
  }
  return 'REST';
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export interface RigRenderOptions {
  width: number;
  height: number;
  timeMs: number;
  pose: BonePose;
  mouthShape: MouthShape;
  showBones: boolean;
  characterName: string;
  subtitle?: string;
}

/**
 * Renders the 2D rigged character "Chipo" with hierarchical bones and Mouth Switch layer.
 */
export function renderCharacterStage(ctx: CanvasRenderingContext2D, opts: RigRenderOptions): void {
  const { width, height, timeMs, pose, mouthShape, showBones, characterName, subtitle } = opts;

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Studio backdrop gradient
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#141923');
  bg.addColorStop(1, '#0C0F14');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural studio horizon grid
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  const step = 48;
  for (let x = 0; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Warm studio rim spotlight behind character
  const cx = width * 0.5;
  const rootY = height * 0.84;
  const glow = ctx.createRadialGradient(cx, height * 0.44, 15, cx, height * 0.44, height * 0.45);
  glow.addColorStop(0, 'rgba(232, 145, 58, 0.16)');
  glow.addColorStop(1, 'rgba(232, 145, 58, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Subtle breathing sway
  const breath = Math.sin(timeMs * 0.003) * 1.4;
  const scale = Math.min(width / 720, height / 460) * 1.05;

  ctx.translate(cx, rootY);
  ctx.scale(scale, scale);

  // Root shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.ellipse(0, 6, 78, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hip / Skirt base
  ctx.fillStyle = '#2A3342';
  ctx.beginPath();
  ctx.moveTo(-48, 0);
  ctx.lineTo(48, 0);
  ctx.lineTo(34, -44);
  ctx.lineTo(-34, -44);
  ctx.closePath();
  ctx.fill();

  // === TORSO BONE ===
  ctx.save();
  ctx.translate(0, -40);
  ctx.rotate(degToRad(pose.torsoTilt));

  // Torso dress (vibrant terracotta/ochre Zimbabwean patterned wrap top)
  const torsoGrad = ctx.createLinearGradient(-44, -120, 44, 0);
  torsoGrad.addColorStop(0, '#D97B29');
  torsoGrad.addColorStop(1, '#B85A18');
  ctx.fillStyle = torsoGrad;
  ctx.beginPath();
  ctx.moveTo(-36, 4);
  ctx.lineTo(36, 4);
  ctx.quadraticCurveTo(46, -65, 44, -118);
  ctx.lineTo(18, -132);
  ctx.lineTo(-18, -132);
  ctx.lineTo(-44, -118);
  ctx.quadraticCurveTo(-46, -65, -36, 4);
  ctx.closePath();
  ctx.fill();

  // Subtle geometric accent trim on top
  ctx.strokeStyle = '#F7C873';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-38, -28);
  ctx.lineTo(38, -28);
  ctx.stroke();

  // Necklace bead collar
  ctx.strokeStyle = '#F7C873';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, -126, 20, 0.25, Math.PI - 0.25);
  ctx.stroke();

  // === LEFT ARM BONE (Viewer's Left) ===
  drawArm(ctx, -44, -114, pose.armLeftUpper, pose.armLeftFore, -1);

  // === RIGHT ARM BONE (Viewer's Right) ===
  drawArm(ctx, 44, -114, pose.armRightUpper, pose.armRightFore, 1);

  // === NECK & HEAD BONE ===
  ctx.save();
  ctx.translate(0, -132 + breath * 0.4);

  // Neck
  ctx.fillStyle = '#6D3E28';
  ctx.fillRect(-13, -24, 26, 28);

  // Head pivot
  ctx.translate(0, -22 + pose.headNod);
  ctx.rotate(degToRad(pose.headTilt));

  // Braided hair back silhouette
  ctx.fillStyle = '#15151A';
  ctx.beginPath();
  ctx.ellipse(0, -56, 56, 54, 0, 0, Math.PI * 2);
  ctx.fill();

  // Decorative headwrap band (dhuku accent)
  ctx.fillStyle = '#E8913A';
  ctx.beginPath();
  ctx.ellipse(0, -84, 52, 22, -0.05, Math.PI, Math.PI * 2);
  ctx.fill();

  // Ears
  ctx.fillStyle = '#73422B';
  ctx.beginPath();
  ctx.ellipse(-45, -42, 7, 11, 0, 0, Math.PI * 2);
  ctx.ellipse(45, -42, 7, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  // Gold hoop earrings
  ctx.strokeStyle = '#F7C873';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(-46, -31, 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(46, -31, 6, 0, Math.PI * 2);
  ctx.stroke();

  // Face oval
  const skinGrad = ctx.createLinearGradient(0, -96, 0, 0);
  skinGrad.addColorStop(0, '#8A5236');
  skinGrad.addColorStop(1, '#6D3E28');
  ctx.fillStyle = skinGrad;
  ctx.beginPath();
  ctx.moveTo(-43, -55);
  ctx.bezierCurveTo(-43, -95, 43, -95, 43, -55);
  ctx.bezierCurveTo(43, -15, 22, 4, 0, 4);
  ctx.bezierCurveTo(-22, 4, -43, -15, -43, -55);
  ctx.closePath();
  ctx.fill();

  // Warm cheek highlights
  ctx.fillStyle = 'rgba(217, 108, 79, 0.22)';
  ctx.beginPath();
  ctx.ellipse(-24, -32, 9, 5, 0, 0, Math.PI * 2);
  ctx.ellipse(24, -32, 9, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hairline / front braids
  ctx.fillStyle = '#15151A';
  ctx.beginPath();
  ctx.arc(-22, -78, 22, Math.PI * 0.85, Math.PI * 1.95);
  ctx.arc(22, -78, 22, Math.PI * 1.05, Math.PI * 2.15);
  ctx.fill();

  // Eyes (automatic blink every ~3.4s)
  const blinkPhase = (timeMs % 3400);
  const isBlinking = blinkPhase > 3260;

  drawEye(ctx, -18, -48, isBlinking);
  drawEye(ctx, 18, -48, isBlinking);

  // Eyebrows
  ctx.strokeStyle = '#1B1412';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-27, -60);
  ctx.quadraticCurveTo(-18, -64, -9, -60);
  ctx.moveTo(9, -60);
  ctx.quadraticCurveTo(18, -64, 27, -60);
  ctx.stroke();

  // Nose
  ctx.strokeStyle = '#4B2818';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-4, -34);
  ctx.quadraticCurveTo(0, -30, 4, -34);
  ctx.stroke();

  // === MOUTH SWITCH LAYER ===
  drawMouthSwitch(ctx, 0, -17, mouthShape);

  // Bone overlay for Head
  if (showBones) {
    drawBoneLine(ctx, 0, 0, 0, -82, 'Head');
  }

  ctx.restore(); // end head/neck

  // Bone overlay for Torso & Arms
  if (showBones) {
    drawBoneLine(ctx, 0, 0, 0, -132, 'Torso');
    drawArmBones(ctx, -44, -114, pose.armLeftUpper, pose.armLeftFore);
    drawArmBones(ctx, 44, -114, pose.armRightUpper, pose.armRightFore);
  }

  ctx.restore(); // end torso

  ctx.restore(); // end scale/translate

  // Subtitle / Spoken Shona text overlay
  if (subtitle) {
    ctx.save();
    ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    const textWidth = ctx.measureText(subtitle).width;
    const pillW = Math.min(width - 48, textWidth + 36);
    const pillX = (width - pillW) / 2;
    const pillY = height - 50;

    ctx.fillStyle = 'rgba(14, 17, 22, 0.82)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    roundRect(ctx, pillX, pillY, pillW, 34, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(subtitle, width / 2, pillY + 23);
    ctx.restore();
  }

  // Quiet character & viseme label in top-left corner of canvas
  ctx.save();
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.fillText(`${characterName}  |  Mouth: ${mouthShape}`, 14, 22);
  ctx.restore();
}

function drawEye(ctx: CanvasRenderingContext2D, x: number, y: number, closed: boolean): void {
  if (closed) {
    ctx.strokeStyle = '#1B1412';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x - 8, y);
    ctx.quadraticCurveTo(x, y + 3, x + 8, y);
    ctx.stroke();
    return;
  }

  // Sclera
  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath();
  ctx.ellipse(x, y, 8.5, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Iris & pupil
  ctx.fillStyle = '#231610';
  ctx.beginPath();
  ctx.arc(x, y, 4.4, 0, Math.PI * 2);
  ctx.fill();

  // Specular glint
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(x - 1.5, y - 1.5, 1.4, 0, Math.PI * 2);
  ctx.fill();
}

function drawArm(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  upperDeg: number,
  foreDeg: number,
  side: -1 | 1
): void {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(degToRad(upperDeg));

  // Upper arm sleeve/skin
  ctx.strokeStyle = '#D97B29';
  ctx.lineWidth = 20;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 56);
  ctx.stroke();

  // Elbow pivot
  ctx.translate(0, 56);
  ctx.rotate(degToRad(foreDeg));

  // Forearm skin
  ctx.strokeStyle = '#73422B';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 52);
  ctx.stroke();

  // Hand
  ctx.fillStyle = '#7C4830';
  ctx.beginPath();
  ctx.ellipse(side * 2, 58, 9, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawArmBones(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  upperDeg: number,
  foreDeg: number
): void {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(degToRad(upperDeg));
  drawBoneLine(ctx, 0, 0, 0, 56);
  ctx.translate(0, 56);
  ctx.rotate(degToRad(foreDeg));
  drawBoneLine(ctx, 0, 0, 0, 52);
  ctx.restore();
}

function drawBoneLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  label?: string
): void {
  ctx.save();
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.fillStyle = '#0E1116';
  ctx.strokeStyle = '#E8913A';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x1, y1, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x2, y2, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (label) {
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#38BDF8';
    ctx.fillText(label, x2 + 8, y2 + 4);
  }
  ctx.restore();
}

function drawMouthSwitch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  shape: MouthShape
): void {
  ctx.save();
  ctx.translate(x, y);

  const lipColor = '#4E1D1B';
  const innerMouth = '#240B0C';

  switch (shape) {
    case 'REST': {
      ctx.strokeStyle = lipColor;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-11, 0);
      ctx.quadraticCurveTo(0, 3.5, 11, 0);
      ctx.stroke();
      break;
    }
    case 'MBP': {
      ctx.fillStyle = lipColor;
      ctx.beginPath();
      ctx.ellipse(0, 0, 12, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2B0D0E';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-12, 0);
      ctx.lineTo(12, 0);
      ctx.stroke();
      break;
    }
    case 'FV': {
      ctx.fillStyle = innerMouth;
      ctx.beginPath();
      ctx.ellipse(0, 1, 11, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      // Upper teeth touching lower lip
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(-7, -2.5, 14, 3.2);
      ctx.strokeStyle = lipColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(0, 1, 11.5, 4.2, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'OH': {
      ctx.fillStyle = innerMouth;
      ctx.beginPath();
      ctx.ellipse(0, 1, 7.5, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = lipColor;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.ellipse(0, 1, 8.2, 9.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'AA': {
      ctx.fillStyle = innerMouth;
      ctx.beginPath();
      ctx.ellipse(0, 2, 12, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      // Teeth + tongue
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(-8, -6.5, 16, 3.4);
      ctx.fillStyle = '#B95454';
      ctx.beginPath();
      ctx.ellipse(0, 8, 7, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = lipColor;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(0, 2, 12.5, 10.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'EE': {
      ctx.fillStyle = innerMouth;
      ctx.beginPath();
      ctx.ellipse(0, 0.5, 14, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(-10, -4, 20, 3.2);
      ctx.strokeStyle = lipColor;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 0.5, 14.5, 6, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'TH': {
      ctx.fillStyle = innerMouth;
      ctx.beginPath();
      ctx.ellipse(0, 1, 11, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#B95454';
      ctx.beginPath();
      ctx.ellipse(0, 2.5, 6.5, 2.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = lipColor;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 1, 11.5, 6, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'SH': {
      ctx.fillStyle = innerMouth;
      ctx.beginPath();
      ctx.roundRect(-10, -4, 20, 10, 4);
      ctx.fill();
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(-8, -3.2, 16, 3.2);
      ctx.fillRect(-7, 2.2, 14, 2.6);
      ctx.strokeStyle = lipColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-10.5, -4.5, 21, 11, 4.5);
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
