import { createEmptyPose } from './features';
import type { DemoScript, Point3D, PosePoint, RawFrame } from './types';

export const STATIC_VOCAB = ['A', 'B', 'C', 'D', 'L', 'O', 'S', 'V', 'W', 'Y'] as const;
export const DYNAMIC_VOCAB = ['HELLO', 'THANK_YOU', 'YES', 'NO', 'HELP', 'WATER', 'IDLE'] as const;

export type StaticSignLabel = (typeof STATIC_VOCAB)[number];
export type DynamicSignLabel = (typeof DYNAMIC_VOCAB)[number];

interface FingerPose {
  // curl 0 = straight extended, 1 = tightly curled into palm
  curl: number;
  // splay angle offset in radians
  splay: number;
  // forward z-tilt
  forwardZ?: number;
}

interface HandConfig {
  thumb: FingerPose;
  index: FingerPose;
  middle: FingerPose;
  ring: FingerPose;
  pinky: FingerPose;
  wristRoll?: number;
  palmPitch?: number;
}

const STATIC_HAND_SHAPES: Record<string, HandConfig> = {
  // Fist with thumb resting alongside index
  A: {
    thumb: { curl: 0.18, splay: -0.35, forwardZ: -0.02 },
    index: { curl: 0.94, splay: 0.02 },
    middle: { curl: 0.95, splay: 0.0 },
    ring: { curl: 0.95, splay: -0.02 },
    pinky: { curl: 0.95, splay: -0.04 },
  },
  // Flat open palm, 4 fingers straight & together, thumb tucked across palm
  B: {
    thumb: { curl: 0.72, splay: 0.35, forwardZ: -0.05 },
    index: { curl: 0.03, splay: -0.03 },
    middle: { curl: 0.02, splay: 0.0 },
    ring: { curl: 0.03, splay: 0.03 },
    pinky: { curl: 0.05, splay: 0.06 },
  },
  // Curved C-shape
  C: {
    thumb: { curl: 0.38, splay: -0.38, forwardZ: -0.08 },
    index: { curl: 0.45, splay: -0.04, forwardZ: -0.1 },
    middle: { curl: 0.46, splay: 0.0, forwardZ: -0.1 },
    ring: { curl: 0.47, splay: 0.04, forwardZ: -0.1 },
    pinky: { curl: 0.48, splay: 0.08, forwardZ: -0.1 },
    wristRoll: 0.25,
  },
  // Index straight up, middle/ring/pinky touching thumb tip
  D: {
    thumb: { curl: 0.55, splay: 0.22, forwardZ: -0.06 },
    index: { curl: 0.03, splay: -0.04 },
    middle: { curl: 0.72, splay: 0.05, forwardZ: -0.06 },
    ring: { curl: 0.76, splay: 0.04, forwardZ: -0.05 },
    pinky: { curl: 0.8, splay: 0.04, forwardZ: -0.04 },
  },
  // L-shape: thumb & index perpendicular, others curled
  L: {
    thumb: { curl: 0.04, splay: -0.82 },
    index: { curl: 0.02, splay: -0.04 },
    middle: { curl: 0.94, splay: 0.02 },
    ring: { curl: 0.95, splay: 0.04 },
    pinky: { curl: 0.95, splay: 0.06 },
  },
  // O-shape: all fingers curved to touch thumb
  O: {
    thumb: { curl: 0.52, splay: 0.16, forwardZ: -0.09 },
    index: { curl: 0.64, splay: -0.05, forwardZ: -0.09 },
    middle: { curl: 0.66, splay: 0.0, forwardZ: -0.09 },
    ring: { curl: 0.68, splay: 0.04, forwardZ: -0.08 },
    pinky: { curl: 0.7, splay: 0.07, forwardZ: -0.08 },
    wristRoll: 0.18,
  },
  // S-shape: tight fist with thumb wrapped across front of fingers
  S: {
    thumb: { curl: 0.68, splay: 0.42, forwardZ: -0.09 },
    index: { curl: 0.98, splay: 0.0 },
    middle: { curl: 0.98, splay: 0.0 },
    ring: { curl: 0.98, splay: 0.0 },
    pinky: { curl: 0.98, splay: 0.0 },
  },
  // V-shape: index & middle spread in V, others curled
  V: {
    thumb: { curl: 0.65, splay: 0.3, forwardZ: -0.05 },
    index: { curl: 0.03, splay: -0.24 },
    middle: { curl: 0.03, splay: 0.24 },
    ring: { curl: 0.95, splay: 0.04 },
    pinky: { curl: 0.96, splay: 0.06 },
  },
  // W-shape: index, middle, ring extended & spread
  W: {
    thumb: { curl: 0.68, splay: 0.35, forwardZ: -0.06 },
    index: { curl: 0.04, splay: -0.25 },
    middle: { curl: 0.02, splay: 0.0 },
    ring: { curl: 0.05, splay: 0.25 },
    pinky: { curl: 0.95, splay: 0.08 },
  },
  // Y-shape: thumb & pinky extended out, middle three curled
  Y: {
    thumb: { curl: 0.04, splay: -0.78 },
    index: { curl: 0.94, splay: 0.0 },
    middle: { curl: 0.95, splay: 0.0 },
    ring: { curl: 0.95, splay: 0.0 },
    pinky: { curl: 0.04, splay: 0.48 },
  },
};

