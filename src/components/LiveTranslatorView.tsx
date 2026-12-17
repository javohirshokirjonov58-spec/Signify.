import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Delete,
  Eye,
  EyeOff,
  FileImage,
  Pause,
  Play,
  RotateCcw,
  Upload,
  Volume2,
} from 'lucide-react';
import type { DynamicClassifier, StaticClassifier } from '../slt/classifiers';
import { extractStaticFeatures } from '../slt/features';
import { MediaPipeDetector } from '../slt/mediapipe';
import { renderFrameOverlay, renderSyntheticStageBackground } from '../slt/renderer';
import {
  DEMO_SCRIPTS,
  DYNAMIC_VOCAB,
  generateSyntheticDynamicClip,
  generateSyntheticStaticFrame,
  STATIC_VOCAB,
} from '../slt/synthetic';
import { SignTranslator } from '../slt/translator';
import type {
  InputSourceMode,
  PhraseMap,
  PredictionItem,
  RawFrame,
  TranslatorConfig,
  TranslatorSnapshot,
} from '../slt/types';

interface LiveTranslatorViewProps {
  staticClassifier: StaticClassifier;
  dynamicClassifier: DynamicClassifier;
  phrases: PhraseMap;
  config: TranslatorConfig;
  webcamActive: boolean;
  onSetWebcamActive: (active: boolean) => void;
  onUpdateConfig: (next: Partial<TranslatorConfig>) => void;
  onFrameCaptured: (frame: RawFrame) => void;
}

