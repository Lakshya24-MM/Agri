import { t, getLang, setLang } from './i18n.js';

// ---------- tiny helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
class Raw { constructor(s) { this.s = s; } }
const raw = (s) => new Raw(s);
const part = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : esc(v));
const html = (strs, ...vals) => new Raw(strs.reduce((o, s, i) => o + s + (i < vals.length ? part(vals[i]) : ''), ''));
const inr = (n) => '₹' + Number(n ?? 0).toLocaleString('en-IN');
const $ = (sel, el = document) => el.querySelector(sel);
const app = $('#app');

let user = null;
let token = localStorage.getItem('token');
let meta = { districts: [], categories: [], fpos: [] };

function toast(msg, isErr = false) {
  const el = $('#toast');
  el.textContent = msg; el.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => (el.className = ''), 3200);
}

async function api(method, url, body) {
  const res = await fetch('/api' + url, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) { logout(false); }
  if (!res.ok) throw new Error(data.error || t('error'));
  return data;
}
const GET = (u) => api('GET', u), POST = (u, b = {}) => api('POST', u, b);

function setSession(res) { token = res.token; user = res.user; localStorage.setItem('token', token); }
function logout(go = true) { token = null; user = null; localStorage.removeItem('token'); renderNav(); if (go) location.hash = '#/'; }

// ---------- reusable UI ----------
const opts = (list, sel, labelFn = (x) => x) => list.map((x) => html`<option value="${x}" ${x === sel ? raw('selected') : ''}>${labelFn(x)}</option>`);
const badge = (cls, text) => html`<span class="badge ${cls}">${text}</span>`;
const statusBadge = (s) => badge('status-' + s, t('s_' + s));
const stars = (n) => (n ? `⭐ ${n}` : '');
const initial = (name) => String(name || '?').trim().charAt(0).toUpperCase();
const addDays = (base, n) => new Date(Date.parse(base) + n * 86400000).toISOString().slice(0, 10);
const today = () => new Date().toISOString().slice(0, 10);