function buildFingerChain(
  mcp: Point3D,
  baseAngle: number,
  lengths: [number, number, number],
  pose: FingerPose,
  scale: number,
): [Point3D, Point3D, Point3D] {
  const curlAngle = pose.curl * 2.25;
  const fz = (pose.forwardZ ?? -0.04 * pose.curl) * scale;

  // Direction in image plane (0 rad = straight up -Y)
  const dirX = Math.sin(baseAngle + pose.splay);
  const dirY = -Math.cos(baseAngle + pose.splay);

  const l1 = lengths[0] * scale;
  const l2 = lengths[1] * scale;
  const l3 = lengths[2] * scale;

  // PIP bends forward (in Z and back down in Y)
  const bend1 = curlAngle * 0.45;
  const pip: Point3D = {
    x: mcp.x + dirX * l1 * Math.cos(bend1 * 0.5),
    y: mcp.y + dirY * l1 * Math.cos(bend1),
    z: mcp.z - Math.sin(bend1) * l1 * 0.8 + fz * 0.3,
  };

  const bend2 = curlAngle * 0.85;
  const dip: Point3D = {
    x: pip.x + dirX * l2 * Math.cos(bend2 * 0.7),
    y: pip.y + dirY * l2 * Math.cos(bend2),
    z: pip.z - Math.sin(bend2) * l2 * 0.7 + fz * 0.4,
  };

  const bend3 = curlAngle * 1.15;
  const tip: Point3D = {
    x: dip.x + dirX * l3 * Math.cos(bend3 * 0.75),
    y: dip.y + dirY * l3 * Math.cos(bend3),
    z: dip.z - Math.sin(bend3) * l3 * 0.5 + fz * 0.3,
  };

  return [pip, dip, tip];
}

/**
 * Generates an anatomically consistent 21-point 3D hand skeleton at wristPos.
 */
