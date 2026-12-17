import type { Point3D, PosePoint, RawFrame } from './types';

export const POSE_LANDMARK_COUNT = 33;
export const HAND_LANDMARK_COUNT = 21;
export const RAW_FRAME_DIM = 33 * 4 + 21 * 3 + 21 * 3; // 258 floats
export const STATIC_FEATURE_DIM = 88;
export const DYNAMIC_FEATURE_DIM = 146;
export const DYNAMIC_SEQUENCE_LEN = 30;

export const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [0, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [0, 13], [13, 14], [14, 15], [15, 16],// Ring
  [0, 17], [17, 18], [18, 19], [19, 20],// Pinky
  [5, 9], [9, 13], [13, 17],            // Palm arch
];

export const UPPER_POSE_CONNECTIONS: Array<[number, number]> = [
  [11, 12], // Shoulders
  [11, 13], [13, 15], // Left arm
  [12, 14], [14, 16], // Right arm
  [11, 23], [12, 24], [23, 24], // Torso
  [0, 11], [0, 12], // Head to shoulders
];

export function dist3D(a: Point3D, b: Point3D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function createEmptyPose(): PosePoint[] {
  const pose: PosePoint[] = new Array(POSE_LANDMARK_COUNT);
  for (let i = 0; i < POSE_LANDMARK_COUNT; i++) {
    pose[i] = { x: 0.5, y: 0.5, z: 0, visibility: 0 };
  }
  return pose;
}

/**
 * Packs RawFrame into the canonical 258-float vector described in README:
 * pose (33x4 = 132) + left hand (21x3 = 63) + right hand (21x3 = 63).
 */
export function packRawFrameVector(frame: RawFrame): Float32Array {
  const vec = new Float32Array(RAW_FRAME_DIM);
  let offset = 0;
  for (let i = 0; i < POSE_LANDMARK_COUNT; i++) {
    const p = frame.pose[i] ?? { x: 0, y: 0, z: 0, visibility: 0 };
    vec[offset++] = p.x;
    vec[offset++] = p.y;
    vec[offset++] = p.z;
    vec[offset++] = p.visibility;
  }
  for (let i = 0; i < HAND_LANDMARK_COUNT; i++) {
    const p = frame.leftHand?.[i];
    vec[offset++] = p ? p.x : 0;
    vec[offset++] = p ? p.y : 0;
    vec[offset++] = p ? p.z : 0;
  }
  for (let i = 0; i < HAND_LANDMARK_COUNT; i++) {
    const p = frame.rightHand?.[i];
    vec[offset++] = p ? p.x : 0;
    vec[offset++] = p ? p.y : 0;
    vec[offset++] = p ? p.z : 0;
  }
  return vec;
}

/**
 * Normalizes a 21-point hand relative to wrist (0) and palm scale (wrist -> middle MCP 9).
 * If mirrorX is true, reflects X so left and right hands share canonical geometry.
 */
export function normalizeHandPoints(hand: Point3D[], mirrorX = false): Point3D[] {
  const wrist = hand[0] ?? { x: 0, y: 0, z: 0 };
  const middleMcp = hand[9] ?? { x: wrist.x, y: wrist.y - 0.1, z: wrist.z };
  const scale = Math.max(dist3D(wrist, middleMcp), 1e-4);

  return hand.map((pt) => ({
    x: ((pt.x - wrist.x) / scale) * (mirrorX ? -1 : 1),
    y: (pt.y - wrist.y) / scale,
    z: (pt.z - wrist.z) / scale,
  }));
}

function jointCosine(a: Point3D, b: Point3D, c: Point3D): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v1z = a.z - b.z;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const v2z = c.z - b.z;
  const m1 = Math.sqrt(v1x * v1x + v1y * v1y + v1z * v1z);
  const m2 = Math.sqrt(v2x * v2x + v2y * v2y + v2z * v2z);
  if (m1 < 1e-5 || m2 < 1e-5) return 0;
  return (v1x * v2x + v1y * v2y + v1z * v2z) / (m1 * m2);
}

/**
 * Extracts 88 invariant static hand features from a RawFrame.
 * Translation- and scale-invariant (wrist-centered, palm-size normalized).
 */