const svg = (d) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  home: svg('<path d="M3 10.5L12 3l9 7.5V20a1.5 1.5 0 01-1.5 1.5H4.5A1.5 1.5 0 013 20z"/><path d="M9 21v-6.5h6V21"/>'),
  browse: svg('<rect x="3" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8"/>'),
  compare: svg('<path d="M7 8h13l-3.5-3.5M17 16H4l3.5 3.5"/>'),
  listings: svg('<path d="M3 7.5l9-4.5 9 4.5v9l-9 4.5-9-4.5z"/><path d="M3 7.5l9 4.5 9-4.5M12 12v9"/>'),
  bookings: svg('<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  admin: svg('<path d="M12 3l8 3v6c0 4.8-3.4 8-8 9-4.6-1-8-4.2-8-9V6z"/><path d="M9 12l2 2 4-4"/>'),
  login: svg('<path d="M15 3h3.5A2.5 2.5 0 0121 5.5v13a2.5 2.5 0 01-2.5 2.5H15M10 16.5l4.5-4.5L10 7.5M14.5 12H3"/>'),
  register: svg('<circle cx="9" cy="8" r="4"/><path d="M2 21c0-3.8 3-6 7-6s7 2.2 7 6M19 8v6M16 11h6"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-3.8 3.6-6 8-6s8 2.2 8 6"/>'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5"/>'),
  pin: svg('<path d="M12 21s-6-5.2-6-10a6 6 0 1112 0c0 4.8-6 10-6 10z"/><circle cx="12" cy="11" r="2"/>'),
  filter: svg('<path d="M4 6.5h16M7 12h10M10 17.5h4"/>'),
};

const CAT = {
  Tractor: [128, '🚜'], Harvester: [42, '🌾'], Rotavator: [28, '⚙️'], Sprayer: [168, '🧴'],
  'Seed Drill': [96, '🌱'], Thresher: [36, '🌽'], Drone: [204, '🛸'], 'Irrigation Pump': [196, '💧'],
};
const hue = (c) => (CAT[c] ? CAT[c][0] : 135);
const catIcon = (c) => (CAT[c] ? CAT[c][1] : '🚜');
const modeLabel = (m) => t(m === 'both' ? 'mode_both' : m === 'buy' ? 'mode_buy' : 'mode_rent');

// Crisp self-hosted SVG landscape illustrations per equipment category (CSP-safe, offline-ready)
function artSvg(cat) {
  const shapes = {
    Tractor: `
      <rect x="0" y="148" width="400" height="62" fill="#7c6340" opacity=".28"/>
      <path d="M0 154 Q100 144 220 152 T400 148 L400 210 L0 210 Z" fill="#3a6b35" opacity=".32"/>
      <g transform="translate(105,46)">
        <rect x="42" y="34" width="88" height="44" rx="6" fill="#c83228"/>
        <rect x="116" y="14" width="46" height="64" rx="6" fill="#a8271f"/>
        <rect x="122" y="21" width="32" height="26" rx="3" fill="#dcebf7" opacity=".88"/>
        <rect x="55" y="14" width="8" height="22" rx="2" fill="#374151"/>
        <rect x="46" y="46" width="60" height="8" rx="2" fill="#e5e7eb"/>
        <circle cx="136" cy="88" r="32" fill="#1f2937"/><circle cx="136" cy="88" r="16" fill="#d1d5db"/><circle cx="136" cy="88" r="6" fill="#4b5563"/>
        <circle cx="52" cy="96" r="20" fill="#1f2937"/><circle cx="52" cy="96" r="10" fill="#d1d5db"/><circle cx="52" cy="96" r="4" fill="#4b5563"/>
      </g>`,
    Harvester: `
      <rect x="0" y="145" width="400" height="65" fill="#d4a746" opacity=".35"/>
      <g transform="translate(76,42)">
        <rect x="70" y="24" width="128" height="58" rx="8" fill="#eab308"/>
        <rect x="64" y="16" width="48" height="42" rx="6" fill="#1e293b"/>
        <rect x="70" y="22" width="36" height="26" rx="3" fill="#bae6fd" opacity=".85"/>
        <path d="M16 74 L68 58 L68 92 L16 92 Z" fill="#ca8a04"/>
        <circle cx="24" cy="83" r="16" fill="#dc2626" opacity=".85"/>
        <circle cx="102" cy="94" r="22" fill="#1f2937"/><circle cx="102" cy="94" r="10" fill="#facc15"/>
        <circle cx="176" cy="98" r="16" fill="#1f2937"/><circle cx="176" cy="98" r="7" fill="#facc15"/>
      </g>`,
    Rotavator: `
      <rect x="0" y="146" width="400" height="64" fill="#6b5134" opacity=".35"/>
      <g transform="translate(92,58)">
        <rect x="28" y="22" width="150" height="26" rx="5" fill="#1d4ed8"/>
        <rect x="14" y="42" width="178" height="32" rx="8" fill="#ea580c"/>
        <path d="M90 22 L106 2 L122 22" fill="none" stroke="#374151" stroke-width="6" stroke-linecap="round"/>
        <circle cx="48" cy="78" r="15" fill="#374151"/><circle cx="90" cy="78" r="15" fill="#374151"/>
        <circle cx="132" cy="78" r="15" fill="#374151"/><circle cx="172" cy="78" r="15" fill="#374151"/>
      </g>`,
    'Seed Drill': `
      <rect x="0" y="146" width="400" height="64" fill="#6b5134" opacity=".3"/>
      <g transform="translate(88,48)">
        <rect x="18" y="42" width="188" height="12" rx="4" fill="#15803d"/>
        <rect x="26" y="14" width="32" height="32" rx="4" fill="#f8fafc" stroke="#475569" stroke-width="2"/>
        <rect x="68" y="14" width="32" height="32" rx="4" fill="#f8fafc" stroke="#475569" stroke-width="2"/>
        <rect x="110" y="14" width="32" height="32" rx="4" fill="#f8fafc" stroke="#475569" stroke-width="2"/>
        <rect x="152" y="14" width="32" height="32" rx="4" fill="#f8fafc" stroke="#475569" stroke-width="2"/>
        <path d="M42 54 L38 92 M84 54 L80 92 M126 54 L122 92 M168 54 L164 92" stroke="#1e293b" stroke-width="5" stroke-linecap="round"/>
        <circle cx="16" cy="76" r="18" fill="#1f2937"/><circle cx="206" cy="76" r="18" fill="#1f2937"/>
      </g>`,
    Drone: `
      <path d="M0 156 Q160 132 400 152 L400 210 L0 210 Z" fill="#166534" opacity=".28"/>
      <g transform="translate(110,48)">
        <line x1="18" y1="24" x2="162" y2="24" stroke="#1e293b" stroke-width="6" stroke-linecap="round"/>
        <ellipse cx="26" cy="18" rx="28" ry="4" fill="#475569"/><ellipse cx="154" cy="18" rx="28" ry="4" fill="#475569"/>
        <rect x="62" y="16" width="56" height="28" rx="10" fill="#0284c7"/>
        <rect x="72" y="44" width="36" height="26" rx="6" fill="#e2e8f0" stroke="#64748b" stroke-width="2"/>
        <path d="M62 44 L48 76 M118 44 L132 76" stroke="#334155" stroke-width="4" stroke-linecap="round"/>
        <circle cx="72" cy="86" r="3" fill="#38bdf8"/><circle cx="90" cy="92" r="3" fill="#38bdf8"/><circle cx="108" cy="86" r="3" fill="#38bdf8"/>
      </g>`,
    Thresher: `
      <rect x="0" y="146" width="400" height="64" fill="#ca8a04" opacity=".24"/>
      <g transform="translate(100,48)">
        <rect x="34" y="24" width="128" height="58" rx="8" fill="#15803d"/>
        <path d="M10 18 L52 18 L52 44 L22 44 Z" fill="#dc2626"/>
        <rect x="134" y="8" width="24" height="32" rx="4" fill="#eab308"/>
        <circle cx="62" cy="90" r="18" fill="#1f2937"/><circle cx="62" cy="90" r="8" fill="#cbd5e1"/>
        <circle cx="136" cy="90" r="18" fill="#1f2937"/><circle cx="136" cy="90" r="8" fill="#cbd5e1"/>
      </g>`,
    'Irrigation Pump': `
      <rect x="0" y="148" width="400" height="62" fill="#0284c7" opacity=".2"/>
      <g transform="translate(116,56)">
        <rect x="26" y="34" width="96" height="48" rx="8" fill="#0369a1"/>
        <circle cx="52" cy="58" r="20" fill="#0f172a"/><circle cx="52" cy="58" r="9" fill="#38bdf8"/>
        <path d="M122 44 L168 44 L168 20" fill="none" stroke="#475569" stroke-width="10" stroke-linecap="round"/>
        <path d="M174 22 Q194 34 188 64" fill="none" stroke="#38bdf8" stroke-width="6" stroke-dasharray="6 6" stroke-linecap="round"/>
        <rect x="18" y="82" width="114" height="8" rx="4" fill="#334155"/>
      </g>`,
    Sprayer: `
      <rect x="0" y="150" width="400" height="60" fill="#16a34a" opacity=".22"/>
      <g transform="translate(136,44)">
        <rect x="34" y="16" width="60" height="82" rx="14" fill="#eab308"/>
        <rect x="48" y="4" width="32" height="14" rx="4" fill="#1e293b"/>
        <rect x="44" y="34" width="40" height="24" rx="4" fill="#0f172a" opacity=".18"/>
        <path d="M94 56 L130 36 L146 36" fill="none" stroke="#334155" stroke-width="5" stroke-linecap="round"/>
        <circle cx="152" cy="36" r="5" fill="#16a34a"/>
      </g>`,
  };
  const body = shapes[cat] || shapes.Tractor;
  return `<svg class="art" viewBox="0 0 400 210" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <circle cx="330" cy="42" r="24" fill="#fff" opacity=".45"/>
    <path d="M0 148 Q120 120 260 142 T400 134 L400 210 L0 210 Z" fill="#fff" opacity=".24"/>
    ${body}
  </svg>`;
}

function equipCard(e) {
  const canRent = e.mode !== 'buy';
  const canBuy = e.mode !== 'rent' && e.buy_price > 0;
  return html`<article class="card eq-card" style="--h:${hue(e.category)}">
    <div class="eq-media">
      <a href="#/equipment/${e.id}" style="display:block;width:100%;height:100%" aria-label="${e.title}">${raw(artSvg(e.category))}</a>
      <div class="eq-pills">
        <span class="pill ${e.mode === 'buy' ? 'buy' : ''}">${modeLabel(e.mode)}</span>
        ${e.owner_fleet_partner ? html`<span class="pill fleet">${t('fleet_badge')}</span>` : ''}
        ${e.gps_enabled ? html`<span class="pill gps">GPS</span>` : ''}
      </div>
      <label class="cmp-box" title="${t('compare_pick')}">
        <input type="checkbox" data-act="cmp" data-id="${e.id}" ${compareSet.has(e.id) ? raw('checked') : ''} aria-label="${t('compare_pick')}: ${e.title}">
        <span></span>
      </label>
    </div>
    <div class="eq-body">
      <div class="eq-meta">
        <span>${e.category} · ${t(e.tech_level)}</span>
        <span style="display:inline-flex;align-items:center;gap:4px">${raw(ICON.pin)} ${e.district}</span>
      </div>
      <h3 class="eq-title"><a href="#/equipment/${e.id}">${e.title}</a></h3>
      <p class="eq-desc">${e.description || `${e.owner_name}`}</p>
      <div class="eq-foot">
        <div class="eq-prices">
          ${canRent ? html`<div class="eq-price"><small>${t('daily_rent_lbl')}</small><b>${inr(e.rent_per_day)} <span>${t('per_day')}</span></b></div>` : ''}
          ${canBuy ? html`<div class="eq-price sale"><small>${t('buy_price')}</small><b>${inr(e.buy_price)}</b></div>` : ''}
        </div>
        <div class="eq-btns">
          ${canRent ? html`<a class="btn sm" href="#/equipment/${e.id}?intent=rent">${t('rent_now')}</a>` : ''}
          ${canBuy ? html`<a class="btn sm amber" href="#/equipment/${e.id}?intent=buy">${t('buy_now')}</a>` : ''}
          <a class="btn sm ghost" href="#/equipment/${e.id}">${t('view_details')}</a>
        </div>
      </div>
    </div>
  </article>`;
}

const empty = (icon, text, cta) => html`<div class="card empty"><span class="big">${icon}</span><p>${text}</p>${cta || ''}</div>`;
const skeleton = () => '<div class="container" style="margin-top:24px"><div class="grid sm">' + '<div class="sk"></div>'.repeat(3) + '</div></div>';

function ask(title, fields = [], okLabel = t('save')) {
  const dlg = $('#dlg');
  return new Promise((resolve) => {
    const control = (f) => {
      const id = 'f_' + f.name, req = f.required ? raw('required') : '';
      if (f.type === 'textarea') return html`<textarea id="${id}" name="${f.name}" rows="3" ${req}>${f.value ?? ''}</textarea>`;
      if (f.type === 'select') return html`<select id="${id}" name="${f.name}">${f.options.map(([v, l]) => html`<option value="${v}" ${String(v) === String(f.value) ? raw('selected') : ''}>${l}</option>`)}</select>`;
      return html`<input id="${id}" name="${f.name}" type="${f.type || 'text'}" value="${f.value ?? ''}" ${f.min != null ? raw(`min="${Number(f.min)}"`) : ''} ${req}>`;
    };
    dlg.innerHTML = html`<form><h2>${title}</h2>
      ${fields.map((f) => html`<label for="f_${f.name}">${f.label}</label>${control(f)}`)}
      <div class="actions"><button type="button" class="ghost" data-x>${t('cancel')}</button><button>${okLabel}</button></div></form>`.s;
    let done = false;
    const finish = (v) => { if (done) return; done = true; if (dlg.open) dlg.close(); resolve(v); };
    const form = dlg.querySelector('form');
    form.addEventListener('submit', (e) => { e.preventDefault(); finish(Object.fromEntries(new FormData(form))); });
    dlg.querySelector('[data-x]').addEventListener('click', () => finish(null));
    dlg.oncancel = () => finish(null);
    dlg.onclick = (e) => { if (e.target === dlg) finish(null); };
    dlg.showModal();
    dlg.querySelector('input,textarea,select,button:not([data-x])')?.focus();
  });
}

const compareSet = new Set(JSON.parse(localStorage.getItem('cmp') || '[]'));
const saveCmp = () => localStorage.setItem('cmp', JSON.stringify([...compareSet]));

function renderTray() {
  const tray = $('#tray'), n = compareSet.size;
  if (!n || location.hash.startsWith('#/compare')) { tray.hidden = true; return; }
  tray.hidden = false;
  tray.innerHTML = html`<div class="tray-in">
    <div class="tray-txt"><b>${n} ${t('selected')}</b><span>${t('choose_up_to_3')}</span></div>
    <div class="tray-btns">
      <button class="sm ghost" data-act="cmpClear">✕ ${t('clear')}</button>
      <button class="sm" data-act="goCompare" ${n < 2 ? raw('disabled title="' + esc(t('compare_hint')) + '"') : ''}>${t('compare_now')} →</button>
    </div>
  </div>`.s;
}

// ---------- catalog state & 2-column marketplace renderer ----------
const F = { q: '', cat: '', district: '', tech: '', mode: '', max: null, sort: 'newest' };
let ALL = [], MAX_RENT = 6500;
function parseF(q) {
  F.q = q.get('q') || '';
  F.cat = q.get('cats') || q.get('category') || '';
  F.district = q.get('districts') || q.get('district') || '';
  F.tech = q.get('tech') || '';
  F.mode = ['rent', 'buy'].includes(q.get('mode')) ? q.get('mode') : '';
  F.max = q.get('max') ? +q.get('max') : null;
  F.sort = q.get('sort') || 'newest';
}
function matches(e) {
  const s = F.q.trim().toLowerCase();
  if (s && !`${e.title} ${e.category} ${e.district} ${e.description || ''}`.toLowerCase().includes(s)) return false;
  if (F.cat && e.category !== F.cat) return false;
  if (F.district && e.district !== F.district) return false;
  if (F.tech && e.tech_level !== F.tech) return false;
  if (F.mode === 'rent' && e.mode === 'buy') return false;
  if (F.mode === 'buy' && (e.mode === 'rent' || !e.buy_price)) return false;
  if (F.mode !== 'buy' && e.mode !== 'buy' && F.max != null && F.max < MAX_RENT && e.rent_per_day > F.max) return false;
  return true;
}
const itemPrice = (e) => (F.mode === 'buy' ? (e.buy_price || 0) : e.mode === 'buy' ? e.buy_price : e.rent_per_day);
function sortList(l) {
  const a = [...l];
  if (F.sort === 'price_asc') a.sort((x, y) => itemPrice(x) - itemPrice(y));
  else if (F.sort === 'price_desc') a.sort((x, y) => itemPrice(y) - itemPrice(x));
  else if (F.sort === 'buy_asc') a.sort((x, y) => (x.buy_price || 1e12) - (y.buy_price || 1e12));
  else if (F.sort === 'rating') a.sort((x, y) => (y.avg_rating || 0) - (x.avg_rating || 0));
  else a.sort((x, y) => y.id - x.id);
  return a;
}
function renderResults() {
  const list = sortList(ALL.filter(matches));
  const resEl = $('#results'), cntEl = $('#shown');
  if (resEl) {
    resEl.innerHTML = (list.length
      ? html`<div class="grid eq-grid">${list.map(equipCard)}</div>`
      : empty('🔎', t('no_results'), html`<button class="ghost" data-act="resetFilters">${t('clear_all')}</button>`)).s;
  }
  if (cntEl) cntEl.textContent = `${list.length} ${t('listings_count')}`;
  document.querySelectorAll('[data-act="modeSeg"]').forEach((b) => b.classList.toggle('on', b.dataset.v === F.mode));
  const bw = $('#budget-wrap'); if (bw) bw.hidden = F.mode === 'buy';
  const bl = $('#budget-val'); if (bl) bl.textContent = F.max != null && F.max < MAX_RENT ? inr(F.max) : t('no_limit');
}

function catalogSection() {
  const rentCap = ALL.filter((e) => e.mode !== 'buy').map((e) => e.rent_per_day);
  MAX_RENT = rentCap.length ? Math.ceil(Math.max(...rentCap) / 500) * 500 : 6500;
  const sliderVal = F.max != null && F.max < MAX_RENT ? F.max : MAX_RENT;
  const modes = [['', t('all')], ['rent', t('for_rent')], ['buy', t('for_sale')]];

  return html`<section class="container" id="equipment">
    <div class="catalog-head">
      <div>
        <span class="eyebrow">${t('browse_eyebrow')}</span>
        <h2>${t('browse_heading')}</h2>
        <span class="muted" id="shown">${ALL.length} ${t('listings_count')}</span>
      </div>
      <div class="catalog-sort">
        <button type="button" class="btn sm ghost mobile-filter-btn" data-act="toggleFilterPanel">${raw(ICON.filter)} ${t('filters')}</button>
        <select data-f="sort" aria-label="Sort">
          <option value="newest">${t('sort_new')}</option>
          <option value="price_asc" ${F.sort === 'price_asc' ? raw('selected') : ''}>${t('sort_price')}</option>
          <option value="price_desc" ${F.sort === 'price_desc' ? raw('selected') : ''}>${t('sort_price_desc')}</option>
          <option value="buy_asc" ${F.sort === 'buy_asc' ? raw('selected') : ''}>${t('sort_buy')}</option>
          <option value="rating" ${F.sort === 'rating' ? raw('selected') : ''}>${t('sort_rating')}</option>
        </select>
        ${user?.role === 'owner' ? html`<a class="btn sm" href="#/listings">+ ${t('add_equipment')}</a>` : ''}
      </div>
    </div>

    <div class="catalog-layout">
      <aside class="filter-aside" id="filter-aside">
        <div class="filter-top">
          <div><small>${t('refine_kicker')}</small><h3>${t('refine_search')}</h3></div>
          <button type="button" class="clear-link" data-act="resetFilters">${t('clear_all')}</button>
        </div>

        <div class="filter-group">
          <label>${t('availability')}</label>
          <div class="seg" role="tablist">
            ${modes.map(([v, l]) => html`<button type="button" class="${F.mode === v ? 'on' : ''}" data-act="modeSeg" data-v="${v}">${l}</button>`)}
          </div>
        </div>

        <div class="filter-group">
          <label for="f-dist">${t('district')}</label>
          <select id="f-dist" data-f="district"><option value="">${t('all_districts')}</option>${opts(meta.districts, F.district)}</select>
        </div>

        <div class="filter-group">
          <label for="f-cat">${t('eq_type')}</label>
          <select id="f-cat" data-f="cat"><option value="">${t('all_categories')}</option>${opts(meta.categories, F.cat)}</select>
        </div>

        <div class="filter-group">
          <label for="f-tech">${t('tech')}</label>
          <select id="f-tech" data-f="tech">
            <option value="">${t('any_level')}</option>
            <option value="basic" ${F.tech === 'basic' ? raw('selected') : ''}>${t('basic')}</option>
            <option value="advanced" ${F.tech === 'advanced' ? raw('selected') : ''}>${t('advanced')}</option>
          </select>
        </div>

        <div class="filter-group" id="budget-wrap" ${F.mode === 'buy' ? raw('hidden') : ''}>
          <div class="budget-head"><b>${t('budget_up_to')}</b><span id="budget-val">${F.max != null && F.max < MAX_RENT ? inr(F.max) : t('no_limit')}</span></div>
          <input class="slider" type="range" data-f="max" min="0" max="${MAX_RENT}" step="100" value="${sliderVal}" aria-label="${t('budget_up_to')}">
          <div class="budget-scale"><span>₹0</span><span>${inr(MAX_RENT)}+</span></div>
        </div>

        <p class="filter-note">${t('filter_note')}</p>
      </aside>

      <div id="results"></div>
    </div>
  </section>`;
}

// ---------- views ----------
const views = {};

views.home = async () => {
  const featured = await GET('/equipment?sort=rating');
  const buyCapable = featured.filter((e) => e.mode !== 'rent' && e.buy_price > 0).length;
  const catCounts = Object.fromEntries(meta.categories.map((c) => [c, featured.filter((e) => e.category === c).length]));
  const heroArt = `<svg viewBox="0 0 1200 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path d="M0 310 Q320 265 650 300 T1200 280 L1200 420 L0 420 Z" fill="#173d1e"/>
    <g transform="translate(650,70)">
      <rect x="60" y="70" width="210" height="105" rx="14" fill="#c83228"/>
      <rect x="235" y="20" width="108" height="155" rx="14" fill="#9c221b"/>
      <rect x="252" y="38" width="76" height="62" rx="6" fill="#d9eefc" opacity=".82"/>
      <rect x="92" y="24" width="16" height="48" rx="4" fill="#222a24"/>
      <circle cx="285" cy="195" r="76" fill="#18201a"/><circle cx="285" cy="195" r="38" fill="#cbd5d0"/>
      <circle cx="88" cy="216" r="46" fill="#18201a"/><circle cx="88" cy="216" r="22" fill="#cbd5d0"/>
    </g>
  </svg>`;

  return html`
  <section class="hero-wrap">
    <div class="hero-art">${raw(heroArt)}</div>
    <div class="hero-in">
      <p class="hero-kicker">${t('brand_sub')}</p>
      <h1>${t('hero_title')}</h1>
      <p class="hero-sub">${t('hero_sub')}</p>
      <form class="searchbar" data-form="search" role="search">
        <span class="search-ic">${raw(ICON.search)}</span>
        <input name="q" placeholder="${t('search_ph')}" aria-label="${t('search')}">
        <select name="mode" aria-label="${t('availability')}">
          <option value="">${t('any_mode')}</option>
          <option value="rent">${t('for_rent')}</option>
          <option value="buy">${t('for_sale')}</option>
        </select>
        <button>🔍 ${t('search')}</button>
      </form>
      <div class="hero-actions">
        <a class="btn hero-cta" href="#/browse">${raw(ICON.browse)} ${t('browse')} →</a>
        <a class="btn hero-ghost" href="#/compare">${raw(ICON.compare)} ${t('open_compare')}</a>
      </div>
      <div class="hero-stats">
        <div class="hero-stat"><b>${featured.length}</b> ${t('stat_machines')}</div>
        <div class="hero-stat"><b>${buyCapable}</b> ${t('stat_rent_buy')}</div>
        <div class="hero-stat"><b>${meta.districts.length}</b> ${t('stat_districts')}</div>
      </div>
    </div>
  </section>

  <div class="container">
    <div class="sec-title"><h2>${t('cats_title')}</h2><a href="#/browse">${t('browse_all')} →</a></div>
    <div class="cats">${meta.categories.map((c) => {
      const n = catCounts[c] || 0;
      return html`<a class="cat" style="--h:${hue(c)}" href="#/browse?cats=${encodeURIComponent(c)}"><span class="ic-w">${catIcon(c)}</span>${c}<small>${n} ${n === 1 && getLang() === 'en' ? 'machine' : t('results')}</small></a>`;
    })}</div>

    <div class="cmp-banner">
      <div>
        <h3>${t('compare_banner_t')}</h3>
        <p>${t('compare_banner_s')}</p>
      </div>
      <a class="btn" href="#/compare">${raw(ICON.compare)} ${t('open_compare')} →</a>
    </div>

    <div class="sec-title"><h2>${t('featured_title')}</h2><a class="btn sm ghost" href="#/browse">${t('browse_all')} →</a></div>
    <div class="grid eq-grid">${featured.slice(0, 4).map(equipCard)}</div>

    <div class="sec-title"><h2>${t('how_title')}</h2></div>
    <div class="grid sm">
      ${[['🔍', 1], ['🚜', 2], ['🤝', 3]].map(([ic, i]) => html`<div class="card feature"><div class="ic">${ic}</div><div><h3>${i}. ${t(`how${i}_t`)}</h3><p class="muted">${t('how' + i)}</p></div></div>`)}
    </div>
    <div class="grid sm" style="margin-top:16px">
      ${[['💰', 1], ['🚀', 2], ['🔒', 3]].map(([ic, i]) => html`<div class="card feature"><div class="ic" style="background:var(--lime-l)">${ic}</div><div><h3>${t(`why${i}_t`)}</h3><p class="muted">${t('why' + i)}</p></div></div>`)}
    </div>

    <div class="home-cta">
      <div>
        <h2>${t('cta_ready_t')}</h2>
        <p>${t('cta_ready_s')}</p>
      </div>
      <a class="btn hero-cta" href="#/browse">${raw(ICON.browse)} ${t('browse')} →</a>
    </div>
  </div>`;
};

views.browse = async (_, q) => {
  ALL = await GET('/equipment');
  parseF(q);
  setTimeout(renderResults, 0);
  return html`<div style="padding-top:20px">${catalogSection()}</div>`;
};

// ----- equipment detail with Rent & Buy switcher -----
let detailBuyFee = 150;
views.equipment = async ([id], q) => {
  const e = await GET('/equipment/' + id);
  const canRent = e.mode !== 'buy';
  const canBuy = e.mode !== 'rent' && e.buy_price > 0;
  let bQuote = null;
  if (canBuy) {
    try { bQuote = await GET(`/quote?equipment_id=${e.id}&type=buy`); detailBuyFee = bQuote.platform_fee; } catch { /* ignore */ }
  }
  const intent = (!canRent && canBuy) ? 'buy' : (q.get('intent') === 'buy' && canBuy) ? 'buy' : 'rent';
  const spec = (label, val) => (val ? html`<div class="spec"><small>${label}</small><b>${val}</b></div>` : '');
  const estEmi = canBuy ? Math.round(e.buy_price / 12) : 0;

  return html`<div class="container">
  <div class="crumbs">
    <a href="#/browse">← ${t('browse')}</a>
    <label class="cmp-box" style="position:static;width:auto;padding:4px 10px;gap:8px;display:inline-flex">
      <input type="checkbox" data-act="cmp" data-id="${e.id}" ${compareSet.has(e.id) ? raw('checked') : ''}>
      <span></span><em style="font-style:normal;font-size:.82rem;font-weight:600">${t('compare_pick')}</em>
    </label>
  </div>
  <div class="split">
    <section class="card" style="--h:${hue(e.category)}">
      <div class="detail-media">
        ${raw(artSvg(e.category))}
        <div class="eq-pills">
          <span class="pill ${e.mode === 'buy' ? 'buy' : ''}">${modeLabel(e.mode)}</span>
          ${e.owner_fleet_partner ? html`<span class="pill fleet">${t('fleet_badge')}</span>` : ''}
        </div>
      </div>
      <h1>${e.title}</h1>
      <div class="chips">
        ${badge('plain', e.category)}
        ${badge('lime', t(e.tech_level))}
        ${e.gps_enabled ? badge('gps', '📍 GPS + geofence') : ''}
      </div>
      <p>${e.description}</p>
      <div class="specs">
        ${canRent ? spec(t('daily_rent_lbl'), inr(e.rent_per_day) + ' ' + t('per_day')) : ''}
        ${canBuy ? spec(t('buy_price'), inr(e.buy_price)) : ''}
        ${spec(t('district'), '📍 ' + e.district)}
        ${spec(t('owner_label'), e.owner_name)}
        ${spec(t('rating'), e.avg_rating ? `${stars(e.avg_rating)} (${e.completed_rentals} ${t('rentals')})` : `${e.completed_rentals} ${t('rentals')}`)}
        ${canRent ? spec(t('deposit'), inr(e.deposit)) : ''}
        ${spec(t('serial'), e.serial_no)}
      </div>
      ${e.booked.length ? html`<h3>❌ ${t('booked_dates')}</h3><div class="booked-list">${e.booked.map((b) => badge('warn', b.start_date + ' → ' + b.end_date))}</div>` : ''}
      <h2>${t('reviews')}</h2>
      ${e.reviews.length ? e.reviews.map((r) => html`<div class="review"><div class="avatar">${initial(r.farmer_name)}</div><div><b>${r.farmer_name}</b> <span class="rate">${'⭐'.repeat(r.rating)}</span><p>${r.review}</p></div></div>`) : html`<p class="muted">${t('no_reviews')}</p>`}
    </section>

    <aside class="card sticky">
      ${canRent && canBuy ? html`
        <div class="mode-switch" role="tablist">
          <button type="button" class="${intent === 'rent' ? 'on' : ''}" data-act="detailMode" data-mode="rent">${t('rent_opt')}</button>
          <button type="button" class="buy-tab ${intent === 'buy' ? 'on' : ''}" data-act="detailMode" data-mode="buy">${t('buy_opt')}</button>
        </div>` : ''}

      ${canRent ? html`
      <div id="panel-rent" ${intent !== 'rent' ? raw('hidden') : ''}>
        <div class="price">${inr(e.rent_per_day)}<small>${t('per_day')}</small></div>
        <form data-form="book" data-id="${e.id}">
          <div class="dur-chips">
            <span class="muted" style="font-size:.78rem;align-self:center">${t('quick_days')}:</span>
            ${[1, 3, 7].map((d) => html`<button type="button" data-act="quickDays" data-days="${d}">${d === 1 && getLang() === 'en' ? '1 day' : `${d} ${t('days')}`}</button>`)}
          </div>
          <div class="row">
            <div><label for="sd">${t('start')}</label><input id="sd" type="date" name="start_date" min="${today()}" required></div>
            <div><label for="ed">${t('end')}</label><input id="ed" type="date" name="end_date" min="${today()}" required></div>
          </div>
          <label for="ful">${t('fulfilment')}</label>
          <select id="ful" name="fulfilment"><option value="pickup">${t('pickup')}</option><option value="delivery">${t('delivery')}</option></select>
          <div class="quote" id="quote"></div>
          <button class="block" style="margin-top:14px">${t('book_now')}</button>
        </form>
      </div>` : ''}

      ${canBuy ? html`
      <div id="panel-buy" ${intent !== 'buy' ? raw('hidden') : ''}>
        <div class="price" style="color:var(--amber-d)">${inr(e.buy_price)}<small>${t('emi_hint')}: ${inr(estEmi)}/mo</small></div>
        <form data-form="buy" data-id="${e.id}">
          <label for="bd">${t('preferred_date')}</label>
          <input id="bd" type="date" name="start_date" min="${today()}" value="${today()}" required>
          <label for="bful">${t('fulfilment')}</label>
          <select id="bful" name="fulfilment"><option value="pickup">${t('pickup')}</option><option value="delivery">${t('delivery')}</option></select>
          <div class="quote">
            <div><span>${t('machine_price')}</span><span>${inr(e.buy_price)}</span></div>
            <div><span>${t('deposit')}</span><span>${inr(0)}</span></div>
            <div><span>${t('platform_fee')}</span><span>${inr(bQuote ? bQuote.platform_fee : detailBuyFee)}</span></div>
            <div class="total"><span>${t('total_due')}</span><span>${inr(bQuote ? bQuote.total_due : e.buy_price + detailBuyFee)}</span></div>
          </div>
          <p class="notice ok" style="margin-bottom:0">${t('buy_note')}</p>
          <button class="block amber" style="margin-top:14px">${t('request_buy')}</button>
        </form>
      </div>` : ''}

      ${!user ? html`<p class="notice">${t('need_login')} <a href="#/login">${t('login')}</a></p>` : ''}
      ${user && user.verified !== 1 ? html`<p class="notice">${t('verify_pending')}</p>` : ''}
    </aside>
  </div></div>`;
};

// ----- dedicated interactive Compare Equipment page -----
let CMP_ALL = [];
let CMP_ITEMS = [];
function calcCardsHtml(days) {
  const d = Math.max(1, Math.min(365, Number(days) || 25));
  return CMP_ITEMS.map((e) => {
    const canRent = e.mode !== 'buy';
    const canBuy = e.mode !== 'rent' && e.buy_price > 0;
    const annualRent = canRent ? d * e.rent_per_day : null;
    let verdict = '', pct = 0;
    if (canRent && canBuy) {
      const diff = Math.abs(annualRent - e.buy_price);
      verdict = annualRent > e.buy_price
        ? html`<span class="badge buy">${t('buy_better')} (${inr(diff)})</span>`
        : html`<span class="badge">${t('rent_better')} (${inr(diff)})</span>`;
      pct = Math.min(100, Math.round((annualRent / e.buy_price) * 100));
    } else if (canRent) {
      verdict = html`<span class="badge">${t('mode_rent')}</span>`;
      pct = 100;
    } else {
      verdict = html`<span class="badge buy">${t('mode_buy')}</span>`;
      pct = 100;
    }
    return html`<div class="calc-item">
      <strong>${e.emoji} ${e.title}</strong>
      ${canRent ? html`<div class="muted">${t('rent_for_days')} (${d} ${t('days')}): <b>${inr(annualRent)}</b></div>` : ''}
      ${canBuy ? html`<div class="muted">${t('buy_price')}: <b>${inr(e.buy_price)}</b></div>` : ''}
      ${canRent && canBuy ? html`<div class="calc-bar"><i style="width:${pct}%"></i></div>` : ''}
      <div>${verdict}</div>
    </div>`;
  });
}

views.compare = async (_, q) => {
  CMP_ALL = await GET('/equipment');
  if (q.get('ids')) {
    const fromQ = q.get('ids').split(',').map(Number).filter(Boolean).slice(0, 3);
    if (fromQ.length) { compareSet.clear(); fromQ.forEach((id) => compareSet.add(id)); saveCmp(); }
  }
  const validIds = new Set(CMP_ALL.map((e) => e.id));
  const ids = [...compareSet].filter((id) => validIds.has(id)).slice(0, 3);
  if (ids.length !== compareSet.size) { compareSet.clear(); ids.forEach((id) => compareSet.add(id)); saveCmp(); }

  const slotSelect = (slotIdx) => {
    const cur = ids[slotIdx] || '';
    return html`<div class="cmp-slot ${cur ? 'filled' : ''}">
      <div class="cmp-slot-head">
        <span>${t('slot_label')} ${slotIdx + 1}</span>
        ${cur ? html`<button type="button" class="sm ghost" style="min-height:24px;padding:2px 8px;font-size:.75rem" data-act="cmpRemove" data-id="${cur}">✕</button>` : ''}
      </div>
      <select data-act="cmpSlot" data-slot="${slotIdx}" aria-label="${t('slot_label')} ${slotIdx + 1}">
        <option value="">${t('pick_machine')}</option>
        ${CMP_ALL.map((e) => html`<option value="${e.id}" ${e.id === cur ? raw('selected') : ''}>${e.emoji} ${e.title} (${modeLabel(e.mode)})</option>`)}
      </select>
    </div>`;
  };

  const picker = html`<div class="cmp-picker">${[0, 1, 2].map(slotSelect)}</div>`;

  if (ids.length < 2) {
    CMP_ITEMS = [];
    return html`<div class="container">
      <div class="page-head"><div><h1>${t('compare')}</h1><p class="muted" style="margin:4px 0 0">${t('compare_sub')}</p></div>
      <a class="btn ghost sm" href="#/browse">← ${t('browse')}</a></div>
      ${picker}
      ${empty('⚖️', t('compare_hint'), html`<div class="actions" style="justify-content:center">
        <button class="amber" data-act="cmpSample">✨ ${t('quick_compare')}</button>
        <a class="btn ghost" href="#/browse">${t('browse')}</a>
      </div>`)}
    </div>`;
  }

  const fetched = await GET('/equipment/compare?ids=' + ids.join(','));
  CMP_ITEMS = fetched.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  const items = CMP_ITEMS;
  const rents = items.filter((e) => e.mode !== 'buy').map((e) => e.rent_per_day);
  const buys = items.filter((e) => e.mode !== 'rent' && e.buy_price > 0).map((e) => e.buy_price);
  const deps = items.filter((e) => e.mode !== 'buy').map((e) => e.deposit);
  const rts = items.map((e) => e.avg_rating).filter(Boolean);
  const row = (label, fn, best = () => false) => html`<tr><th>${label}</th>${items.map((e) => html`<td class="${best(e) ? 'best' : ''}">${fn(e)}</td>`)}</tr>`;

  return html`<div class="container">
    <div class="page-head">
      <div><h1>${t('compare')}</h1><p class="muted" style="margin:4px 0 0">${t('swap_hint')}</p></div>
      <div class="actions"><button class="sm ghost" data-act="cmpClear">${t('clear')}</button><a class="btn ghost sm" href="#/browse">+ ${t('browse')}</a></div>
    </div>
    ${picker}
    <div class="tablewrap"><table class="cmp-table">
      <thead><tr><th>Details</th>${items.map((e) => html`<th><div class="cmp-head">
        <a href="#/equipment/${e.id}">${e.title}</a>
        <div><span class="badge ${e.mode === 'buy' ? 'buy' : 'lime'}">${modeLabel(e.mode)}</span></div>
      </div></th>`)}</tr></thead>
      ${row(t('eq_type'), (e) => e.category)}
      ${row(t('district'), (e) => e.district)}
      ${row(t('tech'), (e) => badge('lime', t(e.tech_level)))}
      ${row(t('availability'), (e) => modeLabel(e.mode))}
      ${row(t('rent') + ' ' + t('per_day'), (e) => (e.mode === 'buy' ? '—' : inr(e.rent_per_day)), (e) => rents.length > 1 && e.mode !== 'buy' && e.rent_per_day === Math.min(...rents))}
      ${row(t('weekly_rent'), (e) => (e.mode === 'buy' ? '—' : inr(e.rent_per_day * 7)), (e) => rents.length > 1 && e.mode !== 'buy' && e.rent_per_day === Math.min(...rents))}
      ${row(t('deposit'), (e) => (e.mode === 'buy' ? inr(0) : inr(e.deposit)), (e) => deps.length > 1 && e.mode !== 'buy' && e.deposit === Math.min(...deps) && new Set(deps).size > 1)}
      ${row(t('buy_price'), (e) => (e.mode !== 'rent' && e.buy_price ? inr(e.buy_price) : '—'), (e) => buys.length > 1 && e.mode !== 'rent' && e.buy_price === Math.min(...buys))}
      ${row(t('break_even'), (e) => (e.mode === 'both' && e.buy_price && e.rent_per_day ? `${Math.ceil(e.buy_price / e.rent_per_day)} ${t('break_even_days')}` : '—'))}
      ${row('GPS', (e) => (e.gps_enabled ? '✅ ' + t('gps_protected') : '— ' + t('not_fitted')))}
      ${row(t('rating'), (e) => (e.avg_rating ? `${stars(e.avg_rating)} (${e.completed_rentals || 0})` : `0 ${t('rentals')}`), (e) => rts.length > 0 && e.avg_rating === Math.max(...rts) && new Set(rts).size > 1)}
      ${row(t('description'), (e) => html`<span class="muted">${e.description || '—'}</span>`)}
      ${row(t('actions_col'), (e) => html`<div class="actions">
        ${e.mode !== 'buy' ? html`<a class="btn sm" href="#/equipment/${e.id}?intent=rent">${t('rent_now')}</a>` : ''}
        ${e.mode !== 'rent' && e.buy_price ? html`<a class="btn sm amber" href="#/equipment/${e.id}?intent=buy">${t('buy_now')}</a>` : ''}
      </div>`)}
    </table></div>
    <p class="muted" style="margin-top:10px">🟩 = ${t('best_value')}</p>

    <section class="card calc-card">
      <h2 style="margin-top:0">${t('calc_title')}</h2>
      <div class="row" style="align-items:center">
        <div style="flex:2 1 240px">
          <label for="calc-days" style="margin-top:0">${t('calc_days')}: <b id="calc-days-val">25</b> ${t('days')}</label>
          <input id="calc-days" type="range" class="slider" min="1" max="120" value="25" data-act="calcDays">
        </div>
      </div>
      <div class="calc-grid" id="calc-grid">${calcCardsHtml(25)}</div>
    </section>
  </div>`;
};

views.login = () => html`<div class="container"><form class="card form" data-form="login"><h1>${t('login')}</h1>
  <label for="ph">${t('phone')}</label><input id="ph" name="phone" inputmode="numeric" autocomplete="tel" required>
  <label for="pw">${t('password')}</label><input id="pw" name="password" type="password" autocomplete="current-password" required>
  <p><button class="block">${t('login')}</button></p>
  <p class="muted" style="text-align:center">${t('no_account')} <a href="#/register">${t('register')}</a></p>
  <div class="demo-box">
    <p>${t('demo_logins')}</p>
    <div class="demo-btns">
      <button type="button" class="sm ghost" data-act="demoLogin" data-phone="9000000010" data-pw="demo123">🌾 ${t('demo_farmer')}</button>
      <button type="button" class="sm ghost" data-act="demoLogin" data-phone="9000000001" data-pw="demo123">🚜 ${t('demo_owner')}</button>
      <button type="button" class="sm ghost" data-act="demoLogin" data-phone="9000000000" data-pw="admin123">🛡️ ${t('demo_admin')}</button>
    </div>
  </div>
</form></div>`;

views.register = () => html`<div class="container"><form class="card form" data-form="register"><h1>${t('register')}</h1>
  <label for="rl">${t('role')}</label><select id="rl" name="role"><option value="farmer">${t('farmer')}</option><option value="owner">${t('owner')}</option></select>
  <label for="nm">${t('name')}</label><input id="nm" name="name" autocomplete="name" required>
  <div class="row"><div><label for="ph">${t('phone')}</label><input id="ph" name="phone" inputmode="numeric" maxlength="10" autocomplete="tel" required></div>
  <div><label for="pw">${t('password')}</label><input id="pw" name="password" type="password" minlength="6" autocomplete="new-password" required></div></div>
  <label for="ds">${t('district')}</label><select id="ds" name="district">${opts(meta.districts)}</select>
  <div class="row"><div><label for="it">${t('id_type')}</label><select id="it" name="id_type"><option value="aadhaar">${t('aadhaar')}</option><option value="voter">${t('voter')}</option></select></div>
  <div><label for="l4">${t('id_last4')}</label><input id="l4" name="id_last4" inputmode="numeric" maxlength="4" pattern="\\d{4}" required></div></div>
  <p class="notice">🔒 ${t('id_note')}</p>
  <label for="fp">${t('fpo')}</label><select id="fp" name="fpo_id"><option value="">—</option>${meta.fpos.map((f) => html`<option value="${f.id}">${f.name}</option>`)}</select>
  <p><button class="block">${t('register')}</button></p></form></div>`;

const STEPS = ['requested', 'confirmed', 'paid', 'in_use', 'completed'];
function bookingCard(b) {
  const isOwner = user.role === 'owner', isFarmer = user.role === 'farmer';
  const isBuy = b.order_type === 'buy';
  const idx = STEPS.indexOf(b.status);
  const other = isOwner ? [b.farmer_name, b.farmer_phone] : [b.owner_name, b.owner_phone];
  const act = (a, label, cls = '') => html`<button class="sm ${cls}" data-act="bk" data-do="${a}" data-id="${b.id}" data-type="${b.order_type || 'rent'}">${label}</button>`;
  const amt = (label, val) => html`<div class="amt"><small>${label}</small><b>${val}</b></div>`;

  return html`<article class="card booking">
    <div class="bk-head">
      <strong>${b.emoji} <a href="#/equipment/${b.equipment_id}">${b.equipment_title}</a> ${badge(isBuy ? 'buy' : 'lime', isBuy ? t('order_buy') : t('order_rent'))}</strong>
      ${statusBadge(b.status)}
    </div>
    <div class="muted">
      ${isBuy ? `📅 ${b.start_date} · ${t(b.fulfilment)}` : `📅 ${b.start_date} → ${b.end_date} (${b.days} ${t('days')}) · ${t(b.fulfilment)}`}
       · 👤 ${other[0]} · <a href="tel:${other[1]}">📞 ${other[1]}</a>
    </div>
    ${idx >= 0 ? html`<div class="stepper" aria-label="${t('s_' + b.status)}">${STEPS.map((s, i) => html`<span class="${i <= idx ? 'done' : ''} ${i === idx ? 'now' : ''}">${t('s_' + s)}</span>`)}</div>` : ''}
    <div class="amounts">
      ${amt(isBuy ? t('purchase_total') : t('rent_total'), inr(b.rent_total))}
      ${!isBuy ? amt(t('deposit'), inr(b.deposit)) : ''}
      ${amt(t('platform_fee'), inr(b.platform_fee))}
      ${b.status === 'completed' ? (isBuy
        ? [isOwner ? amt(t('payout'), inr(b.owner_payout)) : '']
        : [amt(t('late_fee'), inr(b.late_fee)), amt(t('refund'), inr(b.deposit_refund)), b.extra_due ? amt(t('extra_due'), inr(b.extra_due)) : '', isOwner ? amt(t('payout'), inr(b.owner_payout)) : '']) : ''}
    </div>
    <div class="actions">
      ${isOwner && b.status === 'requested' ? [act('confirm', '✔ ' + t('confirm')), act('reject', t('reject'), 'danger')] : ''}
      ${isFarmer && b.status === 'confirmed' ? act('pay', '💳 ' + t('pay')) : ''}
      ${isFarmer && ['requested', 'confirmed'].includes(b.status) ? act('cancel', t('cancel'), 'ghost') : ''}
      ${isOwner && b.status === 'paid' ? act('handover', '🤝 ' + t('handover')) : ''}
      ${isOwner && b.status === 'in_use' ? act('return', isBuy ? '✔ ' + t('mark_delivered') : '↩ ' + t('return')) : ''}
      ${isFarmer && b.status === 'completed' && !b.rating ? act('review', '⭐ ' + t('review'), 'ghost') : ''}
      ${b.gps_enabled && ['in_use'].includes(b.status) ? html`<a class="btn sm ghost" href="#/tracking/${b.equipment_id}">📍 ${t('tracking')}</a>` : ''}
    </div></article>`;
}

views.bookings = async () => {
  const list = await GET('/bookings');
  return html`<div class="container"><div class="page-head"><h1>${t('bookings')}</h1></div>${list.length ? list.map(bookingCard) : empty('📅', t('no_bookings'), user.role === 'farmer' ? html`<a class="btn" href="#/browse">${t('browse')}</a>` : '')}</div>`;
};

let MY_LISTINGS = [];
views.listings = async () => {
  const mine = await GET('/equipment/mine');
  MY_LISTINGS = mine;
  return html`<div class="container">
  <div class="page-head"><h1>${t('listings')} <small class="muted" style="font-size:.9rem">${mine.length} ${t('total')}</small></h1><button data-act="scrollAdd">+ ${t('add_equipment')}</button></div>
  ${user.verified !== 1 ? html`<p class="notice">${t('verify_pending')}</p>` : ''}
  <div class="split"><div>${mine.length ? mine.map((e) => html`<article class="card booking" style="--h:${hue(e.category)}">
      <div class="bk-head">
        <strong>${e.emoji} ${e.title} ${badge(e.mode === 'buy' ? 'buy' : 'lime', modeLabel(e.mode))}</strong>
        ${badge('status-' + e.status, e.status)}
      </div>
      <div class="muted">
        📍 ${e.district}
        ${e.mode !== 'buy' ? ` · ${t('rent')}: ${inr(e.rent_per_day)} ${t('per_day')}` : ''}
        ${e.mode !== 'rent' && e.buy_price ? ` · ${t('buy')}: ${inr(e.buy_price)}` : ''}
        ${e.mode !== 'buy' ? ` · ${t('deposit')} ${inr(e.deposit)}` : ''}
      </div>
      <div class="actions">
        ${e.gps_enabled ? html`<a class="btn sm ghost" href="#/tracking/${e.id}">📍 ${t('tracking')}</a>` : ''}
        <button class="sm ghost" data-act="editEq" data-id="${e.id}">✏️ ${t('edit')}</button>
        ${e.status !== 'hidden' ? html`<button class="sm ghost" data-act="hide" data-id="${e.id}" title="${t('hide')}">🗑 ${t('hide')}</button>` : ''}
      </div></article>`) : empty('🚜', t('no_listings'))}</div>
    <form class="card sticky" id="addform" data-form="addEquipment"><h2 style="margin-top:0">➕ ${t('add_machine')}</h2>
      <label for="a_t">${t('title')}</label><input id="a_t" name="title" required>
      <div class="row"><div><label>${t('category')}</label><select name="category">${opts(meta.categories)}</select></div>
      <div><label>${t('tech')}</label><select name="tech_level"><option value="basic">${t('basic')}</option><option value="advanced">${t('advanced')}</option></select></div></div>
      <div class="row"><div><label>${t('district')}</label><select name="district">${opts(meta.districts, user.district)}</select></div>
      <div><label>${t('mode')}</label><select name="mode"><option value="rent">${t('rent')}</option><option value="both">${t('rent')} + ${t('buy')}</option><option value="buy">${t('buy')}</option></select></div></div>
      <div class="row"><div><label>${t('daily_rent')}</label><input name="rent_per_day" type="number" min="0" value="1000"></div>
      <div><label>${t('buy_price_in')}</label><input name="buy_price" type="number" min="0"></div>
      <div><label>${t('deposit_in')}</label><input name="deposit" type="number" min="0" value="0"></div></div>
      <label>${t('serial')}</label><input name="serial_no">
      <label class="check"><input type="checkbox" name="gps_enabled"> 📍 ${t('gps')}</label>
      <label>${t('description')}</label><textarea name="description" rows="3"></textarea>
      <p><button class="block">${t('save')}</button></p></form></div></div>`;
};

views.tracking = async ([id]) => {
  const d = await GET('/tracking/' + id);
  return html`<div class="container"><div class="crumbs"><a href="#/${user.role === 'owner' ? 'listings' : 'bookings'}">← ${t('back')}</a></div>
  <h1>📍 ${d.equipment.title}</h1>
  <p class="muted">Geofence: ${d.equipment.radius_km} km around ${d.equipment.base.join(', ')}</p>
  ${d.device_key ? html`<div class="card" style="margin-bottom:16px"><strong>🔑 ${t('device_key')}</strong><pre>${d.device_key}</pre>
    <pre>curl -X POST ${location.origin}/api/tracking/${d.equipment.id}/ping \\
  -H "x-device-key: ${d.device_key}" -H "Content-Type: application/json" \\
  -d '{"lat":18.52,"lng":73.86}'</pre></div>` : ''}
  ${d.pings.length ? html`<div class="tablewrap"><table><thead><tr><th>Time (UTC)</th><th>Lat</th><th>Lng</th></tr></thead>
    ${d.pings.map((p) => html`<tr><td>${p.created_at}</td><td>${p.lat}</td><td>${p.lng}</td></tr>`)}</table></div>` : empty('🛰️', t('no_pings'))}</div>`;
};

views.admin = async () => {
  const [s, pending, alerts, owners] = await Promise.all([
    GET('/admin/stats'), GET('/admin/users?verified=0'), GET('/admin/alerts'), GET('/admin/users?role=owner'),
  ]);
  const stat = (ic, label, val) => html`<div class="card stat"><div class="ic">${ic}</div><div><span class="l">${label}</span><b>${val}</b></div></div>`;
  const pct = Math.min(100, (s.milestone.verified_owners / s.milestone.target_owners) * 100);
  return html`<div class="container"><div class="page-head"><h1>${t('stats')}</h1></div>
  <div class="stats">
    ${stat('🧾', 'Transactions', s.transactions)}${stat('🌾', 'GMV (Rent + Buy)', inr(s.gmv))}${stat('💰', 'Platform revenue', inr(s.platform_revenue))}
    ${stat('📈', 'Contribution margin', s.contribution_margin_pct + '%')}${stat('⚖️', 'Unit contribution', inr(s.unit.contribution) + ' / txn')}${stat('🚜', 'Live machines', s.equipment)}
  </div>
  <div class="card" style="margin-top:16px"><strong>🎯 MVP milestone: onboard first ${s.milestone.target_owners} owners</strong>
    <div class="progress"><i style="width:${pct}%"></i></div>
    <span class="muted">${s.milestone.verified_owners} / ${s.milestone.target_owners}</span></div>

  <div class="sec-title"><h2>🪪 ${t('pending_users')} (${pending.length})</h2></div>
  ${pending.length ? html`<div class="tablewrap"><table><thead><tr><th>Name</th><th>Role</th><th>Phone</th><th>ID</th><th></th></tr></thead>
    ${pending.map((u) => html`<tr><td><b>${u.name}</b></td><td>${badge('plain', u.role)}</td><td>${u.phone}</td><td>${u.id_type} ••••${u.id_last4}</td>
    <td><div class="actions"><button class="sm" data-act="verify" data-id="${u.id}" data-ok="1">${t('approve')}</button>
        <button class="sm danger" data-act="verify" data-id="${u.id}" data-ok="0">${t('reject')}</button></div></td></tr>`)}</table></div>` : empty('✅', '—')}

  <div class="sec-title"><h2>🚨 ${t('alerts')} (${s.open_alerts})</h2></div>
  ${alerts.length ? alerts.slice(0, 10).map((a) => html`<div class="card alert ${a.resolved ? 'ok' : 'open'}"><div>${a.resolved ? '✅' : '🚨'} ${a.message}<div class="muted">${a.created_at}</div></div>
    ${a.resolved ? '' : html`<button class="sm" data-act="resolve" data-id="${a.id}">${t('resolve')}</button>`}</div>`) : empty('🛰️', '—')}

  <div class="sec-title"><h2>🤝 ${t('fleet')}</h2></div>
  <p class="muted">Target: ${s.fleet_partners.target_per_district} strategic fleet owners per district, guaranteed payout for 90 days. Current: ${s.fleet_partners.by_district.map((f) => `${f.district} ${f.n}`).join(', ') || '—'}</p>
  <form class="card" style="display:flex;gap:10px;flex-wrap:wrap" data-form="fleet"><select style="flex:1 1 200px" name="user_id" aria-label="${t('owner_label')}">${owners.filter((o) => !o.fleet_partner && o.verified === 1).map((o) => html`<option value="${o.id}">${o.name} (${o.district})</option>`)}</select>
    <input style="flex:1 1 180px" name="monthly_payout" type="number" min="1" placeholder="${t('monthly_payout')}" aria-label="${t('monthly_payout')}" required><button>${t('make_fleet')}</button></form></div>`;
};

// ---------- actions (delegated handlers) ----------
const actions = {
  toggleFilterPanel() { $('#filter-aside')?.classList.toggle('collapsed'); },
  modeSeg(el) { F.mode = el.dataset.v; renderResults(); },
  resetFilters() {
    Object.assign(F, { q: '', cat: '', district: '', tech: '', mode: '', max: null });
    const d = $('#f-dist'), c = $('#f-cat'), tc = $('#f-tech'), sl = $('input[data-f="max"]'), qi = $('.searchbar input[name="q"]');
    if (d) d.value = ''; if (c) c.value = ''; if (tc) tc.value = ''; if (sl) sl.value = MAX_RENT; if (qi) qi.value = '';
    renderResults();
  },
  scrollAdd() { $('#addform')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  detailMode(el) {
    const mode = el.dataset.mode;
    document.querySelectorAll('[data-act="detailMode"]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    const pr = $('#panel-rent'), pb = $('#panel-buy');
    if (pr) pr.hidden = mode !== 'rent';
    if (pb) pb.hidden = mode !== 'buy';
  },
  quickDays(el) {
    const form = el.closest('[data-form="book"]');
    if (!form) return;
    const start = form.start_date.value || today();
    const end = addDays(start, Math.max(0, +el.dataset.days - 1));
    form.start_date.value = start;
    form.end_date.min = start;
    form.end_date.value = end;
    form.end_date.dispatchEvent(new Event('change', { bubbles: true }));
  },
  cmp(el) {
    const id = +el.dataset.id;
    if (el.checked) { if (compareSet.size >= 3) { el.checked = false; return toast(t('max3'), true); } compareSet.add(id); } else compareSet.delete(id);
    saveCmp(); renderTray(); renderNav();
  },
  goCompare: () => (location.hash = '#/compare'),
  cmpClear() { compareSet.clear(); saveCmp(); document.querySelectorAll('[data-act="cmp"]').forEach((c) => (c.checked = false)); renderTray(); renderNav(); if (location.hash.startsWith('#/compare')) route(); },
  cmpRemove(el) { compareSet.delete(+el.dataset.id); saveCmp(); renderNav(); route(); },
  cmpSample() {
    if (CMP_ALL.length < 2) return;
    compareSet.clear();
    const tractors = CMP_ALL.filter((e) => e.category === 'Tractor');
    const pick = tractors.length >= 2 ? [...tractors.slice(0, 2), ...CMP_ALL.filter((e) => e.category !== 'Tractor').slice(0, 1)] : CMP_ALL.slice(0, 3);
    pick.slice(0, 3).forEach((e) => compareSet.add(e.id));
    saveCmp(); renderNav(); route();
  },
  async demoLogin(el) {
    setSession(await POST('/auth/login', { phone: el.dataset.phone, password: el.dataset.pw }));
    afterAuth();
  },
  async editEq(el) {
    const eq = MY_LISTINGS.find((x) => x.id === +el.dataset.id);
    if (!eq) return;
    const v = await ask(t('edit_machine'), [
      { name: 'title', label: t('title'), value: eq.title, required: true },
      { name: 'mode', label: t('mode'), type: 'select', value: eq.mode, options: [['rent', t('rent')], ['both', `${t('rent')} + ${t('buy')}`], ['buy', t('buy')]] },
      { name: 'rent_per_day', label: t('daily_rent'), type: 'number', value: eq.rent_per_day, min: 0 },
      { name: 'buy_price', label: t('buy_price_in'), type: 'number', value: eq.buy_price ?? '', min: 0 },
      { name: 'deposit', label: t('deposit_in'), type: 'number', value: eq.deposit, min: 0 },
      { name: 'status', label: 'Status', type: 'select', value: eq.status, options: [['available', 'available'], ['maintenance', 'maintenance'], ['hidden', 'hidden']] },
      { name: 'description', label: t('description'), type: 'textarea', value: eq.description || '' },
    ]);
    if (!v) return;
    await api('PUT', '/equipment/' + eq.id, v);
    toast(t('saved')); route();
  },
  async hide(el) { if (!(await ask(t('hide') + '?', [], t('ok')))) return; await api('DELETE', '/equipment/' + el.dataset.id); route(); },
  async verify(el) { await POST(`/admin/users/${el.dataset.id}/verify`, { approve: el.dataset.ok === '1' }); route(); },
  async resolve(el) { await POST(`/admin/alerts/${el.dataset.id}/resolve`); route(); },
  async bk(el) {
    const { do: action, id, type } = el.dataset;
    const isBuy = type === 'buy';
    let body = {};
    if (action === 'handover') {
      const v = await ask(t('handover'), [{ name: 'notes', label: t('inspection'), type: 'textarea', required: true }]);
      if (!v) return; body.notes = v.notes;
    } else if (action === 'return') {
      const fields = isBuy
        ? [{ name: 'notes', label: t('inspection'), type: 'textarea' }, { name: 'returned_on', label: t('returned_on'), type: 'date', value: today(), required: true }]
        : [{ name: 'notes', label: t('inspection'), type: 'textarea' }, { name: 'damage_charge', label: t('damage'), type: 'number', value: 0, min: 0 }, { name: 'returned_on', label: t('returned_on'), type: 'date', value: today(), required: true }];
      const v = await ask(isBuy ? t('mark_delivered') : t('return'), fields);
      if (!v) return; body = { notes: v.notes || '', damage_charge: +v.damage_charge || 0, returned_on: v.returned_on };
    } else if (action === 'review') {
      const v = await ask(t('review'), [
        { name: 'rating', label: t('rating'), type: 'select', value: 5, options: [5, 4, 3, 2, 1].map((n) => [n, '⭐'.repeat(n)]) },
        { name: 'review', label: t('review'), type: 'textarea' },
      ]);
      if (!v) return; body = { rating: +v.rating, review: v.review || '' };
    } else if (action === 'cancel' || action === 'reject') {
      if (!(await ask(t(action) + '?', [], t('ok')))) return;
    }
    await POST(`/bookings/${id}/${action}`, body); toast(t('done')); route();
  },
};
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.type === 'checkbox' || el.tagName === 'SELECT' || el.type === 'range') return;
  try { await actions[el.dataset.act]?.(el); } catch (err) { toast(err.message, true); }
});
document.addEventListener('change', (e) => {
  const act = e.target.dataset?.act;
  if (act === 'cmp') actions.cmp(e.target);
  else if (act === 'cmpSlot') {
    const slot = +e.target.dataset.slot;
    const val = +e.target.value;
    const cur = [...compareSet].slice(0, 3);
    if (val) cur[slot] = val; else cur.splice(slot, 1);
    compareSet.clear();
    cur.filter(Boolean).forEach((id) => compareSet.add(id));
    saveCmp(); renderNav(); route();
  }
});
document.addEventListener('input', (e) => {
  if (e.target.dataset?.act === 'calcDays') {
    const d = +e.target.value;
    const v = $('#calc-days-val'); if (v) v.textContent = d;
    const g = $('#calc-grid'); if (g) g.innerHTML = html`${calcCardsHtml(d)}`.s;
  }
});

