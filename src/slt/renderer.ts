import { HAND_CONNECTIONS, UPPER_POSE_CONNECTIONS } from './features';
import type { Point3D, RawFrame } from './types';

export interface RenderLandmarkOptions {
  showLandmarks: boolean;
  showPose: boolean;
  mirrorX?: boolean;
  wristMotion?: number;
  activeBranch?: 'idle' | 'static' | 'dynamic' | 'gated';
  labelOverlay?: string | null;
  confidenceOverlay?: number | null;
}

export function renderFrameOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  frame: RawFrame | null,
  options: RenderLandmarkOptions,
): void {
  const { showLandmarks, showPose, mirrorX = false, wristMotion = 0 } = options;

  if (!frame || !showLandmarks) return;

  const mapX = (x: number) => (mirrorX ? 1 - x : x) * width;
  const mapY = (y: number) => y * height;

  // 1. Upper-body pose skeleton
  if (showPose && frame.pose.length >= 25) {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.52)';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';

    for (const [a, b] of UPPER_POSE_CONNECTIONS) {
      const pa = frame.pose[a];
      const pb = frame.pose[b];
      if (!pa || !pb || pa.visibility < 0.25 || pb.visibility < 0.25) continue;
      ctx.beginPath();
      ctx.moveTo(mapX(pa.x), mapY(pa.y));
      ctx.lineTo(mapX(pb.x), mapY(pb.y));
      ctx.stroke();
    }

    // Head ring (nose landmark 0)
    const nose = frame.pose[0];
    if (nose && nose.visibility > 0.25) {
      ctx.beginPath();
      ctx.arc(mapX(nose.x), mapY(nose.y), Math.max(18, width * 0.036), 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Shoulder / elbow joints
    for (const idx of [11, 12, 13, 14, 15, 16]) {
      const pt = frame.pose[idx];
      if (!pt || pt.visibility < 0.25) continue;
      ctx.beginPath();
      ctx.arc(mapX(pt.x), mapY(pt.y), 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#CBD5E1';
      ctx.fill();
    }
    ctx.restore();
  }

  // 2. Hand skeletons (Left = Sky Cyan, Right = Emerald)
  const drawHand = (hand: Point3D[] | null, boneColor: string, jointColor: string) => {
    if (!hand || hand.length < 21) return;
    ctx.save();

    // Connections
    ctx.strokeStyle = boneColor;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.beginPath();
      ctx.moveTo(mapX(hand[a].x), mapY(hand[a].y));
      ctx.lineTo(mapX(hand[b].x), mapY(hand[b].y));
      ctx.stroke();
    }

    // Wrist motion halo when moving fast
    if (wristMotion > 0.015) {
      const wrist = hand[0];
      ctx.beginPath();
      ctx.arc(
        mapX(wrist.x),
        mapY(wrist.y),
        12 + Math.min(20, wristMotion * 320),
        0,
        Math.PI * 2,
      );
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 21 landmarks (fingertips slightly larger)
    const tips = new Set([4, 8, 12, 16, 20]);
    for (let i = 0; i < hand.length; i++) {
      const p = hand[i];
      ctx.beginPath();
      ctx.arc(mapX(p.x), mapY(p.y), tips.has(i) ? 4.5 : i === 0 ? 5.5 : 3.2, 0, Math.PI * 2);
      ctx.fillStyle = tips.has(i) ? '#FFFFFF' : jointColor;
      ctx.fill();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  };

  drawHand(frame.leftHand, '#38BDF8', '#0284C7');
  drawHand(frame.rightHand, '#34D399', '#059669');
}

export function renderSyntheticStageBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  // Deep calibrated slate backdrop with subtle coordinate grid
  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
  ctx.lineWidth = 1;
  const step = 48;
  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Subtle capture framing brackets
  const pad = 24;
  const bracket = 18;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 1.5;

  const corners: Array<[number, number, number, number]> = [
    [pad, pad, 1, 1],
    [width - pad, pad, -1, 1],
    [pad, height - pad, 1, -1],
    [width - pad, height - pad, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * bracket, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * bracket);
    ctx.stroke();
  }
  ctx.restore();
}
