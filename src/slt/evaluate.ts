import { DynamicClassifier, StaticClassifier, type TrainOptions } from './classifiers';
import type {
  ClassMetrics,
  DynamicClip,
  EvaluationReport,
  StaticSample,
} from './types';

function hashGroupId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Group-aware train/test split (no near-duplicate burst frames leak across train and test).
 */
export function groupAwareSplit<T extends { groupId: string; label: string }>(
  items: T[],
  testRatio = 0.25,
): { train: T[]; test: T[] } {
  const byLabel = new Map<string, Map<string, T[]>>();
  for (const item of items) {
    if (!byLabel.has(item.label)) byLabel.set(item.label, new Map());
    const grpMap = byLabel.get(item.label)!;
    if (!grpMap.has(item.groupId)) grpMap.set(item.groupId, []);
    grpMap.get(item.groupId)!.push(item);
  }

  const train: T[] = [];
  const test: T[] = [];

  for (const [, grpMap] of byLabel) {
    const groups = Array.from(grpMap.entries()).sort(
      (a, b) => (hashGroupId(a[0]) % 997) - (hashGroupId(b[0]) % 997),
    );
    if (groups.length <= 1) {
      // Single group: put in train so class isn't missing
      for (const [, gItems] of groups) train.push(...gItems);
      continue;
    }

    const nTestGroups = Math.max(1, Math.round(groups.length * testRatio));
    for (let i = 0; i < groups.length; i++) {
      const [, gItems] = groups[i];
      if (i < nTestGroups) {
        test.push(...gItems);
      } else {
        train.push(...gItems);
      }
    }
  }

  return { train, test };
}

function buildMetricsFromPredictions(
  task: 'static' | 'dynamic',
  pairs: Array<{ truth: string; pred: string; source: 'own' | 'external' }>,
  allLabels: string[],
): EvaluationReport {
  const labels = Array.from(new Set(allLabels)).sort();
  const idxMap = new Map<string, number>();
  labels.forEach((l, i) => idxMap.set(l, i));

  const matrix: number[][] = Array.from({ length: labels.length }, () =>
    new Array(labels.length).fill(0),
  );

  let correct = 0;
  let ownTotal = 0;
  let ownCorrect = 0;
  let extTotal = 0;
  let extCorrect = 0;

  for (const { truth, pred, source } of pairs) {
    const r = idxMap.get(truth);
    const c = idxMap.get(pred);
    if (r !== undefined && c !== undefined) {
      matrix[r][c] += 1;
    }
    const isRight = truth === pred;
    if (isRight) correct++;
    if (source === 'own') {
      ownTotal++;
      if (isRight) ownCorrect++;
    } else {
      extTotal++;
      if (isRight) extCorrect++;
    }
  }

  const perClass: ClassMetrics[] = labels.map((label, i) => {
    const tp = matrix[i][i];
    let fp = 0;
    let fn = 0;
    let support = 0;
    for (let k = 0; k < labels.length; k++) {
      support += matrix[i][k];
      if (k !== i) {
        fn += matrix[i][k];
        fp += matrix[k][i];
      }
    }
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    return { label, precision, recall, f1, support };
  });

  return {
    task,
    accuracy: pairs.length > 0 ? correct / pairs.length : 0,
    ownAccuracy: ownTotal > 0 ? ownCorrect / ownTotal : null,
    externalAccuracy: extTotal > 0 ? extCorrect / extTotal : null,
    totalTestSamples: pairs.length,
    perClass,
    confusion: { labels, matrix },
    trainedAt: Date.now(),
  };
}

export function trainAndEvaluateStatic(
  samples: StaticSample[],
  options: TrainOptions = {},
): { classifier: StaticClassifier; report: EvaluationReport } {
  const { train, test } = groupAwareSplit(samples, 0.25);
  const evalClassifier = new StaticClassifier();
  evalClassifier.fit(train, options);

  const pairs = test.map((item) => {
    const preds = evalClassifier.predict(item.features);
    return {
      truth: item.label,
      pred: preds[0]?.label ?? '',
      source: item.source,
    };
  });

  // Final deployed classifier trained on full capped/weighted dataset
  const finalClassifier = new StaticClassifier();
  finalClassifier.fit(samples, options);

  const report = buildMetricsFromPredictions(
    'static',
    pairs,
    finalClassifier.classLabels,
  );
  return { classifier: finalClassifier, report };
}

export function trainAndEvaluateDynamic(
  clips: DynamicClip[],
  options: TrainOptions = {},
): { classifier: DynamicClassifier; report: EvaluationReport } {
  const { train, test } = groupAwareSplit(clips, 0.25);
  const evalClassifier = new DynamicClassifier();
  evalClassifier.fit(train, options);

  const pairs = test.map((clip) => {
    const preds = evalClassifier.predictFrames(clip.frames);
    return {
      truth: clip.label,
      pred: preds[0]?.label ?? '',
      source: clip.source,
    };
  });

  const finalClassifier = new DynamicClassifier();
  finalClassifier.fit(clips, options);

  const report = buildMetricsFromPredictions(
    'dynamic',
    pairs,
    finalClassifier.classLabels,
  );
  return { classifier: finalClassifier, report };
}