// Live inline filter controls (dropdowns, budget slider, sort)
document.addEventListener('input', (e) => {
  const k = e.target.dataset?.f;
  if (k === 'max') {
    const v = +e.target.value;
    F.max = v >= MAX_RENT ? null : v;
    renderResults();
  }
});
document.addEventListener('change', (e) => {
  const k = e.target.dataset?.f;
  if (!k) return;
  if (['district', 'cat', 'tech', 'sort'].includes(k)) {
    F[k] = e.target.value;
    renderResults();
  }
});

// Live price quote on the booking form
document.addEventListener('change', async (e) => {
  const form = e.target.closest('[data-form="book"]');
  if (!form || !['start_date', 'end_date'].includes(e.target.name)) return;
  if (e.target.name === 'start_date' && e.target.value) {
    form.end_date.min = e.target.value;
    if (form.end_date.value && form.end_date.value < e.target.value) form.end_date.value = e.target.value;
  }
  const f = new FormData(form), box = $('#quote');
  if (!f.get('start_date') || !f.get('end_date')) return;
  try {
    const q = await GET(`/quote?equipment_id=${form.dataset.id}&start=${f.get('start_date')}&end=${f.get('end_date')}`);
    box.innerHTML = html`<div><span>${q.days} ${t('days')} × ${t('rent_total')}</span><span>${inr(q.rent_total)}</span></div>
      <div><span>${t('deposit')}</span><span>${inr(q.deposit)}</span></div>
      <div><span>${t('platform_fee')}</span><span>${inr(q.platform_fee)}</span></div>
      <div class="total"><span>${t('total_due')}</span><span>${inr(q.total_due)}</span></div>`.s;
  } catch (err) { box.innerHTML = `<p class="notice err">${esc(err.message)}</p>`; }
});

