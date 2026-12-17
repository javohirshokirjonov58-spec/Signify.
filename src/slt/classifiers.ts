import { DYNAMIC_SEQUENCE_LEN, extractDynamicSequenceFeatures } from './features';
import type { DynamicClip, PredictionItem, RawFrame, StaticSample } from './types';

function softmax(logits: number[], temperature = 1.0): number[] {
  if (logits.length === 0) return [];
  const maxLogit = Math.max(...logits);
  const exps = logits.map((v) => Math.exp((v - maxLogit) / Math.max(temperature, 1e-4)));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

function sqEuclidean(a: number[], b: number[]): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return sum;
}

export interface TrainOptions {
  ownBoost?: number;
  maxPerClass?: number;
  sources?: 'all' | 'own' | 'external';
}

export function capAndFilterStaticSamples(
  samples: StaticSample[],
  options: TrainOptions = {},
): StaticSample[] {
  const sources = options.sources ?? 'all';
  const maxPerClass = options.maxPerClass ?? 1500;

  const filtered = samples.filter((s) => (sources === 'all' ? true : s.source === sources));
  const counts: Record<string, number> = {};
  const result: StaticSample[] = [];

  // Keep own samples first so external caps never crowd out own recordings
  const ordered = [
    ...filtered.filter((s) => s.source === 'own'),
    ...filtered.filter((s) => s.source === 'external'),
  ];

  for (const s of ordered) {
    if (s.source === 'external') {
      const key = `ext:${s.label}`;
      counts[key] = (counts[key] ?? 0) + 1;
      if (counts[key] > maxPerClass) continue;
    }
    result.push(s);
  }
  return result;
}

export function capAndFilterDynamicClips(
  clips: DynamicClip[],
  options: TrainOptions = {},
): DynamicClip[] {
  const sources = options.sources ?? 'all';
  const maxPerClass = options.maxPerClass ?? 60;

  const filtered = clips.filter((c) => (sources === 'all' ? true : c.source === sources));
  const counts: Record<string, number> = {};
  const result: DynamicClip[] = [];

  const ordered = [
    ...filtered.filter((c) => c.source === 'own'),
    ...filtered.filter((c) => c.source === 'external'),
  ];

  for (const c of ordered) {
    if (c.source === 'external') {
      const key = `ext:${c.label}`;
      counts[key] = (counts[key] ?? 0) + 1;
      if (counts[key] > maxPerClass) continue;
    }
    result.push(c);
  }
  return result;
}

/**
 * Static sign classifier trained on 88-D invariant hand feature vectors.
 * Uses class-weighted centroids + per-feature standard deviation scaling (Diagonal Mahalanobis / RBF),
 * honoring --own-boost so user's own samples carry higher weight.
 */
export class StaticClassifier {
  private centroids: Map<string, number[]> = new Map();
  private featureVar: number[] = [];
  private labels: string[] = [];
  private sampleBank: Array<{ label: string; features: number[]; weight: number }> = [];

  get classLabels(): string[] {
    return this.labels;
  }

  fit(samples: StaticSample[], options: TrainOptions = {}): void {
    const ownBoost = options.ownBoost ?? 5;
    const prepared = capAndFilterStaticSamples(samples, options);

    this.centroids.clear();
    this.sampleBank = [];
    if (prepared.length === 0) {
      this.labels = [];
      this.featureVar = [];
      return;
    }

    const dim = prepared[0].features.length;
    const labelSet = new Set<string>();
    const sums = new Map<string, number[]>();
    const weights = new Map<string, number>();

    for (const s of prepared) {
      const w = s.source === 'own' ? ownBoost : 1;
      labelSet.add(s.label);
      this.sampleBank.push({ label: s.label, features: s.features, weight: w });

      if (!sums.has(s.label)) {
        sums.set(s.label, new Array(dim).fill(0));
        weights.set(s.label, 0);
      }
      const acc = sums.get(s.label)!;
      for (let i = 0; i < dim; i++) {
        acc[i] += s.features[i] * w;
      }
      weights.set(s.label, (weights.get(s.label) ?? 0) + w);
    }

    this.labels = Array.from(labelSet).sort();
    for (const label of this.labels) {
      const acc = sums.get(label)!;
      const totalW = weights.get(label) || 1;
      this.centroids.set(
        label,
        acc.map((v) => v / totalW),
      );
    }

    // Compute pooled within-class variance for stable normalization
    const variance = new Array(dim).fill(0);
    let totalWeight = 0;
    for (const item of this.sampleBank) {
      const c = this.centroids.get(item.label)!;
      for (let i = 0; i < dim; i++) {
        const diff = item.features[i] - c[i];
        variance[i] += diff * diff * item.weight;
      }
      totalWeight += item.weight;
    }
    this.featureVar = variance.map((v) => Math.max(v / Math.max(totalWeight, 1), 0.025));
  }