export function buildSyntheticHand(
  wristPos: Point3D,
  config: HandConfig,
  scale = 1.0,
  mirrorLeft = false,
  noiseSeed = 0,
): Point3D[] {
  const s = scale;
  const flip = mirrorLeft ? -1 : 1;
  const jitter = (idx: number) =>
    noiseSeed === 0 ? 0 : Math.sin(noiseSeed * 12.9898 + idx * 78.233) * 0.0025;

  const wrist: Point3D = { ...wristPos };

  // Metacarpal bases (wrist=0 -> 1, 5, 9, 13, 17)
  const cmcThumb: Point3D = { x: wrist.x - 0.025 * s * flip, y: wrist.y - 0.025 * s, z: wrist.z - 0.008 * s };
  const mcpThumb: Point3D = { x: wrist.x - 0.048 * s * flip, y: wrist.y - 0.055 * s, z: wrist.z - 0.015 * s };
  const mcpIndex: Point3D = { x: wrist.x - 0.032 * s * flip, y: wrist.y - 0.095 * s, z: wrist.z };
  const mcpMiddle: Point3D = { x: wrist.x - 0.008 * s * flip, y: wrist.y - 0.102 * s, z: wrist.z };
  const mcpRing: Point3D = { x: wrist.x + 0.016 * s * flip, y: wrist.y - 0.096 * s, z: wrist.z };
  const mcpPinky: Point3D = { x: wrist.x + 0.038 * s * flip, y: wrist.y - 0.084 * s, z: wrist.z };

  const thumbChain = buildFingerChain(
    mcpThumb,
    -0.55 * flip,
    [0.034, 0.03, 0.024],
    { ...config.thumb, splay: config.thumb.splay * flip },
    s,
  );
  const indexChain = buildFingerChain(
    mcpIndex,
    -0.06 * flip,
    [0.04, 0.028, 0.022],
    { ...config.index, splay: config.index.splay * flip },
    s,
  );
  const middleChain = buildFingerChain(
    mcpMiddle,
    0,
    [0.044, 0.032, 0.024],
    { ...config.middle, splay: config.middle.splay * flip },
    s,
  );
  const ringChain = buildFingerChain(
    mcpRing,
    0.06 * flip,
    [0.041, 0.029, 0.022],
    { ...config.ring, splay: config.ring.splay * flip },
    s,
  );
  const pinkyChain = buildFingerChain(
    mcpPinky,
    0.12 * flip,
    [0.033, 0.023, 0.018],
    { ...config.pinky, splay: config.pinky.splay * flip },
    s,
  );

  // Note: thumb has CMC(1), MCP(2), IP(3), TIP(4)
  const pts: Point3D[] = [
    wrist,
    cmcThumb,
    mcpThumb,
    thumbChain[1],
    thumbChain[2],
    mcpIndex,
    indexChain[0],
    indexChain[1],
    indexChain[2],
    mcpMiddle,
    middleChain[0],
    middleChain[1],
    middleChain[2],
    mcpRing,
    ringChain[0],
    ringChain[1],
    ringChain[2],
    mcpPinky,
    pinkyChain[0],
    pinkyChain[1],
    pinkyChain[2],
  ];

  const roll = config.wristRoll ?? 0;
  return pts.map((p, idx) => {
    const dx = p.x - wrist.x;
    const dz = p.z - wrist.z;
    const jx = idx === 0 ? 0 : jitter(idx);
    const jy = idx === 0 ? 0 : jitter(idx + 30);
    return {
      x: wrist.x + dx * Math.cos(roll) - dz * Math.sin(roll) + jx,
      y: p.y + jy,
      z: wrist.z + dx * Math.sin(roll) + dz * Math.cos(roll),
    };
  });
}

function buildUpperBodyPose(
  leftWrist: Point3D,
  rightWrist: Point3D,
  headNod = 0,
): PosePoint[] {
  const pose = createEmptyPose();
  // Head (nose = 0)
  pose[0] = { x: 0.5, y: 0.22 + headNod, z: -0.05, visibility: 0.98 };
  // Shoulders
  pose[11] = { x: 0.63, y: 0.42, z: 0, visibility: 0.98 }; // Left shoulder
  pose[12] = { x: 0.37, y: 0.42, z: 0, visibility: 0.98 }; // Right shoulder
  // Elbows (natural midpoint dropped below shoulder & wrist, kept inside frame)
  pose[13] = {
    x: (pose[11].x + leftWrist.x) / 2 + 0.05,
    y: Math.min(0.84, (pose[11].y + leftWrist.y) * 0.5 + 0.11),
    z: 0.02,
    visibility: 0.96,
  };
  pose[14] = {
    x: (pose[12].x + rightWrist.x) / 2 - 0.05,
    y: Math.min(0.84, (pose[12].y + rightWrist.y) * 0.5 + 0.11),
    z: 0.02,
    visibility: 0.96,
  };
  // Wrists
  pose[15] = { ...leftWrist, visibility: 0.97 };
  pose[16] = { ...rightWrist, visibility: 0.97 };
  // Hips
  pose[23] = { x: 0.59, y: 0.78, z: 0, visibility: 0.95 };
  pose[24] = { x: 0.41, y: 0.78, z: 0, visibility: 0.95 };
  return pose;
}

