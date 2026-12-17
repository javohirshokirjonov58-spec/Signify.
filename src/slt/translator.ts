import type { DynamicClassifier, StaticClassifier } from './classifiers';
import { computeWristMotion, extractStaticFeatures } from './features';
import type {
  CommittedToken,
  PhraseMap,
  PredictionItem,
  RawFrame,
  TranslatorConfig,
  TranslatorSnapshot,
} from './types';

export const DEFAULT_TRANSLATOR_CONFIG: TranslatorConfig = {
  mode: 'hybrid',
  dynamicMode: 'segment',
  minProbStatic: 0.72,
  minProbDynamic: 0.65,
  holdStatic: 8,
  maxMotionForStatic: 0.007,
  handGapFrames: 6,
  cooldownFrames: 12,
  autoSpeak: false,
};

/**
 * Requires a prediction to remain consistent for `holdFrames` consecutive ticks
 * above `minProb` before emitting a commit.
 */
export class StableCommitter {
  private candidate: string | null = null;
  private streak = 0;
  private lastCommitted: string | null = null;
  private cooldownRemaining = 0;

  reset(): void {
    this.candidate = null;
    this.streak = 0;
    this.cooldownRemaining = 0;
  }

  clearHistory(): void {
    this.reset();
    this.lastCommitted = null;
  }

  step(
    label: string | null,
    confidence: number,
    minProb: number,
    holdFrames: number,
    cooldownFrames: number,
  ): { committed: string | null; candidate: string | null; progress: number } {
    if (this.cooldownRemaining > 0) {
      this.cooldownRemaining--;
    }

    if (!label || confidence < minProb) {
      this.candidate = null;
      this.streak = 0;
      if (!label) {
        this.lastCommitted = null;
      }
      return { committed: null, candidate: null, progress: 0 };
    }

    if (label === this.candidate) {
      this.streak++;
    } else {
      this.candidate = label;
      this.streak = 1;
    }

    const progress = Math.min(1, this.streak / Math.max(holdFrames, 1));
    if (this.streak >= holdFrames) {
      // De-duplication: don't immediately re-commit the same gloss while still in cooldown
      if (label === this.lastCommitted && this.cooldownRemaining > 0) {
        return { committed: null, candidate: label, progress: 1 };
      }
      this.lastCommitted = label;
      this.cooldownRemaining = cooldownFrames;
      this.streak = 0;
      return { committed: label, candidate: label, progress: 1 };
    }

    return { committed: null, candidate: label, progress };
  }
}

/**
 * Converts committed static letters and dynamic glosses into a clean gloss string
 * and a natural phrase-mapped sentence using `phrases.json`.
 */
export class SentenceBuilder {
  private tokens: CommittedToken[] = [];

  getTokens(): CommittedToken[] {
    return [...this.tokens];
  }

  clear(): void {
    this.tokens = [];
  }

  backspace(): void {
    if (this.tokens.length > 0) {
      this.tokens.pop();
    }
  }

  commit(gloss: string, kind: 'letter' | 'word' | 'control', confidence: number): CommittedToken | null {
    if (gloss === 'IDLE' || gloss === 'NOTHING') {
      return null;
    }
    if (gloss === 'DELETE' || gloss === 'DEL') {
      this.backspace();
      return null;
    }
    if (gloss === 'SPACE') {
      const token: CommittedToken = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        gloss: 'SPACE',
        kind: 'control',
        confidence,
        timestamp: Date.now(),
      };
      // Avoid double spaces
      if (this.tokens.length > 0 && this.tokens[this.tokens.length - 1].gloss !== 'SPACE') {
        this.tokens.push(token);
      }
      return token;
    }

    const token: CommittedToken = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      gloss,
      kind,
      confidence,
      timestamp: Date.now(),
    };
    this.tokens.push(token);
    return token;
  }

  buildGlossText(): string {
    const parts: string[] = [];
    let letterBuf = '';

    const flushLetters = () => {
      if (letterBuf.length > 0) {
        parts.push(letterBuf);
        letterBuf = '';
      }
    };

    for (const t of this.tokens) {
      if (t.kind === 'letter') {
        letterBuf += t.gloss;
      } else if (t.gloss === 'SPACE') {
        flushLetters();
      } else {
        flushLetters();
        parts.push(t.gloss);
      }
    }
    flushLetters();
    return parts.join(' ');
  }

  buildNaturalText(phrases: PhraseMap): string {
    const parts: string[] = [];
    let letterBuf = '';

    const flushLetters = () => {
      if (letterBuf.length > 0) {
        const mapped = phrases[letterBuf] ?? letterBuf;
        parts.push(mapped);
        letterBuf = '';
      }
    };

    for (const t of this.tokens) {
      if (t.kind === 'letter') {
        letterBuf += t.gloss;
      } else if (t.gloss === 'SPACE') {
        flushLetters();
      } else {
        flushLetters();
        const phrase = phrases[t.gloss];
        parts.push(phrase !== undefined && phrase !== '' ? phrase : t.gloss.replace(/_/g, ' '));
      }
    }
    flushLetters();
    return parts.join(' ');
  }
}

