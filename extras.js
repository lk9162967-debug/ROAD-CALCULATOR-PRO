/* ROAD ENGINEERING PRO v9.5 — Interlock module, extra engineering tools, and user accounts.
   Loaded after app.js (shares its globals: $, data, saveData, num, fmt, toast, escapeHtml, download, cloudClient). */
(() => {
'use strict';

/* ───────────── Pure calculation helpers (also unit-tested in Node) ───────────── */
const Calc = {
  pcsPerM2(Lcm, Wcm, jointCm = 0) {
    const l = (Lcm + jointCm) / 100, w = (Wcm + jointCm) / 100;
    return l > 0 && w > 0 ? 1 / (l * w) : NaN;
  },
  interlock(p) {
    const n = k => Number(p[k]) || 0;
    const area = n('areaDirect') > 0 ? n('areaDirect') : n('len') * n('wid');
    const net = area - n('voids');
    if (!(net > 0)) return { error: 'area' };
    const pcs = n('pcsOverride') > 0 ? n('pcsOverride') : Calc.pcsPerM2(n('pL'), n('pW'), n('joint'));
    if (!(pcs > 0)) return { error: 'pcs' };
    const orderArea = net * (1 + n('waste') / 100);
    const pieces = Math.ceil(orderArea * pcs);
    const sandBedM3 = net * n('sandBed') / 100 * (n('sandFactor') || 1);
    const jointSandM3 = net * n('jointSand');
    const baseCompactM3 = net * n('base') / 100;
    const baseLooseM3 = baseCompactM3 * (n('baseFactor') || 1);
    const curbUnits = n('perim') > 0 && n('curbUnit') > 0 ? Math.ceil(n('perim') / n('curbUnit')) : 0;
    const weightT = orderArea * n('thk') / 100 * (n('density') || 2.2);
    const cost = {
      paver: orderArea * n('pPaver'), labor: net * n('pLabor'),
      sand: (sandBedM3 + jointSandM3) * n('pSand'), base: baseLooseM3 * n('pBase'), curb: curbUnits * n('pCurb')
    };
    const total = cost.paver + cost.labor + cost.sand + cost.base + cost.curb;
    const days = n('rate') > 0 && n('crew') > 0 ? net / (n('rate') * n('crew')) : NaN;
    return { net, orderArea, pcs, pieces, weightT, sandBedM3, jointSandM3, baseCompactM3, baseLooseM3, curbUnits, cost, total, perM2: total / net, days };
  },
  concreteMix({ volume, c, s, a, wc, waste, dryFactor = 1.54, cementDensity = 1440, bagKg = 50 }) {
    const sum = c + s + a;
    if (!(volume > 0) || !(sum > 0)) return { error: true };
    const dry = volume * (1 + waste / 100) * dryFactor;
    const cementKg = dry * c / sum * cementDensity;
    return { dry, cementKg, bags: Math.ceil(cementKg / bagKg), sandM3: dry * s / sum, aggM3: dry * a / sum, waterL: cementKg * wc };
  },
  asphaltTonnage({ area, thicknessCm, density = 2.4, wastePct = 0 }) {
    if (!(area > 0) || !(thicknessCm > 0) || !(density > 0) || wastePct < 0) return { error: true };
    const compactedM3 = area * thicknessCm / 100;
    const netT = compactedM3 * density;
    return { compactedM3, netT, orderT: netT * (1 + wastePct / 100) };
  },
  sprayQuantity({ area, rateLpm2 }) {
    if (!(area > 0) || !(rateLpm2 >= 0)) return { error: true };
    return { liters: area * rateLpm2, drums200L: area * rateLpm2 / 200 };
  },
  earthwork({ areaM2, lengthM, swellPct = 0, shrinkPct = 0 }) {
    if (!(areaM2 >= 0) || !(lengthM >= 0) || swellPct < 0 || shrinkPct < 0 || shrinkPct >= 100) return { error: true };
    const bankM3 = areaM2 * lengthM;
    return { bankM3, looseM3: bankM3 * (1 + swellPct / 100), compactedM3: bankM3 * (1 - shrinkPct / 100) };
  },
  gradient({ riseM, runM }) {
    if (!(runM > 0) || !Number.isFinite(riseM)) return { error: true };
    return { percent: riseM / runM * 100, ratio: Math.abs(riseM) ? runM / Math.abs(riseM) : Infinity, angleDeg: Math.atan(riseM / runM) * 180 / Math.PI };
  },
  coordinate({ e1, n1, e2, n2 }) {
    if (![e1,n1,e2,n2].every(Number.isFinite)) return { error: true };
    const de=e2-e1, dn=n2-n1, distance=Math.hypot(de,dn);
    let bearing=Math.atan2(de,dn)*180/Math.PI; if(bearing<0)bearing+=360;
    return { de, dn, distance, bearing };
  },
  curveElements({ radius, deltaDeg }) {
    if (!(radius > 0) || !(deltaDeg > 0 && deltaDeg < 180)) return { error: true };
    const half=deltaDeg*Math.PI/360;
    return { tangentM: radius*Math.tan(half), lengthM: radius*deltaDeg*Math.PI/180, chordM: 2*radius*Math.sin(half), externalM: radius*(1/Math.cos(half)-1), middleOrdinateM: radius*(1-Math.cos(half)) };
  },
  truckFleet({ targetTph, truckPayloadT, cycleMin, availabilityPct = 100 }) {
    if (!(targetTph > 0) || !(truckPayloadT > 0) || !(cycleMin > 0) || !(availabilityPct > 0 && availabilityPct <= 100)) return { error: true };
    const perTruckTph=truckPayloadT*60/cycleMin*availabilityPct/100;
    return { perTruckTph, trucks: Math.ceil(targetTph/perTruckTph), requiredTph: targetTph };
  },
  productivity({ quantity, hours, crew = 1 }) {
    if (!(quantity >= 0) || !(hours > 0) || !(crew > 0)) return { error: true };
    return { perHour: quantity/hours, perCrewHour: quantity/(hours*crew), daily8h: quantity/hours*8 };
  },
  pipeVelocity({ flowLps, diameterMm }) {
    if (!(flowLps >= 0) || !(diameterMm > 0)) return { error: true };
    const area=Math.PI*(diameterMm/1000)**2/4, q=flowLps/1000;
    return { area, velocity: q/area, flowM3s:q };
  },
  paintQuantity({ lengthM, widthM, coverageM2PerL, coats = 1, wastePct = 0 }) {
    if (!(lengthM >= 0) || !(widthM >= 0) || !(coverageM2PerL > 0) || !(coats > 0) || wastePct < 0) return { error: true };
    const area=lengthM*widthM*coats;
    return { area, liters: area/coverageM2PerL*(1+wastePct/100) };
  },
  trapezoidChannel({ bottomM, depthM, sideH = 1, sideV = 1, lengthM = 1 }) {
    if (!(bottomM >= 0) || !(depthM > 0) || !(sideH >= 0) || !(sideV > 0) || !(lengthM >= 0)) return { error: true };
    const z=sideH/sideV, topM=bottomM+2*z*depthM, area=(bottomM+topM)*depthM/2;
    return { topM, area, volume: area*lengthM, wettedPerimeter: bottomM+2*Math.hypot(depthM,z*depthM) };
  },
  rectangularChannel({ widthM, depthM, lengthM = 1 }) {
    if (!(widthM > 0) || !(depthM > 0) || !(lengthM >= 0)) return { error: true };
    return { area: widthM*depthM, volume: widthM*depthM*lengthM, topWidth: widthM };
  },
  tankVolume({ lengthM, widthM, heightM, fillPct = 100 }) {
    if (!(lengthM > 0) || !(widthM > 0) || !(heightM > 0) || !(fillPct >= 0 && fillPct <= 100)) return { error: true };
    const capacity=lengthM*widthM*heightM; return { capacity, filled: capacity*fillPct/100, liters: capacity*fillPct*10 };
  },
  circleGeometry({ diameterM }) {
    if (!(diameterM > 0)) return { error: true };
    const radius=diameterM/2; return { radius, area: Math.PI*radius*radius, circumference: Math.PI*diameterM };
  },
  crossfall({ widthM, slopePct }) {
    if (!(widthM >= 0) || !(slopePct >= 0)) return { error: true };
    return { dropM: widthM*slopePct/100, dropCm: widthM*slopePct };
  },
  chainage({ startM, lengthM }) {
    if (!(startM >= 0) || !(lengthM >= 0)) return { error: true };
    const endM=startM+lengthM; return { endM, startKm: Math.floor(startM/1000), startOffset: startM%1000, endKm: Math.floor(endM/1000), endOffset: endM%1000 };
  },
  averageEndArea({ area1M2, area2M2, distanceM }) {
    if (!(area1M2 >= 0) || !(area2M2 >= 0) || !(distanceM >= 0)) return { error: true };
    return { volume: (area1M2+area2M2)*distanceM/2 };
  },
  fuelConsumption({ distanceKm, liters, fuelPrice = 0 }) {
    if (!(distanceKm > 0) || !(liters >= 0) || !(fuelPrice >= 0)) return { error: true };
    return { litersPer100Km: liters/distanceKm*100, cost: liters*fuelPrice, costPerKm: liters*fuelPrice/distanceKm };
  },
  concreteSlab({ lengthM, widthM, thicknessCm, wastePct = 0 }) {
    if (!(lengthM > 0) || !(widthM > 0) || !(thicknessCm > 0) || !(wastePct >= 0)) return { error: true };
    const netM3=lengthM*widthM*thicknessCm/100; return { netM3, orderM3: netM3*(1+wastePct/100) };
  },
  pavementLayer({ areaM2, thicknessCm, densityTpm3 = 2.4, wastePct = 0 }) {
    if (!(areaM2 > 0) || !(thicknessCm > 0) || !(densityTpm3 > 0) || !(wastePct >= 0)) return { error: true };
    const volumeM3=areaM2*thicknessCm/100, netT=volumeM3*densityTpm3; return { volumeM3, netT, orderT: netT*(1+wastePct/100) };
  },
  rebarKg(dMm, lengthM, count = 1) { return dMm * dMm / 162 * lengthM * count; },
  manningFull({ dMm, n, slopePct }) {
    const D = dMm / 1000, S = slopePct / 100;
    if (!(D > 0) || !(n > 0) || !(S > 0)) return { error: true };
    const A = Math.PI * D * D / 4, R = D / 4;
    const V = Math.pow(R, 2 / 3) * Math.sqrt(S) / n;
    return { area: A, v: V, q: V * A };
  },
  stoppingSight({ vKmh, t, a, gradePct }) {
    const den = 254 * (a / 9.81 + gradePct / 100);
    if (!(vKmh > 0) || !(den > 0)) return { error: true };
    const react = 0.278 * vKmh * t, brake = vKmh * vKmh / den;
    return { react, brake, total: react + brake };
  },
  minRadius({ vKmh, ePct, f }) {
    const d = 127 * (ePct / 100 + f);
    return vKmh > 0 && d > 0 ? vKmh * vKmh / d : NaN;
  },
  compaction({ fieldDry, maxDry, reqPct, mcNow, mcTarget, volume }) {
    if (!(fieldDry > 0) || !(maxDry > 0)) return { error: true };
    const degree = fieldDry / maxDry * 100;
    const targetDry = maxDry * reqPct / 100 * 1000;
    const waterPerM3 = targetDry * (mcTarget - mcNow) / 100;
    return { degree, pass: degree >= reqPct, waterPerM3, waterTotal: waterPerM3 * (volume || 0) };
  }
};
const UNITS = {
  length: { m: 1, cm: .01, mm: .001, km: 1000, ft: .3048, in: .0254, yd: .9144, mile: 1609.344 },
  area: { 'm²': 1, 'cm²': 1e-4, 'km²': 1e6, ha: 1e4, 'ft²': .09290304, acre: 4046.8564, feddan: 4200.833, qirat: 175.0347, sahm: 7.2933 },
  volume: { 'm³': 1, L: .001, 'cm³': 1e-6, 'ft³': .0283168466, 'yd³': .764554858, 'gal(US)': .003785411784 },
  mass: { kg: 1, t: 1000, g: .001, lb: .45359237 }
};
Calc.convert = (v, cat, from, to) => v * UNITS[cat][from] / UNITS[cat][to];
Calc.UNITS = UNITS;

if (typeof module !== 'undefined' && module.exports) module.exports = Calc;
if (typeof document === 'undefined') return;

/* ───────────── UI helpers ───────────── */
const isEn = () => window.REP_I18N?.getLanguage?.() === 'en';
const bi = (ar, en) => isEn() ? en : ar;
const val = id => Number(document.getElementById(id)?.value);
const el = id => document.getElementById(id);
const state = {};             // remembers typed values across language re-renders
const fld = (id, ar, en, def = '', extra = '') =>
  `<label>${bi(ar, en)}<input id="${id}" value="${state[id] ?? def}" ${extra}></label>`;
const numFld = (id, ar, en, def, step = 'any') => fld(id, ar, en, def, `type="number" min="0" step="${step}" inputmode="decimal"`);
const sel = (id, ar, en, opts, def) => `<label>${bi(ar, en)}<select id="${id}">${opts.map(([v, a, e]) =>
  `<option value="${v}" ${(state[id] ?? def) === v ? 'selected' : ''}>${bi(a, e)}</option>`).join('')}</select></label>`;
const panel = (ar, en, body) => `<article class="panel"><h3>${bi(ar, en)}</h3>${body}</article>`;
const btn = (id, ar, en, cls = 'primary full') => `<button class="${cls}" id="${id}">${bi(ar, en)}</button>`;
const outEl = id => `<output id="${id}" class="result">—</output>`;
const setOut = (id, s) => { el(id).textContent = s; };
const bad = () => toast(bi('راجع القيم المدخلة.', 'Please check the entered values.'));
const F = (n, d = 2) => fmt(n, d);

/* ───────────── Interlock page ───────────── */
const PAVER_TYPES = [
  ['rect', 'مستطيل 20×10 سم', 'Rectangular 20×10 cm'],
  ['sq20', 'مربع 20×20 سم', 'Square 20×20 cm'],
  ['zig', 'زجزاج (Z) — تقريبي', 'Zig-zag (Z) — approx.'],
  ['custom', 'أبعاد مخصصة', 'Custom size']
];
const PATTERNS = [['run', 'صف متتابع/مستقيم (هالك ~5%)', 'Stretcher / straight (~5% waste)', 5],
  ['herr', 'سمكة / Herringbone (هالك ~8%)', 'Herringbone (~8% waste)', 8],
  ['curve', 'منحنيات وقطع كثيرة (هالك ~12%)', 'Curves / many cuts (~12% waste)', 12]];

function renderInterlock() {
  const root = el('interlock'); if (!root) return;
  const jobs = (typeof data !== 'undefined' && data.interlockJobs) || [];
  root.innerHTML = `
  <div class="page-head"><div><span class="eyebrow">INTERLOCK PAVING</span><h1>${bi('الإنترلوك (البلاط المتشابك)', 'Interlocking Paving')}</h1>
  <p>${bi('احسب عدد القطع والرمل وطبقة الأساس والبردورات والتكلفة والمدة لأعمال الإنترلوك. القيم الافتراضية إرشادية؛ راجع بيانات المصنع والمواصفات المعتمدة.',
          'Estimate pieces, sand, base, curbs, cost and duration for interlock paving. Defaults are indicative; check manufacturer data and approved specs.')}</p></div></div>
  <div class="grid two">
    ${panel('الأبعاد والقطعة', 'Area & paver', `<div class="fields">
      ${fld('ilName', 'اسم الموقع / البند', 'Site / item name', '', 'type="text"')}
      ${numFld('ilLen', 'الطول (م)', 'Length (m)', 20)}${numFld('ilWid', 'العرض (م)', 'Width (m)', 10)}
      ${numFld('ilAreaDirect', 'أو المساحة مباشرة (م²) — اختياري', 'Or direct area (m²) — optional', '')}
      ${numFld('ilVoids', 'مساحة تُخصم: غرف تفتيش/فتحات (م²)', 'Deduct: manholes/openings (m²)', 0)}
      ${sel('ilType', 'نوع القطعة', 'Paver type', PAVER_TYPES, 'rect')}
      ${numFld('ilL', 'طول القطعة (سم)', 'Piece length (cm)', 20)}${numFld('ilW', 'عرض القطعة (سم)', 'Piece width (cm)', 10)}
      ${numFld('ilJoint', 'عرض الفاصل (سم)', 'Joint width (cm)', 0.3)}
      ${numFld('ilPcs', 'عدد القطع/م² من المصنع — اختياري', 'Pieces/m² from maker — optional', '')}
      ${numFld('ilThk', 'سمك القطعة (سم)', 'Paver thickness (cm)', 6)}
      ${sel('ilPattern', 'نمط الفرد', 'Laying pattern', PATTERNS.map(p => p.slice(0, 3)), 'run')}
      ${numFld('ilWaste', 'نسبة الهالك (%)', 'Waste (%)', 5)}
      ${numFld('ilDensity', 'كثافة القطعة (طن/م³)', 'Paver density (t/m³)', 2.2)}
    </div>`)}
    ${panel('الطبقات والبردورات', 'Bedding, base & curbs', `<div class="fields">
      ${numFld('ilSandBed', 'سمك فرشة الرمل (سم)', 'Sand bedding (cm)', 4)}
      ${numFld('ilSandFactor', 'معامل الفقد/الانضغاط للرمل', 'Sand loss/compaction factor', 1.15)}
      ${numFld('ilJointSand', 'رمل الفواصل (م³/م²)', 'Joint sand (m³/m²)', 0.001)}
      ${numFld('ilBase', 'سمك طبقة الأساس بعد الدمك (سم)', 'Base thickness compacted (cm)', 15)}
      ${numFld('ilBaseFactor', 'معامل الحجم المفكك للأساس', 'Base loose factor', 1.25)}
      ${numFld('ilPerim', 'طول البردورة/الحافة (م) — اختياري', 'Edge restraint length (m) — optional', 0)}
      ${numFld('ilCurbUnit', 'طول وحدة البردورة (م)', 'Curb unit length (m)', 0.5)}
      ${numFld('ilRate', 'إنتاجية الفرد (م²/عامل/يوم)', 'Laying rate (m²/worker/day)', 20)}
      ${numFld('ilCrew', 'عدد العمال', 'Crew size', 6, 1)}
    </div>`)}
    ${panel('الأسعار (اختياري)', 'Unit prices (optional)', `<div class="fields">
      ${numFld('ilPPaver', 'سعر م² إنترلوك (توريد)', 'Paver price per m² (supply)', 0)}
      ${numFld('ilPLabor', 'أجر فرد م²', 'Laying labour per m²', 0)}
      ${numFld('ilPSand', 'سعر م³ رمل', 'Sand price per m³', 0)}
      ${numFld('ilPBase', 'سعر م³ أساس', 'Base price per m³', 0)}
      ${numFld('ilPCurb', 'سعر وحدة البردورة', 'Curb unit price', 0)}
    </div>${btn('ilCalc', 'احسب الإنترلوك', 'Calculate interlock')}
    <div class="actions"><button class="secondary" id="ilSave">${bi('حفظ في السجل', 'Save to log')}</button>
    <button class="secondary" id="ilCsv">${bi('تصدير CSV', 'Export CSV')}</button></div>${outEl('ilResult')}`)}
    ${panel('دليل إرشادي لسمك الإنترلوك', 'Indicative thickness guide', `<ul class="plain-list">
      <li>${bi('ممرات المشاة والحدائق: 6 سم', 'Pedestrian paths & gardens: 6 cm')}</li>
      <li>${bi('مواقف سيارات وحركة خفيفة: 6–8 سم', 'Car parks & light traffic: 6–8 cm')}</li>
      <li>${bi('حركة متوسطة ومداخل تجارية: 8 سم', 'Medium traffic & commercial entrances: 8 cm')}</li>
      <li>${bi('أحمال ثقيلة وساحات: 10 سم فأكثر مع تصميم خاص', 'Heavy loads & yards: 10 cm+ with specific design')}</li>
    </ul><p class="muted">${bi('نقاط تنفيذ: دمك التربة والأساس جيداً، ميول تصريف 1–2%، بردورة جانبية تمنع الحركة، دمك القطع بالهزاز ثم كنس رمل الفواصل وإعادة الدمك.',
      'Execution: compact subgrade and base, 1–2% drainage fall, edge restraint, plate-compact pavers then sweep joint sand and re-compact.')}</p>`)}
  </div>
  <article class="panel"><h3>${bi('سجل أعمال الإنترلوك', 'Interlock log')} (${jobs.length})</h3>
    <div id="ilList">${jobs.length ? '' : bi('لا توجد أعمال محفوظة.', 'No saved jobs.')}</div></article>`;
  jobs.forEach((j, i) => {
    const d = document.createElement('div'); d.className = 'list-item';
    d.innerHTML = `<span><b>${escapeHtml(j.name)}</b><small>${escapeHtml(j.summary)}</small></span><button class="danger" data-il-del="${i}">×</button>`;
    el('ilList').appendChild(d);
  });
  bindInterlock();
}

let lastInterlock = null;
function readInterlock() {
  return { len: val('ilLen'), wid: val('ilWid'), areaDirect: val('ilAreaDirect'), voids: val('ilVoids'), pL: val('ilL'), pW: val('ilW'),
    joint: val('ilJoint'), pcsOverride: val('ilPcs'), thk: val('ilThk'), waste: val('ilWaste'), density: val('ilDensity'),
    sandBed: val('ilSandBed'), sandFactor: val('ilSandFactor'), jointSand: val('ilJointSand'), base: val('ilBase'), baseFactor: val('ilBaseFactor'),
    perim: val('ilPerim'), curbUnit: val('ilCurbUnit'), rate: val('ilRate'), crew: val('ilCrew'),
    pPaver: val('ilPPaver'), pLabor: val('ilPLabor'), pSand: val('ilPSand'), pBase: val('ilPBase'), pCurb: val('ilPCurb') };
}
function bindInterlock() {
  const root = el('interlock');
  root.querySelectorAll('input,select').forEach(i => i.addEventListener('input', () => { state[i.id] = i.value; }));
  el('ilType').addEventListener('change', e => {
    const t = e.target.value;
    const set = (id, v) => { el(id).value = v; state[id] = String(v); };
    if (t === 'rect') { set('ilL', 20); set('ilW', 10); set('ilPcs', ''); }
    if (t === 'sq20') { set('ilL', 20); set('ilW', 20); set('ilPcs', ''); }
    if (t === 'zig') { set('ilPcs', 43); }
  });
  el('ilPattern').addEventListener('change', e => {
    const p = PATTERNS.find(x => x[0] === e.target.value); if (p) { el('ilWaste').value = p[3]; state.ilWaste = String(p[3]); }
  });
  el('ilCalc').onclick = () => {
    const p = readInterlock();
    const nonNeg = Object.entries(p).filter(([k]) => k !== 'areaDirect' && k !== 'pcsOverride').every(([, v]) => Number.isFinite(v) && v >= 0);
    if (!nonNeg) { bad(); return; }
    const r = Calc.interlock(p);
    if (r.error === 'area') { toast(bi('أدخل مساحة صحيحة أكبر من صفر.', 'Enter a valid area above zero.')); return; }
    if (r.error) { toast(bi('أدخل أبعاد القطعة أو عدد القطع/م².', 'Enter piece size or pieces per m².')); return; }
    lastInterlock = { r, name: el('ilName').value.trim() || bi('أعمال إنترلوك', 'Interlock works') };
    const L = [
      bi(`المساحة الصافية: ${F(r.net)} م²`, `Net area: ${F(r.net)} m²`),
      bi(`المساحة بعد الهالك: ${F(r.orderArea)} م²`, `Area incl. waste: ${F(r.orderArea)} m²`),
      bi(`عدد القطع/م²: ${F(r.pcs, 1)}`, `Pieces per m²: ${F(r.pcs, 1)}`),
      bi(`إجمالي عدد القطع: ${F(r.pieces, 0)} قطعة`, `Total pieces: ${F(r.pieces, 0)}`),
      bi(`الوزن التقريبي: ${F(r.weightT)} طن`, `Approx. weight: ${F(r.weightT)} t`),
      bi(`رمل الفرشة: ${F(r.sandBedM3)} م³ + رمل فواصل: ${F(r.jointSandM3)} م³`, `Bedding sand: ${F(r.sandBedM3)} m³ + joint sand: ${F(r.jointSandM3)} m³`),
      bi(`طبقة الأساس: ${F(r.baseCompactM3)} م³ مدموك (${F(r.baseLooseM3)} م³ مفكك)`, `Base: ${F(r.baseCompactM3)} m³ compacted (${F(r.baseLooseM3)} m³ loose)`)
    ];
    if (r.curbUnits) L.push(bi(`البردورات: ${F(r.curbUnits, 0)} وحدة`, `Curb units: ${F(r.curbUnits, 0)}`));
    if (Number.isFinite(r.days)) L.push(bi(`مدة الفرد التقريبية: ${F(r.days, 1)} يوم`, `Approx. laying duration: ${F(r.days, 1)} days`));
    if (r.total > 0) L.push(bi(`التكلفة التقديرية: ${F(r.total)} (${F(r.perM2)} / م²)`, `Estimated cost: ${F(r.total)} (${F(r.perM2)} / m²)`));
    setOut('ilResult', L.join('\n'));
    lastInterlock.summary = bi(`${F(r.net)} م² · ${F(r.pieces, 0)} قطعة · ${F(r.total)} تكلفة`, `${F(r.net)} m² · ${F(r.pieces, 0)} pcs · cost ${F(r.total)}`);
  };
  el('ilSave').onclick = () => {
    if (!lastInterlock) { toast(bi('احسب أولاً.', 'Calculate first.')); return; }
    data.interlockJobs ??= [];
    data.interlockJobs.unshift({ name: lastInterlock.name, summary: lastInterlock.summary, createdAt: new Date().toISOString(), result: lastInterlock.r });
    saveData(); renderInterlock(); toast(bi('تم الحفظ في السجل', 'Saved to log'));
  };
  el('ilCsv').onclick = () => {
    const jobs = data.interlockJobs || [];
    if (!jobs.length) { toast(bi('لا توجد أعمال محفوظة للتصدير.', 'No saved jobs to export.')); return; }
    const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const rows = [['name', 'net_area_m2', 'pieces', 'weight_t', 'bedding_sand_m3', 'joint_sand_m3', 'base_compacted_m3', 'curb_units', 'total_cost', 'created']];
    jobs.forEach(j => { const r = j.result || {}; rows.push([j.name, r.net, r.pieces, r.weightT, r.sandBedM3, r.jointSandM3, r.baseCompactM3, r.curbUnits, r.total, j.createdAt]); });
    download(new Blob(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }), 'interlock-log.csv');
  };
  root.querySelectorAll('[data-il-del]').forEach(b => b.onclick = () => {
    if (!confirm(bi('حذف هذا السجل؟', 'Delete this record?'))) return;
    data.interlockJobs.splice(Number(b.dataset.ilDel), 1); saveData(); renderInterlock();
  });
}

/* ───────────── Extra engineering tools page ───────────── */
function renderTools() {
  const root = el('tools'); if (!root) return;
  const unitOpts = cat => Object.keys(UNITS[cat]).map(u => [u, u, u]);
  root.innerHTML = `
  <div class="page-head"><div><span class="eyebrow">ENGINEERING TOOLS</span><h1>${bi('أدوات هندسية إضافية', 'Extra Engineering Tools')}</h1>
  <p>${bi('محوّل وحدات، خلطة خرسانية، حديد التسليح، تصريف المواسير، مسافة الرؤية، الانحناء، ومراقبة الدمك.', 'Unit converter, concrete mix, rebar, pipe flow, sight distance, curve radius and compaction control.')}</p></div></div>
  <div class="grid two">
    ${panel('محوّل الوحدات', 'Unit converter', `<div class="fields">
      ${sel('ucCat', 'النوع', 'Category', [['length', 'طول', 'Length'], ['area', 'مساحة (فدان/قيراط/سهم)', 'Area (feddan/qirat/sahm)'], ['volume', 'حجم', 'Volume'], ['mass', 'كتلة', 'Mass']], 'length')}
      ${numFld('ucVal', 'القيمة', 'Value', 1)}
      <label>${bi('من', 'From')}<select id="ucFrom"></select></label><label>${bi('إلى', 'To')}<select id="ucTo"></select></label>
    </div>${btn('ucBtn', 'حوّل', 'Convert')}${outEl('ucResult')}`)}
    ${panel('الخلطة الخرسانية', 'Concrete mix quantities', `<div class="fields">
      ${numFld('cmVol', 'حجم الخرسانة (م³)', 'Concrete volume (m³)', 10)}
      ${numFld('cmC', 'أسمنت (نسبة)', 'Cement (ratio)', 1)}${numFld('cmS', 'رمل (نسبة)', 'Sand (ratio)', 2)}${numFld('cmA', 'ركام (نسبة)', 'Aggregate (ratio)', 4)}
      ${numFld('cmWc', 'نسبة الماء/الأسمنت', 'Water/cement ratio', 0.5)}${numFld('cmWaste', 'هالك (%)', 'Waste (%)', 5)}
    </div>${btn('cmBtn', 'احسب الخلطة', 'Calculate mix')}${outEl('cmResult')}`)}
    ${panel('وزن حديد التسليح', 'Rebar weight', `<div class="fields">
      ${numFld('rbD', 'القطر (مم)', 'Diameter (mm)', 12)}${numFld('rbL', 'طول القضيب (م)', 'Bar length (m)', 12)}${numFld('rbN', 'العدد', 'Count', 10, 1)}
    </div>${btn('rbBtn', 'احسب الوزن', 'Calculate weight')}${outEl('rbResult')}`)}
    ${panel('تصريف ماسورة دائرية (ماننج)', 'Circular pipe flow (Manning)', `<div class="fields">
      ${numFld('mnD', 'القطر الداخلي (مم)', 'Inner diameter (mm)', 600)}${numFld('mnN', 'معامل ماننج n', 'Manning n', 0.013)}${numFld('mnS', 'الميل (%)', 'Slope (%)', 0.5)}
    </div>${btn('mnBtn', 'احسب التصريف', 'Calculate flow')}${outEl('mnResult')}`)}
    ${panel('مسافة الرؤية للتوقف', 'Stopping sight distance', `<div class="fields">
      ${numFld('ssV', 'السرعة (كم/س)', 'Speed (km/h)', 80)}${numFld('ssT', 'زمن رد الفعل (ث)', 'Reaction time (s)', 2.5)}
      ${numFld('ssA', 'التباطؤ (م/ث²)', 'Deceleration (m/s²)', 3.4)}${numFld('ssG', 'الميل الطولي (%) (+صعود / −هبوط)', 'Grade (%) (+up / −down)', 0)}
    </div>${btn('ssBtn', 'احسب المسافة', 'Calculate distance')}${outEl('ssResult')}`)}
    ${panel('أقل نصف قطر للمنحنى', 'Minimum curve radius', `<div class="fields">
      ${numFld('mrV', 'السرعة (كم/س)', 'Speed (km/h)', 80)}${numFld('mrE', 'الانحدار الجانبي e (%)', 'Superelevation e (%)', 6)}${numFld('mrF', 'معامل الاحتكاك الجانبي f', 'Side friction f', 0.12)}
    </div>${btn('mrBtn', 'احسب نصف القطر', 'Calculate radius')}${outEl('mrResult')}`)}
    ${panel('مراقبة الدمك والمياه', 'Compaction & water control', `<div class="fields">
      ${numFld('cpField', 'الكثافة الجافة بالموقع (طن/م³)', 'Field dry density (t/m³)', 2.05)}${numFld('cpMax', 'أقصى كثافة جافة معملية (طن/م³)', 'Max lab dry density (t/m³)', 2.15)}
      ${numFld('cpReq', 'نسبة الدمك المطلوبة (%)', 'Required compaction (%)', 95)}${numFld('cpNow', 'الرطوبة الحالية (%)', 'Current moisture (%)', 5)}
      ${numFld('cpOmc', 'الرطوبة المثلى (%)', 'Optimum moisture (%)', 7)}${numFld('cpVol', 'حجم الطبقة (م³)', 'Layer volume (m³)', 100)}
    </div>${btn('cpBtn', 'قيّم الدمك', 'Evaluate compaction')}${outEl('cpResult')}`)}
    ${panel('كمية الأسفلت', 'Asphalt tonnage', `<div class="fields">${numFld('atArea','المساحة (م²)','Area (m²)',1000)}${numFld('atThk','السمك المدموك (سم)','Compacted thickness (cm)',5)}${numFld('atDen','الكثافة (طن/م³)','Density (t/m³)',2.4)}${numFld('atWaste','الهالك (%)','Waste (%)',3)}</div>${btn('atBtn','احسب الكمية','Calculate')}${outEl('atResult')}`)}
    ${panel('رش MC / RC / Tack', 'Bituminous spray quantity', `<div class="fields">${numFld('sqArea','المساحة (م²)','Area (m²)',1000)}${numFld('sqRate','معدل الرش (لتر/م²)','Spray rate (L/m²)',0.8)}</div>${btn('sqBtn','احسب اللترات','Calculate')}${outEl('sqResult')}`)}
    ${panel('الحفر والردم', 'Earthwork volume', `<div class="fields">${numFld('ewArea','مساحة القطاع (م²)','Cross-section area (m²)',12)}${numFld('ewLen','الطول (م)','Length (m)',100)}${numFld('ewSwell','انتفاش (%)','Swell (%)',20)}${numFld('ewShrink','انكماش (%)','Shrinkage (%)',10)}</div>${btn('ewBtn','احسب الحجوم','Calculate')}${outEl('ewResult')}`)}
    ${panel('عناصر المنحنى الدائري', 'Simple circular curve', `<div class="fields">${numFld('ceR','نصف القطر (م)','Radius (m)',300)}${numFld('ceD','زاوية الانحراف (درجة)','Deflection angle (deg)',30)}</div>${btn('ceBtn','احسب العناصر','Calculate')}${outEl('ceResult')}`)}
    ${panel('أسطول القلابات', 'Dump truck fleet', `<div class="fields">${numFld('tfTarget','الإنتاج المطلوب (طن/ساعة)','Target production (t/h)',200)}${numFld('tfPayload','حمولة القلاب (طن)','Truck payload (t)',20)}${numFld('tfCycle','زمن الدورة (دقيقة)','Cycle time (min)',30)}${numFld('tfAvail','الإتاحية (%)','Availability (%)',85)}</div>${btn('tfBtn','احسب عدد القلابات','Calculate')}${outEl('tfResult')}`)}
    ${panel('قناة تصريف شبه منحرفة', 'Trapezoidal drainage channel', `<div class="fields">${numFld('tcB','عرض القاع (م)','Bottom width (m)',0.6)}${numFld('tcD','عمق المياه (م)','Water depth (m)',0.8)}${numFld('tcH','الميل الأفقي للجانب','Side horizontal ratio',1)}${numFld('tcV','الميل الرأسي للجانب','Side vertical ratio',1)}${numFld('tcL','طول القناة (م)','Channel length (m)',100)}</div>${btn('tcBtn','احسب القطاع والحجم','Calculate')}${outEl('tcResult')}`)}
    ${panel('قناة مستطيلة', 'Rectangular channel', `<div class="fields">${numFld('rcW','العرض (م)','Width (m)',1)}${numFld('rcD','العمق (م)','Depth (m)',0.8)}${numFld('rcL','الطول (م)','Length (m)',100)}</div>${btn('rcBtn','احسب','Calculate')}${outEl('rcResult')}`)}
    ${panel('حجم خزان مستطيل', 'Rectangular tank volume', `<div class="fields">${numFld('tkL','الطول (م)','Length (m)',3)}${numFld('tkW','العرض (م)','Width (m)',2)}${numFld('tkH','الارتفاع (م)','Height (m)',2)}${numFld('tkFill','نسبة الملء (%)','Fill (%)',80)}</div>${btn('tkBtn','احسب السعة','Calculate')}${outEl('tkResult')}`)}
    ${panel('مساحة ومحيط دائرة', 'Circle area & circumference', `<div class="fields">${numFld('ciD','القطر (م)','Diameter (m)',1)}</div>${btn('ciBtn','احسب','Calculate')}${outEl('ciResult')}`)}
    ${panel('فرق منسوب الميل العرضي', 'Crossfall level difference', `<div class="fields">${numFld('cfW','العرض الأفقي (م)','Horizontal width (m)',7.5)}${numFld('cfS','الميل العرضي (%)','Crossfall (%)',2.5)}</div>${btn('cfBtn','احسب فرق المنسوب','Calculate')}${outEl('cfResult')}`)}
    ${panel('حساب المحطة (Chainage)', 'Chainage calculator', `<div class="fields">${numFld('chS','المحطة الابتدائية بالمتر','Start chainage (m)',1250)}${numFld('chL','الطول (م)','Length (m)',750)}</div>${btn('chBtn','احسب المحطة النهائية','Calculate')}${outEl('chResult')}`)}
    ${panel('حجم الحفر بطريقة متوسط مساحتي النهايتين', 'Average end area volume', `<div class="fields">${numFld('aeA','مساحة القطاع الأول (م²)','First area (m²)',12)}${numFld('aeB','مساحة القطاع الثاني (م²)','Second area (m²)',18)}${numFld('aeD','المسافة بين القطاعين (م)','Spacing (m)',20)}</div>${btn('aeBtn','احسب الحجم','Calculate')}${outEl('aeResult')}`)}
    ${panel('استهلاك الوقود للمعدات', 'Equipment fuel consumption', `<div class="fields">${numFld('fuD','المسافة (كم)','Distance (km)',100)}${numFld('fuL','الوقود المستهلك (لتر)','Fuel used (L)',25)}${numFld('fuP','سعر اللتر','Price per litre',17)}</div>${btn('fuBtn','احسب الاستهلاك والتكلفة','Calculate')}${outEl('fuResult')}`)}
    ${panel('خرسانة البلاطات', 'Concrete slab quantity', `<div class="fields">${numFld('slL','الطول (م)','Length (m)',20)}${numFld('slW','العرض (م)','Width (m)',10)}${numFld('slT','السمك (سم)','Thickness (cm)',20)}${numFld('slWaste','الهالك (%)','Waste (%)',5)}</div>${btn('slBtn','احسب الخرسانة','Calculate')}${outEl('slResult')}`)}
    ${panel('كمية طبقة الرصف بالوزن', 'Pavement layer tonnage', `<div class="fields">${numFld('plA','المساحة (م²)','Area (m²)',1000)}${numFld('plT','السمك (سم)','Thickness (cm)',5)}${numFld('plD','الكثافة (طن/م³)','Density (t/m³)',2.4)}${numFld('plWaste','الهالك (%)','Waste (%)',3)}</div>${btn('plBtn','احسب الكمية','Calculate')}${outEl('plResult')}`)}
  </div>
  <p class="notice">${bi('هذه الأدوات للحسابات الأولية، وتُراجع النتائج مع الكود والمواصفات المعتمدة للمشروع.', 'These tools are for preliminary calculations; verify results against the project’s approved codes and specifications.')}</p>`;
  bindTools();
}
function bindTools() {
  const root = el('tools');
  root.querySelectorAll('input,select').forEach(i => i.addEventListener('input', () => { state[i.id] = i.value; }));
  const fillUnits = () => {
    const cat = el('ucCat').value, keys = Object.keys(UNITS[cat]);
    const keep = (id, d) => keys.includes(state[id]) ? state[id] : d;
    el('ucFrom').innerHTML = keys.map(k => `<option>${k}</option>`).join('');
    el('ucTo').innerHTML = keys.map(k => `<option>${k}</option>`).join('');
    el('ucFrom').value = keep('ucFrom', keys[0]); el('ucTo').value = keep('ucTo', keys[1] || keys[0]);
  };
  fillUnits(); el('ucCat').addEventListener('change', () => { delete state.ucFrom; delete state.ucTo; fillUnits(); });
  el('ucBtn').onclick = () => {
    const v = val('ucVal'); if (!Number.isFinite(v)) { bad(); return; }
    const cat = el('ucCat').value, f = el('ucFrom').value, t = el('ucTo').value;
    setOut('ucResult', `${F(v, 6)} ${f} = ${F(Calc.convert(v, cat, f, t), 6)} ${t}`);
  };
  el('cmBtn').onclick = () => {
    const r = Calc.concreteMix({ volume: val('cmVol'), c: val('cmC'), s: val('cmS'), a: val('cmA'), wc: val('cmWc'), waste: val('cmWaste') });
    if (r.error) { bad(); return; }
    setOut('cmResult', [bi(`الحجم الجاف: ${F(r.dry)} م³`, `Dry volume: ${F(r.dry)} m³`),
      bi(`الأسمنت: ${F(r.cementKg, 0)} كجم (${r.bags} كيس 50 كجم)`, `Cement: ${F(r.cementKg, 0)} kg (${r.bags} × 50 kg bags)`),
      bi(`الرمل: ${F(r.sandM3)} م³`, `Sand: ${F(r.sandM3)} m³`), bi(`الركام: ${F(r.aggM3)} م³`, `Aggregate: ${F(r.aggM3)} m³`),
      bi(`الماء: ${F(r.waterL, 0)} لتر`, `Water: ${F(r.waterL, 0)} L`)].join('\n'));
  };
  el('rbBtn').onclick = () => {
    const d = val('rbD'), l = val('rbL'), n = val('rbN'); if (![d, l, n].every(x => x > 0)) { bad(); return; }
    const per = Calc.rebarKg(d, l, 1), tot = Calc.rebarKg(d, l, n);
    setOut('rbResult', bi(`وزن المتر: ${F(d * d / 162, 3)} كجم/م\nوزن القضيب: ${F(per)} كجم\nالإجمالي: ${F(tot)} كجم (${F(tot / 1000, 3)} طن)`,
      `Weight per m: ${F(d * d / 162, 3)} kg/m\nPer bar: ${F(per)} kg\nTotal: ${F(tot)} kg (${F(tot / 1000, 3)} t)`));
  };
  el('mnBtn').onclick = () => {
    const r = Calc.manningFull({ dMm: val('mnD'), n: val('mnN'), slopePct: val('mnS') });
    if (r.error) { bad(); return; }
    const note = r.v < 0.6 ? bi('تنبيه: السرعة أقل من 0.6 م/ث (خطر ترسيب).', 'Note: velocity below 0.6 m/s (siltation risk).')
      : r.v > 3 ? bi('تنبيه: السرعة أعلى من 3 م/ث (خطر نحر).', 'Note: velocity above 3 m/s (scour risk).') : bi('السرعة ضمن النطاق المعتاد.', 'Velocity is within the usual range.');
    setOut('mnResult', bi(`التصريف (ممتلئة): ${F(r.q * 1000, 1)} لتر/ث (${F(r.q, 3)} م³/ث)\nالسرعة: ${F(r.v)} م/ث\n${note}`,
      `Full-flow capacity: ${F(r.q * 1000, 1)} L/s (${F(r.q, 3)} m³/s)\nVelocity: ${F(r.v)} m/s\n${note}`));
  };
  el('ssBtn').onclick = () => {
    const r = Calc.stoppingSight({ vKmh: val('ssV'), t: val('ssT'), a: val('ssA'), gradePct: val('ssG') });
    if (r.error) { bad(); return; }
    setOut('ssResult', bi(`مسافة رد الفعل: ${F(r.react)} م\nمسافة الكبح: ${F(r.brake)} م\nمسافة الرؤية للتوقف: ${F(r.total)} م`,
      `Reaction distance: ${F(r.react)} m\nBraking distance: ${F(r.brake)} m\nStopping sight distance: ${F(r.total)} m`));
  };
  el('mrBtn').onclick = () => {
    const R = Calc.minRadius({ vKmh: val('mrV'), ePct: val('mrE'), f: val('mrF') });
    if (!Number.isFinite(R)) { bad(); return; }
    setOut('mrResult', bi(`أقل نصف قطر: ${F(R, 1)} م`, `Minimum radius: ${F(R, 1)} m`));
  };
  el('cpBtn').onclick = () => {
    const r = Calc.compaction({ fieldDry: val('cpField'), maxDry: val('cpMax'), reqPct: val('cpReq'), mcNow: val('cpNow'), mcTarget: val('cpOmc'), volume: val('cpVol') });
    if (r.error) { bad(); return; }
    const w = r.waterPerM3 >= 0 ? bi(`مياه مطلوب إضافتها: ${F(r.waterPerM3, 1)} لتر/م³ (إجمالي ${F(r.waterTotal, 0)} لتر)`, `Water to add: ${F(r.waterPerM3, 1)} L/m³ (total ${F(r.waterTotal, 0)} L)`)
      : bi(`الرطوبة أعلى من المثلى: يلزم تجفيف/تقليب (${F(-r.waterPerM3, 1)} لتر/م³ زائدة)`, `Moisture above optimum: aerate/dry (${F(-r.waterPerM3, 1)} L/m³ excess)`);
    setOut('cpResult', bi(`درجة الدمك: ${F(r.degree)}% — ${r.pass ? 'مطابق ✓' : 'غير مطابق ✗'}\n${w}`, `Degree of compaction: ${F(r.degree)}% — ${r.pass ? 'PASS ✓' : 'FAIL ✗'}\n${w}`));
  };  const bindCalc=(id,fn,out)=>{el(id).onclick=()=>{const r=fn();if(!r||r.error){bad();return}setOut(out,r.text)}};
  bindCalc('atBtn',()=>{const r=Calc.asphaltTonnage({area:val('atArea'),thicknessCm:val('atThk'),density:val('atDen'),wastePct:val('atWaste')});return r.error?r:{text:`الحجم المدموك: ${F(r.compactedM3)} م³\nالكمية الصافية: ${F(r.netT)} طن\nكمية التوريد بالهالك: ${F(r.orderT)} طن`}},'atResult');
  bindCalc('sqBtn',()=>{const r=Calc.sprayQuantity({area:val('sqArea'),rateLpm2:val('sqRate')});return r.error?r:{text:`إجمالي المادة: ${F(r.liters)} لتر\nبراميل 200 لتر: ${F(r.drums200L)}`}},'sqResult');
  bindCalc('ewBtn',()=>{const r=Calc.earthwork({areaM2:val('ewArea'),lengthM:val('ewLen'),swellPct:val('ewSwell'),shrinkPct:val('ewShrink')});return r.error?r:{text:`حجم طبيعي: ${F(r.bankM3)} م³\nحجم مفكك: ${F(r.looseM3)} م³\nحجم بعد الدمك التقديري: ${F(r.compactedM3)} م³`}},'ewResult');
  bindCalc('ceBtn',()=>{const r=Calc.curveElements({radius:val('ceR'),deltaDeg:val('ceD')});return r.error?r:{text:`طول المماس: ${F(r.tangentM)} م\nطول القوس: ${F(r.lengthM)} م\nطول الوتر: ${F(r.chordM)} م\nالطول الخارجي: ${F(r.externalM)} م\nالسهم الأوسط: ${F(r.middleOrdinateM)} م`}},'ceResult');
  bindCalc('tfBtn',()=>{const r=Calc.truckFleet({targetTph:val('tfTarget'),truckPayloadT:val('tfPayload'),cycleMin:val('tfCycle'),availabilityPct:val('tfAvail')});return r.error?r:{text:`إنتاجية القلاب: ${F(r.perTruckTph)} طن/ساعة\nعدد القلابات المطلوب: ${r.trucks}`}},'tfResult');
  bindCalc('grBtn',()=>{const r=Calc.gradient({riseM:val('grRise'),runM:val('grRun')});return r.error?r:{text:`الميل: ${F(r.percent,3)}%\nالنسبة التقريبية: 1 : ${F(r.ratio,2)}\nالزاوية: ${F(r.angleDeg,3)}°`}},'grResult');
  bindCalc('tcBtn',()=>{const r=Calc.trapezoidChannel({bottomM:val('tcB'),depthM:val('tcD'),sideH:val('tcH'),sideV:val('tcV'),lengthM:val('tcL')});return r.error?r:{text:`عرض السطح: ${F(r.topM)} م\nمساحة القطاع: ${F(r.area)} م²\nالحجم: ${F(r.volume)} م³\nالمحيط المبتل: ${F(r.wettedPerimeter)} م`}},'tcResult');
  bindCalc('rcBtn',()=>{const r=Calc.rectangularChannel({widthM:val('rcW'),depthM:val('rcD'),lengthM:val('rcL')});return r.error?r:{text:`مساحة القطاع: ${F(r.area)} م²\nالحجم: ${F(r.volume)} م³`}},'rcResult');
  bindCalc('tkBtn',()=>{const r=Calc.tankVolume({lengthM:val('tkL'),widthM:val('tkW'),heightM:val('tkH'),fillPct:val('tkFill')});return r.error?r:{text:`السعة الكلية: ${F(r.capacity)} م³\nالحجم الحالي: ${F(r.filled)} م³ (${F(r.liters,0)} لتر)`}},'tkResult');
  bindCalc('ciBtn',()=>{const r=Calc.circleGeometry({diameterM:val('ciD')});return r.error?r:{text:`نصف القطر: ${F(r.radius)} م\nالمساحة: ${F(r.area)} م²\nالمحيط: ${F(r.circumference)} م`}},'ciResult');
  bindCalc('cfBtn',()=>{const r=Calc.crossfall({widthM:val('cfW'),slopePct:val('cfS')});return r.error?r:{text:`فرق المنسوب: ${F(r.dropM,4)} م (${F(r.dropCm,2)} سم)`}},'cfResult');
  bindCalc('chBtn',()=>{const r=Calc.chainage({startM:val('chS'),lengthM:val('chL')});return r.error?r:{text:`المحطة النهائية: ${r.endKm}+${F(r.endOffset,2).padStart(6,'0')}\nالقيمة بالمتر: ${F(r.endM,2)} م`}},'chResult');
  bindCalc('aeBtn',()=>{const r=Calc.averageEndArea({area1M2:val('aeA'),area2M2:val('aeB'),distanceM:val('aeD')});return r.error?r:{text:`الحجم: ${F(r.volume)} م³`}},'aeResult');
  bindCalc('fuBtn',()=>{const r=Calc.fuelConsumption({distanceKm:val('fuD'),liters:val('fuL'),fuelPrice:val('fuP')});return r.error?r:{text:`الاستهلاك: ${F(r.litersPer100Km)} لتر/100 كم\nالتكلفة: ${F(r.cost,2)}\nالتكلفة/كم: ${F(r.costPerKm,2)}`}},'fuResult');
  bindCalc('slBtn',()=>{const r=Calc.concreteSlab({lengthM:val('slL'),widthM:val('slW'),thicknessCm:val('slT'),wastePct:val('slWaste')});return r.error?r:{text:`الكمية الصافية: ${F(r.netM3)} م³\nكمية الطلب: ${F(r.orderM3)} م³`}},'slResult');
  bindCalc('plBtn',()=>{const r=Calc.pavementLayer({areaM2:val('plA'),thicknessCm:val('plT'),densityTpm3:val('plD'),wastePct:val('plWaste')});return r.error?r:{text:`الحجم: ${F(r.volumeM3)} م³\nالوزن الصافي: ${F(r.netT)} طن\nوزن التوريد: ${F(r.orderT)} طن`}},'plResult');
}

/* ───────────── Accounts ───────────── */
const cfg = () => window.REP_CONFIG || {};
const cloudReady = () => typeof cloudClient !== 'undefined' && !!cloudClient;
const SEEN_KEY = 'rep_auth_prompt_seen';
let authTab = 'signin', authUser = null, authBusy = false, authHookedFor = null;

function authMessage(ar, en, isError = false) {
  const m = el('authMsg'); if (!m) return; m.textContent = bi(ar, en); m.classList.toggle('error', isError); m.hidden = false;
}
function mapAuthError(err) {
  const m = String(err?.message || err || '');
  if (/invalid login/i.test(m)) return ['بيانات الدخول غير صحيحة.', 'Incorrect email or password.'];
  if (/not confirmed/i.test(m)) return ['لم يتم تأكيد البريد بعد. افتح رسالة التأكيد ثم سجّل الدخول.', 'Email not confirmed yet. Open the confirmation email, then sign in.'];
  if (/already registered/i.test(m)) return ['هذا البريد مسجل بالفعل. سجّل الدخول.', 'This email is already registered. Please sign in.'];
  if (/rate limit|too many/i.test(m)) return ['محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.', 'Too many attempts. Please wait and retry.'];
  if (/password/i.test(m) && /(short|least|weak|characters)/i.test(m)) return ['كلمة المرور ضعيفة أو قصيرة (8 أحرف على الأقل).', 'Password is too weak or short (min 8 characters).'];
  if (/failed to fetch|network/i.test(m)) return ['تعذر الاتصال بالإنترنت.', 'Network error. Check your connection.'];
  return ['حدث خطأ: ' + m, 'Error: ' + m];
}
const authErr = err => { const [a, e] = mapAuthError(err); authMessage(a, e, true); };
const validEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

function updateAccountButton() {
  const b = el('accountBtn'); if (!b) return;
  const name = authUser?.user_metadata?.full_name || authUser?.email;
  b.textContent = authUser ? '👤 ' + String(name).slice(0, 14) : '👤 ' + bi('حساب', 'Account');
  b.classList.toggle('signed-in', !!authUser);
}
async function refreshUser() {
  if (!cloudReady()) { authUser = null; updateAccountButton(); return; }
  try { const { data: d } = await cloudClient.auth.getSession(); authUser = d?.session?.user || null; } catch { authUser = null; }
  updateAccountButton();
}
function hookAuth() {
  if (!cloudReady() || authHookedFor === cloudClient) return;
  authHookedFor = cloudClient;
  cloudClient.auth.onAuthStateChange((_e, session) => {
    authUser = session?.user || null; updateAccountButton();
    if (!el('authModal')?.hidden) renderAuth();
  });
  refreshUser();
}

function buildAuthModal() {
  if (el('authModal')) return;
  const m = document.createElement('div');
  m.id = 'authModal'; m.className = 'auth-modal'; m.hidden = true; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
  m.innerHTML = '<div class="auth-card"><button class="auth-close" id="authClose" aria-label="close">×</button><div id="authBody"></div></div>';
  document.body.appendChild(m);
  el('authClose').onclick = closeAuth;
  m.addEventListener('click', e => { if (e.target === m) closeAuth(); });
}
function openAuth(tab) {
  buildAuthModal();
  if (tab) authTab = tab;
  el('authModal').hidden = false; renderAuth();
}
function closeAuth() {
  if (cfg().requireAccount && !authUser) { authMessage('الحساب مطلوب لاستخدام التطبيق.', 'An account is required to use the app.', true); return; }
  localStorage.setItem(SEEN_KEY, '1'); el('authModal').hidden = true;
}
function renderAuth() {
  const body = el('authBody'); if (!body) return;
  const msg = `<p id="authMsg" class="notice" hidden aria-live="polite"></p>`;
  if (!cloudReady()) {
    body.innerHTML = `<h2>${bi('مرحباً بك في ROAD CALCULATOR PRO', 'Welcome to ROAD CALCULATOR PRO')}</h2><p class="notice">${bi('تسجيل الدخول مطلوب. اربط المشروع بخدمة Supabase من الإعدادات أولاً لتفعيل إنشاء الحسابات. لا تضع مفتاح Service Role أو أي مفتاح سري داخل التطبيق.', 'Sign-in is required. Connect Supabase in Settings before creating accounts. Never put a service-role or secret key in the app.')}</p><button class="primary full" id="authSetup">${bi('فتح إعدادات ربط الحسابات', 'Open account connection settings')}</button>`;
    el('authSetup').onclick = () => { el('authModal').hidden = true; if(typeof go==='function')go('settings'); };
    return;
  }
  if (authUser) {
    const name = authUser.user_metadata?.full_name || '';
    body.innerHTML = `<h2>${bi('حسابي', 'My account')}</h2>
      <p><b>${escapeHtml(name || authUser.email)}</b><br><small>${escapeHtml(authUser.email)}</small></p>
      <div class="fields">
        <label class="wide">${bi('الاسم الظاهر', 'Display name')}<input id="auName" value="${escapeHtml(name)}" maxlength="60"></label>
        <label class="wide">${bi('كلمة مرور جديدة (8 أحرف على الأقل)', 'New password (min 8 chars)')}<input id="auNewPw" type="password" autocomplete="new-password"></label>
      </div>
      <div class="actions"><button class="secondary" id="auSaveName">${bi('حفظ الاسم', 'Save name')}</button><button class="secondary" id="auSavePw">${bi('تغيير كلمة المرور', 'Change password')}</button></div>
      <div class="actions"><button class="primary" id="auPush">${bi('رفع بياناتي للسحابة', 'Upload my data')}</button><button class="secondary" id="auPull">${bi('استعادة بياناتي', 'Restore my data')}</button></div>
      <div class="actions"><button class="secondary" id="auOut">${bi('تسجيل الخروج', 'Sign out')}</button><button class="danger" id="auDel">${bi('حذف حسابي نهائياً', 'Delete my account')}</button></div>${msg}`;
    el('auSaveName').onclick = async () => run(async () => {
      const { error } = await cloudClient.auth.updateUser({ data: { full_name: el('auName').value.trim() } }); if (error) throw error;
      await refreshUser(); authMessage('تم حفظ الاسم.', 'Name saved.');
    });
    el('auSavePw').onclick = async () => run(async () => {
      const pw = el('auNewPw').value; if (pw.length < 8) { authMessage('كلمة المرور 8 أحرف على الأقل.', 'Password must be at least 8 characters.', true); return; }
      const { error } = await cloudClient.auth.updateUser({ password: pw }); if (error) throw error; el('auNewPw').value = ''; authMessage('تم تغيير كلمة المرور.', 'Password changed.');
    });
    el('auPush').onclick = () => run(async () => { await el('cloudPush').onclick(); authMessage(el('cloudMessage').textContent, el('cloudMessage').textContent); });
    el('auPull').onclick = () => run(async () => { await el('cloudPull').onclick(); authMessage(el('cloudMessage').textContent, el('cloudMessage').textContent); });
    el('auOut').onclick = () => run(async () => { const { error } = await cloudClient.auth.signOut(); if (error) throw error; authUser = null; updateAccountButton(); renderAuth(); });
    el('auDel').onclick = () => run(async () => {
      if (!confirm(bi('سيتم حذف حسابك وبياناتك السحابية نهائياً ولا يمكن التراجع. هل أنت متأكد؟', 'Your account and cloud data will be permanently deleted. This cannot be undone. Continue?'))) return;
      const { error } = await cloudClient.functions.invoke('delete-account'); if (error) throw error;
      try { await cloudClient.auth.signOut(); } catch { /* session already gone */ }
      authUser = null; updateAccountButton(); renderAuth(); authMessage('تم حذف الحساب. بياناتك المحلية على الجهاز لم تُحذف.', 'Account deleted. Local data on this device was not removed.');
    });
    return;
  }
  const tabs = [['signin', 'دخول', 'Sign in'], ['signup', 'إنشاء حساب', 'Create account'], ['code', 'دخول بكود', 'Email code']];
  let form = '';
  if (authTab === 'signin') form = `<div class="fields"><label class="wide">${bi('البريد الإلكتروني', 'Email')}<input id="auEmail" type="email" autocomplete="email"></label>
      <label class="wide">${bi('كلمة المرور', 'Password')}<input id="auPw" type="password" autocomplete="current-password"></label></div>
      <button class="primary full" id="auGo">${bi('دخول', 'Sign in')}</button><button class="linkish" id="auForgot">${bi('نسيت كلمة المرور؟ (نرسل لك كوداً)', 'Forgot password? (we email a code)')}</button>`;
  if (authTab === 'signup') form = `<div class="fields"><label class="wide">${bi('الاسم', 'Name')}<input id="auFull" autocomplete="name" maxlength="60"></label>
      <label class="wide">${bi('البريد الإلكتروني', 'Email')}<input id="auEmail" type="email" autocomplete="email"></label>
      <label class="wide">${bi('كلمة المرور (8 أحرف على الأقل)', 'Password (min 8 chars)')}<input id="auPw" type="password" autocomplete="new-password"></label>
      <label class="wide">${bi('تأكيد كلمة المرور', 'Confirm password')}<input id="auPw2" type="password" autocomplete="new-password"></label></div>
      <p class="muted">${bi('بإنشاء حساب فأنت توافق على', 'By creating an account you agree to the')} <a href="privacy-policy.html" target="_blank" rel="noopener">${bi('سياسة الخصوصية', 'Privacy Policy')}</a>.</p>
      <button class="primary full" id="auGo">${bi('إنشاء الحساب', 'Create account')}</button>`;
  if (authTab === 'code') form = `<div class="fields"><label class="wide">${bi('البريد الإلكتروني', 'Email')}<input id="auEmail" type="email" autocomplete="email"></label>
      <label class="wide">${bi('الكود المرسل', 'Code from email')}<input id="auCode" inputmode="numeric" autocomplete="one-time-code" maxlength="10"></label></div>
      <div class="actions"><button class="secondary" id="auSend">${bi('إرسال الكود', 'Send code')}</button><button class="primary" id="auVerify">${bi('تأكيد الكود', 'Verify code')}</button></div>`;
  body.innerHTML = `<h2>${bi('مرحباً بك في ROAD ENGINEERING PRO', 'Welcome to ROAD ENGINEERING PRO')}</h2>
    <p class="muted">${bi('أنشئ حساباً مجانياً لحفظ بياناتك ومزامنتها بين أجهزتك.', 'Create a free account to back up and sync your data across devices.')}</p>
    <div class="auth-tabs">${tabs.map(t => `<button data-auth-tab="${t[0]}" class="${authTab === t[0] ? 'active' : ''}">${bi(t[1], t[2])}</button>`).join('')}</div>
    ${form}${msg}
    ${cfg().requireAccount ? '' : `<button class="linkish" id="authGuest">${bi('المتابعة بدون حساب', 'Continue without an account')}</button>`}`;
  body.querySelectorAll('[data-auth-tab]').forEach(b => b.onclick = () => { authTab = b.dataset.authTab; renderAuth(); });
  const email = () => (el('auEmail').value || '').trim();
  if (el('authGuest')) el('authGuest').onclick = closeAuth;
  if (authTab === 'signin') {
    el('auGo').onclick = () => run(async () => {
      if (!validEmail(email()) || !el('auPw').value) { authMessage('اكتب البريد وكلمة المرور.', 'Enter email and password.', true); return; }
      const { error } = await cloudClient.auth.signInWithPassword({ email: email(), password: el('auPw').value }); if (error) throw error;
      await refreshUser(); localStorage.setItem(SEEN_KEY, '1'); toast(bi('تم تسجيل الدخول', 'Signed in')); renderAuth();
    });
    el('auForgot').onclick = () => run(async () => {
      if (!validEmail(email())) { authMessage('اكتب بريدك أولاً.', 'Enter your email first.', true); return; }
      const keep = email();
      const { error } = await cloudClient.auth.signInWithOtp({ email: keep, options: { shouldCreateUser: false } }); if (error) throw error;
      authTab = 'code'; renderAuth(); el('auEmail').value = keep;
      authMessage('أرسلنا كوداً إلى بريدك. أدخله للدخول ثم غيّر كلمة المرور من «حسابي».', 'We emailed you a code. Enter it to sign in, then change your password in “My account”.');
    });
  }
  if (authTab === 'signup') {
    el('auGo').onclick = () => run(async () => {
      const pw = el('auPw').value;
      if (!validEmail(email())) { authMessage('بريد غير صحيح.', 'Invalid email.', true); return; }
      if (pw.length < 8) { authMessage('كلمة المرور 8 أحرف على الأقل.', 'Password must be at least 8 characters.', true); return; }
      if (pw !== el('auPw2').value) { authMessage('كلمتا المرور غير متطابقتين.', 'Passwords do not match.', true); return; }
      const { data: res, error } = await cloudClient.auth.signUp({ email: email(), password: pw, options: { data: { full_name: el('auFull').value.trim() } } });
      if (error) throw error;
      if (res?.user && Array.isArray(res.user.identities) && res.user.identities.length === 0) { authMessage('هذا البريد مسجل بالفعل. سجّل الدخول.', 'This email is already registered. Please sign in.', true); return; }
      if (res?.session) { await refreshUser(); localStorage.setItem(SEEN_KEY, '1'); toast(bi('تم إنشاء الحساب', 'Account created')); renderAuth(); }
      else authMessage('تم إنشاء الحساب. افتح بريدك واضغط رابط التأكيد ثم سجّل الدخول.', 'Account created. Open your email, tap the confirmation link, then sign in.');
    });
  }
  if (authTab === 'code') {
    el('auSend').onclick = () => run(async () => {
      if (!validEmail(email())) { authMessage('بريد غير صحيح.', 'Invalid email.', true); return; }
      const { error } = await cloudClient.auth.signInWithOtp({ email: email(), options: { shouldCreateUser: true } }); if (error) throw error;
      authMessage('تم إرسال الكود إلى بريدك.', 'Code sent to your email.'); el('auCode').focus();
    });
    el('auVerify').onclick = () => run(async () => {
      const token = el('auCode').value.trim();
      if (!validEmail(email()) || !/^\d{6,10}$/.test(token)) { authMessage('اكتب البريد والكود (أرقام فقط).', 'Enter email and the numeric code.', true); return; }
      const { error } = await cloudClient.auth.verifyOtp({ email: email(), token, type: 'email' }); if (error) throw error;
      await refreshUser(); localStorage.setItem(SEEN_KEY, '1'); toast(bi('تم تسجيل الدخول', 'Signed in')); renderAuth();
    });
  }
}
async function run(fn) {
  if (authBusy) return; authBusy = true;
  document.querySelectorAll('#authBody button').forEach(b => b.disabled = true);
  try { await fn(); } catch (err) { authErr(err); }
  finally { authBusy = false; document.querySelectorAll('#authBody button').forEach(b => b.disabled = false); }
}

/* ───────────── Wiring ───────────── */
function boot() {
  renderInterlock(); renderTools(); buildAuthModal(); updateAccountButton();
  el('accountBtn')?.addEventListener('click', () => openAuth());
  window.addEventListener('rep:languagechange', () => { renderInterlock(); renderTools(); updateAccountButton(); if (!el('authModal').hidden) renderAuth(); });
  // Re-render saved lists after the app replaces its data (import / cloud restore).
  const origInit = window.init;
  if (typeof origInit === 'function') window.init = function () { const r = origInit.apply(this, arguments); renderInterlock(); return r; };
  const origCloud = window.initCloud;
  if (typeof origCloud === 'function') window.initCloud = function () { const r = origCloud.apply(this, arguments); hookAuth(); return r; };
  hookAuth();
  window.addEventListener('online', () => setTimeout(hookAuth, 400));
  if (cfg().requireAccount) setTimeout(async () => { await refreshUser(); if (!authUser) openAuth('signin'); }, 700);
  const needPrompt = cfg().supabaseUrl && cfg().supabaseKey && (cfg().requireAccount || !localStorage.getItem(SEEN_KEY));
  if (needPrompt) setTimeout(async () => { await refreshUser(); if (!authUser && cloudReady()) openAuth('signup'); }, 900);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