/**
 * Generates a single synthetic RawFrame for a static fingerspelled letter.
 */
export function generateSyntheticStaticFrame(
  label: string,
  options?: {
    wrist?: Point3D;
    scale?: number;
    noiseSeed?: number;
    useLeftHand?: boolean;
  },
): RawFrame {
  const cfg = STATIC_HAND_SHAPES[label] ?? STATIC_HAND_SHAPES.B;
  const wrist = options?.wrist ?? { x: 0.35, y: 0.58, z: -0.04 };
  const scale = options?.scale ?? 1.05;
  const seed = options?.noiseSeed ?? 0;
  const useLeft = options?.useLeftHand ?? false;

  const hand = buildSyntheticHand(wrist, cfg, scale, useLeft, seed);
  const idleLeft: Point3D = { x: 0.65, y: 0.82, z: 0 };
  const idleRight: Point3D = { x: 0.35, y: 0.82, z: 0 };

  return {
    pose: buildUpperBodyPose(useLeft ? wrist : idleLeft, useLeft ? idleRight : wrist),
    leftHand: useLeft ? hand : null,
    rightHand: useLeft ? null : hand,
    timestamp: Date.now(),
  };
}

/**
 * Generates a realistic 30-frame dynamic sign clip (pose + hands).
 */
export function generateSyntheticDynamicClip(
  label: string,
  numFrames = 30,
  noiseSeed = 0,
): RawFrame[] {
  const frames: RawFrame[] = [];
  const startTime = Date.now();
  const jitter = (phase: number) =>
    noiseSeed === 0 ? 0 : Math.sin(noiseSeed * 7.13 + phase * 3.7) * 0.008;

  for (let i = 0; i < numFrames; i++) {
    const t = i / (numFrames - 1); // 0..1
    let leftWrist: Point3D = { x: 0.66, y: 0.82, z: 0 };
    let rightWrist: Point3D = { x: 0.34, y: 0.82, z: 0 };
    let rightCfg: HandConfig = STATIC_HAND_SHAPES.B;
    let leftCfg: HandConfig | null = null;
    let headNod = 0;

    switch (label) {
      case 'HELLO': {
        // Hand rises to forehead level and waves side-to-side
        const wave = Math.sin(t * Math.PI * 3.0) * 0.07;
        const lift = Math.sin(Math.min(1, t * 2) * Math.PI * 0.5);
        rightWrist = {
          x: 0.34 - wave + jitter(t),
          y: 0.55 - lift * 0.24 + jitter(t + 1),
          z: -0.06,
        };
        rightCfg = STATIC_HAND_SHAPES.B;
        break;
      }
      case 'THANK_YOU': {
        // Starts at chin (x=0.48, y=0.34), sweeps forward and down toward listener
        rightWrist = {
          x: 0.48 - t * 0.08 + jitter(t),
          y: 0.33 + t * 0.28 + jitter(t + 2),
          z: -0.06 - t * 0.14,
        };
        rightCfg = STATIC_HAND_SHAPES.B;
        break;
      }
      case 'YES': {
        // S-fist nodding rhythmically up and down
        const nod = Math.sin(t * Math.PI * 4) * 0.06;
        rightWrist = {
          x: 0.38 + jitter(t),
          y: 0.48 + nod,
          z: -0.06,
        };
        rightCfg = STATIC_HAND_SHAPES.S;
        headNod = nod * 0.25;
        break;
      }
      case 'NO': {
        // Index/middle snap repeatedly onto thumb at mid-chest
        const snap = 0.5 + 0.5 * Math.sin(t * Math.PI * 4);
        rightWrist = {
          x: 0.36 + jitter(t),
          y: 0.50 + jitter(t + 1),
          z: -0.07,
        };
        rightCfg = {
          thumb: { curl: 0.35 + snap * 0.2, splay: 0.12, forwardZ: -0.08 },
          index: { curl: 0.15 + snap * 0.55, splay: -0.04, forwardZ: -0.08 },
          middle: { curl: 0.18 + snap * 0.55, splay: 0.02, forwardZ: -0.08 },
          ring: { curl: 0.94, splay: 0.04 },
          pinky: { curl: 0.95, splay: 0.06 },
        };
        break;
      }
      case 'HELP': {
        // Both hands: left flat palm supports right A-fist lifting upward together
        const rise = Math.sin(t * Math.PI) * 0.16;
        rightWrist = { x: 0.47 + jitter(t), y: 0.62 - rise, z: -0.08 };
        leftWrist = { x: 0.52 + jitter(t), y: 0.68 - rise, z: -0.06 };
        rightCfg = STATIC_HAND_SHAPES.A;
        leftCfg = STATIC_HAND_SHAPES.B;
        break;
      }
      case 'WATER': {
        // W-hand taps gently near chin/mouth twice
        const tap = Math.sin(t * Math.PI * 4) * 0.025;
        rightWrist = {
          x: 0.46 + jitter(t),
          y: 0.35 + Math.abs(tap),
          z: -0.07 - tap * 0.6,
        };
        rightCfg = STATIC_HAND_SHAPES.W;
        break;
      }
      case 'IDLE':
      default: {
        // Calm resting posture with minimal breathing drift
        const breath = Math.sin(t * Math.PI * 2) * 0.008;
        rightWrist = { x: 0.35, y: 0.68 + breath, z: -0.02 };
        leftWrist = { x: 0.65, y: 0.68 + breath, z: -0.02 };
        rightCfg = STATIC_HAND_SHAPES.B;
        leftCfg = STATIC_HAND_SHAPES.B;
        break;
      }
    }

    frames.push({
      pose: buildUpperBodyPose(leftWrist, rightWrist, headNod),
      leftHand: leftCfg ? buildSyntheticHand(leftWrist, leftCfg, 0.95, true, noiseSeed + i) : null,
      rightHand: buildSyntheticHand(rightWrist, rightCfg, 0.95, false, noiseSeed + i),
      timestamp: startTime + i * 33,
    });
  }
  return frames;
}