/**
 * Real-time SignTranslator fusing static and dynamic classifiers with:
 * - Motion gate (ignores static letters while wrist is moving)
 * - Stability filter (hold N frames)
 * - Segment & sliding dynamic evaluation
 * - De-duplication and sentence builder
 */
export class SignTranslator {
  private staticModel: StaticClassifier;
  private dynamicModel: DynamicClassifier;
  private config: TranslatorConfig;
  private phrases: PhraseMap;

  private staticCommitter = new StableCommitter();
  private sentenceBuilder = new SentenceBuilder();

  private prevFrame: RawFrame | null = null;
  private recentMotions: number[] = [];
  private segmentBuffer: RawFrame[] = [];
  private slidingBuffer: RawFrame[] = [];
  private gapCounter = 0;
  private lastDynamicCommitted: string | null = null;
  private dynamicCooldown = 0;

  private lastTopStatic: PredictionItem[] = [];
  private lastTopDynamic: PredictionItem[] = [];

  constructor(
    staticModel: StaticClassifier,
    dynamicModel: DynamicClassifier,
    phrases: PhraseMap,
    config: TranslatorConfig = DEFAULT_TRANSLATOR_CONFIG,
  ) {
    this.staticModel = staticModel;
    this.dynamicModel = dynamicModel;
    this.phrases = phrases;
    this.config = { ...config };
  }

  updateModels(staticModel: StaticClassifier, dynamicModel: DynamicClassifier): void {
    this.staticModel = staticModel;
    this.dynamicModel = dynamicModel;
  }

  updatePhrases(phrases: PhraseMap): void {
    this.phrases = { ...phrases };
  }

  updateConfig(config: Partial<TranslatorConfig>): void {
    this.config = { ...this.config, ...config };
  }

  clearSentence(): void {
    this.sentenceBuilder.clear();
    this.staticCommitter.clearHistory();
    this.lastDynamicCommitted = null;
    this.recentMotions = [];
  }

  backspace(): void {
    this.sentenceBuilder.backspace();
  }

  commitManualToken(gloss: string, kind: 'letter' | 'word' | 'control' = 'word'): void {
    this.sentenceBuilder.commit(gloss, kind, 1.0);
  }

