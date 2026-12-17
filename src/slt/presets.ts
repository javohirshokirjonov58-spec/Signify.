import { augmentFrameGeometry, mirrorFrame, timeWarpSequence } from './augment';
import { extractStaticFeatures } from './features';
import {
  DYNAMIC_VOCAB,
  generateSyntheticDynamicClip,
  generateSyntheticStaticFrame,
  STATIC_VOCAB,
} from './synthetic';
import type { DynamicClip, LabelMap, PhraseMap, StaticSample } from './types';

export const DEFAULT_PHRASES_UZ: PhraseMap = {
  HELLO: 'Assalomu alaykum!',
  THANK_YOU: 'Katta rahmat!',
  WATER: 'Menga suv kerak.',
  HELP: 'Iltimos, menga yordam bering.',
  YES: 'Ha, roziman.',
  NO: 'Yo‘q, rahmat.',
  SALOM: 'Salom!',
  SUV: 'Suv bering, iltimos.',
};

export const DEFAULT_PHRASES_EN: PhraseMap = {
  HELLO: 'Hello!',
  THANK_YOU: 'Thank you very much!',
  WATER: 'I need water.',
  HELP: 'Please help me.',
  YES: 'Yes.',
  NO: 'No, thank you.',
  SALOM: 'Hello!',
};

/**
 * Exact default aliases from the attached label_map.example.json
 */
export const DEFAULT_LABEL_MAP: LabelMap = {
  del: 'DELETE',
  'thank you': 'THANK_YOU',
  thanks: 'THANK_YOU',
  hello_there: 'HELLO',
};

export function generateStarterStaticDataset(): StaticSample[] {
  const samples: StaticSample[] = [];
  const now = Date.now();

  for (const label of STATIC_VOCAB) {
    // 6 distinct bursts (groups) per class: 3 'own', 3 'external'
    for (let g = 0; g < 6; g++) {
      const source = g < 3 ? 'own' : 'external';
      const groupId = `grp-${label}-${source}-${g}`;
      for (let k = 0; k < 4; k++) {
        const seed = g * 10 + k + 1;
        const baseFrame = generateSyntheticStaticFrame(label, {
          wrist: {
            x: 0.32 + ((g % 3) - 1) * 0.08,
            y: 0.56 + ((k % 2) - 0.5) * 0.06,
            z: -0.04,
          },
          scale: 0.92 + (g % 3) * 0.12,
          noiseSeed: seed,
          useLeftHand: g === 5 && k % 2 === 1,
        });

        const augFrame = augmentFrameGeometry(
          baseFrame,
          ((k - 1.5) * 5 * Math.PI) / 180,
          0.95 + k * 0.04,
        );
        const finalFrame = k === 3 && g % 2 === 0 ? mirrorFrame(augFrame) : augFrame;
        const feat = extractStaticFeatures(finalFrame);
        if (feat) {
          samples.push({
            id: `st-${label}-${g}-${k}`,
            label,
            source,
            groupId,
            features: feat,
            frame: finalFrame,
            createdAt: now - (6 - g) * 3600_000,
          });
        }
      }
    }
  }
  return samples;
}

export function generateStarterDynamicDataset(): DynamicClip[] {
  const clips: DynamicClip[] = [];
  const now = Date.now();

  for (const label of DYNAMIC_VOCAB) {
    // 6 groups per class: 3 'own', 3 'external'
    for (let g = 0; g < 6; g++) {
      const source = g < 3 ? 'own' : 'external';
      const groupId = `dgrp-${label}-${source}-${g}`;
      for (let k = 0; k < 2; k++) {
        const seed = g * 17 + k + 1;
        let frames = generateSyntheticDynamicClip(label, 30, seed);
        if (k === 1) {
          frames = timeWarpSequence(frames, g % 2 === 0 ? 0.9 : 1.12);
        }
        clips.push({
          id: `dyn-${label}-${g}-${k}`,
          label,
          source,
          groupId,
          frames,
          createdAt: now - (6 - g) * 3600_000,
        });
      }
    }
  }
  return clips;
}