export const DEMO_SCRIPTS: DemoScript[] = [
  {
    id: 'clinic-water',
    title: 'Salomlashuv va suv so‘rash',
    description: 'HELLO -> WATER -> THANK_YOU dinamik imo-ishoralar zanjiri',
    steps: [
      { kind: 'dynamic', label: 'HELLO', durationMs: 1800 },
      { kind: 'dynamic', label: 'WATER', durationMs: 1800 },
      { kind: 'dynamic', label: 'THANK_YOU', durationMs: 1800 },
    ],
  },
  {
    id: 'help-confirm',
    title: 'Yordam va tasdiqlash',
    description: 'HELP -> YES -> THANK_YOU tezkor muloqot oqimi',
    steps: [
      { kind: 'dynamic', label: 'HELP', durationMs: 1800 },
      { kind: 'dynamic', label: 'YES', durationMs: 1600 },
      { kind: 'dynamic', label: 'THANK_YOU', durationMs: 1800 },
    ],
  },
  {
    id: 'fingerspell-salom',
    title: 'Harflab terish (S-A-L-O-M)',
    description: 'Statik barmoq alifbosi orqali so‘z tuzish',
    steps: [
      { kind: 'static', label: 'S', durationMs: 900 },
      { kind: 'static', label: 'A', durationMs: 900 },
      { kind: 'static', label: 'L', durationMs: 900 },
      { kind: 'static', label: 'O', durationMs: 900 },
    ],
  },
];
