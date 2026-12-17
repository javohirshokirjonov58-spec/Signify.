/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArchitectureView } from './components/ArchitectureView';
import { DictionaryView } from './components/DictionaryView';
import { LiveTranslatorView } from './components/LiveTranslatorView';
import { TopBar, type AppTab } from './components/TopBar';
import { TrainingEvalView } from './components/TrainingEvalView';
import type { TrainOptions } from './slt/classifiers';
import { trainAndEvaluateDynamic, trainAndEvaluateStatic } from './slt/evaluate';
import {
  DEFAULT_LABEL_MAP,
  DEFAULT_PHRASES_UZ,
  generateStarterDynamicDataset,
  generateStarterStaticDataset,
} from './slt/presets';
import { DEFAULT_TRANSLATOR_CONFIG } from './slt/translator';
import type {
  DynamicClip,
  LabelMap,
  PhraseMap,
  RawFrame,
  StaticSample,
  TranslatorConfig,
} from './slt/types';

const STORAGE_PHRASES_KEY = 'signify_phrases_v1';
const STORAGE_LABEL_MAP_KEY = 'signify_label_map_v1';
const STORAGE_OWN_STATIC_KEY = 'signify_own_static_v1';
const STORAGE_OWN_DYNAMIC_KEY = 'signify_own_dynamic_v1';

function loadJsonStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('translate');
  const [webcamActive, setWebcamActive] = useState<boolean>(false);

  const [phrases, setPhrases] = useState<PhraseMap>(() =>
    loadJsonStorage<PhraseMap>(STORAGE_PHRASES_KEY, DEFAULT_PHRASES_UZ),
  );
  const [labelMap, setLabelMap] = useState<LabelMap>(() =>
    loadJsonStorage<LabelMap>(STORAGE_LABEL_MAP_KEY, DEFAULT_LABEL_MAP),
  );

  const [config, setConfig] = useState<TranslatorConfig>(DEFAULT_TRANSLATOR_CONFIG);
  const [trainOptions, setTrainOptions] = useState<TrainOptions>({
    ownBoost: 5,
    maxPerClass: 1500,
    sources: 'all',
  });

  const [ownStaticAdded, setOwnStaticAdded] = useState<StaticSample[]>(() =>
    loadJsonStorage<StaticSample[]>(STORAGE_OWN_STATIC_KEY, []),
  );
  const [ownDynamicAdded, setOwnDynamicAdded] = useState<DynamicClip[]>(() =>
    loadJsonStorage<DynamicClip[]>(STORAGE_OWN_DYNAMIC_KEY, []),
  );

  const starterStatic = useMemo(() => generateStarterStaticDataset(), []);
  const starterDynamic = useMemo(() => generateStarterDynamicDataset(), []);

  const allStaticSamples = useMemo(
    () => [...starterStatic, ...ownStaticAdded],
    [starterStatic, ownStaticAdded],
  );
  const allDynamicClips = useMemo(
    () => [...starterDynamic, ...ownDynamicAdded],
    [starterDynamic, ownDynamicAdded],
  );

  const [modelBundle, setModelBundle] = useState(() => {
    const st = trainAndEvaluateStatic([...starterStatic, ...ownStaticAdded], trainOptions);
    const dyn = trainAndEvaluateDynamic([...starterDynamic, ...ownDynamicAdded], trainOptions);
    return {
      staticClassifier: st.classifier,
      staticReport: st.report,
      dynamicClassifier: dyn.classifier,
      dynamicReport: dyn.report,
    };
  });

  const latestLiveFrameRef = useRef<RawFrame | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_PHRASES_KEY, JSON.stringify(phrases));
    } catch {
      // Ignore storage quota errors
    }
  }, [phrases]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_LABEL_MAP_KEY, JSON.stringify(labelMap));
    } catch {
      // Ignore storage quota errors
    }
  }, [labelMap]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_OWN_STATIC_KEY, JSON.stringify(ownStaticAdded));
    } catch {
      // Ignore storage quota errors
    }
  }, [ownStaticAdded]);

  useEffect(() => {
    try {
      // Strip heavy pose arrays if storage is tight; clips store full frames
      window.localStorage.setItem(STORAGE_OWN_DYNAMIC_KEY, JSON.stringify(ownDynamicAdded));
    } catch {
      // Ignore storage quota errors
    }
  }, [ownDynamicAdded]);

  const handleRetrain = useCallback(
    (opts: TrainOptions = trainOptions) => {
      const st = trainAndEvaluateStatic(allStaticSamples, opts);
      const dyn = trainAndEvaluateDynamic(allDynamicClips, opts);
      setModelBundle({
        staticClassifier: st.classifier,
        staticReport: st.report,
        dynamicClassifier: dyn.classifier,
        dynamicReport: dyn.report,
      });
    },
    [allStaticSamples, allDynamicClips, trainOptions],
  );

  const handleAddStaticSamples = useCallback(
    (samples: StaticSample[]) => {
      const nextOwn = [...ownStaticAdded, ...samples];
      setOwnStaticAdded(nextOwn);
      const merged = [...starterStatic, ...nextOwn];
      const st = trainAndEvaluateStatic(merged, trainOptions);
      setModelBundle((prev) => ({
        ...prev,
        staticClassifier: st.classifier,
        staticReport: st.report,
      }));
    },
    [ownStaticAdded, starterStatic, trainOptions],
  );

  const handleAddDynamicClip = useCallback(
    (clip: DynamicClip) => {
      const nextOwn = [...ownDynamicAdded, clip];
      setOwnDynamicAdded(nextOwn);
      const merged = [...starterDynamic, ...nextOwn];
      const dyn = trainAndEvaluateDynamic(merged, trainOptions);
      setModelBundle((prev) => ({
        ...prev,
        dynamicClassifier: dyn.classifier,
        dynamicReport: dyn.report,
      }));
    },
    [ownDynamicAdded, starterDynamic, trainOptions],
  );

  const handleResetDataset = useCallback(() => {
    setOwnStaticAdded([]);
    setOwnDynamicAdded([]);
    const st = trainAndEvaluateStatic(starterStatic, trainOptions);
    const dyn = trainAndEvaluateDynamic(starterDynamic, trainOptions);
    setModelBundle({
      staticClassifier: st.classifier,
      staticReport: st.report,
      dynamicClassifier: dyn.classifier,
      dynamicReport: dyn.report,
    });
  }, [starterStatic, starterDynamic, trainOptions]);

  const handleToggleWebcam = useCallback(() => {
    setWebcamActive((prev) => {
      const next = !prev;
      if (next) setActiveTab('translate');
      return next;
    });
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        webcamActive={webcamActive}
        onToggleWebcam={handleToggleWebcam}
      />

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {activeTab === 'translate' && (
          <LiveTranslatorView
            staticClassifier={modelBundle.staticClassifier}
            dynamicClassifier={modelBundle.dynamicClassifier}
            phrases={phrases}
            config={config}
            webcamActive={webcamActive}
            onSetWebcamActive={setWebcamActive}
            onUpdateConfig={(next) => setConfig((prev) => ({ ...prev, ...next }))}
            onFrameCaptured={(frame) => {
              latestLiveFrameRef.current = frame;
            }}
          />
        )}

        {activeTab === 'train' && (
          <TrainingEvalView
            staticSamples={allStaticSamples}
            dynamicClips={allDynamicClips}
            staticReport={modelBundle.staticReport}
            dynamicReport={modelBundle.dynamicReport}
            trainOptions={trainOptions}
            latestLiveFrame={latestLiveFrameRef.current}
            onUpdateTrainOptions={setTrainOptions}
            onRetrain={handleRetrain}
            onAddStaticSamples={handleAddStaticSamples}
            onAddDynamicClip={handleAddDynamicClip}
            onResetDataset={handleResetDataset}
          />
        )}

        {activeTab === 'dictionary' && (
          <DictionaryView
            phrases={phrases}
            labelMap={labelMap}
            onUpdatePhrases={setPhrases}
            onUpdateLabelMap={setLabelMap}
          />
        )}

        {activeTab === 'architecture' && <ArchitectureView />}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Signify — Alohida imo-ishoralar va barmoq alifbosini matn hamda nutqqa aylantiruvchi
            yordamchi tizim.
          </span>
          <span>MediaPipe 258-nuqtali geometrik quvur · Shaxsiy ma’lumotlar brauzerda saqlanadi</span>
        </div>
      </footer>
    </div>
  );
}