export function extractStaticFeatures(frame: RawFrame): number[] | null {
  const useRight = frame.rightHand !== null && frame.rightHand.length === HAND_LANDMARK_COUNT;
  const hand = useRight ? frame.rightHand : frame.leftHand;
  if (!hand || hand.length !== HAND_LANDMARK_COUNT) {
    return null;
  }

  const norm = normalizeHandPoints(hand, !useRight);
  const features: number[] = [];

  // 1. 21 x 3 normalized coordinates (63)
  for (let i = 0; i < HAND_LANDMARK_COUNT; i++) {
    features.push(norm[i].x, norm[i].y, norm[i].z);
  }

  // 2. 5 finger extension ratios (tip-to-wrist / mcp-to-wrist) (5)
  const fingerSpecs: Array<[number, number, number, number]> = [
    [1, 2, 3, 4],     // Thumb
    [5, 6, 7, 8],     // Index
    [9, 10, 11, 12],  // Middle
    [13, 14, 15, 16], // Ring
    [17, 18, 19, 20], // Pinky
  ];
  const wrist = norm[0];
  for (const [mcp, pip, dip, tip] of fingerSpecs) {
    const mcpDist = Math.max(dist3D(norm[mcp], wrist), 1e-4);
    const tipDist = dist3D(norm[tip], wrist);
    features.push(tipDist / mcpDist);
    // Joint bend cosine at PIP/IP (5)
    features.push(jointCosine(norm[mcp], norm[pip], norm[dip]));
  }

  // 3. 10 pairwise normalized distances between fingertips (10)
  const tips = [4, 8, 12, 16, 20];
  for (let i = 0; i < tips.length; i++) {
    for (let j = i + 1; j < tips.length; j++) {
      features.push(dist3D(norm[tips[i]], norm[tips[j]]));
    }
  }

  // 4. 5 fingertip distances to palm center (mean of wrist + 5, 9, 13, 17) (5)
  const palmPts = [norm[0], norm[5], norm[9], norm[13], norm[17]];
  const palmCenter: Point3D = {
    x: palmPts.reduce((s, p) => s + p.x, 0) / palmPts.length,
    y: palmPts.reduce((s, p) => s + p.y, 0) / palmPts.length,
    z: palmPts.reduce((s, p) => s + p.z, 0) / palmPts.length,
  };
  for (const tipIdx of tips) {
    features.push(dist3D(norm[tipIdx], palmCenter));
  }

  return features; // 63 + 10 + 10 + 5 = 88
}

/**
 * Extracts 146 body-relative invariant features for a single frame of a dynamic sign.
 */
export function extractDynamicFrameFeatures(frame: RawFrame): number[] {
  const leftShoulder = frame.pose[11] ?? { x: 0.6, y: 0.45, z: 0, visibility: 0 };
  const rightShoulder = frame.pose[12] ?? { x: 0.4, y: 0.45, z: 0, visibility: 0 };
  const shoulderCenter: Point3D = {
    x: (leftShoulder.x + rightShoulder.x) / 2,
    y: (leftShoulder.y + rightShoulder.y) / 2,
    z: (leftShoulder.z + rightShoulder.z) / 2,
  };
  const shoulderScale = Math.max(dist3D(leftShoulder, rightShoulder), 0.08);

  const features: number[] = [];

  // Upper body joints relative to shoulder center & shoulder width (6 * 3 = 18)
  const upperIndices = [11, 12, 13, 14, 15, 16];
  for (const idx of upperIndices) {
    const pt = frame.pose[idx] ?? shoulderCenter;
    features.push(
      (pt.x - shoulderCenter.x) / shoulderScale,
      (pt.y - shoulderCenter.y) / shoulderScale,
      (pt.z - shoulderCenter.z) / shoulderScale,
    );
  }

  // Left hand (21 * 3 + 1 presence = 64)
  if (frame.leftHand && frame.leftHand.length === HAND_LANDMARK_COUNT) {
    const normL = normalizeHandPoints(frame.leftHand, false);
    for (const p of normL) {
      features.push(p.x, p.y, p.z);
    }
    features.push(1);
  } else {
    for (let i = 0; i < 64; i++) features.push(0);
  }

  // Right hand (21 * 3 + 1 presence = 64)
  if (frame.rightHand && frame.rightHand.length === HAND_LANDMARK_COUNT) {
    const normR = normalizeHandPoints(frame.rightHand, false);
    for (const p of normR) {
      features.push(p.x, p.y, p.z);
    }
    features.push(1);
  } else {
    for (let i = 0; i < 64; i++) features.push(0);
  }

  return features; // 18 + 64 + 64 = 146
}

/**
 * Computes normalized wrist displacement between two consecutive frames.
 * Used by SignTranslator's motion gate to ignore static letters while the hand is moving.
 */