const forms = {
  search(f) {
    F.q = f.get('q') || '';
    if (f.get('mode') != null) F.mode = f.get('mode') || '';
    if ($('#results')) { renderResults(); $('#equipment')?.scrollIntoView({ behavior: 'smooth' }); }
    else {
      const p = new URLSearchParams();
      if (F.q) p.set('q', F.q);
      if (F.mode) p.set('mode', F.mode);
      location.hash = '#/browse' + ([...p].length ? '?' + p : '');
    }
  },
  async login(f) { setSession(await POST('/auth/login', Object.fromEntries(f))); afterAuth(); },
  async register(f) { setSession(await POST('/auth/register', { ...Object.fromEntries(f), language: getLang() })); afterAuth(); },
  async book(f, form) {
    const b = await POST('/bookings', { equipment_id: +form.dataset.id, order_type: 'rent', ...Object.fromEntries(f) });
    toast(t('done')); location.hash = '#/bookings'; return b;
  },
  async buy(f, form) {
    const b = await POST('/bookings', { equipment_id: +form.dataset.id, order_type: 'buy', ...Object.fromEntries(f) });
    toast(t('done')); location.hash = '#/bookings'; return b;
  },
  async addEquipment(f) {
    const d = Object.fromEntries(f); d.gps_enabled = f.has('gps_enabled');
    d.emoji = catIcon(d.category);
    await POST('/equipment', d); toast(t('saved')); route();
  },
  async fleet(f) { await POST('/admin/fleet-partners', Object.fromEntries(f)); toast(t('saved')); route(); },
};
document.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  try { await forms[form.dataset.form](new FormData(form), form); } catch (err) { toast(err.message, true); }
});

