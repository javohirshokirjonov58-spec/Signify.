import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWristMotion,
  DYNAMIC_FEATURE_DIM,
  DYNAMIC_SEQUENCE_LEN,
  extractDynamicSequenceFeatures,
  extractStaticFeatures,
  packRawFrameVector,
  RAW_FRAME_DIM,
  STATIC_FEATURE_DIM,
} from './features';
import { mirrorFrame, normalizeLabel } from './augment';
import {
  generateSyntheticDynamicClip,
  generateSyntheticStaticFrame,
} from './synthetic';
import {
  DEFAULT_LABEL_MAP,
  DEFAULT_PHRASES_UZ,
  generateStarterDynamicDataset,
  generateStarterStaticDataset,
} from './presets';
import { trainAndEvaluateDynamic, trainAndEvaluateStatic } from './evaluate';
import { DEFAULT_TRANSLATOR_CONFIG, SignTranslator } from './translator';

test('packRawFrameVector outputs canonical 258-float vector', () => {
  const frame = generateSyntheticStaticFrame('A');
  const vec = packRawFrameVector(frame);
  assert.equal(vec.length, RAW_FRAME_DIM);
});

test('extractStaticFeatures outputs 88 invariant features (translation & scale invariant)', () => {
  const base = generateSyntheticStaticFrame('L', {
    wrist: { x: 0.3, y: 0.6, z: 0 },
    scale: 0.8,
  });
  const shiftedScaled = generateSyntheticStaticFrame('L', {
    wrist: { x: 0.72, y: 0.41, z: -0.05 },
    scale: 1.55,
  });

  const f1 = extractStaticFeatures(base);
  const f2 = extractStaticFeatures(shiftedScaled);
  assert.ok(f1 && f2);
  assert.equal(f1.length, STATIC_FEATURE_DIM);
  assert.equal(f2.length, STATIC_FEATURE_DIM);

  // Translation & scale invariance check: max feature delta must be tiny
  let maxDiff = 0;
  for (let i = 0; i < f1.length; i++) {
    maxDiff = Math.max(maxDiff, Math.abs(f1[i] - f2[i]));
  }
  assert.ok(maxDiff < 1e-4, `Expected invariant features, got maxDiff=${maxDiff}`);
});

test('extractStaticFeatures handles left-handed mirrored frames consistently', () => {
  const rightFrame = generateSyntheticStaticFrame('V');
  const leftMirrored = mirrorFrame(rightFrame);
  const fRight = extractStaticFeatures(rightFrame)!;
  const fLeft = extractStaticFeatures(leftMirrored)!;

  let meanDiff = 0;
  for (let i = 0; i < fRight.length; i++) {
    meanDiff += Math.abs(fRight[i] - fLeft[i]);
  }
  meanDiff /= fRight.length;
  assert.ok(meanDiff < 1e-4, `Expected mirrored hand invariance, got meanDiff=${meanDiff}`);
});

test('extractDynamicSequenceFeatures trims and resamples to 30 x 146', () => {
  const clip = generateSyntheticDynamicClip('HELLO', 42);
  const seq = extractDynamicSequenceFeatures(clip);
  assert.equal(seq.length, DYNAMIC_SEQUENCE_LEN);
  assert.equal(seq[0].length, DYNAMIC_FEATURE_DIM);
});

test('normalizeLabel maps external aliases from label_map.example.json', () => {
  assert.equal(normalizeLabel('del', DEFAULT_LABEL_MAP), 'DELETE');
  assert.equal(normalizeLabel('thank you', DEFAULT_LABEL_MAP), 'THANK_YOU');
  assert.equal(normalizeLabel('Thanks', DEFAULT_LABEL_MAP), 'THANK_YOU');
  assert.equal(normalizeLabel('hello_there', DEFAULT_LABEL_MAP), 'HELLO');
  assert.equal(normalizeLabel('water bottle', DEFAULT_LABEL_MAP), 'WATER_BOTTLE');
});

test('StaticClassifier & DynamicClassifier achieve >= 90% accuracy on group-aware test split', () => {
  const staticSamples = generateStarterStaticDataset();
  const staticRes = trainAndEvaluateStatic(staticSamples, { ownBoost: 5 });
  assert.ok(
    staticRes.report.accuracy >= 0.9,
    `Expected static accuracy >= 0.90, got ${staticRes.report.accuracy}`,
  );
  assert.equal(staticRes.report.confusion.labels.length, 10);

  const dynamicClips = generateStarterDynamicDataset();
  const dynamicRes = trainAndEvaluateDynamic(dynamicClips, { ownBoost: 5 });
  assert.ok(
    dynamicRes.report.accuracy >= 0.9,
    `Expected dynamic accuracy >= 0.90, got ${dynamicRes.report.accuracy}`,
  );
  assert.equal(dynamicRes.report.confusion.labels.length, 7);
});