export function computeWristMotion(prev: RawFrame | null, curr: RawFrame): number {
  if (!prev) return 0;
  let maxDisp = 0;

  if (prev.rightHand && curr.rightHand) {
    maxDisp = Math.max(maxDisp, dist3D(prev.rightHand[0], curr.rightHand[0]));
  }
  if (prev.leftHand && curr.leftHand) {
    maxDisp = Math.max(maxDisp, dist3D(prev.leftHand[0], curr.leftHand[0]));
  }
  if (!curr.rightHand && !curr.leftHand) {
    const rwPrev = prev.pose[16];
    const rwCurr = curr.pose[16];
    if (rwPrev && rwCurr) {
      maxDisp = Math.max(maxDisp, dist3D(rwPrev, rwCurr));
    }
  }
  return maxDisp;
}

/**
 * Trims leading and trailing idle frames where hands are absent or motionless.
 */
export function trimActiveSpan(frames: RawFrame[]): RawFrame[] {
  if (frames.length <= 4) return frames;

  const activeIndices: number[] = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const hasHand = f.leftHand !== null || f.rightHand !== null;
    const motion = i > 0 ? computeWristMotion(frames[i - 1], f) : 0;
    const wristY = Math.min(
      f.rightHand ? f.rightHand[0].y : 1,
      f.leftHand ? f.leftHand[0].y : 1,
      f.pose[16]?.visibility > 0.3 ? f.pose[16].y : 1,
      f.pose[15]?.visibility > 0.3 ? f.pose[15].y : 1,
    );
    // Active if hands are detected or wrists are raised above lower resting line
    if (hasHand || motion > 0.01 || wristY < 0.78) {
      activeIndices.push(i);
    }
  }

  if (activeIndices.length < 3) return frames;
  const start = Math.max(0, activeIndices[0] - 1);
  const end = Math.min(frames.length - 1, activeIndices[activeIndices.length - 1] + 1);
  return frames.slice(start, end + 1);
}

/**
 * Resamples a sequence of RawFrames to a fixed length (default 30 frames)
 * by linear interpolation of pose and hand landmarks.
 */
export function resampleSequence(
  frames: RawFrame[],
  targetLen = DYNAMIC_SEQUENCE_LEN,
): RawFrame[] {
  if (frames.length === 0) return [];
  if (frames.length === 1) {
    return Array.from({ length: targetLen }, () => frames[0]);
  }

  const out: RawFrame[] = [];
  for (let t = 0; t < targetLen; t++) {
    const pos = (t / (targetLen - 1)) * (frames.length - 1);
    const i0 = Math.floor(pos);
    const i1 = Math.min(frames.length - 1, i0 + 1);
    const alpha = pos - i0;
    const f0 = frames[i0];
    const f1 = frames[i1];

    const pose: PosePoint[] = f0.pose.map((p0, idx) => {
      const p1 = f1.pose[idx] ?? p0;
      return {
        x: p0.x + (p1.x - p0.x) * alpha,
        y: p0.y + (p1.y - p0.y) * alpha,
        z: p0.z + (p1.z - p0.z) * alpha,
        visibility: p0.visibility + (p1.visibility - p0.visibility) * alpha,
      };
    });

    const lerpHand = (h0: Point3D[] | null, h1: Point3D[] | null): Point3D[] | null => {
      if (h0 && h1) {
        return h0.map((p0, idx) => {
          const p1 = h1[idx] ?? p0;
          return {
            x: p0.x + (p1.x - p0.x) * alpha,
            y: p0.y + (p1.y - p0.y) * alpha,
            z: p0.z + (p1.z - p0.z) * alpha,
          };
        });
      }
      return alpha < 0.5 ? h0 : h1;
    };

    out.push({
      pose,
      leftHand: lerpHand(f0.leftHand, f1.leftHand),
      rightHand: lerpHand(f0.rightHand, f1.rightHand),
      timestamp: f0.timestamp + (f1.timestamp - f0.timestamp) * alpha,
    });
  }
  return out;
}

/**
 * Full dynamic sequence feature extractor:
 * trim to active span -> resample to 30 frames -> extract [30 x 146] body-relative features.
 */
export function extractDynamicSequenceFeatures(frames: RawFrame[]): number[][] {
  const trimmed = trimActiveSpan(frames);
  const resampled = resampleSequence(trimmed, DYNAMIC_SEQUENCE_LEN);
  return resampled.map(extractDynamicFrameFeatures);
}