  predict(features: number[]): PredictionItem[] {
    if (this.labels.length === 0) return [];

    // Blend centroid distance + nearest-neighbor RBF kernel over bank for crisp discrimination
    const scores: number[] = this.labels.map((label) => {
      const c = this.centroids.get(label)!;
      let weightedDist = 0;
      for (let i = 0; i < features.length; i++) {
        const d = features[i] - c[i];
        weightedDist += (d * d) / (this.featureVar[i] ?? 1);
      }
      const meanNormDist = weightedDist / Math.max(features.length, 1);

      // Also check closest prototype in sampleBank for this class
      let bestSampleDist = Infinity;
      for (const item of this.sampleBank) {
        if (item.label !== label) continue;
        const sd = sqEuclidean(features, item.features) / Math.max(features.length, 1);
        if (sd < bestSampleDist) bestSampleDist = sd;
      }

      const combined = 0.65 * meanNormDist + 0.35 * bestSampleDist;
      return -combined;
    });

    const probs = softmax(scores, 0.28);
    return this.labels
      .map((label, idx) => ({ label, confidence: probs[idx] }))
      .sort((a, b) => b.confidence - a.confidence);
  }
}

interface EncodedDynamicClip {
  label: string;
  seq: number[][]; // [30 x 146]
  weight: number;
}

/**
 * Dynamic sequence classifier inspired by BiGRU + temporal attention:
 * compares resampled [30 x 146] sequences using motion-weighted temporal alignment
 * (frames with higher hand/wrist activity receive higher attention weight).
 */
export class DynamicClassifier {
  private clips: EncodedDynamicClip[] = [];
  private meanSeqByLabel: Map<string, number[][]> = new Map();
  private attentionByLabel: Map<string, number[]> = new Map();
  private labels: string[] = [];

  get classLabels(): string[] {
    return this.labels;
  }

  fit(clips: DynamicClip[], options: TrainOptions = {}): void {
    const ownBoost = options.ownBoost ?? 5;
    const prepared = capAndFilterDynamicClips(clips, options);

    this.clips = [];
    this.meanSeqByLabel.clear();
    this.attentionByLabel.clear();

    if (prepared.length === 0) {
      this.labels = [];
      return;
    }

    const labelSet = new Set<string>();
    const sumSeqs = new Map<string, number[][]>();
    const weights = new Map<string, number>();

    for (const clip of prepared) {
      const seq = extractDynamicSequenceFeatures(clip.frames);
      const w = clip.source === 'own' ? ownBoost : 1;
      labelSet.add(clip.label);
      this.clips.push({ label: clip.label, seq, weight: w });

      if (!sumSeqs.has(clip.label)) {
        sumSeqs.set(
          clip.label,
          Array.from({ length: DYNAMIC_SEQUENCE_LEN }, () => new Array(seq[0].length).fill(0)),
        );
        weights.set(clip.label, 0);
      }
      const acc = sumSeqs.get(clip.label)!;
      for (let t = 0; t < DYNAMIC_SEQUENCE_LEN; t++) {
        for (let f = 0; f < seq[t].length; f++) {
          acc[t][f] += seq[t][f] * w;
        }
      }
      weights.set(clip.label, (weights.get(clip.label) ?? 0) + w);
    }

    this.labels = Array.from(labelSet).sort();
    for (const label of this.labels) {
      const acc = sumSeqs.get(label)!;
      const totalW = weights.get(label) || 1;
      const meanSeq = acc.map((row) => row.map((v) => v / totalW));
      this.meanSeqByLabel.set(label, meanSeq);

      // Compute temporal attention weights from frame-to-frame pose/hand energy
      const attn = new Array(DYNAMIC_SEQUENCE_LEN).fill(1);
      for (let t = 1; t < DYNAMIC_SEQUENCE_LEN; t++) {
        const delta = sqEuclidean(meanSeq[t], meanSeq[t - 1]);
        attn[t] = 1 + Math.min(3.5, delta * 0.25);
      }
      const attnSum = attn.reduce((a, b) => a + b, 0) || 1;
      this.attentionByLabel.set(
        label,
        attn.map((v) => v / attnSum),
      );
    }
  }

  predictFrames(frames: RawFrame[]): PredictionItem[] {
    if (this.labels.length === 0 || frames.length < 3) return [];
    const seq = extractDynamicSequenceFeatures(frames);

    const scores: number[] = this.labels.map((label) => {
      const meanSeq = this.meanSeqByLabel.get(label)!;
      const attn = this.attentionByLabel.get(label)!;

      let weightedError = 0;
      for (let t = 0; t < DYNAMIC_SEQUENCE_LEN; t++) {
        const frameDist = sqEuclidean(seq[t], meanSeq[t]) / Math.max(seq[t].length, 1);
        weightedError += attn[t] * frameDist;
      }

      // Also compare against closest individual training sequence (1-NN soft match)
      let minClipDist = Infinity;
      for (const clip of this.clips) {
        if (clip.label !== label) continue;
        let d = 0;
        for (let t = 0; t < DYNAMIC_SEQUENCE_LEN; t++) {
          d += attn[t] * (sqEuclidean(seq[t], clip.seq[t]) / Math.max(seq[t].length, 1));
        }
        if (d < minClipDist) minClipDist = d;
      }

      const combined = 0.6 * weightedError + 0.4 * minClipDist;
      return -Math.sqrt(Math.max(combined, 0));
    });

    const probs = softmax(scores, 0.032);
    return this.labels
      .map((label, idx) => ({ label, confidence: probs[idx] }))
      .sort((a, b) => b.confidence - a.confidence);
  }
}
