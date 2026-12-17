import type { LabelMap, Point3D, RawFrame } from './types';

function rotatePoints2D(points: Point3D[], pivot: Point3D, angleRad: number): Point3D[] {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return points.map((p) => {
    const dx = p.x - pivot.x;
    const dy = p.y - pivot.y;
    return {
      x: pivot.x + dx * cos - dy * sin,
      y: pivot.y + dx * sin + dy * cos,
      z: p.z,
    };
  });
}

function scalePoints(points: Point3D[], pivot: Point3D, factor: number): Point3D[] {
  return points.map((p) => ({
    x: pivot.x + (p.x - pivot.x) * factor,
    y: pivot.y + (p.y - pivot.y) * factor,
    z: pivot.z + (p.z - pivot.z) * factor,
  }));
}

/**
 * Rotates and scales hand landmarks around the wrist for training augmentation.
 */
export function augmentFrameGeometry(
  frame: RawFrame,
  angleRad: number,
  scaleFactor: number,
  translateX = 0,
  translateY = 0,
): RawFrame {
  const transformHand = (hand: Point3D[] | null): Point3D[] | null => {
    if (!hand || hand.length === 0) return null;
    const wrist = hand[0];
    const rotated = rotatePoints2D(hand, wrist, angleRad);
    const scaled = scalePoints(rotated, wrist, scaleFactor);
    return scaled.map((p) => ({
      x: p.x + translateX,
      y: p.y + translateY,
      z: p.z,
    }));
  };

  return {
    pose: frame.pose.map((p) => ({
      ...p,
      x: p.x + translateX,
      y: p.y + translateY,
    })),
    leftHand: transformHand(frame.leftHand),
    rightHand: transformHand(frame.rightHand),
    timestamp: frame.timestamp,
  };
}

/**
 * Mirrors a frame horizontally (swaps left/right hands and mirrors pose X around 0.5).
 * Supports left-handed signers without needing separate datasets.
 */
export function mirrorFrame(frame: RawFrame): RawFrame {
  const mirrorHand = (hand: Point3D[] | null): Point3D[] | null => {
    if (!hand) return null;
    return hand.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z }));
  };

  const mirroredPose = frame.pose.map((p) => ({ ...p, x: 1 - p.x }));
  // Swap symmetric left/right pose pairs (11<->12, 13<->14, 15<->16, 23<->24)
  const swapPairs: Array<[number, number]> = [
    [11, 12],
    [13, 14],
    [15, 16],
    [23, 24],
  ];
  for (const [a, b] of swapPairs) {
    const tmp = mirroredPose[a];
    mirroredPose[a] = mirroredPose[b];
    mirroredPose[b] = tmp;
  }

  return {
    pose: mirroredPose,
    leftHand: mirrorHand(frame.rightHand),
    rightHand: mirrorHand(frame.leftHand),
    timestamp: frame.timestamp,
  };
}

/**
 * Time-warps a dynamic frame sequence by stretching or compressing duration.
 */
export function timeWarpSequence(frames: RawFrame[], speedFactor: number): RawFrame[] {
  if (frames.length <= 2 || speedFactor <= 0) return frames;
  const newLen = Math.max(6, Math.round(frames.length / speedFactor));
  const out: RawFrame[] = [];
  for (let i = 0; i < newLen; i++) {
    const idx = Math.min(frames.length - 1, Math.round((i / (newLen - 1)) * (frames.length - 1)));
    out.push(frames[idx]);
  }
  return out;
}

/**
 * Drops one hand from a frame to simulate occlusion robustness.
 */
export function dropHand(frame: RawFrame, side: 'left' | 'right'): RawFrame {
  return {
    ...frame,
    leftHand: side === 'left' ? null : frame.leftHand,
    rightHand: side === 'right' ? null : frame.rightHand,
  };
}

/**
 * Normalizes raw external dataset folder/class names using label_map.json.
 * Example from label_map.example.json:
 *   "del" -> "DELETE", "thank you" -> "THANK_YOU", "hello_there" -> "HELLO"
 */
export function normalizeLabel(rawLabel: string, labelMap: LabelMap): string {
  const cleaned = rawLabel.trim();
  const lower = cleaned.toLowerCase();
  if (labelMap[lower]) return labelMap[lower];
  if (labelMap[cleaned]) return labelMap[cleaned];
  return cleaned.toUpperCase().replace(/\s+/g, '_');
}
