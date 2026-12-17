import React, { useState } from 'react';
import { Play, PlusCircle, RotateCcw } from 'lucide-react';
import { augmentFrameGeometry } from '../slt/augment';
import type { TrainOptions } from '../slt/classifiers';
import { extractStaticFeatures } from '../slt/features';
import {
  DYNAMIC_VOCAB,
  generateSyntheticDynamicClip,
  generateSyntheticStaticFrame,
  STATIC_VOCAB,
} from '../slt/synthetic';
import type {
  DynamicClip,
  EvaluationReport,
  RawFrame,
  StaticSample,
} from '../slt/types';

interface TrainingEvalViewProps {
  staticSamples: StaticSample[];
  dynamicClips: DynamicClip[];
  staticReport: EvaluationReport;
  dynamicReport: EvaluationReport;
  trainOptions: TrainOptions;
  latestLiveFrame: RawFrame | null;
  onUpdateTrainOptions: (opts: TrainOptions) => void;
  onRetrain: (opts?: TrainOptions) => void;
  onAddStaticSamples: (samples: StaticSample[]) => void;
  onAddDynamicClip: (clip: DynamicClip) => void;
  onResetDataset: () => void;
}

export const TrainingEvalView: React.FC<TrainingEvalViewProps> = ({
  staticSamples,
  dynamicClips,
  staticReport,
  dynamicReport,
  trainOptions,
  latestLiveFrame,
  onUpdateTrainOptions,
  onRetrain,
  onAddStaticSamples,
  onAddDynamicClip,
  onResetDataset,
}) => {
  const [evalTask, setEvalTask] = useState<'static' | 'dynamic'>('static');
  const [collectStaticLabel, setCollectStaticLabel] = useState<string>('L');
  const [collectDynamicLabel, setCollectDynamicLabel] = useState<string>('WATER');
  const [collectNotice, setCollectNotice] = useState<string>('');
  const [hoveredCell, setHoveredCell] = useState<{
    truth: string;
    pred: string;
    count: number;
  } | null>(null);

  const ownStaticCount = staticSamples.filter((s) => s.source === 'own').length;
  const extStaticCount = staticSamples.filter((s) => s.source === 'external').length;
  const ownDynamicCount = dynamicClips.filter((c) => c.source === 'own').length;
  const extDynamicCount = dynamicClips.filter((c) => c.source === 'external').length;

  const activeReport = evalTask === 'static' ? staticReport : dynamicReport;

  const handleCollectStaticBurst = () => {
    const label = collectStaticLabel.trim().toUpperCase().replace(/\s+/g, '_') || 'L';
    const groupId = `own-burst-${label}-${Date.now()}`;
    const newSamples: StaticSample[] = [];
    const baseSourceFrame =
      latestLiveFrame && (latestLiveFrame.leftHand || latestLiveFrame.rightHand)
        ? latestLiveFrame
        : generateSyntheticStaticFrame(label, { noiseSeed: Date.now() % 1000 });

    for (let i = 0; i < 8; i++) {
      const aug = augmentFrameGeometry(
        baseSourceFrame,
        ((i - 3.5) * 4 * Math.PI) / 180,
        0.94 + i * 0.018,
      );
      const feat = extractStaticFeatures(aug);
      if (feat) {
        newSamples.push({
          id: `own-st-${Date.now()}-${i}`,
          label,
          source: 'own',
          groupId,
          features: feat,
          frame: aug,
          createdAt: Date.now(),
        });
      }
    }

    onAddStaticSamples(newSamples);
    setCollectNotice(
      `"${label}" sinfi uchun ${newSamples.length} ta shaxsiy (own) statik namuna qo‘shildi.`,
    );
  };

  const handleCollectDynamicClip = () => {
    const label = collectDynamicLabel.trim().toUpperCase().replace(/\s+/g, '_') || 'WATER';
    const frames = generateSyntheticDynamicClip(label, 30, Date.now() % 997);
    const clip: DynamicClip = {
      id: `own-dyn-${Date.now()}`,
      label,
      source: 'own',
      groupId: `own-dgrp-${label}-${Date.now()}`,
      frames,
      createdAt: Date.now(),
    };
    onAddDynamicClip(clip);
    setCollectNotice(`"${label}" sinfi uchun 30 kadrli shaxsiy dinamik klip qo‘shildi.`);
  };

  const ownBoost = trainOptions.ownBoost ?? 5;
  const maxPerClass = trainOptions.maxPerClass ?? 1500;
  const sources = trainOptions.sources ?? 'all';

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Ma’lumot yig‘ish, o‘qitish va baholash
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            Shaxsiy (own) va tashqi (external) ma’lumotlarni guruhli ajratish (group-aware split)
            bilan o‘qiting, shaxsiy yozuvlarga ustuvorlik bering va chalkashlik matritsasini tekshiring.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onResetDataset}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Andozaga tiklash</span>
          </button>
          <button
            type="button"
            onClick={() => onRetrain(trainOptions)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-lg hover:bg-blue-800 whitespace-nowrap"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>Modellarni qayta o‘qitish</span>
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Statik namunalar</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {staticSamples.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {ownStaticCount} shaxsiy · {extStaticCount} tashqi
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Dinamik kliplar</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {dynamicClips.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {ownDynamicCount} shaxsiy · {extDynamicCount} tashqi
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Statik aniqlik (test)</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {(staticReport.accuracy * 100).toFixed(1)}%
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {staticReport.totalTestSamples} ta test namunasi
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Dinamik aniqlik (test)</div>
          <div className="mt-1.5 text-2xl font-bold text-blue-700 font-mono tabular-nums">
            {(dynamicReport.accuracy * 100).toFixed(1)}%
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {dynamicReport.totalTestSamples} ta test klipi
          </div>
        </div>
      </div>

      {/* Collect + Training Parameters */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Collect Own Data */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Shaxsiy namuna yozib olish (data/own)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Veb-kamera faol bo‘lsa jonli qo‘l kadridan, aks holda sintetik geometriyadan
              augmentatsiyali namuna yaratiladi.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2.5">
              <label
                htmlFor="collect-static-select"
                className="block text-xs font-medium text-slate-700"
              >
                Statik belgi (harf / raqam)
              </label>
              <select
                id="collect-static-select"
                value={collectStaticLabel}
                onChange={(e) => setCollectStaticLabel(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {STATIC_VOCAB.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleCollectStaticBurst}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Statik to‘plam qo‘shish</span>
              </button>
            </div>

            <div className="space-y-2.5">
              <label
                htmlFor="collect-dynamic-select"
                className="block text-xs font-medium text-slate-700"
              >
                Dinamik imo-ishora (so‘z)
              </label>
              <select
                id="collect-dynamic-select"
                value={collectDynamicLabel}
                onChange={(e) => setCollectDynamicLabel(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {DYNAMIC_VOCAB.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleCollectDynamicClip}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Dinamik klip qo‘shish</span>
              </button>
            </div>
          </div>

          {collectNotice && (
            <p className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              {collectNotice}
            </p>
          )}
        </section>

        {/* Training Hyperparameters */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              O‘qitish parametrlari
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Manba tanlovi (--sources), shaxsiy vazn (--own-boost) va tashqi cheklov (--max-per-class).
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                Ma’lumot manbai (--sources)
              </span>
              <div className="inline-flex p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'all', label: 'Barchasi (Own + External)' },
                    { id: 'own', label: 'Faqat shaxsiy' },
                    { id: 'external', label: 'Faqat tashqi' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateTrainOptions({ ...trainOptions, sources: opt.id })}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      sources === opt.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="own-boost-range"
                  className="flex justify-between text-xs font-medium text-slate-700 mb-1.5"
                >
                  <span>Shaxsiy namuna vazni (--own-boost)</span>
                  <span className="font-mono tabular-nums">{ownBoost}×</span>
                </label>
                <input
                  id="own-boost-range"
                  type="range"
                  min="1"
                  max="10"
                  step="1"
                  value={ownBoost}
                  onChange={(e) =>
                    onUpdateTrainOptions({ ...trainOptions, ownBoost: Number(e.target.value) })
                  }
                  className="w-full accent-blue-700"
                />
              </div>

              <div>
                <label
                  htmlFor="max-per-class-range"
                  className="flex justify-between text-xs font-medium text-slate-700 mb-1.5"
                >
                  <span>Tashqi sinf limiti (--max-per-class)</span>
                  <span className="font-mono tabular-nums">{maxPerClass}</span>
                </label>
                <input
                  id="max-per-class-range"
                  type="range"
                  min="10"
                  max="1500"
                  step="10"
                  value={maxPerClass}
                  onChange={(e) =>
                    onUpdateTrainOptions({ ...trainOptions, maxPerClass: Number(e.target.value) })
                  }
                  className="w-full accent-blue-700"
                />
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Evaluation Report & Confusion Matrix */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Baholash hisoboti va chalkashlik matritsasi
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Umumiy aniqlik: {(activeReport.accuracy * 100).toFixed(1)}% · Shaxsiy (own):{' '}
              {activeReport.ownAccuracy !== null
                ? `${(activeReport.ownAccuracy * 100).toFixed(1)}%`
                : '—'}{' '}
              · Tashqi (external):{' '}
              {activeReport.externalAccuracy !== null
                ? `${(activeReport.externalAccuracy * 100).toFixed(1)}%`
                : '—'}
            </p>
          </div>

          <div className="inline-flex p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setEvalTask('static')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                evalTask === 'static'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Statik model (88-D)
            </button>
            <button
              type="button"
              onClick={() => setEvalTask('dynamic')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                evalTask === 'dynamic'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Dinamik model (30×146)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Per-class Precision / Recall / F1 table */}
          <div className="lg:col-span-6 border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3">Sinf</th>
                  <th className="py-2.5 px-3 text-right">Aniqlik (P)</th>
                  <th className="py-2.5 px-3 text-right">Qamrov (R)</th>
                  <th className="py-2.5 px-3 text-right">F1</th>
                  <th className="py-2.5 px-3 text-right">Soni</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {activeReport.perClass.map((row) => (
                  <tr key={row.label} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                      {row.label}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                      {(row.precision * 100).toFixed(0)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                      {(row.recall * 100).toFixed(0)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-blue-700">
                      {(row.f1 * 100).toFixed(0)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">
                      {row.support}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Confusion Matrix Heatmap */}
          <div className="lg:col-span-6 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Chalkashlik matritsasi (Qator: Haqiqiy · Ustun: Bashorat)</span>
              <span className="font-mono tabular-nums">
                {hoveredCell
                  ? `${hoveredCell.truth} → ${hoveredCell.pred}: ${hoveredCell.count}`
                  : 'Katak ustiga bosing/turing'}
              </span>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg p-3 bg-slate-50">
              <div
                className="grid gap-1"
                style={{
                  gridTemplateColumns: `64px repeat(${activeReport.confusion.labels.length}, minmax(28px, 1fr))`,
                }}
              >
                <div />
                {activeReport.confusion.labels.map((lbl) => (
                  <div
                    key={`col-${lbl}`}
                    className="text-[10px] font-mono text-center text-slate-500 truncate px-0.5"
                    title={lbl}
                  >
                    {lbl.slice(0, 4)}
                  </div>
                ))}

                {activeReport.confusion.labels.map((truthLbl, rIdx) => {
                  const rowVals = activeReport.confusion.matrix[rIdx] ?? [];
                  const rowSum = rowVals.reduce((a, b) => a + b, 0) || 1;
                  return (
                    <React.Fragment key={`row-${truthLbl}`}>
                      <div
                        className="text-[10px] font-mono text-right pr-2 flex items-center justify-end text-slate-700 truncate"
                        title={truthLbl}
                      >
                        {truthLbl.slice(0, 7)}
                      </div>
                      {rowVals.map((val, cIdx) => {
                        const predLbl = activeReport.confusion.labels[cIdx];
                        const ratio = val / rowSum;
                        const isDiag = rIdx === cIdx;
                        const bg =
                          val === 0
                            ? 'bg-white text-slate-300'
                            : isDiag
                              ? ratio > 0.75
                                ? 'bg-blue-700 text-white'
                                : 'bg-blue-500 text-white'
                              : 'bg-amber-200 text-amber-950';
                        return (
                          <button
                            key={`cell-${rIdx}-${cIdx}`}
                            type="button"
                            onMouseEnter={() =>
                              setHoveredCell({ truth: truthLbl, pred: predLbl, count: val })
                            }
                            onFocus={() =>
                              setHoveredCell({ truth: truthLbl, pred: predLbl, count: val })
                            }
                            className={`h-7 rounded text-[11px] font-mono tabular-nums font-medium transition-colors ${bg}`}
                            aria-label={`${truthLbl} -> ${predLbl}: ${val}`}
                          >
                            {val}
                          </button>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