export const LiveTranslatorView: React.FC<LiveTranslatorViewProps> = ({
  staticClassifier,
  dynamicClassifier,
  phrases,
  config,
  webcamActive,
  onSetWebcamActive,
  onUpdateConfig,
  onFrameCaptured,
}) => {
  const [inputSource, setInputSource] = useState<InputSourceMode>('demo');
  const [showLandmarks, setShowLandmarks] = useState<boolean>(true);
  const [outputView, setOutputView] = useState<'natural' | 'gloss'>('natural');
  const [copied, setCopied] = useState<boolean>(false);

  // Demo script playback state
  const [selectedScriptId, setSelectedScriptId] = useState<string>(DEMO_SCRIPTS[0].id);
  const [demoRunning, setDemoRunning] = useState<boolean>(false);
  const [activeSignHint, setActiveSignHint] = useState<string>('Tayyor');

  // Camera & File state
  const [cameraError, setCameraError] = useState<string>('');
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [fileTopPreds, setFileTopPreds] = useState<PredictionItem[]>([]);
  const [fileStatus, setFileStatus] = useState<string>('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const detectorRef = useRef<MediaPipeDetector | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastSpokenIdRef = useRef<string | null>(null);

  const translatorRef = useRef<SignTranslator>(
    new SignTranslator(staticClassifier, dynamicClassifier, phrases, config),
  );

  const [snapshot, setSnapshot] = useState<TranslatorSnapshot>(() =>
    translatorRef.current.getSnapshot(),
  );

  // Keep translator synced with latest models, phrases, and config
  useEffect(() => {
    translatorRef.current.updateModels(staticClassifier, dynamicClassifier);
  }, [staticClassifier, dynamicClassifier]);

  useEffect(() => {
    translatorRef.current.updatePhrases(phrases);
    setSnapshot(translatorRef.current.getSnapshot());
  }, [phrases]);

  useEffect(() => {
    translatorRef.current.updateConfig(config);
  }, [config]);

  // Switch input source automatically when top-bar webcam CTA toggles
  useEffect(() => {
    if (webcamActive) {
      setInputSource('webcam');
      setDemoRunning(false);
    } else if (inputSource === 'webcam') {
      setInputSource('demo');
    }
  }, [webcamActive]);

  const speakText = useCallback((text: string) => {
    if (!text.trim() || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 0.96;
    window.speechSynthesis.speak(utter);
  }, []);

  // Auto-speak newly committed natural sentence
  useEffect(() => {
    if (
      config.autoSpeak &&
      snapshot.lastCommittedEvent &&
      snapshot.lastCommittedEvent.id !== lastSpokenIdRef.current
    ) {
      lastSpokenIdRef.current = snapshot.lastCommittedEvent.id;
      const text = outputView === 'natural' ? snapshot.naturalText : snapshot.glossText;
      if (text) speakText(text);
    }
  }, [config.autoSpeak, snapshot, outputView, speakText]);

  // Draw initial stage background on mount
  const drawFrameToCanvas = useCallback(
    (
      frame: RawFrame | null,
      snap: TranslatorSnapshot,
      sourceElement?: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null,
      mirror = false,
    ) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      if (sourceElement) {
        ctx.save();
        if (mirror) {
          ctx.translate(w, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(sourceElement, 0, 0, w, h);
        ctx.restore();
      } else {
        renderSyntheticStageBackground(ctx, w, h);
      }

      renderFrameOverlay(ctx, w, h, frame, {
        showLandmarks,
        showPose: config.mode !== 'static',
        mirrorX: mirror,
        wristMotion: snap.wristMotion,
        activeBranch: snap.activeBranch,
      });
    },
    [showLandmarks, config.mode],
  );

  // Initial idle pose render on demo stage
  useEffect(() => {
    if (inputSource === 'demo' && !demoRunning) {
      const idleFrame = generateSyntheticStaticFrame('B', {
        wrist: { x: 0.36, y: 0.56, z: -0.04 },
      });
      drawFrameToCanvas(idleFrame, snapshot);
    }
  }, [inputSource, demoRunning, drawFrameToCanvas, snapshot]);

  // Frame queue for smooth synthetic playback (individual clicks or demo scripts)
  const syntheticQueueRef = useRef<Array<{ frame: RawFrame; hint: string }>>([]);

  const enqueueStaticSign = useCallback(
    (label: string) => {
      if (label === 'SPACE' || label === 'DELETE') {
        translatorRef.current.commitManualToken(label, 'control');
        setSnapshot(translatorRef.current.getSnapshot());
        return;
      }
      const framesNeeded = Math.max(config.holdStatic + 6, 14);
      const q: Array<{ frame: RawFrame; hint: string }> = [];
      for (let i = 0; i < framesNeeded; i++) {
        q.push({
          frame: generateSyntheticStaticFrame(label, { noiseSeed: i + 1 }),
          hint: `Statik harf: ${label}`,
        });
      }
      syntheticQueueRef.current.push(...q);
    },
    [config.holdStatic],
  );

  const enqueueDynamicSign = useCallback(
    (label: string) => {
      const clip = generateSyntheticDynamicClip(label, 30, Date.now() % 500);
      const q: Array<{ frame: RawFrame; hint: string }> = clip.map((frame) => ({
        frame,
        hint: `Dinamik belgi: ${label}`,
      }));
      // Add hand-gap empty frames to cleanly close segment mode
      const gapCount = Math.max(config.handGapFrames + 2, 8);
      for (let g = 0; g < gapCount; g++) {
        q.push({
          frame: {
            pose: clip[0].pose,
            leftHand: null,
            rightHand: null,
            timestamp: Date.now() + g * 33,
          },
          hint: 'Segment yakuni',
        });
      }
      syntheticQueueRef.current.push(...q);
    },
    [config.handGapFrames],
  );

  // Load demo script into queue when Play pressed
  const startSelectedDemoScript = useCallback(() => {
    const script = DEMO_SCRIPTS.find((s) => s.id === selectedScriptId) ?? DEMO_SCRIPTS[0];
    syntheticQueueRef.current = [];
    for (const step of script.steps) {
      if (step.kind === 'dynamic') {
        enqueueDynamicSign(step.label);
      } else {
        enqueueStaticSign(step.label);
      }
    }
    setDemoRunning(true);
  }, [selectedScriptId, enqueueDynamicSign, enqueueStaticSign]);

  // Process synthetic queue at ~30fps whenever items are queued or demoRunning is active
  useEffect(() => {
    if (inputSource !== 'demo') return;
    let timerId: number | null = null;

    const tick = () => {
      const next = syntheticQueueRef.current.shift();
      if (next) {
        setActiveSignHint(next.hint);
        const snap = translatorRef.current.processFrame(next.frame);
        onFrameCaptured(next.frame);
        setSnapshot(snap);
        drawFrameToCanvas(next.frame, snap);
      } else if (demoRunning) {
        setDemoRunning(false);
        setActiveSignHint('Demo yakunlandi');
      }
      timerId = window.setTimeout(tick, 36);
    };

    timerId = window.setTimeout(tick, 36);
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [inputSource, demoRunning, drawFrameToCanvas, onFrameCaptured]);

  // Webcam loop using MediaPipe Tasks Vision
  useEffect(() => {
    if (!webcamActive || inputSource !== 'webcam') {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setCameraStatus('idle');
      return;
    }

    let cancelled = false;
    let rafId = 0;

    const startCamera = async () => {
      setCameraError('');
      setCameraStatus('loading');
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Brauzer kamera API ni qo‘llab-quvvatlamaydi.');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 960 }, height: { ideal: 600 }, facingMode: 'user' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          await videoEl.play();
        }

        if (!detectorRef.current) {
          detectorRef.current = new MediaPipeDetector();
        }
        await detectorRef.current.initVideo(config.mode !== 'static');
        if (cancelled) return;
        setCameraStatus('ready');

        const loop = () => {
          if (cancelled || !videoRef.current || !detectorRef.current) return;
          if (videoRef.current.readyState >= 2) {
            const rawFrame = detectorRef.current.detectVideoFrame(
              videoRef.current,
              performance.now(),
              config.mode !== 'static',
            );
            const snap = translatorRef.current.processFrame(rawFrame);
            onFrameCaptured(rawFrame);
            setSnapshot(snap);
            drawFrameToCanvas(rawFrame, snap, videoRef.current, true);
          }
          rafId = window.requestAnimationFrame(loop);
        };
        rafId = window.requestAnimationFrame(loop);
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Kamera yoki MediaPipe modelini ishga tushirib bo‘lmadi.';
          setCameraError(msg);
          setCameraStatus('error');
        }
      }
    };

    startCamera();
    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [webcamActive, inputSource, config.mode, drawFrameToCanvas, onFrameCaptured]);

  // Keyboard shortcuts matching README: C clear, B/Backspace delete, S speak, L landmarks
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === 'c') {
        translatorRef.current.clearSentence();
        setSnapshot(translatorRef.current.getSnapshot());
      } else if (k === 'b' || e.key === 'Backspace') {
        translatorRef.current.backspace();
        setSnapshot(translatorRef.current.getSnapshot());
      } else if (k === 's') {
        const txt = outputView === 'natural' ? snapshot.naturalText : snapshot.glossText;
        speakText(txt);
      } else if (k === 'l') {
        setShowLandmarks((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [outputView, snapshot.naturalText, snapshot.glossText, speakText]);

  // Handle photo/video file upload (predict_file equivalent)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileStatus(`"${file.name}" tahlil qilinmoqda...`);
    setFileTopPreds([]);

    try {
      if (file.type.startsWith('image/')) {
        const img = new Image();
        const url = URL.createObjectURL(file);
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Rasmni o‘qib bo‘lmadi.'));
          img.src = url;
        });

        if (!detectorRef.current) detectorRef.current = new MediaPipeDetector();
        const frame = await detectorRef.current.detectImageElement(img);
        const feat = extractStaticFeatures(frame);
        if (feat) {
          const preds = staticClassifier.predict(feat).slice(0, 3);
          setFileTopPreds(preds);
          setFileStatus(`Rasm tahlili tayyor · Top bashorat: ${preds[0]?.label ?? '—'}`);
        } else {
          setFileStatus('Rasmda qo‘l nuqtalari aniqlanmadi.');
        }
        drawFrameToCanvas(frame, translatorRef.current.getSnapshot(), img);
        URL.revokeObjectURL(url);
      } else {
        setFileStatus('Video yuklandi. Jonli tahlil uchun rasm (JPG/PNG) yoki namuna tugmalaridan foydalaning.');
      }
    } catch (err) {
      setFileStatus(
        err instanceof Error
          ? err.message
          : 'MediaPipe modeli yuklanmadi. Quyidagi namuna testlardan foydalaning.',
      );
    }
  };

  const runSampleFileCheck = (kind: 'static' | 'dynamic', label: string) => {
    if (kind === 'static') {
      const frame = generateSyntheticStaticFrame(label, { noiseSeed: 7 });
      const feat = extractStaticFeatures(frame);
      if (feat) {
        const preds = staticClassifier.predict(feat).slice(0, 3);
        setFileTopPreds(preds);
        setFileStatus(`Namuna kadr (${label}) · Top-3 statik natija`);
        drawFrameToCanvas(frame, translatorRef.current.getSnapshot());
      }
    } else {
      const clip = generateSyntheticDynamicClip(label, 30, 5);
      const preds = dynamicClassifier.predictFrames(clip).slice(0, 3);
      setFileTopPreds(preds);
      setFileStatus(`Namuna klip (${label}) · 30 kadrli dinamik tahlil`);
      drawFrameToCanvas(clip[15], translatorRef.current.getSnapshot());
    }
  };

  const displayedSentence =
    outputView === 'natural' ? snapshot.naturalText : snapshot.glossText;

  const handleCopy = async () => {
    if (!displayedSentence) return;
    try {
      await navigator.clipboard.writeText(displayedSentence);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failure in restricted contexts
    }
  };

  const branchLabel =
    snapshot.activeBranch === 'static'
      ? 'Statik tarmoq'
      : snapshot.activeBranch === 'dynamic'
        ? 'Dinamik tarmoq'
        : snapshot.activeBranch === 'gated'
          ? 'Harakat cheklovi faol'
          : 'Kutish holati';

  const motionBlocked = snapshot.wristMotion > config.maxMotionForStatic;

  return (
    <div className="space-y-6">
      {/* Workspace Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {/* Source Switcher */}
          <div className="inline-flex p-1 bg-slate-100 rounded-lg" role="group" aria-label="Kirish manbai">
            {(
              [
                { id: 'demo', label: 'Demo oqim' },
                { id: 'webcam', label: 'Veb-kamera' },
                { id: 'file', label: 'Fayl tahlili' },
              ] as const
            ).map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => {
                  setInputSource(src.id);
                  if (src.id === 'webcam') {
                    onSetWebcamActive(true);
                  } else if (webcamActive) {
                    onSetWebcamActive(false);
                  }
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  inputSource === src.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {src.label}
              </button>
            ))}
          </div>

          {/* Recognition Mode */}
          <div className="inline-flex p-1 bg-slate-100 rounded-lg" role="group" aria-label="Tanish rejimi">
            {(
              [
                { id: 'hybrid', label: 'Aralash' },
                { id: 'static', label: 'Faqat statik' },
                { id: 'dynamic', label: 'Faqat dinamik' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onUpdateConfig({ mode: m.id })}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  config.mode === m.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Dynamic Mode */}
          {config.mode !== 'static' && (
            <div
              className="inline-flex p-1 bg-slate-100 rounded-lg"
              role="group"
              aria-label="Dinamik ajratish usuli"
            >
              {(
                [
                  { id: 'segment', label: 'Segment' },
                  { id: 'sliding', label: 'Sirpanuvchi oyna' },
                ] as const
              ).map((dm) => (
                <button
                  key={dm.id}
                  type="button"
                  onClick={() => onUpdateConfig({ dynamicMode: dm.id })}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    config.dynamicMode === dm.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {dm.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowLandmarks((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
        >
          {showLandmarks ? (
            <Eye className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
          ) : (
            <EyeOff className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          )}
          <span>Nuqtalar (L): {showLandmarks ? 'Yoqilgan' : 'O‘chirilgan'}</span>
        </button>
      </div>

      {/* Main 2-column Asymmetric Stage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Video / Landmark Stage + Demo & Interactive Sign Pad */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Clean Stage Metadata Header */}
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-4 text-xs">
              <div className="text-slate-600 truncate">
                <span className="font-semibold text-slate-900">MediaPipe Skelet</span>
                <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                <span>{inputSource === 'demo' ? activeSignHint : inputSource === 'webcam' ? 'Jonli veb-kamera' : 'Fayl tahlili'}</span>
              </div>
              <div className="font-mono text-slate-700 whitespace-nowrap shrink-0">
                {branchLabel}
              </div>
            </div>

            {/* Canvas Viewport */}
            <div className="relative bg-[#0B1120] aspect-[16/10] w-full">
              <video ref={videoRef} className="hidden" playsInline muted />
              <canvas
                ref={canvasRef}
                width={800}
                height={500}
                data-testid="landmark-canvas"
                className="w-full h-full block object-contain"
              />

              {/* Webcam idle / loading / error overlay */}
              {inputSource === 'webcam' && cameraStatus !== 'ready' && (
                <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-6 text-center">
                  {cameraStatus === 'loading' ? (
                    <p className="text-sm font-medium text-slate-200">
                      Veb-kamera va MediaPipe nuqta detektori yuklanmoqda...
                    </p>
                  ) : (
                    <div className="max-w-md space-y-3">
                      <p className="text-sm font-semibold text-white">
                        {cameraError ? 'Kamerani ochib bo‘lmadi' : 'Veb-kamera tayyor'}
                      </p>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {cameraError ||
                          'Brauzer kameraga ruxsat bergach, qo‘l va tana nuqtalari real vaqtda ajratiladi.'}
                      </p>
                      <div className="flex items-center justify-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => onSetWebcamActive(true)}
                          className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700"
                        >
                          Qayta urinish
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onSetWebcamActive(false);
                            setInputSource('demo');
                          }}
                          className="px-4 py-2 text-xs font-medium bg-slate-800 text-slate-200 rounded-lg hover:bg-slate-700"
                        >
                          Demo oqimga o‘tish
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* File Analysis Controls when inputSource === 'file' */}
            {inputSource === 'file' && (
              <div className="p-4 border-t border-slate-200 bg-slate-50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-blue-700 text-white rounded-lg hover:bg-blue-800 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Rasm yuklash (JPG/PNG)</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleFileUpload}
                      className="sr-only"
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => runSampleFileCheck('static', 'L')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-100"
                    >
                      <FileImage className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Namuna rasm: L</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => runSampleFileCheck('static', 'V')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-100"
                    >
                      <FileImage className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Namuna rasm: V</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => runSampleFileCheck('dynamic', 'WATER')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-100"
                    >
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Namuna klip: WATER</span>
                    </button>
                  </div>
                </div>

                {fileStatus && <p className="text-xs text-slate-600">{fileStatus}</p>}
                {fileTopPreds.length > 0 && (
                  <div className="grid grid-cols-3 gap-2">
                    {fileTopPreds.map((p) => (
                      <div
                        key={p.label}
                        className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between text-xs"
                      >
                        <span className="font-mono font-semibold text-slate-900">{p.label}</span>
                        <span className="font-mono tabular-nums text-blue-700">
                          {(p.confidence * 100).toFixed(1)}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Demo Script Bar + Interactive Sign Pad */}
          {inputSource === 'demo' && (
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
              {/* Demo Script Player */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="flex-1 min-w-0">
                  <label htmlFor="demo-script-select" className="block text-xs font-medium text-slate-500 mb-1">
                    Tayyor demo oqim ssenariysi
                  </label>
                  <select
                    id="demo-script-select"
                    value={selectedScriptId}
                    onChange={(e) => setSelectedScriptId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {DEMO_SCRIPTS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} — {s.description}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="pt-4 sm:pt-5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (demoRunning) {
                        syntheticQueueRef.current = [];
                        setDemoRunning(false);
                      } else {
                        startSelectedDemoScript();
                      }
                    }}
                    className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      demoRunning
                        ? 'bg-slate-900 text-white hover:bg-slate-800'
                        : 'bg-blue-700 text-white hover:bg-blue-800'
                    }`}
                  >
                    {demoRunning ? (
                      <>
                        <Pause className="w-4 h-4" aria-hidden="true" />
                        <span>Oqimni to‘xtatish</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4" aria-hidden="true" />
                        <span>Demo oqimni boshlash</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Manual Sign Triggers */}
              <div className="space-y-3">
                <div>
                  <div className="text-xs font-medium text-slate-500 mb-2">
                    Dinamik so‘zlar (harakatli belgini oqimga yuborish)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {DYNAMIC_VOCAB.filter((w) => w !== 'IDLE').map((word) => (
                      <button
                        key={word}
                        type="button"
                        onClick={() => enqueueDynamicSign(word)}
                        className="px-3 py-1.5 text-xs font-mono font-medium bg-slate-100 text-slate-800 rounded-md hover:bg-blue-50 hover:text-blue-700 transition-colors whitespace-nowrap"
                      >
                        {word}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-medium text-slate-500 mb-2">
                    Statik barmoq harflari (alifbo bo‘yicha terish)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {STATIC_VOCAB.map((letter) => (
                      <button
                        key={letter}
                        type="button"
                        onClick={() => enqueueStaticSign(letter)}
                        className="w-9 h-9 text-xs font-mono font-semibold bg-white border border-slate-200 text-slate-800 rounded-md hover:border-blue-600 hover:text-blue-700 transition-colors"
                      >
                        {letter}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => enqueueStaticSign('SPACE')}
                      className="px-3 h-9 text-xs font-mono font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50"
                    >
                      PROBEL
                    </button>
                    <button
                      type="button"
                      onClick={() => enqueueStaticSign('DELETE')}
                      className="px-3 h-9 text-xs font-mono font-medium bg-white border border-slate-200 text-rose-700 rounded-md hover:bg-rose-50"
                    >
                      DEL
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>

        {/* Right: Translation Output + Live Probabilities & Signal Gate */}
        <div className="lg:col-span-5 space-y-4">
          {/* Translation Output Card */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">Tarjima natijasi</h2>
              <div className="inline-flex p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setOutputView('natural')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    outputView === 'natural'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tabiiy matn
                </button>
                <button
                  type="button"
                  onClick={() => setOutputView('gloss')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    outputView === 'gloss'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Gloss kodi
                </button>
              </div>
            </div>

            <div
              data-testid="translation-output"
              className="min-h-[120px] p-4 rounded-lg bg-slate-50 border border-slate-200 flex flex-col justify-between"
            >
              {displayedSentence ? (
                <p className="text-xl font-semibold text-slate-900 leading-snug">
                  {displayedSentence}
                </p>
              ) : (
                <p className="text-sm text-slate-400">
                  Tarjima shu yerda paydo bo‘ladi — demo oqimni bosing yoki kamerani yoqing.
                </p>
              )}

              {snapshot.committedTokens.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-slate-200 text-xs font-mono text-slate-500 flex flex-wrap gap-x-2 gap-y-1">
                  {snapshot.committedTokens.map((t, idx) => (
                    <React.Fragment key={t.id}>
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <span>{t.gloss}</span>
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>

            {/* Output Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => speakText(displayedSentence)}
                  disabled={!displayedSentence}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-blue-700 text-white rounded-lg hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap"
                >
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>O‘qish (S)</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!displayedSentence}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copied ? 'Nusxalandi' : 'Nusxalash'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    translatorRef.current.backspace();
                    setSnapshot(translatorRef.current.getSnapshot());
                  }}
                  disabled={snapshot.committedTokens.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                >
                  <Delete className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Oxirgisini o‘chirish</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    translatorRef.current.clearSentence();
                    setSnapshot(translatorRef.current.getSnapshot());
                  }}
                  disabled={snapshot.committedTokens.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-rose-700 rounded-lg hover:bg-rose-50 disabled:opacity-40 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tozalash (C)</span>
                </button>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.autoSpeak}
                  onChange={(e) => onUpdateConfig({ autoSpeak: e.target.checked })}
                  className="rounded border-slate-300 accent-blue-700"
                />
                <span>Avto-ovoz</span>
              </label>
            </div>
          </section>

          {/* Live Confidence & Motion Gate Card */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Jonli ehtimolliklar va filtr
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Segment: {snapshot.segmentFrameCount} kadr
              </span>
            </div>

            {/* Motion Gate & Stability Hold */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-slate-100">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600">Bilak harakati</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {snapshot.wristMotion.toFixed(3)}
                  </span>
                </div>
                <div className="text-xs font-medium">
                  {motionBlocked ? (
                    <span className="text-amber-700">Harakatda — statik harf bloklangan</span>
                  ) : (
                    <span className="text-emerald-700">Tinch — harf qabul qilinadi</span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600">
                    Barqarorlik {snapshot.stabilityLabel ? `(${snapshot.stabilityLabel})` : ''}
                  </span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {Math.round(snapshot.stabilityProgress * 100)}%
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-700 transition-transform duration-150 origin-left"
                    style={{ transform: `scaleX(${snapshot.stabilityProgress})` }}
                  />
                </div>
              </div>
            </div>

            {/* Top-3 Static & Dynamic Confidence Bars */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-500">Statik (Top-3)</div>
                {snapshot.topStatic.length > 0 ? (
                  snapshot.topStatic.map((item) => (
                    <div key={`st-${item.label}`} className="space-y-1">
                      <div className="flex justify-between text-xs font-mono">
                        <span className="font-semibold text-slate-800">{item.label}</span>
                        <span className="tabular-nums text-slate-600">
                          {(item.confidence * 100).toFixed(0)}%
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-600"
                          style={{ width: `${Math.round(item.confidence * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-400">Hali kadr tushmadi</p>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-500">Dinamik (Top-3)</div>
                {snapshot.topDynamic.length > 0 ? (
                  snapshot.topDynamic.map((item) => (
                    <div key={`dyn-${item.label}`} className="space-y-1">
                      <div className="flex justify-between text-xs font-mono">
                        <span className="font-semibold text-slate-800 truncate">{item.label}</span>
                        <span className="tabular-nums text-slate-600">
                          {(item.confidence * 100).toFixed(0)}%
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-700"
                          style={{ width: `${Math.round(item.confidence * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-400">Dinamik klip kutilmoqda</p>
                )}
              </div>
            </div>

            {/* Threshold sliders */}
            <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="min-prob-static" className="block text-[11px] text-slate-500 mb-1">
                  Statik chegara ({Math.round(config.minProbStatic * 100)}%)
                </label>
                <input
                  id="min-prob-static"
                  type="range"
                  min="0.4"
                  max="0.95"
                  step="0.05"
                  value={config.minProbStatic}
                  onChange={(e) => onUpdateConfig({ minProbStatic: Number(e.target.value) })}
                  className="w-full accent-blue-700"
                />
              </div>
              <div>
                <label htmlFor="min-prob-dynamic" className="block text-[11px] text-slate-500 mb-1">
                  Dinamik chegara ({Math.round(config.minProbDynamic * 100)}%)
                </label>
                <input
                  id="min-prob-dynamic"
                  type="range"
                  min="0.35"
                  max="0.95"
                  step="0.05"
                  value={config.minProbDynamic}
                  onChange={(e) => onUpdateConfig({ minProbDynamic: Number(e.target.value) })}
                  className="w-full accent-blue-700"
                />
              </div>
              <div>
                <label htmlFor="hold-static" className="block text-[11px] text-slate-500 mb-1">
                  Ushlab turish ({config.holdStatic} kadr)
                </label>
                <input
                  id="hold-static"
                  type="range"
                  min="3"
                  max="18"
                  step="1"
                  value={config.holdStatic}
                  onChange={(e) => onUpdateConfig({ holdStatic: Number(e.target.value) })}
                  className="w-full accent-blue-700"
                />
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
