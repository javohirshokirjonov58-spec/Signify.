import React, { useState } from 'react';
import { extractStaticFeatures } from '../slt/features';
import { generateSyntheticStaticFrame, STATIC_VOCAB } from '../slt/synthetic';

const PIPELINE_STAGES = [
  {
    step: '01. MediaPipe nuqta ajratish',
    detail:
      'Har bir video kadrdan 258 ta koordinata vektori ajratiladi: tana holati (33×4), chap qo‘l (21×3) va o‘ng qo‘l (21×3). Piksellar va fon modellarga kirmaydi.',
    metric: '258 float / kadr',
  },
  {
    step: '02. Invariant geometrik xususiyatlar',
    detail:
      'Qo‘l nuqtalari bilakka (0-nuqta) nisbatan markazlashtiriladi va kaft o‘lchami bilan normallashtiriladi. Dinamik belgilar yelka kengligiga moslanadi.',
    metric: '88 statik · 30×146 dinamik',
  },
  {
    step: '03. Ikkita ixtisoslashgan klassifikator',
    detail:
      'Statik tarmoq barmoq shakllari (harflar va raqamlar) uchun, dinamik ketma-ketlik tarmog‘i esa harakatli so‘zlar (HELLO, WATER, HELP) uchun ishlaydi.',
    metric: 'Statik + Dinamik',
  },
  {
    step: '04. SignTranslator birlashtiruvchisi',
    detail:
      'Harakat cheklovi (qo‘l harakatda bo‘lsa harfni bloklash), N-kadr barqarorlik filtri, takrorlashni cheklash va phrases.json asosida jumla tuzish.',
    metric: 'Real vaqt filtri',
  },
  {
    step: '05. Guruhli bo‘linish va xavfsiz o‘qitish',
    detail:
      'Shaxsiy (own) va tashqi (external) ma’lumotlar alohida saqlanadi; yaqin kadrlar train va test o‘rtasiga aralashmasligi uchun group-aware split ishlatiladi.',
    metric: 'Own-boost & Augmentatsiya',
  },
];

export const ArchitectureView: React.FC = () => {
  const [selectedLetter, setSelectedLetter] = useState<string>('L');
  const [scaleTest, setScaleTest] = useState<number>(1.0);
  const [shiftX, setShiftX] = useState<number>(0.35);

  const sampleFrame = generateSyntheticStaticFrame(selectedLetter, {
    wrist: { x: shiftX, y: 0.56, z: -0.04 },
    scale: scaleTest,
  });
  const baseFrame = generateSyntheticStaticFrame(selectedLetter, {
    wrist: { x: 0.35, y: 0.56, z: -0.04 },
    scale: 1.0,
  });

  const featCurrent = extractStaticFeatures(sampleFrame) ?? [];
  const featBase = extractStaticFeatures(baseFrame) ?? [];

  let maxDelta = 0;
  for (let i = 0; i < Math.min(featCurrent.length, featBase.length); i++) {
    maxDelta = Math.max(maxDelta, Math.abs(featCurrent[i] - featBase[i]));
  }

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Signify tizim arxitekturasi
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 max-w-3xl">
          Piksellar o‘rniga faqat geometrik nuqtalar bilan ishlash modeli yorug‘lik, kiyim va kamera
          masofasidan mustaqil qiladi hamda real vaqtda yuqori tezlikni ta’minlaydi.
        </p>
      </div>

      {/* Pipeline 5 stages */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        {PIPELINE_STAGES.map((item) => (
          <article
            key={item.step}
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-slate-900">{item.step}</h2>
              <p className="text-xs leading-relaxed text-slate-600">{item.detail}</p>
            </div>
            <div className="pt-3 border-t border-slate-100 text-xs font-mono text-blue-700">
              {item.metric}
            </div>
          </article>
        ))}
      </div>

      {/* Invariance Proof Inspector */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Invariant xususiyatlar tekshirgichi (88 o‘lchamli vektor)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Qo‘lni kadr bo‘ylab surib yoki o‘lchamini kattalashtirib ko‘ring — normallashtirilgan
              vektor o‘zgarmaydi.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-700">
            Maksimal og‘ish: <span className="font-semibold text-emerald-700">{maxDelta.toFixed(6)}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <span className="block text-xs font-medium text-slate-700 mb-2">
              Belgi (Statik harf)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {STATIC_VOCAB.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setSelectedLetter(l)}
                  className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-md transition-colors ${
                    selectedLetter === l
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="scale-range" className="flex justify-between text-xs font-medium text-slate-700 mb-2">
              <span>Kamera masofasi (masshtab)</span>
              <span className="font-mono tabular-nums">{scaleTest.toFixed(2)}×</span>
            </label>
            <input
              id="scale-range"
              type="range"
              min="0.65"
              max="1.75"
              step="0.05"
              value={scaleTest}
              onChange={(e) => setScaleTest(Number(e.target.value))}
              className="w-full accent-blue-700"
            />
          </div>

          <div>
            <label htmlFor="shift-range" className="flex justify-between text-xs font-medium text-slate-700 mb-2">
              <span>Gorizontal siljish (X)</span>
              <span className="font-mono tabular-nums">{shiftX.toFixed(2)}</span>
            </label>
            <input
              id="shift-range"
              type="range"
              min="0.2"
              max="0.8"
              step="0.02"
              value={shiftX}
              onChange={(e) => setShiftX(Number(e.target.value))}
              className="w-full accent-blue-700"
            />
          </div>
        </div>

        {/* First 16 feature slots comparison */}
        <div className="border border-slate-200 rounded-lg p-4 bg-slate-50">
          <div className="text-xs font-medium text-slate-600 mb-3">
            Vektorning dastlabki 16 ta komponenti (barmoq uchlari va bukilish nisbatlari)
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
            {featCurrent.slice(63, 79).map((val, idx) => (
              <div key={idx} className="bg-white border border-slate-200 rounded px-2 py-1.5">
                <div className="text-[10px] font-mono text-slate-400">f[{63 + idx}]</div>
                <div className="text-xs font-mono font-semibold text-slate-900 tabular-nums">
                  {val.toFixed(3)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
