export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface PosePoint extends Point3D {
  visibility: number;
}

export interface RawFrame {
  pose: PosePoint[]; // 33 landmarks
  leftHand: Point3D[] | null; // 21 landmarks
  rightHand: Point3D[] | null; // 21 landmarks
  timestamp: number;
}

export type DataSource = 'own' | 'external';

export interface StaticSample {
  id: string;
  label: string;
  source: DataSource;
  groupId: string;
  features: number[]; // 88 invariant features
  frame?: RawFrame;
  createdAt: number;
}

export interface DynamicClip {
  id: string;
  label: string;
  source: DataSource;
  groupId: string;
  frames: RawFrame[];
  createdAt: number;
}

export interface PredictionItem {
  label: string;
  confidence: number;
}

export type TranslatorMode = 'hybrid' | 'static' | 'dynamic';
export type DynamicMode = 'segment' | 'sliding';
export type InputSourceMode = 'demo' | 'webcam' | 'file';

export interface TranslatorConfig {
  mode: TranslatorMode;
  dynamicMode: DynamicMode;
  minProbStatic: number;
  minProbDynamic: number;
  holdStatic: number; // consecutive frames to commit letter
  maxMotionForStatic: number; // wrist displacement threshold
  handGapFrames: number; // frames without hands to close segment
  cooldownFrames: number;
  autoSpeak: boolean;
}

export type PhraseMap = Record<string, string>;
export type LabelMap = Record<string, string>;

export interface ClassMetrics {
  label: string;
  precision: number;
  recall: number;
  f1: number;
  support: number;
}

export interface ConfusionMatrixData {
  labels: string[];
  matrix: number[][];
}

export interface EvaluationReport {
  task: 'static' | 'dynamic';
  accuracy: number;
  ownAccuracy: number | null;
  externalAccuracy: number | null;
  totalTestSamples: number;
  perClass: ClassMetrics[];
  confusion: ConfusionMatrixData;
  trainedAt: number;
}

export interface CommittedToken {
  id: string;
  gloss: string;
  kind: 'letter' | 'word' | 'control';
  confidence: number;
  timestamp: number;
}

export interface TranslatorSnapshot {
  topStatic: PredictionItem[];
  topDynamic: PredictionItem[];
  activeBranch: 'idle' | 'static' | 'dynamic' | 'gated';
  wristMotion: number;
  handsPresent: boolean;
  stabilityLabel: string | null;
  stabilityProgress: number; // 0..1
  segmentFrameCount: number;
  committedTokens: CommittedToken[];
  glossText: string;
  naturalText: string;
  lastCommittedEvent: CommittedToken | null;
}

export interface DemoScript {
  id: string;
  title: string;
  description: string;
  steps: Array<{
    kind: 'dynamic' | 'static';
    label: string;
    durationMs: number;
  }>;
}