function afterAuth() {
  renderNav();
  if (getLang() !== user.language) api('PUT', '/auth/language', { language: getLang() }).catch(() => {});
  location.hash = user.role === 'admin' ? '#/admin' : user.role === 'owner' ? '#/listings' : '#/browse';
}

// ---------- nav + router ----------
function renderNav() {
  const h = location.hash || '#/';
  const isHome = h === '#/' || h === '#';
  const item = (target, label, icon, active = h.startsWith(target)) =>
    `<a href="${target}" class="${active ? 'on' : ''}">${ICON[icon]}<span>${esc(label)}</span></a>`;
  $('#nav').innerHTML =
    item('#/', t('home'), 'home', isHome) +
    item('#/browse', t('browse'), 'browse') +
    item('#/compare', t('compare') + (compareSet.size ? ` (${compareSet.size})` : ''), 'compare') +
    (user ? (user.role === 'owner' ? item('#/listings', t('listings'), 'listings') : '') +
      (user.role !== 'admin' ? item('#/bookings', t('bookings'), 'bookings') : item('#/admin', t('admin'), 'admin'))
      : item('#/login', t('login'), 'login') + item('#/register', t('register'), 'register'));
  $('#side-user').innerHTML = user ? `<a href="#/" id="logout" class="userchip">${ICON.user}<span>${esc(user.name.split(' ')[0])} <small>(${esc(user.role)}) · ${esc(t('logout'))}</small></span></a>` : '';
  $('#logout')?.addEventListener('click', (e) => { e.preventDefault(); logout(); });
  const sub = $('#brand-sub'); if (sub) sub.textContent = t('brand_sub');
  $('#footer-text').textContent = t('footer');
  $('#lang').value = getLang();
}

const PROTECTED = { bookings: null, listings: 'owner', admin: 'admin', tracking: null };
async function route() {
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const [name = 'home', ...args] = path.split('/').filter(Boolean);
  const key = name === 'home' ? 'home' : name;
  renderNav(); renderTray();
  if (!views[key]) return (app.innerHTML = empty('🧭', '404', html`<a class="btn" href="#/">${t('browse')}</a>`).s);
  if (key in PROTECTED && (!user || (PROTECTED[key] && user.role !== PROTECTED[key]))) return (location.hash = '#/login');
  app.innerHTML = skeleton();
  try { app.innerHTML = (await views[key](args, new URLSearchParams(qs))).s; }
  catch (err) { app.innerHTML = `<div class="container"><p class="notice err">${esc(err.message)}</p></div>`; }
  window.scrollTo(0, 0);
}

$('#lang').addEventListener('change', (e) => { setLang(e.target.value); if (user) api('PUT', '/auth/language', { language: getLang() }).catch(() => {}); route(); });
window.addEventListener('hashchange', route);

(async function init() {
  setLang(getLang());
  try { meta = await GET('/meta'); } catch { /* server offline */ }
  if (token) { try { user = (await GET('/auth/me')).user; } catch { token = null; } }
  route();
})();
