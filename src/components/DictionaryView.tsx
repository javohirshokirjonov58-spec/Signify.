import React, { useState } from 'react';
import { Download, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { normalizeLabel } from '../slt/augment';
import { DEFAULT_LABEL_MAP, DEFAULT_PHRASES_EN, DEFAULT_PHRASES_UZ } from '../slt/presets';
import type { LabelMap, PhraseMap } from '../slt/types';

interface DictionaryViewProps {
  phrases: PhraseMap;
  labelMap: LabelMap;
  onUpdatePhrases: (next: PhraseMap) => void;
  onUpdateLabelMap: (next: LabelMap) => void;
}

export const DictionaryView: React.FC<DictionaryViewProps> = ({
  phrases,
  labelMap,
  onUpdatePhrases,
  onUpdateLabelMap,
}) => {
  const [newGloss, setNewGloss] = useState('');
  const [newPhrase, setNewPhrase] = useState('');
  const [phraseError, setPhraseError] = useState('');

  const [rawAlias, setRawAlias] = useState('');
  const [canonicalLabel, setCanonicalLabel] = useState('');
  const [aliasError, setAliasError] = useState('');
  const [probeInput, setProbeInput] = useState('hello_there');

  const handleAddPhrase = (e: React.FormEvent) => {
    e.preventDefault();
    const gloss = newGloss.trim().toUpperCase().replace(/\s+/g, '_');
    const text = newPhrase.trim();
    if (!gloss || !text) {
      setPhraseError('Gloss kodi va tabiiy iborani kiriting.');
      return;
    }
    setPhraseError('');
    onUpdatePhrases({ ...phrases, [gloss]: text });
    setNewGloss('');
    setNewPhrase('');
  };

  const handleDeletePhrase = (key: string) => {
    const next = { ...phrases };
    delete next[key];
    onUpdatePhrases(next);
  };

  const handleAddAlias = (e: React.FormEvent) => {
    e.preventDefault();
    const src = rawAlias.trim().toLowerCase();
    const dst = canonicalLabel.trim().toUpperCase().replace(/\s+/g, '_');
    if (!src || !dst) {
      setAliasError('Tashqi yorliq va standart gloss nomini kiriting.');
      return;
    }
    setAliasError('');
    onUpdateLabelMap({ ...labelMap, [src]: dst });
    setRawAlias('');
    setCanonicalLabel('');
  };

  const handleDeleteAlias = (key: string) => {
    const next = { ...labelMap };
    delete next[key];
    onUpdateLabelMap(next);
  };

  const downloadJson = (filename: string, data: unknown) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const probeOutput = probeInput.trim() ? normalizeLabel(probeInput, labelMap) : '—';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Lug‘at va yorliqlar xaritasi
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            Imo-ishora glosslarini tabiiy jumlalarga aylantirish (phrases.json) hamda tashqi
            to‘plamlardagi yorliqlarni standartlashtirish (label_map.json).
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onUpdatePhrases(DEFAULT_PHRASES_UZ)}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            O‘zbekcha andoza
          </button>
          <button
            type="button"
            onClick={() => onUpdatePhrases(DEFAULT_PHRASES_EN)}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            English preset
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: phrases.json */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Gloss → Tabiiy ibora (phrases.json)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {Object.keys(phrases).length} ta faol ibora · Tarjima chiqishida avtomatik qo‘llanadi
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadJson('phrases.json', phrases)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>JSON yuklash</span>
            </button>
          </div>

          <form onSubmit={handleAddPhrase} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-4">
              <label htmlFor="new-gloss-input" className="block text-xs font-medium text-slate-700 mb-1">
                Gloss kodi
              </label>
              <input
                id="new-gloss-input"
                type="text"
                value={newGloss}
                onChange={(e) => setNewGloss(e.target.value)}
                placeholder="Masalan: DOCTOR"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="sm:col-span-6">
              <label htmlFor="new-phrase-input" className="block text-xs font-medium text-slate-700 mb-1">
                Tabiiy jumla
              </label>
              <input
                id="new-phrase-input"
                type="text"
                value={newPhrase}
                onChange={(e) => setNewPhrase(e.target.value)}
                placeholder="Masalan: Shifokor chaqiring."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-semibold bg-blue-700 text-white rounded-lg hover:bg-blue-800 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Qo‘shish</span>
              </button>
            </div>
          </form>
          {phraseError && <p className="text-xs text-rose-600">{phraseError}</p>}

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3">Gloss</th>
                  <th className="py-2.5 px-3">Tabiiy ibora</th>
                  <th className="py-2.5 px-3 text-right">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {Object.entries(phrases).map(([gloss, text]) => (
                  <tr key={gloss} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono text-xs font-medium text-slate-900">
                      {gloss}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">
                      <input
                        type="text"
                        aria-label={`${gloss} uchun ibora`}
                        value={text}
                        onChange={(e) => onUpdatePhrases({ ...phrases, [gloss]: e.target.value })}
                        className="w-full bg-transparent border border-transparent hover:border-slate-200 focus:border-blue-600 focus:bg-white rounded px-2 py-1 text-sm focus:outline-none"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeletePhrase(gloss)}
                        aria-label={`${gloss} iborasini o‘chirish`}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded transition-colors"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right: label_map.json */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Yorliqlarni normallashtirish (label_map.json)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tashqi dataset papka nomlarini yagona standartga keltiradi
              </p>
            </div>
            <button
              type="button"
              onClick={() => onUpdateLabelMap(DEFAULT_LABEL_MAP)}
              aria-label="label_map ni tiklash"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tiklash</span>
            </button>
          </div>

          <form onSubmit={handleAddAlias} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-5">
              <label htmlFor="raw-alias-input" className="block text-xs font-medium text-slate-700 mb-1">
                Tashqi nom
              </label>
              <input
                id="raw-alias-input"
                type="text"
                value={rawAlias}
                onChange={(e) => setRawAlias(e.target.value)}
                placeholder="thank you"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="sm:col-span-5">
              <label htmlFor="canonical-input" className="block text-xs font-medium text-slate-700 mb-1">
                Standart gloss
              </label>
              <input
                id="canonical-input"
                type="text"
                value={canonicalLabel}
                onChange={(e) => setCanonicalLabel(e.target.value)}
                placeholder="THANK_YOU"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                className="w-full px-3 py-2 text-sm font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap"
              >
                Qo‘sh
              </button>
            </div>
          </form>
          {aliasError && <p className="text-xs text-rose-600">{aliasError}</p>}

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2 px-3">Kiruvchi nom</th>
                  <th className="py-2 px-3">Natijaviy gloss</th>
                  <th className="py-2 px-3 text-right">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {Object.entries(labelMap).map(([src, dst]) => (
                  <tr key={src}>
                    <td className="py-2 px-3 font-mono text-xs text-slate-600">"{src}"</td>
                    <td className="py-2 px-3 font-mono text-xs font-semibold text-blue-700">
                      {dst}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteAlias(src)}
                        aria-label={`${src} xaritasini o‘chirish`}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <label htmlFor="alias-probe" className="block text-xs font-medium text-slate-700">
              Normallashtirish tekshiruvi
            </label>
            <div className="flex items-center gap-3">
              <input
                id="alias-probe"
                type="text"
                value={probeInput}
                onChange={(e) => setProbeInput(e.target.value)}
                className="flex-1 px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <span className="text-xs text-slate-400" aria-hidden="true">→</span>
              <span className="px-2.5 py-1.5 text-xs font-mono font-semibold bg-slate-100 text-slate-900 rounded-md tabular-nums">
                {probeOutput}
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