test('SignTranslator motion gate blocks static letter while moving and commits when still', () => {
  const staticRes = trainAndEvaluateStatic(generateStarterStaticDataset());
  const dynamicRes = trainAndEvaluateDynamic(generateStarterDynamicDataset());
  const translator = new SignTranslator(
    staticRes.classifier,
    dynamicRes.classifier,
    DEFAULT_PHRASES_UZ,
    {
      ...DEFAULT_TRANSLATOR_CONFIG,
      mode: 'static',
      holdStatic: 4,
      maxMotionForStatic: 0.015,
      minProbStatic: 0.55,
    },
  );

  // Moving hand frames should trigger motion gate and NOT commit
  for (let i = 0; i < 6; i++) {
    const movingFrame = generateSyntheticStaticFrame('L', {
      wrist: { x: 0.25 + i * 0.06, y: 0.55, z: 0 },
    });
    const snap = translator.processFrame(movingFrame);
    if (i > 0) {
      assert.ok(snap.wristMotion > 0.015);
      assert.equal(snap.committedTokens.length, 0);
    }
  }

  // Stationary frames should pass motion gate and commit 'L' after rolling window settles + holdStatic=4
  let finalSnap = translator.getSnapshot();
  for (let i = 0; i < 9; i++) {
    const stillFrame = generateSyntheticStaticFrame('L', {
      wrist: { x: 0.55, y: 0.55, z: 0 },
    });
    finalSnap = translator.processFrame(stillFrame);
  }
  assert.equal(finalSnap.glossText, 'L');
});

test('SignTranslator dynamic segment mode commits word and maps via phrases.json', () => {
  const staticRes = trainAndEvaluateStatic(generateStarterStaticDataset());
  const dynamicRes = trainAndEvaluateDynamic(generateStarterDynamicDataset());
  const translator = new SignTranslator(
    staticRes.classifier,
    dynamicRes.classifier,
    DEFAULT_PHRASES_UZ,
    {
      ...DEFAULT_TRANSLATOR_CONFIG,
      mode: 'dynamic',
      dynamicMode: 'segment',
      handGapFrames: 3,
      minProbDynamic: 0.45,
    },
  );

  const waterClip = generateSyntheticDynamicClip('WATER', 24);
  for (const frame of waterClip) {
    translator.processFrame(frame);
  }

  // Drop hands out of frame for handGapFrames to close segment
  let snap = translator.getSnapshot();
  for (let g = 0; g < 4; g++) {
    snap = translator.processFrame({
      pose: waterClip[0].pose,
      leftHand: null,
      rightHand: null,
      timestamp: Date.now() + g * 33,
    });
  }

  assert.equal(snap.glossText, 'WATER');
  assert.equal(snap.naturalText, DEFAULT_PHRASES_UZ.WATER);
  assert.ok(computeWristMotion(null, waterClip[0]) === 0);
});

test('SignTranslator hybrid mode translates HELLO -> WATER -> THANK_YOU without stray static letters', () => {
  const staticRes = trainAndEvaluateStatic(generateStarterStaticDataset());
  const dynamicRes = trainAndEvaluateDynamic(generateStarterDynamicDataset());
  const translator = new SignTranslator(
    staticRes.classifier,
    dynamicRes.classifier,
    DEFAULT_PHRASES_UZ,
    DEFAULT_TRANSLATOR_CONFIG,
  );

  for (const label of ['HELLO', 'WATER', 'THANK_YOU']) {
    const clip = generateSyntheticDynamicClip(label, 30, 3);
    for (const frame of clip) {
      translator.processFrame(frame);
    }
    for (let g = 0; g < 8; g++) {
      translator.processFrame({
        pose: clip[0].pose,
        leftHand: null,
        rightHand: null,
        timestamp: Date.now() + g * 33,
      });
    }
  }

  const snap = translator.getSnapshot();
  assert.equal(snap.glossText, 'HELLO WATER THANK_YOU');
  assert.equal(
    snap.naturalText,
    `${DEFAULT_PHRASES_UZ.HELLO} ${DEFAULT_PHRASES_UZ.WATER} ${DEFAULT_PHRASES_UZ.THANK_YOU}`,
  );
});