  /**
   * Processes one frame and returns the full updated TranslatorSnapshot.
   */
  processFrame(frame: RawFrame): TranslatorSnapshot {
    const handsPresent = frame.leftHand !== null || frame.rightHand !== null;
    const wristMotion = computeWristMotion(this.prevFrame, frame);
    this.prevFrame = frame;

    if (handsPresent) {
      this.recentMotions.push(wristMotion);
      if (this.recentMotions.length > 5) this.recentMotions.shift();
    } else {
      this.recentMotions = [];
    }
    const rollingMaxMotion =
      this.recentMotions.length > 0 ? Math.max(...this.recentMotions) : 0;

    if (this.dynamicCooldown > 0) this.dynamicCooldown--;

    let activeBranch: TranslatorSnapshot['activeBranch'] = 'idle';
    let stabilityLabel: string | null = null;
    let stabilityProgress = 0;
    let lastCommittedEvent: CommittedToken | null = null;

    // 1. Dynamic branch
    if (this.config.mode === 'hybrid' || this.config.mode === 'dynamic') {
      if (this.config.dynamicMode === 'segment') {
        if (handsPresent) {
          this.segmentBuffer.push(frame);
          this.gapCounter = 0;
          if (this.segmentBuffer.length >= 12) {
            this.lastTopDynamic = this.dynamicModel.predictFrames(this.segmentBuffer);
            activeBranch = 'dynamic';
          }
        } else if (this.segmentBuffer.length > 0) {
          this.gapCounter++;
          if (this.gapCounter >= this.config.handGapFrames) {
            // Segment closed -> evaluate dynamic sign
            if (this.segmentBuffer.length >= 8) {
              const preds = this.dynamicModel.predictFrames(this.segmentBuffer);
              this.lastTopDynamic = preds;
              const best = preds[0];
              if (
                best &&
                best.label !== 'IDLE' &&
                best.confidence >= this.config.minProbDynamic
              ) {
                lastCommittedEvent = this.sentenceBuilder.commit(
                  best.label,
                  'word',
                  best.confidence,
                );
                this.staticCommitter.reset();
              }
            }
            this.segmentBuffer = [];
            this.gapCounter = 0;
          }
        }
      } else {
        // Sliding window mode
        if (handsPresent) {
          this.slidingBuffer.push(frame);
          if (this.slidingBuffer.length > 30) {
            this.slidingBuffer.shift();
          }
          if (this.slidingBuffer.length >= 24) {
            const preds = this.dynamicModel.predictFrames(this.slidingBuffer);
            this.lastTopDynamic = preds;
            activeBranch = 'dynamic';
            const best = preds[0];
            if (
              best &&
              best.label !== 'IDLE' &&
              best.confidence >= this.config.minProbDynamic &&
              (best.label !== this.lastDynamicCommitted || this.dynamicCooldown === 0)
            ) {
              lastCommittedEvent = this.sentenceBuilder.commit(
                best.label,
                'word',
                best.confidence,
              );
              this.lastDynamicCommitted = best.label;
              this.dynamicCooldown = Math.max(20, this.config.cooldownFrames * 2);
              this.slidingBuffer = [];
              this.staticCommitter.reset();
            }
          }
        } else {
          this.slidingBuffer = [];
          this.lastDynamicCommitted = null;
        }
      }
    }

    // 2. Static branch with rolling motion gate
    if (this.config.mode === 'hybrid' || this.config.mode === 'static') {
      const staticFeat = extractStaticFeatures(frame);
      if (staticFeat) {
        const preds = this.staticModel.predict(staticFeat);
        this.lastTopStatic = preds;
        const best = preds[0];
        const dynamicInProgress =
          this.config.mode === 'hybrid' &&
          this.segmentBuffer.length >= 12 &&
          this.lastTopDynamic[0] !== undefined &&
          this.lastTopDynamic[0].label !== 'IDLE' &&
          this.lastTopDynamic[0].confidence >= this.config.minProbDynamic * 0.85;

        if (rollingMaxMotion > this.config.maxMotionForStatic || dynamicInProgress) {
          // Motion gate blocks letter commits while hand is moving or dynamic gesture is active
          activeBranch = this.config.mode === 'hybrid' ? 'dynamic' : 'gated';
          this.staticCommitter.reset();
        } else if (best) {
          activeBranch = 'static';
          const stepRes = this.staticCommitter.step(
            best.label,
            best.confidence,
            this.config.minProbStatic,
            this.config.holdStatic,
            this.config.cooldownFrames,
          );
          stabilityLabel = stepRes.candidate;
          stabilityProgress = stepRes.progress;
          if (stepRes.committed) {
            lastCommittedEvent = this.sentenceBuilder.commit(
              stepRes.committed,
              'letter',
              best.confidence,
            );
          }
        }
      } else {
        this.lastTopStatic = [];
        this.staticCommitter.step(null, 0, this.config.minProbStatic, this.config.holdStatic, this.config.cooldownFrames);
      }
    }

    return this.getSnapshot(
      activeBranch,
      wristMotion,
      handsPresent,
      stabilityLabel,
      stabilityProgress,
      lastCommittedEvent,
    );
  }

  /**
   * Forces evaluation of the currently buffered dynamic segment (helpful on clip end).
   */
  flushSegment(): TranslatorSnapshot {
    let lastCommittedEvent: CommittedToken | null = null;
    if (this.segmentBuffer.length >= 8) {
      const preds = this.dynamicModel.predictFrames(this.segmentBuffer);
      this.lastTopDynamic = preds;
      const best = preds[0];
      if (best && best.label !== 'IDLE' && best.confidence >= this.config.minProbDynamic) {
        lastCommittedEvent = this.sentenceBuilder.commit(best.label, 'word', best.confidence);
      }
    }
    this.segmentBuffer = [];
    this.gapCounter = 0;
    return this.getSnapshot('idle', 0, false, null, 0, lastCommittedEvent);
  }

  getSnapshot(
    activeBranch: TranslatorSnapshot['activeBranch'] = 'idle',
    wristMotion = 0,
    handsPresent = false,
    stabilityLabel: string | null = null,
    stabilityProgress = 0,
    lastCommittedEvent: CommittedToken | null = null,
  ): TranslatorSnapshot {
    return {
      topStatic: this.lastTopStatic.slice(0, 3),
      topDynamic: this.lastTopDynamic.slice(0, 3),
      activeBranch,
      wristMotion,
      handsPresent,
      stabilityLabel,
      stabilityProgress,
      segmentFrameCount: this.segmentBuffer.length,
      committedTokens: this.sentenceBuilder.getTokens(),
      glossText: this.sentenceBuilder.buildGlossText(),
      naturalText: this.sentenceBuilder.buildNaturalText(this.phrases),
      lastCommittedEvent,
    };
  }
}
