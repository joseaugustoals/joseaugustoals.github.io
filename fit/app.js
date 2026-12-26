// FitCoach — personal trainer + nutricionista com IA (PWA, dados ficam só no seu iPhone)
import { FOODS, COMBOS } from './foods.js';
import { RECIPES, RECIPE_CATS } from './recipes.js';
import { MEAL_PLANS } from './plans.js';
const STORE_KEY = 'fitcoach.v1';
const SDK_URL = './vendor/anthropic-sdk-1.1.0.mjs';

/* ---------------- estado ---------------- */
const defaultState = () => ({
  profile: null, // {name, sex, age, height, startWeight, goal, pace, factor, eatback, startDate}
  adjust: 0,     // ajuste da meta base (kcal) aplicado pelo coach
  settings: { apiKey: '', model: 'claude-opus-5-5', theme: 'auto' },
  days: {},      // 'YYYY-MM-DD' -> {meals:[], acts:[], health:null}
  weights: [],   // [{date, kg}]
  coachLog: [],  // [{date, headline, adjust}]
  favorites: [], // [{id, name, type, kcal, p, c, f, items}]
  customFoods: [], // [{id, name, portion, grams, kcal, p, c, f}] valores da porção (rótulo)
});
let S = load();
let tab = S.profile ? 'hoje' : 'ajustes';
let viewDate = today();
let draft = null; // refeição em edição (antes de salvar)

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const st = Object.assign(defaultState(), JSON.parse(raw));
      for (const d of Object.values(st.days)) for (const m of d.meals) m.type = migrateType(m.type, m.time);
      for (const f of st.favorites) f.type = migrateType(f.type);
      return st;
    }
  } catch (e) { console.warn(e); }
  return defaultState();
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); localStorage.setItem(MTIME_KEY, String(Date.now())); }
  catch (e) { toast('Não consegui salvar (armazenamento cheio?). Exporte um backup.'); }
  schedulePush();
}

/* ---------------- nuvem (Supabase) ----------------
   Uma linha por usuário em public.fitcoach_state (protegida por RLS: cada um só lê a própria).
   A chave publicável é pública por natureza; a chave da API do Claude nunca vai para a nuvem. */
const SB_URL = 'https://orkuonowqbavlpygzloi.supabase.co';
const SB_KEY = 'sb_publishable_GXLYYGRdNCzTYcFkkG_axw_m5IACUq-';
const AUTH_KEY = 'fitcoach.auth', MTIME_KEY = 'fitcoach.mtime';
let cloud = (() => { try { return JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); } catch { return null; } })();
let cloudBusy = false, pushTimer = null;
function cloudStore() { cloud ? localStorage.setItem(AUTH_KEY, JSON.stringify(cloud)) : localStorage.removeItem(AUTH_KEY); }
function authMsg(m) {
  const t = String(m || '');
  if (/invalid login/i.test(t)) return 'E-mail ou senha incorretos.';
  if (/not confirmed/i.test(t)) return 'Confirme seu e-mail (veja a caixa de entrada) e tente de novo.';
  if (/already registered|already exists/i.test(t)) return 'Esse e-mail já tem conta. Toque em Entrar.';
  if (/password/i.test(t) && /6|short|least/i.test(t)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/signups? not allowed|disabled/i.test(t)) return 'Cadastro de novas contas está desligado.';
  if (/failed to fetch|network|load failed/i.test(t)) return 'Sem internet agora. Tente de novo.';
  return t || 'Algo deu errado.';
}
async function sbAuth(path, body) {
  const r = await fetch(`${SB_URL}/auth/v1/${path}`, { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.msg || j.error_description || j.message || j.error_code || `Erro ${r.status}`);
  return j;
}
function setSession(j) {
  cloud = { ...(cloud || {}), access_token: j.access_token, refresh_token: j.refresh_token,
    expires_at: Date.now() + (j.expires_in || 3600) * 1000, email: j.user?.email || cloud?.email, user_id: j.user?.id || cloud?.user_id };
  cloudStore();
}
async function sbToken() {
  if (!cloud) throw new Error('sem login');
  if (Date.now() > (cloud.expires_at || 0) - 60000) {
    try { setSession(await sbAuth('token?grant_type=refresh_token', { refresh_token: cloud.refresh_token })); }
    catch (e) { if (/invalid|not found|revoked|expired/i.test(e.message)) { cloud = null; cloudStore(); } throw e; }
  }
  return cloud.access_token;
}
async function sbRest(method, query, body, extra = {}) {
  const t = await sbToken();
  const r = await fetch(`${SB_URL}/rest/v1/fitcoach_state${query}`, { method,
    headers: { apikey: SB_KEY, Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', ...extra },
    body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || `Erro ${r.status}`); }
  return r.status === 204 || r.status === 201 ? null : r.json();
}
async function cloudPush() {
  if (!cloud || !S.profile) return; // nunca envia um app vazio
  const now = new Date().toISOString();
  await sbRest('POST', '?on_conflict=user_id', { user_id: cloud.user_id, data: { ...S, settings: { ...S.settings, apiKey: '' } }, updated_at: now },
    { Prefer: 'resolution=merge-duplicates,return=minimal' });
  cloud.syncedAt = now; cloud.error = null; cloudStore();
}
function schedulePush() {
  if (!cloud) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => cloudPush().catch((e) => { if (cloud) { cloud.error = authMsg(e.message); cloudStore(); } }), 2500);
}
// Junta nuvem e aparelho: fica a versão mais recente. Devolve 'pulled' se trouxe dados da nuvem.
async function cloudPull() {
  if (!cloud || cloudBusy) return null;
  cloudBusy = true;
  try {
    const rows = await sbRest('GET', '?select=data,updated_at');
    const row = rows && rows[0];
    const remoteT = row ? new Date(row.updated_at).getTime() : 0;
    const localT = +(localStorage.getItem(MTIME_KEY) || 0);
    if (row && row.data?.profile && (!S.profile || remoteT > localT)) {
      if (S.profile) localStorage.setItem('fitcoach.prevlocal', JSON.stringify(S)); // cópia de segurança do aparelho
      const key = S.settings.apiKey;
      S = Object.assign(defaultState(), row.data); S.settings.apiKey = key;
      localStorage.setItem(STORE_KEY, JSON.stringify(S)); localStorage.setItem(MTIME_KEY, String(remoteT));
      cloud.syncedAt = row.updated_at; cloud.error = null; cloudStore();
      return 'pulled';
    }
    if (S.profile && (!row || localT > remoteT)) { await cloudPush(); return 'pushed'; }
    cloud.syncedAt = row?.updated_at || cloud.syncedAt; cloud.error = null; cloudStore();
    return 'same';
  } finally { cloudBusy = false; }
}
async function syncOnOpen() {
  if (cloud) {
    try { if (await cloudPull() === 'pulled') { if (tab === 'ajustes' && S.profile) tab = 'hoje'; render(); } }
    catch (e) { if (cloud) { cloud.error = authMsg(e.message); cloudStore(); } }
  }
  pullHealth();
}
function cloudCard() {
  const when = cloud?.syncedAt ? new Date(cloud.syncedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null;
  return `<div class="card">
    <h2>☁️ Backup na nuvem</h2>
    ${cloud ? `<p class="tiny">Conectado como <b>${esc(cloud.email || '')}</b>. Tudo que você lança é salvo sozinho na nuvem.</p>
      <p class="tiny" style="margin-top:4px">${cloud.error ? `⚠️ ${esc(cloud.error)}` : when ? `✅ Última sincronização: <b>${when}</b>` : 'Ainda não sincronizou.'}</p>
      <div class="grid2" style="margin-top:10px">
        <button class="btn-2" id="csync">🔄 Sincronizar agora</button>
        <button class="btn-2" id="cout">Sair</button>
      </div>`
    : `<p class="tiny">Entre com seu e-mail para guardar tudo na nuvem. Se trocar de celular ou o iPhone apagar algo, é só entrar de novo que tudo volta.</p>
      <label for="cem">E-mail</label><input id="cem" type="email" autocomplete="username" inputmode="email" placeholder="seu@email.com">
      <label for="cpw">Senha (mín. 6 caracteres)</label><input id="cpw" type="password" autocomplete="current-password">
      <div class="grid2" style="margin-top:10px">
        <button id="cin">Entrar</button>
        <button class="btn-2" id="cup">Criar conta</button>
      </div>`}
  </div>`;
}
function bindCloud() {
  const afterLogin = async () => {
    const wasFirst = !S.profile;
    try {
      const r = await cloudPull();
      toast(r === 'pulled' ? 'Dados da nuvem restaurados ✅' : 'Conectado ✅ Seus dados estão na nuvem.');
    } catch (e) { toast(authMsg(e.message)); }
    if (wasFirst && S.profile) tab = 'hoje';
    render();
  };
  const creds = () => {
    const email = $('#cem').value.trim(), password = $('#cpw').value;
    if (!/^\S+@\S+\.\S+$/.test(email)) { toast('Digite um e-mail válido.'); return null; }
    if (password.length < 6) { toast('A senha precisa ter pelo menos 6 caracteres.'); return null; }
    return { email, password };
  };
  if ($('#cin')) $('#cin').onclick = async () => {
    const c = creds(); if (!c) return;
    $('#cin').disabled = true;
    try { setSession(await sbAuth('token?grant_type=password', c)); await afterLogin(); }
    catch (e) { toast(authMsg(e.message)); $('#cin').disabled = false; }
  };
  if ($('#cup')) $('#cup').onclick = async () => {
    const c = creds(); if (!c) return;
    $('#cup').disabled = true;
    try {
      const j = await sbAuth(`signup?redirect_to=${encodeURIComponent('https://joseaugustoals.github.io/fit/')}`, c);
      if (j.access_token) { setSession(j); await afterLogin(); }
      else { toast('Conta criada! Abra o e-mail de confirmação, toque no link e depois volte aqui e toque em Entrar.', 6000); $('#cup').disabled = false; }
    } catch (e) { toast(authMsg(e.message)); $('#cup').disabled = false; }
  };
  if ($('#csync')) $('#csync').onclick = async () => {
    $('#csync').disabled = true;
    try { const r = await cloudPull(); toast(r === 'pulled' ? 'Dados da nuvem trazidos ✅' : 'Sincronizado ✅'); }
    catch (e) { toast(authMsg(e.message)); }
    render();
  };
  if ($('#cout')) $('#cout').onclick = () => {
    if (!confirm('Sair da nuvem? Seus dados continuam neste aparelho e na nuvem.')) return;
    cloud = null; cloudStore(); render();
  };
}
function day(d = viewDate) {
  if (!S.days[d]) S.days[d] = { meals: [], acts: [], health: null };
  return S.days[d];
}

/* ---------------- utilidades ---------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r0 = (n) => Math.round(Number(n) || 0);
const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const fmt = (n) => r0(n).toLocaleString('pt-BR');
const uid = () => Math.random().toString(36).slice(2, 10);
function today() { return iso(new Date()); }
function iso(d) { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); }
function addDays(dateStr, n) { const d = new Date(dateStr + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); }
function prettyDate(dateStr) {
  if (dateStr === today()) return 'Hoje';
  if (dateStr === addDays(today(), -1)) return 'Ontem';
  return new Date(dateStr + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' });
}
function toast(msg, ms = 2600) {
  $$('.toast').forEach((old) => old.remove());
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
function num(v) { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : 0; }

/* ---------------- cálculos ---------------- */
function currentWeight() {
  const w = [...S.weights].sort((a, b) => a.date.localeCompare(b.date));
  return w.length ? w[w.length - 1].kg : S.profile?.startWeight || 70;
}
function bmr(p = S.profile, w = currentWeight()) {
  // Mifflin-St Jeor
  return 10 * w + 6.25 * p.height - 5 * p.age + (p.sex === 'f' ? -161 : 5);
}
function plan() {
  const p = S.profile;
  const B = bmr();
  const baseTdee = B * p.factor;
  const losing = p.goal < currentWeight();
  const gaining = p.goal > currentWeight();
  let delta = (p.pace * 7700) / 7; // kcal/dia
  delta = Math.min(delta, 1000);
  const floor = p.sex === 'f' ? 1200 : 1500;
  let base = baseTdee + (losing ? -delta : gaining ? delta : 0) + (S.adjust || 0);
  base = Math.max(base, floor);
  const w = currentWeight();
  // Padrão dos cardápios das nutricionistas: ~1,7 g/kg de proteína, ~0,6 g/kg de gordura, carbo com o restante.
  const protein = r0((w > 0 && w / ((p.height / 100) ** 2) > 30 ? p.goal : w) * 1.7);
  const fat = r0(w * 0.6);
  return { B, baseTdee, base, delta, losing, gaining, floor, baseline: B * (p.factor - 1), protein, fat };
}
function dayTotals(d = viewDate) {
  const D = S.days[d] || { meals: [], acts: [], health: null };
  const eaten = D.meals.reduce((a, m) => ({ kcal: a.kcal + m.kcal, p: a.p + m.p, c: a.c + m.c, f: a.f + m.f }), { kcal: 0, p: 0, c: 0, f: 0 });
  const manual = D.acts.reduce((a, x) => a + x.kcal, 0);
  const P = plan();
  const healthActive = D.health?.active ?? null;
  const activity = (healthActive != null ? healthActive : P.baseline) + manual;
  const extra = activity - P.baseline;
  const bonus = extra * S.profile.eatback;
  const target = Math.max(P.floor, P.base + bonus);
  const carbs = Math.max(0, r0((target - P.protein * 4 - P.fat * 9) / 4));
  return { eaten, manual, activity, extra, bonus, target, remaining: target - eaten.kcal, macroTarget: { p: P.protein, c: carbs, f: P.fat }, D, P };
}
const METS = [
  ['Musculação', 5], ['Caminhada leve', 3.3], ['Caminhada rápida', 4.5], ['Corrida (8 km/h)', 8.3], ['Corrida (10 km/h)', 9.8],
  ['Bicicleta moderada', 7], ['Spinning', 8.5], ['Natação', 7], ['Funcional / HIIT', 8], ['Futebol', 7], ['Beach tennis', 6],
  ['Yoga / Pilates', 3], ['Dança', 5.5], ['Elíptico', 5], ['Escada', 9], ['Tênis', 7.3],
];
function regression(points) { // [{x, y}]
  const n = points.length; if (n < 2) return null;
  const mx = points.reduce((a, p) => a + p.x, 0) / n, my = points.reduce((a, p) => a + p.y, 0) / n;
  let num_ = 0, den = 0; for (const p of points) { num_ += (p.x - mx) * (p.y - my); den += (p.x - mx) ** 2; }
  if (!den) return null;
  const slope = num_ / den; return { slope, intercept: my - slope * mx };
}
function weightTrend(daysBack = 21) {
  const from = addDays(today(), -daysBack);
  const pts = S.weights.filter((w) => w.date >= from).map((w) => ({ x: (new Date(w.date) - new Date(from)) / 864e5, y: w.kg }));
  if (pts.length < 3) return null;
  const span = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
  if (span < 7) return null;
  const reg = regression(pts); if (!reg) return null;
  return { perWeek: reg.slope * 7, n: pts.length, span };
}
function adaptiveSuggestion() {
  const t = weightTrend(21); if (!t) return null;
  const P = plan(); const p = S.profile;
  const logged = []; for (let i = 1; i <= 14; i++) { const d = S.days[addDays(today(), -i)]; if (d && d.meals.length) logged.push(d); }
  const adherence = logged.length / 14;
  const planned = P.losing ? -p.pace : P.gaining ? p.pace : 0; // kg/sem
  const diff = t.perWeek - planned; // >0 = está perdendo menos (ou ganhando mais) que o planejado
  let change = -(diff * 7700) / 7;
  change = Math.max(-300, Math.min(300, Math.round(change / 50) * 50));
  return { trend: t.perWeek, planned, adherence, change };
}

/* ---------------- imagens ---------------- */
function fileToImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    img.onerror = rej; img.src = url;
  });
}
function imageToJpeg(img, max, q) {
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
async function prepPhotos(files) {
  const out = [];
  for (const f of files) {
    const img = await fileToImage(f);
    out.push({ full: imageToJpeg(img, 1280, 0.82), thumb: imageToJpeg(img, 120, 0.7) });
  }
  return out;
}
const b64 = (dataUrl) => dataUrl.split(',')[1];

/* ---------------- Claude ---------------- */
let AnthropicCtor = null;
async function claudeJSON({ system, content, schema, effort = 'medium' }) {
  const key = S.settings.apiKey?.trim();
  if (!key) throw new Error('Configure sua chave da API do Claude em Ajustes.');
  if (!AnthropicCtor) AnthropicCtor = (await import(SDK_URL)).default;
  const client = new AnthropicCtor({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 2 });
  const model = S.settings.model || 'claude-opus-5-5';
  const params = {
    model,
    max_tokens: 16000,
    system,
    messages: [{ role: 'user', content }],
    output_config: { effort, format: { type: 'json_schema', schema } },
  };
  if (!model.startsWith('claude-haiku')) { // fallback do servidor em caso de recusa
    params.betas = ['server-side-fallback-2026-07-01'];
    params.fallbacks = 'default';
  }
  let resp;
  try {
    resp = await client.beta.messages.create(params);
  } catch (e) {
    if (e instanceof AnthropicCtor.AuthenticationError) throw new Error('Chave da API inválida. Confira em Ajustes.');
    if (e instanceof AnthropicCtor.RateLimitError) throw new Error('Limite de uso atingido. Tente de novo em instantes.');
    if (e instanceof AnthropicCtor.APIConnectionError) throw new Error('Sem conexão com a IA. Verifique a internet.');
    if (e instanceof AnthropicCtor.APIError) throw new Error(`Erro da IA (${e.status ?? '?'}): ${e.message}`);
    throw e;
  }
  if (resp.stop_reason === 'refusal') throw new Error('A IA não conseguiu analisar este pedido. Tente descrever em texto.');
  if (resp.stop_reason === 'max_tokens') throw new Error('Resposta cortada. Tente de novo.');
  const text = resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return JSON.parse(text);
}
const ITEM_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['name', 'portion', 'kcal', 'protein_g', 'carbs_g', 'fat_g'],
  properties: {
    name: { type: 'string' }, portion: { type: 'string' },
    kcal: { type: 'number' }, protein_g: { type: 'number' }, carbs_g: { type: 'number' }, fat_g: { type: 'number' },
  },
};
const MEAL_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['meal_name', 'items', 'confidence', 'notes'],
  properties: {
    meal_name: { type: 'string' },
    items: { type: 'array', items: ITEM_SCHEMA },
    confidence: { type: 'string', enum: ['alta', 'media', 'baixa'] },
    notes: { type: 'string' },
  },
};
const MEAL_SYSTEM = `Você é um nutricionista brasileiro experiente em estimar refeições a partir de fotos e descrições.
Identifique cada alimento separadamente, estime a porção em gramas/ml e em medida caseira (ex.: "120 g · 4 colheres de sopa"),
usando referências visuais da foto (prato raso ~26 cm, talheres, copo, mão). Calcule kcal e macros com base na Tabela TACO
e, na falta dela, na USDA. Inclua óleo/manteiga de preparo e molhos visíveis como itens próprios quando relevantes.
Seja realista, sem subestimar porções. Se o usuário informar algo na observação (quantidade, ingrediente), isso prevalece sobre a foto.
Em "notes", diga em 1–2 frases curtas o que deixou a estimativa incerta e uma dica rápida, se fizer sentido. Tudo em português do Brasil.`;

async function analyzeMeal(photos, note) {
  const content = [];
  for (const ph of photos) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64(ph.full) } });
  content.push({ type: 'text', text: (photos.length ? 'Analise a refeição da(s) foto(s).' : 'Analise a refeição descrita.') + (note ? `\nObservação do usuário: ${note}` : '') });
  return claudeJSON({ system: MEAL_SYSTEM, content, schema: MEAL_SCHEMA, effort: 'medium' });
}

const CRAVING_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['verdict', 'desired_item', 'desired_kcal', 'recommended_portion', 'message', 'alternatives'],
  properties: {
    verdict: { type: 'string', enum: ['pode', 'porcao_menor', 'melhor_nao'] },
    desired_item: { type: 'string' },
    desired_kcal: { type: 'number' },
    recommended_portion: { type: 'string' },
    message: { type: 'string' },
    alternatives: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['name', 'kcal', 'how_to'],
        properties: { name: { type: 'string' }, kcal: { type: 'number' }, how_to: { type: 'string' } },
      },
    },
  },
};
const CRAVING_SYSTEM = `Você é o nutricionista e personal trainer do usuário, direto e acolhedor, falando português do Brasil.
O usuário está com vontade de comer um doce. Você recebe o saldo calórico do dia e as metas.
Regras: 1) estime as kcal da porção típica do que ele quer; 2) "pode" se cabe no saldo restante deixando margem para as próximas
refeições previstas do dia; "porcao_menor" se uma porção reduzida cabe (diga exatamente qual, ex.: "2 quadradinhos / 20 g");
"melhor_nao" se não cabe ou se já estourou a meta. 3) Sempre sugira 2–3 alternativas mais saudáveis e práticas, de preferência
fáceis de achar no Brasil, com kcal e modo de preparo em uma frase, que caibam no saldo. 4) "message": 2–3 frases, sem sermão,
considerando o horário e o que ainda falta comer no dia. Nunca recomende ficar abaixo de comer as refeições principais.`;

const COACH_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['headline', 'analysis', 'suggested_adjust_kcal', 'tips', 'workout_plan'],
  properties: {
    headline: { type: 'string' },
    analysis: { type: 'string' },
    suggested_adjust_kcal: { type: 'integer' },
    tips: { type: 'array', items: { type: 'string' } },
    workout_plan: { type: 'string' },
  },
};
const COACH_SYSTEM = `Você é um nutricionista esportivo e personal trainer revisando as últimas 2 semanas do seu aluno.
Analise ingestão x meta, regularidade dos registros, proteína, atividade física e a tendência do peso (use a tendência, não oscilações diárias).
"suggested_adjust_kcal": mudança na meta calórica diária base em relação à atual (negativo = comer menos), múltiplo de 50,
entre -300 e +300; use 0 se os dados forem insuficientes ou se o ritmo estiver adequado. Nunca leve a meta abaixo do piso informado.
"analysis": 3–5 frases objetivas. "tips": 3 dicas práticas e específicas para a próxima semana.
"workout_plan": sugestão de treino semanal curta (dias, tipo, duração) coerente com o histórico. Português do Brasil.`;

/* ---------------- render ---------------- */
const app = document.getElementById('app');
function render() {
  if (S.settings.theme === 'light' || S.settings.theme === 'dark') document.documentElement.dataset.theme = S.settings.theme;
  else delete document.documentElement.dataset.theme;
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  $('#tabs').classList.toggle('hidden', !S.profile);
  ({ hoje: renderHoje, registrar: renderRegistrar, atividade: renderAtividade, doce: renderDoce, receitas: renderReceitas, plano: renderPlano, progresso: renderProgresso, ajustes: renderAjustes })[tab]();
  window.scrollTo(0, 0);
}
function go(t) { tab = t; render(); }
$$('#tabs button').forEach((b) => b.addEventListener('click', () => { if (b.dataset.tab === 'registrar') regType = null; editCtx = null; go(b.dataset.tab); }));

function header(title, sub, extra = '') {
  return `<div class="row between"><div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${extra}</div>`;
}
function dateNav() {
  return `<div class="row" style="gap:4px">
    <button class="btn-2" style="min-height:36px;padding:6px 12px" data-nav="-1" aria-label="Dia anterior">‹</button>
    <button class="btn-2" style="min-height:36px;padding:6px 12px" data-nav="1" aria-label="Próximo dia" ${viewDate >= today() ? 'disabled' : ''}>›</button>
    <button class="btn-2" style="min-height:36px;padding:6px 10px" data-go="ajustes" aria-label="Ajustes">⚙︎</button>
  </div>`;
}
function bindCommon() {
  $$('[data-nav]').forEach((b) => b.onclick = () => { viewDate = addDays(viewDate, +b.dataset.nav); if (viewDate > today()) viewDate = today(); render(); });
  $$('[data-go]').forEach((b) => b.onclick = () => go(b.dataset.go));
}
function ring(pct, label, value, color = 'var(--accent)') {
  const R = 56, C = 2 * Math.PI * R, p = Math.max(0, Math.min(1, pct));
  return `<div class="ring"><svg width="132" height="132" viewBox="0 0 132 132">
    <circle cx="66" cy="66" r="${R}" fill="none" stroke="var(--line)" stroke-width="12"/>
    <circle cx="66" cy="66" r="${R}" fill="none" stroke="${color}" stroke-width="12" stroke-linecap="round"
      stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - p)}"/></svg>
    <div class="center"><b class="num">${value}</b><span>${label}</span></div></div>`;
}
let macroView = null;
const openGroups = new Set(); // grupos de refeição abertos na tela Hoje (começam fechados)
function macroDetail(meals, T) {
  const k = macroView;
  const NAMES = { p: 'Proteína', c: 'Carboidrato', f: 'Gordura' };
  const COLORS = { p: 'var(--blue)', c: 'var(--warn)', f: 'var(--bad)' };
  const IK = { p: 'protein_g', c: 'carbs_g', f: 'fat_g' };
  const rows = [];
  for (const m of meals) {
    if (m.items?.length) for (const it of m.items) rows.push({ name: itemLabel(it), type: m.type, g: num(it[IK[k]]) });
    else rows.push({ name: m.name, type: m.type, g: num(m[k]) });
  }
  const total = rows.reduce((a, r) => a + r.g, 0);
  const list = rows.filter((r) => r.g >= 0.5).sort((a, b) => b.g - a.g);
  const target = T.macroTarget[k]; const left = target - T.eaten[k];
  return `<div style="margin-top:16px;border-top:1px solid var(--line);padding-top:12px">
    <div class="row between"><h3 style="margin:0">${NAMES[k]} por alimento</h3><button class="x" data-macro-close aria-label="Fechar">×</button></div>
    ${list.length ? `<ul class="list" style="margin-top:4px">${list.map((r) => `<li>
      <div class="grow"><div class="name" style="white-space:normal">${MEAL_ICONS[r.type] || ''} ${esc(r.name)}</div>
        <div class="bar" style="margin-top:6px"><i style="width:${total ? (r.g / total) * 100 : 0}%;background:${COLORS[k]}"></i></div></div>
      <div style="text-align:right"><b class="num">${r0(r.g)} g</b><div class="tiny num">${total ? r0((r.g / total) * 100) : 0}%</div></div></li>`).join('')}</ul>`
      : `<p class="sub">Nenhum alimento com ${NAMES[k].toLowerCase()} lançado hoje.</p>`}
    <p class="tiny" style="margin-top:8px">${left >= 0 ? `Faltam <b>${r0(left)} g</b> para a meta de ${r0(target)} g.` : `<b>${r0(-left)} g acima</b> da meta de ${r0(target)} g.`}</p>
  </div>`;
} // 'p' | 'c' | 'f' — detalhe aberto na tela Hoje
function macroBar(name, val, target, color, key) {
  const pct = target ? Math.min(100, (val / target) * 100) : 0;
  const on = macroView === key;
  return `<div class="macro" data-macro="${key}" role="button" tabindex="0" aria-expanded="${on}" style="cursor:pointer;border-radius:10px;${on ? 'outline:2px solid ' + color + ';outline-offset:4px' : ''}"><div class="muted">${name} <span style="font-size:11px">${on ? '▲' : '▼'}</span></div><b class="num">${r0(val)}</b><span class="tiny"> / ${r0(target)} g</span>
    <div class="bar"><i style="width:${pct}%;background:${color}"></i></div></div>`;
}
const MEAL_ICONS = { 'Café da manhã': '☕️', 'Lanche da manhã': '🍎', 'Almoço': '🍽️', 'Lanche da tarde': '🥪', 'Jantar': '🌙', 'Outros': '🍫' };
const MEAL_TYPES = Object.keys(MEAL_ICONS);
const MEAL_SHORT = { 'Café da manhã': 'Café', 'Lanche da manhã': 'Lanche manhã', 'Almoço': 'Almoço', 'Lanche da tarde': 'Lanche tarde', 'Jantar': 'Jantar', 'Outros': 'Outros' };
function mealTypeByHour(h = new Date().getHours()) {
  if (h < 10) return 'Café da manhã'; if (h < 12) return 'Lanche da manhã'; if (h < 15) return 'Almoço';
  if (h < 18) return 'Lanche da tarde'; if (h < 22) return 'Jantar'; return 'Outros';
}
// converte tipos antigos (Lanche, Ceia, Doce) para os novos
function migrateType(type, time = '') {
  // lista literal: esta função roda em load(), antes de MEAL_TYPES existir
  if (['Café da manhã', 'Lanche da manhã', 'Almoço', 'Lanche da tarde', 'Jantar', 'Outros'].includes(type)) return type;
  if (type === 'Lanche') return parseInt(time, 10) < 12 ? 'Lanche da manhã' : 'Lanche da tarde';
  return 'Outros';
}
let regType = null; // refeição escolhida no topo da tela de registro
let editCtx = null; // refeição lançada que está recebendo alimentos novos

/* ----- HOJE ----- */
function renderHoje() {
  const T = dayTotals();
  const over = T.remaining < 0;
  const color = over ? 'var(--bad)' : T.remaining < 200 ? 'var(--warn)' : 'var(--accent)';
  const meals = T.D.meals;
  const sug = viewDate === today() ? adaptiveSuggestion() : null;
  app.innerHTML = `
    ${header(prettyDate(viewDate), new Date(viewDate + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' }), dateNav())}
    <div class="card">
      <div class="ringwrap">
        ${ring(T.eaten.kcal / T.target, over ? 'acima' : 'restam', fmt(Math.abs(T.remaining)), color)}
        <dl class="eq num">
          <dt>Meta base</dt><dd>${fmt(T.P.base)}</dd>
          <dt>Exercício ${T.D.health ? '' : '(est.)'}</dt><dd>${T.bonus >= 0 ? '+' : '−'}${fmt(Math.abs(T.bonus))}</dd>
          <dt class="tot">Meta do dia</dt><dd class="tot">${fmt(T.target)}</dd>
          <dt>Consumido</dt><dd>−${fmt(T.eaten.kcal)}</dd>
        </dl>
      </div>
      <p class="tiny" style="margin-top:10px">Gasto ativo${T.D.health ? ' (Saúde)' : ' estimado'}: <b class="num">${fmt(T.activity)} kcal</b>. A meta base já conta com <b class="num">${fmt(T.P.baseline)}</b>; ${T.extra >= 0 ? `o que passar disso vira bônus (${r0(S.profile.eatback * 100)}%)` : `abaixo disso a meta diminui`}.</p>
      <div class="grid3" style="margin-top:14px">
        ${macroBar('Proteína', T.eaten.p, T.macroTarget.p, 'var(--blue)', 'p')}
        ${macroBar('Carbo', T.eaten.c, T.macroTarget.c, 'var(--warn)', 'c')}
        ${macroBar('Gordura', T.eaten.f, T.macroTarget.f, 'var(--bad)', 'f')}
      </div>
      ${macroView ? macroDetail(meals, T) : ''}
    </div>

    <div class="row between" style="margin:22px 2px 0"><h2 style="margin:0">Refeições</h2><div class="row" style="gap:8px"><span class="tiny num">${fmt(T.eaten.kcal)} kcal</span><button class="btn-2" style="min-height:34px;padding:6px 12px" data-go="plano">📋 Meu plano</button></div></div>
    ${MEAL_TYPES.map((type) => {
      const list = meals.filter((m) => m.type === type);
      if (!list.length && type === 'Outros') return '';
      const sub = list.reduce((a, m) => a + m.kcal, 0);
      const open = openGroups.has(type) && list.length;
      const nItems = list.reduce((a, m) => a + (m.items?.length > 1 ? m.items.length : 1), 0);
      const gp = list.reduce((a, m) => ({ p: a.p + num(m.p), c: a.c + num(m.c), f: a.f + num(m.f) }), { p: 0, c: 0, f: 0 });
      return `<div class="card meal-group">
        <div class="row between">
          <div class="row" ${list.length ? `data-toggle-group="${type}" role="button" tabindex="0" aria-expanded="${!!open}"` : ''} style="gap:8px;flex:1;min-width:0;${list.length ? 'cursor:pointer' : ''}">
            <span style="font-size:20px">${MEAL_ICONS[type]}</span>
            <div style="min-width:0"><h3 style="margin:0">${type}${list.length ? ` <span style="font-size:12px;color:var(--ink-2)">${open ? '▲' : '▼'}</span>` : ''}</h3>
              ${list.length ? `<div class="tiny num">${nItems} ${nItems === 1 ? 'item' : 'itens'} · P ${r0(gp.p)} · C ${r0(gp.c)} · G ${r0(gp.f)}</div>` : ''}</div>
          </div>
          <div class="row" style="gap:6px">${list.length ? `<span class="num tiny" ${`data-toggle-group="${type}"`} style="font-weight:600;color:var(--ink-2);cursor:pointer">${fmt(sub)} kcal</span>` : ''}
            <button class="btn-2 addbtn" data-add-type="${type}" aria-label="Adicionar em ${type}">+</button></div>
        </div>
        ${open ? `<ul class="list" style="margin-top:4px">${list.map((m) => m.items?.length > 1
          ? m.items.map((it, ix) => { const nm = itemLabel(it); return `
          <li>
            ${ix === 0 && m.thumb ? `<img class="thumb" src="${m.thumb}" alt="">` : ''}
            <div class="grow" data-open-meal="${m.id}" role="button" tabindex="0" style="cursor:pointer"><div class="name" style="white-space:normal">${esc(nm)} <span style="color:var(--ink-2)">›</span></div>
              <div class="tiny num">${esc(m.time)} · P ${r0(it.protein_g)} · C ${r0(it.carbs_g)} · G ${r0(it.fat_g)}</div></div>
            <b class="num" data-open-meal="${m.id}" style="cursor:pointer">${fmt(it.kcal)}</b>
            <button class="x" data-star-item="${m.id}:${ix}" aria-label="Favoritar">${isFavorite(nm) ? '★' : '☆'}</button>
            <button class="x" data-del-item="${m.id}:${ix}" aria-label="Apagar">×</button>
          </li>`; }).join('')
          : `
          <li>
            ${m.thumb ? `<img class="thumb" src="${m.thumb}" alt="">` : ''}
            <div class="grow" data-open-meal="${m.id}" role="button" tabindex="0" style="cursor:pointer"><div class="name" style="white-space:normal">${esc(m.name)} <span style="color:var(--ink-2)">›</span></div>
              <div class="tiny num">${esc(m.time)} · P ${r0(m.p)} · C ${r0(m.c)} · G ${r0(m.f)}</div></div>
            <b class="num" data-open-meal="${m.id}" style="cursor:pointer">${fmt(m.kcal)}</b>
            <button class="x" data-star-meal="${m.id}" aria-label="Favoritar">${isFavorite(m.name) ? '★' : '☆'}</button>
            <button class="x" data-del-meal="${m.id}" aria-label="Apagar">×</button>
          </li>`).join('')}</ul>` : ''}
      </div>`;
    }).join('')}

    <div class="card">
      <div class="row between"><h2>Atividade</h2><button class="btn-ghost" data-go="atividade">Detalhes</button></div>
      <div class="grid3 num">
        <div><div class="tiny">Gasto ativo</div><b>${fmt(T.activity)}</b> <span class="tiny">kcal</span></div>
        <div><div class="tiny">Passos</div><b>${T.D.health?.steps != null ? fmt(T.D.health.steps) : '—'}</b></div>
        <div><div class="tiny">Treinos</div><b>${T.D.acts.length}</b></div>
      </div>
      ${!T.D.health ? `<p class="tiny" style="margin-top:8px">Sem dados do app Saúde hoje — usando estimativa do seu nível de atividade.</p>` : ''}
    </div>

    ${sug && Math.abs(sug.change) >= 50 && sug.adherence >= 0.6 ? `
      <div class="callout"><b>Ajuste sugerido:</b> seu peso está variando ${sug.trend > 0 ? '+' : ''}${r1(sug.trend)} kg/sem (plano: ${sug.planned > 0 ? '+' : ''}${r1(sug.planned)}).
      Sugiro ${sug.change > 0 ? 'aumentar' : 'reduzir'} a meta em ${Math.abs(sug.change)} kcal/dia.
      <div style="margin-top:8px"><button class="btn-ghost" data-go="progresso">Ver no Progresso ›</button></div></div>` : ''}

  `;
  bindCommon();
  $$('[data-toggle-group]').forEach((b) => b.onclick = () => {
    const g = b.dataset.toggleGroup; openGroups.has(g) ? openGroups.delete(g) : openGroups.add(g); render();
  });
  $$('[data-macro]').forEach((b) => b.onclick = () => { macroView = macroView === b.dataset.macro ? null : b.dataset.macro; render(); });
  $$('[data-macro-close]').forEach((b) => b.onclick = () => { macroView = null; render(); });
  bindPlanButtons();
  $$('[data-add-type]').forEach((b) => b.onclick = () => { regType = b.dataset.addType; draft = null; editCtx = null; tab = 'registrar'; render(); });
  $$('[data-open-meal]').forEach((b) => b.onclick = () => {
    const m = day().meals.find((x) => x.id === b.dataset.openMeal); if (!m) return;
    const items = m.items?.length ? m.items.map((i) => ({ ...i }))
      : [{ name: m.name, portion: '', kcal: m.kcal, protein_g: m.p, carbs_g: m.c, fat_g: m.f }];
    draft = { type: m.type, name: m.name, thumb: m.thumb, confidence: null, notes: '', items,
      editId: m.id, editDate: viewDate, editTime: m.time, origKcal: m.kcal, fav: false };
    tab = 'registrar'; render();
  });
  $$('[data-star-meal]').forEach((b) => b.onclick = () => {
    const m = day().meals.find((x) => x.id === b.dataset.starMeal);
    if (isFavorite(m.name)) { S.favorites = S.favorites.filter((f) => norm(f.name) !== norm(m.name)); toast('Removido dos favoritos'); }
    else { addFavorite(m); toast('Adicionado aos favoritos ⭐'); }
    save(); render();
  });
  const itemRef = (v) => { const [id, ix] = v.split(':'); const m = day().meals.find((x) => x.id === id); return [m, m?.items?.[+ix], +ix]; };
  $$('[data-star-item]').forEach((b) => b.onclick = () => {
    const [m, it] = itemRef(b.dataset.starItem); if (!it) return;
    const nm = itemLabel(it);
    if (isFavorite(nm)) { S.favorites = S.favorites.filter((f) => norm(f.name) !== norm(nm)); toast('Removido dos favoritos'); }
    else { addFavorite({ name: nm, type: m.type, kcal: it.kcal, p: it.protein_g, c: it.carbs_g, f: it.fat_g, items: [{ ...it }] }); toast('Adicionado aos favoritos ⭐'); }
    save(); render();
  });
  $$('[data-del-item]').forEach((b) => b.onclick = () => {
    const [m, it, ix] = itemRef(b.dataset.delItem); if (!it) return;
    if (!confirm(`Apagar “${itemLabel(it)}”?`)) return;
    m.items.splice(ix, 1);
    const t = m.items.reduce((a, i) => ({ kcal: a.kcal + num(i.kcal), p: a.p + num(i.protein_g), c: a.c + num(i.carbs_g), f: a.f + num(i.fat_g) }), { kcal: 0, p: 0, c: 0, f: 0 });
    Object.assign(m, { kcal: r0(t.kcal), p: r1(t.p), c: r1(t.c), f: r1(t.f) });
    if (m.items.length === 1 && MEAL_TYPES.includes(m.name)) m.name = itemLabel(m.items[0]);
    save(); render();
  });
  $$('[data-del-meal]').forEach((b) => b.onclick = () => {
    if (!confirm('Apagar esta refeição?')) return;
    const D = day(); D.meals = D.meals.filter((m) => m.id !== b.dataset.delMeal); save(); render();
  });
}

/* ----- REGISTRAR ----- */
let regMode = null;
let regPhotos = [];
let plate = [];        // itens montados pela busca de alimentos
let searchQuery = '';
const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const REG_MODES = [['foto', '📷', 'Foto'], ['buscar', '🔎', 'Buscar'], ['favoritos', '⭐', 'Favoritos'], ['texto', '✍️', 'Texto'], ['manual', '🔢', 'Manual']];
function itemLabel(it) {
  const por = String(it.portion || '').replace(/ \(.*\)$/, '');
  return por ? `${it.name} · ${por}` : it.name;
}
function pluralUnit(label) {
  // "unidade" → "unidades", "colher de sopa" → "colheres de sopa", "fatia média" → "fatias médias"
  if (/^(meia|meio|1\/2|long)\b/i.test(label)) return label;
  const pl = (w) => /ão$/i.test(w) ? w.slice(0, -2) + 'ões' : /[rz]$/i.test(w) ? w + 'es' : /[aeiouáéíóúâêô]$/i.test(w) ? w + 's' : /p$/i.test(w) ? w + 's' : w;
  const words = label.split(' ');
  words[0] = pl(words[0]);
  if (words[1] && /^(média|médio|pequena|pequeno|grande|drenada|ralada|raso|fundo)$/i.test(words[1])) words[1] = pl(words[1]);
  return words.join(' ');
}
function foodItem(food, qty, unitIx) {
  const [name, kcal, p, c, f, measures] = food;
  const unit = measures[unitIx];
  const grams = unit ? qty * unit[1] : qty;
  const k = grams / 100;
  const qtyTxt = String(r1(qty)).replace('.', ',');
  return { name, portion: unit ? `${qtyTxt} ${qty > 1 ? pluralUnit(unit[0]) : unit[0]} (${r0(grams)} g)` : `${r0(grams)} g`,
    kcal: kcal * k, protein_g: p * k, carbs_g: c * k, fat_g: f * k };
}
function recentMeals() {
  const seen = new Set(); const out = [];
  for (let i = 0; i <= 21 && out.length < 8; i++) {
    const D = S.days[addDays(today(), -i)]; if (!D) continue;
    for (const m of [...D.meals].reverse()) {
      const key = norm(m.name); if (seen.has(key)) continue;
      seen.add(key); out.push(m); if (out.length >= 8) break;
    }
  }
  return out;
}
function isFavorite(name) { return S.favorites.some((f) => norm(f.name) === norm(name)); }
function addFavorite(m) {
  if (isFavorite(m.name)) return false;
  S.favorites.push({ id: uid(), name: m.name, type: m.type, kcal: r0(m.kcal), p: r1(m.p), c: r1(m.c), f: r1(m.f), items: m.items || [] });
  return true;
}
// Texto colado do Claude: "#Tipo de refeição" e, abaixo, "nome | porção | kcal | P | C | G" por linha.
function parseMealPaste(text) {
  const meals = []; let cur = null;
  for (const raw of String(text).split(/\n+/)) {
    const line = raw.trim(); if (!line) continue;
    if (line.startsWith('#')) {
      const t = line.slice(1).trim();
      const type = MEAL_TYPES.find((x) => norm(x) === norm(t)) || t;
      cur = { type, name: type, items: [] }; meals.push(cur); continue;
    }
    const parts = line.split('|').map((x) => x.trim());
    if (parts.length < 6 || !cur) continue;
    const [name, portion, k, pp, cc, ff] = parts;
    cur.items.push({ name, portion, kcal: num(k), protein_g: num(pp), carbs_g: num(cc), fat_g: num(ff) });
  }
  return meals.filter((m) => m.items.length).map((m) => ({ ...m,
    kcal: m.items.reduce((a, i) => a + i.kcal, 0), p: m.items.reduce((a, i) => a + i.protein_g, 0),
    c: m.items.reduce((a, i) => a + i.carbs_g, 0), f: m.items.reduce((a, i) => a + i.fat_g, 0) }));
}
function logMeal(m, date = viewDate) {
  day(date).meals.push({ id: uid(), type: m.type, name: m.name, time: new Date().toTimeString().slice(0, 5),
    kcal: r0(m.kcal), p: r1(m.p), c: r1(m.c), f: r1(m.f), thumb: m.thumb || null, items: m.items || [] });
}
function renderRegistrar() {
  if (draft) return renderDraft();
  if (!regMode) regMode = S.settings.apiKey ? 'foto' : 'buscar';
  if (!regType) regType = mealTypeByHour();
  const T = dayTotals();
  app.innerHTML = `
    ${header('Registrar', `${prettyDate(viewDate)} · restam ${fmt(Math.max(0, T.remaining))} kcal`)}
    ${editCtx ? `<div class="callout" style="margin-top:12px">➕ Adicionando à refeição <b>${esc(editCtx.name)}</b> (${editCtx.items.length} ${editCtx.items.length === 1 ? 'item' : 'itens'}). Escolha o alimento abaixo.
      <div style="margin-top:8px"><button class="btn-ghost" id="ectxback">‹ Voltar para a refeição</button></div></div>` : ''}
    <div class="chips ${editCtx ? 'hidden' : ''}" id="mtype" role="radiogroup" aria-label="Qual refeição">
      ${MEAL_TYPES.map((t) => `<button role="radio" aria-checked="${t === regType}" class="chip ${t === regType ? 'on' : ''}" data-mt="${t}"><span>${MEAL_ICONS[t]}</span>${MEAL_SHORT[t]}</button>`).join('')}
    </div>
    <div class="card">
      <div class="seg seg-ico" id="seg">
        ${REG_MODES.map(([m, ico, label]) => `<button data-m="${m}" class="${regMode === m ? 'on' : ''}"><span>${ico}</span>${label}</button>`).join('')}
      </div>

      <div class="${regMode === 'buscar' ? '' : 'hidden'}" style="margin-top:14px">
        <input id="fq" type="search" placeholder="Buscar alimento (ex.: ovo, arroz, banana)" value="${esc(searchQuery)}" autocomplete="off">
        <div id="fres"></div>
        <div id="plate"></div>
        <p class="tiny" style="margin-top:10px">Valores aproximados da Tabela TACO (Unicamp) e USDA. Não achou? Cadastre em <b>Meus alimentos</b>, logo abaixo.</p>
      </div>

      <div class="${regMode === 'favoritos' ? '' : 'hidden'}" style="margin-top:14px" id="favs"></div>

      <div class="${regMode === 'foto' ? '' : 'hidden'}" style="margin-top:14px">
        <label class="photo-drop" for="ph">
          <span class="ico">📸</span><b>Tirar foto ou escolher da galeria</b>
          <span class="tiny">Dica: fotografe de cima, com o prato inteiro e um talher visível.</span>
        </label>
        <input id="ph" type="file" accept="image/*" multiple class="hidden">
        <div class="previews" id="prev">${regPhotos.map((p) => `<img src="${p.thumb}" alt="">`).join('')}</div>
        <label for="note">Observação (opcional)</label>
        <input id="note" placeholder="ex.: arroz integral, frango grelhado sem óleo, suco sem açúcar">
      </div>

      <div class="${regMode === 'texto' ? '' : 'hidden'}" style="margin-top:14px">
        <label for="desc">O que você comeu?</label>
        <textarea id="desc" placeholder="ex.: 2 ovos mexidos, 1 pão francês com requeijão e café com leite"></textarea>
      </div>

      <div class="${regMode === 'manual' ? '' : 'hidden'}" style="margin-top:14px">
        <label for="mn">Nome</label><input id="mn" placeholder="ex.: Barra de proteína">
        <div class="grid2">
          <div><label for="mk">kcal</label><input id="mk" inputmode="decimal"></div>
          <div><label for="mp">Proteína (g)</label><input id="mp" inputmode="decimal"></div>
          <div><label for="mc">Carbo (g)</label><input id="mc" inputmode="decimal"></div>
          <div><label for="mf">Gordura (g)</label><input id="mf" inputmode="decimal"></div>
        </div>
      </div>

      <div class="${['foto', 'texto', 'manual'].includes(regMode) ? '' : 'hidden'}">
        <button class="full" id="go" style="margin-top:16px">${regMode === 'manual' ? 'Continuar' : '✨ Calcular calorias com IA'}</button>
        ${!S.settings.apiKey && regMode !== 'manual' ? `<p class="tiny" style="margin-top:8px">Para usar a IA, adicione sua chave da API em <a href="#" data-go="ajustes">Ajustes</a>. Sem chave, use Buscar, Favoritos ou Manual.</p>` : ''}
      </div>
    </div>
    ${regMode === 'buscar' ? myFoodsBox() : ''}
    ${editCtx ? '' : `<details class="card" style="margin-top:12px"><summary>📋 Colar lançamento do Claude</summary>
      <p class="tiny" style="margin-top:6px">Cole aqui o texto que o Claude mandou na conversa. Entra no dia que está aberto em Hoje (<b>${prettyDate(viewDate)}</b>).</p>
      <textarea id="mimp" rows="6" placeholder="#Almoço&#10;Arroz branco | 4 colheres | 200 | 4 | 44 | 0,4" style="margin-top:6px"></textarea>
      <button class="full" id="mimpgo" style="margin-top:8px">Lançar refeições</button></details>`}
  `;
  bindCommon();
  if ($('#mimpgo')) $('#mimpgo').onclick = () => {
    const meals = parseMealPaste($('#mimp').value);
    if (!meals.length) return toast('Não entendi o texto. Cole exatamente o que o Claude mandou.');
    meals.forEach((m) => logMeal(m, viewDate)); save();
    toast(`${meals.length} ${meals.length === 1 ? 'refeição lançada' : 'refeições lançadas'} ✅ ${fmt(meals.reduce((a, m) => a + m.kcal, 0))} kcal`);
    tab = 'hoje'; render();
  };
  $$('#seg button').forEach((b) => b.onclick = () => { regMode = b.dataset.m; render(); });
  $$('#mtype .chip').forEach((b) => b.onclick = () => {
    regType = b.dataset.mt;
    $$('#mtype .chip').forEach((c) => { const on = c === b; c.classList.toggle('on', on); c.setAttribute('aria-checked', on); });
  });
  if (editCtx) $('#ectxback').onclick = () => { draft = editCtx; editCtx = null; render(); };
  if (regMode === 'buscar') { bindSearch(); bindMyFoods(); }
  if (regMode === 'favoritos') renderFavs();
  $('#ph').onchange = async (e) => {
    const files = [...e.target.files]; if (!files.length) return;
    try { regPhotos = regPhotos.concat(await prepPhotos(files)).slice(-4); }
    catch { toast('Não consegui abrir essa imagem.'); }
    $('#prev').innerHTML = regPhotos.map((p) => `<img src="${p.thumb}" alt="">`).join('');
  };
  $('#go').onclick = async (ev) => {
    const btn = ev.currentTarget;
    if (regMode === 'manual') {
      const kcal = num($('#mk').value); if (!kcal) return toast('Informe as calorias.');
      draft = { type: regType || mealTypeByHour(), name: $('#mn').value || 'Refeição', thumb: null, confidence: null, notes: '',
        items: [{ name: $('#mn').value || 'Item', portion: '', kcal, protein_g: num($('#mp').value), carbs_g: num($('#mc').value), fat_g: num($('#mf').value) }] };
      return render();
    }
    const note = regMode === 'foto' ? $('#note').value.trim() : $('#desc').value.trim();
    const photos = regMode === 'foto' ? regPhotos : [];
    if (regMode === 'foto' && !photos.length) return toast('Adicione ao menos uma foto.');
    if (regMode === 'texto' && !note) return toast('Descreva o que comeu.');
    btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> Analisando…`;
    try {
      const r = await analyzeMeal(photos, note);
      draft = { type: regType || mealTypeByHour(), name: r.meal_name, thumb: photos[0]?.thumb || null, confidence: r.confidence, notes: r.notes, items: r.items };
      regPhotos = [];
      render();
    } catch (e) {
      toast(e.message || String(e), 4500);
      btn.disabled = false; btn.textContent = '✨ Calcular calorias com IA';
    }
  };
}
function bindSearch() {
  const q = $('#fq');
  const showResults = () => {
    searchQuery = q.value;
    const res = $('#fres');
    const words = norm(q.value.trim()).split(/\s+/).filter(Boolean);
    if (!words.length) { res.innerHTML = ''; return; }
    const hits = allFoods().map((f, i) => [f, i, norm(f[0])])
      .filter(([, , n]) => words.every((w) => n.includes(w)))
      .sort((a, b) => a[2].indexOf(words[0]) - b[2].indexOf(words[0]) || a[2].length - b[2].length)
      .slice(0, 12);
    const combos = COMBOS.map((c, i) => [c, i, norm(c[0] + ' ' + c[1].map((x) => x[0]).join(' '))])
      .filter(([, , n]) => words.every((w) => n.includes(w)));
    const comboHtml = combos.map(([c, i]) => {
      const its = comboItems(c);
      return `<li data-combo="${i}" style="cursor:pointer"><div class="grow"><div class="name">🥤 ${esc(c[0])}</div>
        <div class="tiny">${its.map((x) => `${esc(x.name)} ${esc(x.portion.replace(/ \(.*\)$/, ''))}`).join(' + ')} ≈ ${fmt(its.reduce((a, x) => a + x.kcal, 0))} kcal</div></div>
        <span class="pill blue">+</span></li>`;
    }).join('');
    res.innerHTML = hits.length || combos.length ? `<ul class="list" style="margin-top:6px">${comboHtml}${hits.map(([f, i]) => {
      const m = f[5][0];
      return `<li data-food="${i}" style="cursor:pointer"><div class="grow"><div class="name">${f.mine ? '🏷️ ' : ''}${esc(f[0])}</div>
        <div class="tiny">${m ? `1 ${esc(m[0])} ≈ ${r0((f[1] * m[1]) / 100)} kcal · ` : ''}${f[1]} kcal/100 g</div></div>
        <span class="pill blue">+</span></li>`;
    }).join('')}</ul>` : `<p class="sub" style="margin-top:10px">Nada encontrado para “${esc(q.value)}”.</p>`;
    $$('[data-food]', res).forEach((li) => li.onclick = () => openFood(+li.dataset.food));
    $$('[data-combo]', res).forEach((li) => li.onclick = () => {
      const c = COMBOS[+li.dataset.combo];
      plate.push(...comboItems(c));
      q.value = ''; searchQuery = ''; bindSearch();
      toast(`${c[0]} adicionado (${c[1].length} itens)`);
    });
  };
  q.oninput = showResults;
  showResults();
  renderPlate();
}
// Alimentos cadastrados por você (valores do rótulo, por porção) viram o mesmo formato da TACO: por 100 g.
function customAsFood(c) {
  const g = num(c.grams) || 100, k = 100 / g;
  const f = [c.name, r1(c.kcal * k), r1(c.p * k), r1(c.c * k), r1(c.f * k), [[String(c.portion || '').replace(/^(1|uma?)\s+/i, '') || 'porção', g]]];
  f.mine = true; return f;
}
function allFoods() { return [...(S.customFoods || []).map(customAsFood), ...FOODS]; }
let myFoodEdit = null; // id do alimento em edição
function myFoodsBox() {
  const list = [...(S.customFoods || [])].sort((a, b) => a.name.localeCompare(b.name));
  const e = myFoodEdit ? S.customFoods.find((x) => x.id === myFoodEdit) : null;
  const v = (k) => (e && e[k] != null ? esc(String(e[k]).replace('.', ',')) : '');
  return `<details class="card" id="myfoods" style="margin-top:12px"${myFoodEdit || myFoodsOpen ? ' open' : ''}>
    <summary>🏷️ Meus alimentos (${list.length})</summary>
    <p class="tiny" style="margin-top:6px">Cadastre o que você come sempre, copiando o rótulo. Depois é só buscar pelo nome.</p>
    <label for="cfn">Nome</label><input id="cfn" placeholder="ex.: Iogurte Grego Vigor zero" value="${v('name')}">
    <div class="grid2">
      <div><label for="cfp">Porção (nome)</label><input id="cfp" placeholder="ex.: pote, fatia, scoop" value="${v('portion')}"></div>
      <div><label for="cfg">Porção (g ou ml)</label><input id="cfg" inputmode="decimal" placeholder="ex.: 100" value="${v('grams')}"></div>
      <div><label for="cfk">kcal da porção</label><input id="cfk" inputmode="decimal" value="${v('kcal')}"></div>
      <div><label for="cfpr">Proteína (g)</label><input id="cfpr" inputmode="decimal" value="${v('p')}"></div>
      <div><label for="cfc">Carbo (g)</label><input id="cfc" inputmode="decimal" value="${v('c')}"></div>
      <div><label for="cff">Gordura (g)</label><input id="cff" inputmode="decimal" value="${v('f')}"></div>
    </div>
    <button class="full" id="cfsave" style="margin-top:10px">${e ? 'Salvar alterações' : 'Cadastrar alimento'}</button>
    ${e ? `<button class="btn-ghost" id="cfcancel" style="margin-top:6px">Cancelar edição</button>` : ''}
    ${list.length ? `<ul class="list" style="margin-top:10px">${list.map((c) => `<li>
      <div class="grow" data-cfedit="${c.id}" style="cursor:pointer"><div class="name">${esc(c.name)} <span style="color:var(--ink-2)">›</span></div>
        <div class="tiny num">${esc(c.portion || 'porção')} (${r0(c.grams)} g) · ${fmt(c.kcal)} kcal · P ${r0(c.p)} · C ${r0(c.c)} · G ${r0(c.f)}</div></div>
      <button class="x" data-cfdel="${c.id}" aria-label="Apagar alimento">×</button></li>`).join('')}</ul>` : ''}
  </details>`;
}
let myFoodsOpen = false;
function bindMyFoods() {
  const box = $('#myfoods'); if (!box) return;
  box.ontoggle = () => { myFoodsOpen = box.open; };
  $('#cfsave').onclick = () => {
    const name = $('#cfn').value.trim(); const grams = num($('#cfg').value); const kcal = num($('#cfk').value);
    if (!name) return toast('Dê um nome ao alimento.');
    if (!(grams > 0)) return toast('Informe o tamanho da porção em g ou ml (está no rótulo).');
    if (!(kcal >= 0) || $('#cfk').value.trim() === '') return toast('Informe as kcal da porção.');
    const item = { id: myFoodEdit || uid(), name, portion: $('#cfp').value.trim() || 'porção', grams, kcal,
      p: num($('#cfpr').value), c: num($('#cfc').value), f: num($('#cff').value) };
    S.customFoods = (S.customFoods || []).filter((x) => x.id !== item.id).concat(item);
    const wasEdit = !!myFoodEdit; myFoodEdit = null; myFoodsOpen = true; save();
    toast(wasEdit ? 'Alimento atualizado ✅' : `${name} cadastrado ✅ Busque pelo nome para lançar.`); render();
  };
  if ($('#cfcancel')) $('#cfcancel').onclick = () => { myFoodEdit = null; render(); };
  $$('[data-cfedit]').forEach((b) => b.onclick = () => { myFoodEdit = b.dataset.cfedit; render(); });
  $$('[data-cfdel]').forEach((b) => b.onclick = () => {
    const c = S.customFoods.find((x) => x.id === b.dataset.cfdel);
    if (!c || !confirm(`Apagar "${c.name}" dos seus alimentos?`)) return;
    S.customFoods = S.customFoods.filter((x) => x.id !== c.id); if (myFoodEdit === c.id) myFoodEdit = null;
    myFoodsOpen = true; save(); toast('Alimento apagado'); render();
  });
}
function comboItems(c) {
  return c[1].map(([name, qty, ix]) => { const f = FOODS.find((x) => x[0] === name); return f && foodItem(f, qty, ix); }).filter(Boolean);
}
function openFood(i) {
  const f = allFoods()[i];
  $('#fres').innerHTML = `<div class="card" style="margin-top:10px;background:var(--bg);box-shadow:none">
    <div class="row between"><h3>${esc(f[0])}</h3><button class="x" id="fclose" aria-label="Fechar">×</button></div>
    <div class="grid2">
      <div><label for="fqty">Quantidade</label><input id="fqty" inputmode="decimal" value="1"></div>
      <div><label for="funit">Medida</label><select id="funit">
        ${f[5].map(([u], ix) => `<option value="${ix}">${esc(u)}</option>`).join('')}<option value="-1">gramas</option>
      </select></div>
    </div>
    <div id="fcalc" class="callout"></div>
    <button class="full" id="fadd" style="margin-top:10px">Adicionar ao prato</button>
  </div>`;
  const calc = () => {
    const it = foodItem(f, num($('#fqty').value), +$('#funit').value);
    $('#fcalc').innerHTML = `<b>${fmt(it.kcal)} kcal</b> · P ${r0(it.protein_g)} g · C ${r0(it.carbs_g)} g · G ${r0(it.fat_g)} g<div class="tiny">${esc(it.portion)}</div>`;
    return it;
  };
  $('#funit').onchange = () => { $('#fqty').value = $('#funit').value === '-1' ? '100' : '1'; calc(); };
  $('#fqty').oninput = calc;
  calc();
  $('#fclose').onclick = () => bindSearch();
  $('#fadd').onclick = () => {
    if (num($('#fqty').value) <= 0) return toast('Informe a quantidade.');
    plate.push(calc());
    $('#fq').value = ''; searchQuery = '';
    bindSearch();
    toast(`${f[0]} adicionado ao prato`);
  };
}
function renderPlate() {
  const el = $('#plate'); if (!el) return;
  if (!plate.length) { el.innerHTML = ''; return; }
  const tot = plate.reduce((a, i) => a + i.kcal, 0);
  el.innerHTML = `<div style="margin-top:16px">
    <div class="row between"><h3>Seu prato</h3><b class="num">${fmt(tot)} kcal</b></div>
    <ul class="list">${plate.map((i, ix) => `<li><div class="grow"><div class="name">${esc(i.name)}</div><div class="tiny">${esc(i.portion)}</div></div>
      <b class="num">${fmt(i.kcal)}</b><button class="x" data-prm="${ix}" aria-label="Remover">×</button></li>`).join('')}</ul>
    <button class="full" id="pgo" style="margin-top:8px">Continuar (${plate.length} ${plate.length > 1 ? 'itens' : 'item'})</button>
  </div>`;
  $$('[data-prm]', el).forEach((b) => b.onclick = () => { plate.splice(+b.dataset.prm, 1); renderPlate(); });
  $('#pgo').onclick = () => {
    const type = regType || mealTypeByHour();
    const name = plate.length === 1 ? `${plate[0].name} · ${plate[0].portion.replace(/ \(.*\)$/, '')}` : type;
    draft = { type, name, thumb: null, confidence: null, notes: '', items: plate.map((i) => ({ ...i })) };
    plate = [];
    render();
  };
}
function renderFavs() {
  const el = $('#favs');
  const rec = recentMeals();
  el.innerHTML = `
    <h3>Favoritos</h3>
    ${S.favorites.length ? `<ul class="list">${S.favorites.map((f) => `<li>
        <div class="thumb">${MEAL_ICONS[f.type] || '⭐'}</div>
        <div class="grow"><div class="name" style="white-space:normal">${esc(f.name)}</div><div class="tiny num">${esc(f.type)} · P ${r0(f.p)} · C ${r0(f.c)} · G ${r0(f.f)}</div></div>
        <b class="num">${fmt(f.kcal)}</b>
        <button class="btn-2 addbtn" data-fav-add="${f.id}" aria-label="Registrar ${esc(f.name)}">+</button>
        <button class="x" data-fav-del="${f.id}" aria-label="Remover dos favoritos">×</button></li>`).join('')}</ul>`
      : `<p class="sub">Nenhum favorito ainda. Ao salvar uma refeição, marque “⭐ Salvar como favorito”, ou toque na ☆ de uma refeição recente abaixo.</p>`}
    ${rec.length ? `<h3 style="margin-top:20px">Recentes</h3><ul class="list">${rec.map((m) => `<li>
        ${m.thumb ? `<img class="thumb" src="${m.thumb}" alt="">` : `<div class="thumb">${MEAL_ICONS[m.type] || '🍴'}</div>`}
        <div class="grow"><div class="name" style="white-space:normal">${esc(m.name)}</div><div class="tiny">${esc(m.type)}</div></div>
        <b class="num">${fmt(m.kcal)}</b>
        <button class="x" data-rec-star="${m.id}" aria-label="Favoritar">${isFavorite(m.name) ? '★' : '☆'}</button>
        <button class="btn-2 addbtn" data-rec-add="${m.id}" aria-label="Registrar de novo">+</button></li>`).join('')}</ul>` : ''}`;
  const done = (m) => { save(); toast(`Registrado ✅ ${fmt(m.kcal)} kcal`); render(); };
  const toDraft = (m) => {
    draft = { type: m.type, name: m.name, thumb: null, confidence: null, notes: '',
      items: m.items?.length ? m.items.map((i) => ({ ...i })) : [{ name: m.name, portion: '', kcal: m.kcal, protein_g: m.p, carbs_g: m.c, fat_g: m.f }] };
    render();
  };
  $$('[data-fav-add]', el).forEach((b) => b.onclick = () => { const f = S.favorites.find((x) => x.id === b.dataset.favAdd); if (editCtx) return toDraft(f); logMeal({ ...f, type: regType || f.type }); done(f); });
  $$('[data-fav-del]', el).forEach((b) => b.onclick = () => {
    const f = S.favorites.find((x) => x.id === b.dataset.favDel);
    if (!confirm(`Remover “${f.name}” dos favoritos?`)) return;
    S.favorites = S.favorites.filter((x) => x.id !== f.id); save(); render();
  });
  $$('[data-rec-add]', el).forEach((b) => b.onclick = () => { const m = rec.find((x) => x.id === b.dataset.recAdd); if (editCtx) return toDraft(m); logMeal({ ...m, type: regType || m.type }); done(m); });
  $$('[data-rec-star]', el).forEach((b) => b.onclick = () => {
    const m = rec.find((x) => x.id === b.dataset.recStar);
    if (isFavorite(m.name)) S.favorites = S.favorites.filter((f) => norm(f.name) !== norm(m.name));
    else { addFavorite(m); toast('Adicionado aos favoritos ⭐'); }
    save(); render();
  });
}
function draftTotals() {
  return draft.items.reduce((a, i) => ({ kcal: a.kcal + num(i.kcal), p: a.p + num(i.protein_g), c: a.c + num(i.carbs_g), f: a.f + num(i.fat_g) }), { kcal: 0, p: 0, c: 0, f: 0 });
}
function renderDraft() {
  if (editCtx && !draft.editId) {
    const added = draft.items.length;
    draft = { ...editCtx, items: [...editCtx.items, ...draft.items], notes: draft.notes || '', confidence: null };
    editCtx = null;
    setTimeout(() => toast(`${added} ${added === 1 ? 'alimento adicionado' : 'alimentos adicionados'} — toque em Salvar`), 50);
  }
  const t = draftTotals();
  const T = dayTotals();
  const ed = !!draft.editId;
  const after = T.remaining + (ed ? num(draft.origKcal) : 0) - t.kcal;
  const conf = { alta: ['', 'confiança alta'], media: ['warn', 'confiança média'], baixa: ['bad', 'confiança baixa'] }[draft.confidence];
  app.innerHTML = `
    ${ed ? header('Refeição', `Lançada às ${esc(draft.editTime || '')} · altere e toque em Salvar`) : header('Confira', 'Ajuste as quantidades se precisar')}
    <div class="card">
      ${draft.thumb || conf ? `<div class="row" style="margin-bottom:6px">
        ${draft.thumb ? `<img class="thumb" src="${draft.thumb}" alt="" style="width:64px;height:64px">` : ''}
        ${conf ? `<span class="pill ${conf[0]}">${conf[1]}</span>` : ''}
      </div>` : ''}
      <label for="dt" style="margin-top:0">Refeição</label>
      <select id="dt">${Object.keys(MEAL_ICONS).map((k) => `<option ${k === draft.type ? 'selected' : ''}>${k}</option>`).join('')}</select>
      <label for="dn">Nome <span class="tiny">(opcional)</span></label>
      <input id="dn" value="${MEAL_TYPES.includes(draft.name) || draft.name === 'Refeição' ? '' : esc(draft.name)}" placeholder="ex.: Combo whey, Marmita do almoço">
      <table class="items">
        <thead><tr><th>Item</th><th class="r">kcal</th><th class="r">P/C/G</th><th></th></tr></thead>
        <tbody>${draft.items.map((i, ix) => `
          <tr><td><div style="font-weight:600">${esc(i.name)}</div><div class="tiny">${esc(i.portion)}</div></td>
            <td class="r"><input class="n" data-k="${ix}" inputmode="decimal" value="${r0(i.kcal)}"></td>
            <td class="r tiny num">${r0(i.protein_g)}/${r0(i.carbs_g)}/${r0(i.fat_g)}</td>
            <td><button class="x" data-rm="${ix}" aria-label="Remover">×</button></td></tr>`).join('')}
        </tbody>
      </table>
      ${ed ? `<button class="btn-2 full" id="addmore" style="margin-top:10px">＋ Adicionar alimento</button>` : ''}
      <div class="row between" style="margin-top:12px"><b>Total</b><b class="num">${fmt(t.kcal)} kcal</b></div>
      <div class="tiny num">Proteína ${r0(t.p)} g · Carbo ${r0(t.c)} g · Gordura ${r0(t.f)} g</div>
      ${draft.notes ? `<div class="callout">${esc(draft.notes)}</div>` : ''}
      <div class="callout" style="background:${after < 0 ? 'var(--bad-soft)' : 'var(--accent-soft)'}">
        ${ed ? 'Com esta refeição' : 'Depois desta refeição'}: <b style="color:${after < 0 ? 'var(--bad)' : 'var(--accent)'}">${after < 0 ? `${fmt(-after)} kcal acima da meta` : `restam ${fmt(after)} kcal`}</b>
      </div>
      <label class="row" style="margin-top:14px;font-size:15px;color:var(--ink);cursor:pointer">
        <input type="checkbox" id="dfav" style="width:22px;height:22px;flex:none" ${draft.fav ? 'checked' : ''}> ⭐ Salvar também como favorito
      </label>
      <div class="grid2" style="margin-top:14px">
        <button class="btn-2" id="cancel">${ed ? 'Fechar' : 'Descartar'}</button>
        <button id="save">Salvar</button>
      </div>
    </div>`;
  const dname = () => $('#dn').value.trim() || $('#dt').value;
  $$('[data-k]').forEach((inp) => inp.onchange = () => {
    const i = draft.items[+inp.dataset.k]; const old = num(i.kcal) || 1; const nw = num(inp.value);
    const f = nw / old; // escala macros proporcionalmente
    i.kcal = nw; i.protein_g *= f; i.carbs_g *= f; i.fat_g *= f; draft.name = dname(); draft.type = $('#dt').value; render();
  });
  $$('[data-rm]').forEach((b) => b.onclick = () => { draft.items.splice(+b.dataset.rm, 1); draft.name = dname(); draft.type = $('#dt').value; render(); });
  $('#dfav').onchange = (e) => { draft.fav = e.target.checked; };
  $('#dt').onchange = () => { draft.type = $('#dt').value; };
  if (ed) $('#addmore').onclick = () => {
    editCtx = { ...draft, name: dname(), type: $('#dt').value };
    draft = null; regType = editCtx.type; searchQuery = ''; plate = [];
    if (regMode === 'foto' && !S.settings.apiKey) regMode = 'buscar';
    render();
  };
  $('#cancel').onclick = () => { draft = null; ed ? go('hoje') : render(); };
  $('#save').onclick = () => {
    const tt = draftTotals();
    const m = { type: $('#dt').value, name: dname(), kcal: tt.kcal, p: tt.p, c: tt.c, f: tt.f, thumb: draft.thumb, items: draft.items };
    let edited = false;
    if (ed) {
      const D = day(draft.editDate); const ix = D.meals.findIndex((x) => x.id === draft.editId);
      if (ix >= 0) { const o = D.meals[ix]; D.meals[ix] = { ...o, type: m.type, name: m.name, kcal: r0(m.kcal), p: r1(m.p), c: r1(m.c), f: r1(m.f), items: m.items }; edited = true; }
    }
    if (!edited) logMeal(m);
    const favAdded = $('#dfav').checked && addFavorite(m);
    save(); draft = null; toast(favAdded ? 'Refeição salva e favoritada ⭐' : edited ? 'Refeição atualizada ✅' : 'Refeição salva ✅'); go('hoje');
  };
}

/* ----- ATIVIDADE ----- */
function healthNum(raw) {
  let t = String(raw).trim();
  if (t.includes('.') && t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (t.includes(',')) t = t.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); // 9.400 passos
  const n = parseFloat(t); return isFinite(n) ? n : null;
}
function parseHealth(text) {
  const s = String(text || '');
  const pick = (keys) => {
    for (const k of keys) { const m = s.match(new RegExp(`${k}\\s*[=:]\\s*([\\d.,]+)`, 'i')); if (m) { const v = healthNum(m[1]); if (v != null) return v; } }
    return null;
  };
  const dm = s.match(/date\s*[=:]\s*(\d{4}-\d{2}-\d{2})/i);
  return {
    active: pick(['active', 'ativa', 'energia']), steps: pick(['steps', 'passos']),
    weight: pick(['weight', 'peso']), exercise: pick(['exercise', 'exercicio', 'exercício']),
    date: dm ? dm[1] : null,
  };
}
function applyHealth(h, fallbackDate = today()) {
  if (h.active == null && h.steps == null && h.weight == null) return false;
  const d = h.date || fallbackDate;
  const D = day(d);
  D.health = { active: h.active != null ? r0(h.active) : D.health?.active ?? null, steps: h.steps != null ? r0(h.steps) : D.health?.steps ?? null,
    exercise: h.exercise != null ? r0(h.exercise) : null, ts: Date.now() };
  if (h.weight && h.weight > 25 && h.weight < 400) addWeight(d, h.weight);
  save();
  return true;
}
function addWeight(date, kg, fat) {
  const old = S.weights.find((w) => w.date === date);
  S.weights = S.weights.filter((w) => w.date !== date);
  const e = { date, kg: Math.round(kg * 100) / 100 };
  const f = fat ?? old?.fat; if (f) e.fat = f;
  S.weights.push(e);
  S.weights.sort((a, b) => a.date.localeCompare(b.date));
}
/* Sincronização automática via ntfy.sh: o Atalho faz POST do texto FIT;… num tópico secreto, o app busca ao abrir. */
function syncTopic() {
  if (!S.settings.syncTopic) {
    const a = new Uint8Array(12); crypto.getRandomValues(a);
    S.settings.syncTopic = 'fitcoach-' + [...a].map((b) => (b % 36).toString(36)).join('');
    save();
  }
  return S.settings.syncTopic;
}
const syncUrl = () => `https://ntfy.sh/${syncTopic()}`;
function sanitizeHealth(h) {
  if (h.active != null && (h.active > 4000 || (h.steps != null && h.steps > 1000 && h.active === h.steps))) h.active = null;
  return h;
}
let syncBusy = false;
async function pullHealth(manual = false) {
  if (!S.profile || syncBusy) return 0;
  syncBusy = true;
  try {
    const r = await fetch(`${syncUrl()}/json?poll=1&since=all`, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const last = S.settings.syncLast || 0; let newest = last, n = 0, lastH = null;
    for (const line of (await r.text()).split('\n')) {
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.event !== 'message' || !(m.time > last)) continue;
      const h = sanitizeHealth(parseHealth(m.message));
      if (applyHealth(h, iso(new Date(m.time * 1000)))) { n++; lastH = h; }
      newest = Math.max(newest, m.time);
    }
    S.settings.syncCheck = Date.now();
    if (newest > last) S.settings.syncLast = newest;
    save();
    if (n) { toast(`Saúde sincronizado ✅${lastH?.active != null ? ' ' + fmt(lastH.active) + ' kcal' : ''}${lastH?.steps != null ? ' · ' + fmt(lastH.steps) + ' passos' : ''}`); render(); }
    else if (manual) { toast('Nada novo. Rode o atalho e tente de novo.'); render(); }
    return n;
  } catch { if (manual) toast('Não consegui buscar agora (sem internet?).'); return 0; }
  finally { syncBusy = false; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncOnOpen(); });

function renderAtividade() {
  const T = dayTotals();
  const D = T.D;
  app.innerHTML = `
    ${header('Atividade', prettyDate(viewDate), dateNav())}
    <div class="card">
      <h2>App Saúde do iPhone</h2>
      ${D.health ? `<div class="grid3 num">
          <div><div class="tiny">Energia ativa</div><b>${D.health.active != null ? fmt(D.health.active) : '—'}</b></div>
          <div><div class="tiny">Passos</div><b>${D.health.steps != null ? fmt(D.health.steps) : '—'}</b></div>
          <div><div class="tiny">Atualizado</div><b>${new Date(D.health.ts).toTimeString().slice(0, 5)}</b></div>
        </div>` : `<p class="sub">Ainda sem dados importados para este dia.</p>`}
      <div style="margin-top:12px;padding:12px;border:1px solid var(--line);border-radius:12px">
        <b>⚡ Automático (sem colar)</b>
        <p class="tiny" style="margin:6px 0">O atalho envia os números para este endereço e o app busca sozinho quando você abre.</p>
        <code id="surl" style="display:block;word-break:break-all;user-select:all;-webkit-user-select:all;padding:8px;border-radius:8px;background:var(--bg)">${syncUrl()}</code>
        <div class="grid2" style="margin-top:8px">
          <button class="btn-2" id="scopy">Copiar endereço</button>
          <button class="btn-2" id="spull">Buscar agora</button>
        </div>
        <p class="tiny" style="margin-top:6px">${S.settings.syncLast ? 'Último envio recebido: ' + new Date(S.settings.syncLast * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'Ainda nenhum envio recebido.'}</p>
      </div>
      <label for="htxt" style="margin-top:12px">📋 Ou manual: rode o atalho, depois <b>toque e segure</b> no campo abaixo → <b>Colar</b></label>
      <textarea id="htxt" rows="2" placeholder="Toque e segure aqui → Colar" style="margin-top:6px"></textarea>
      <button class="btn-2 full" id="hgo" style="margin-top:8px">Importar texto colado</button>
      <details style="margin-top:12px">
        <summary>Como conectar ao app Saúde (1 vez só)</summary>
        <p class="tiny" style="margin:8px 0">O iPhone não deixa apps web lerem o Saúde direto. A ponte é um Atalho que lê os dados e copia para cá:</p>
        <ol class="steps">
          <li>Abra o app <b>Atalhos</b> → <b>+</b> → nomeie como <b>FitCoach Saúde</b>.</li>
          <li>Adicione <b>Encontrar Amostras de Saúde</b>: Tipo = <b>Energia Ativa</b>, Data de Início = <b>Hoje</b>. Depois <b>Calcular Estatísticas</b> → <b>Soma</b>.</li>
          <li>Repita para <b>Passos</b> (Soma). Opcional: <b>Peso</b>, ordenado pelo mais recente, limite 1.</li>
          <li>Adicione <b>Texto</b> com: <code>FIT;active=[Soma energia];steps=[Soma passos];weight=[Peso]</code> (toque nas variáveis para inseri-las).</li>
          <li>Adicione <b>Obter Conteúdo do URL</b>: URL = o endereço ⚡ acima; em ▸ mude <b>Método</b> para <b>POST</b>, <b>Corpo</b> para <b>Arquivo</b> e escolha a variável <b>Texto</b>.</li>
          <li>Em Atalhos → Automação, agende para rodar todo dia (Executar Imediatamente). Ao abrir o FitCoach, ele busca sozinho.</li>
          <li>Sem internet? Troque o passo 5 por <b>Copiar para Área de Transferência</b> e cole no campo manual.</li>
        </ol>
      </details>
    </div>

    <div class="card">
      <h2>Adicionar treino</h2>
      <p class="tiny" style="margin-bottom:6px">Use para treinos que <b>não</b> aparecem no app Saúde (sem Apple Watch), senão conta em dobro.</p>
      <label for="at">Atividade</label>
      <select id="at">${METS.map(([n, m]) => `<option value="${m}">${n}</option>`).join('')}</select>
      <div class="grid2">
        <div><label for="am">Minutos</label><input id="am" inputmode="numeric" value="45"></div>
        <div><label for="ak">kcal (calculado)</label><input id="ak" inputmode="numeric"></div>
      </div>
      <button class="full" id="aadd" style="margin-top:12px">Adicionar</button>
    </div>

    <div class="card">
      <h2>Treinos do dia</h2>
      ${D.acts.length ? `<ul class="list">${D.acts.map((a) => `<li><div class="thumb">🏋️</div>
        <div class="grow"><div class="name">${esc(a.name)}</div><div class="tiny">${a.minutes} min</div></div>
        <b class="num">${fmt(a.kcal)}</b><button class="x" data-del-act="${a.id}" aria-label="Apagar">×</button></li>`).join('')}</ul>`
        : `<p class="sub">Nenhum treino manual.</p>`}
      <p class="tiny" style="margin-top:10px">Você “ganha de volta” ${r0(S.profile.eatback * 100)}% das calorias de exercício acima do seu nível de rotina (${fmt(T.P.baseline)} kcal). Bônus de hoje: <b>${T.bonus >= 0 ? '+' : '−'}${fmt(Math.abs(T.bonus))} kcal</b>.</p>
    </div>`;
  bindCommon();
  const calc = () => { $('#ak').value = r0(num($('#at').value) * currentWeight() * (num($('#am').value) / 60)); };
  calc(); $('#at').onchange = calc; $('#am').oninput = calc;
  $('#aadd').onclick = () => {
    const sel = $('#at'); const minutes = r0(num($('#am').value)); const kcal = r0(num($('#ak').value));
    if (!minutes || !kcal) return toast('Informe a duração.');
    day().acts.push({ id: uid(), name: sel.options[sel.selectedIndex].text, minutes, kcal }); save(); toast('Treino adicionado 💪'); render();
  };
  $$('[data-del-act]').forEach((b) => b.onclick = () => { const D2 = day(); D2.acts = D2.acts.filter((a) => a.id !== b.dataset.delAct); save(); render(); });
  const doImport = (txt) => {
    const h = parseHealth(txt);
    if (h.active != null && sanitizeHealth({ ...h }).active == null) {
      h.active = null;
      toast('Energia ativa parece errada (igual aos passos?). Importei só os passos — confira a 1ª variável no Atalho.', 5000);
      if (applyHealth(h, viewDate)) { const hd = day(h.date || viewDate).health; if (hd) hd.active = null; save(); render(); }
      return;
    }
    if (applyHealth(h, viewDate)) { toast(`Importado: ${h.active != null ? fmt(h.active) + ' kcal ativas' : ''}${h.steps != null ? ' · ' + fmt(h.steps) + ' passos' : ''}`); render(); }
    else toast('Não encontrei dados. O texto deve ter active=… e/ou steps=…', 4000);
  };
  $('#scopy').onclick = async () => {
    try { await navigator.clipboard.writeText(syncUrl()); toast('Endereço copiado ✅'); }
    catch { toast('Toque e segure no endereço → Copiar'); }
  };
  $('#spull').onclick = () => pullHealth(true);
  const ht = $('#htxt');
  ht.oninput = () => { if (/(active|steps|passos|weight|peso)\s*[=:]\s*\d/i.test(ht.value)) doImport(ht.value); };
  $('#hgo').onclick = () => doImport(ht.value);
}

/* ----- RECEITAS ----- */
let recipeView = null;          // id da receita aberta
let recipeQuery = '';
const openRecipeCats = new Set(); // blocos abertos (começam fechados)
function recipeMacros(r) { const s = r.perServing || {}; return `P ${r0(s.p || 0)} · C ${r0(s.c || 0)} · G ${r0(s.f || 0)}`; }
function renderReceitas() {
  if (recipeView) { const r = RECIPES.find((x) => x.id === recipeView); if (r) return renderReceita(r); recipeView = null; }
  const words = norm(recipeQuery.trim()).split(/\s+/).filter(Boolean);
  const match = (r) => words.every((w) => norm(`${r.name} ${(r.ingredients || []).join(' ')}`).includes(w));
  const row = (r) => `<li data-recipe="${esc(r.id)}" style="cursor:pointer">
      <div class="thumb">${r.emoji || '🍴'}</div>
      <div class="grow"><div class="name" style="white-space:normal">${esc(r.name)} <span style="color:var(--ink-2)">›</span></div>
        <div class="tiny num">${esc(r.serving || '1 porção')} · ${recipeMacros(r)}</div></div>
      <b class="num">${fmt(r.perServing?.kcal || 0)}</b></li>`;
  app.innerHTML = `
    ${header('Receitas', RECIPES.length ? `${RECIPES.length} ${RECIPES.length === 1 ? 'receita' : 'receitas'} · calorias por porção` : 'Suas receitas saudáveis')}
    ${RECIPES.length ? `<input id="rq" type="search" placeholder="Buscar receita ou ingrediente" value="${esc(recipeQuery)}" autocomplete="off" style="margin-top:12px">` : ''}
    ${words.length ? `<div class="card"><ul class="list">${RECIPES.filter(match).map(row).join('') || `<p class="sub">Nada encontrado para “${esc(recipeQuery)}”.</p>`}</ul></div>`
      : RECIPE_CATS.map(([cat, ico, label]) => {
        const list = RECIPES.filter((r) => r.cat === cat);
        const open = openRecipeCats.has(cat);
        return `<div class="card meal-group">
          <div class="row between" data-rcat="${cat}" role="button" tabindex="0" aria-expanded="${open}" style="cursor:pointer">
            <div class="row" style="gap:8px"><span style="font-size:20px">${ico}</span>
              <div><h3 style="margin:0">${label} <span style="font-size:12px;color:var(--ink-2)">${open ? '▲' : '▼'}</span></h3>
              <div class="tiny">${list.length ? `${list.length} ${list.length === 1 ? 'receita' : 'receitas'}` : 'Nenhuma ainda'}</div></div></div>
          </div>
          ${open ? `
            ${list.length ? `<ul class="list" style="margin-top:4px">${list.map(row).join('')}</ul>` : `<p class="sub" style="margin-top:8px">Mande a foto de uma receita na conversa com o Claude e ela aparece aqui.</p>`}` : ''}
        </div>`;
      }).join('')}
    ${RECIPES.length ? '' : `<p class="tiny" style="margin:16px 4px">Viu uma receita na internet? Mande a foto na conversa com o Claude: ele calcula as calorias por porção e coloca no bloco certo.</p>`}
  `;
  bindCommon();
  const rq = $('#rq');
  if (rq) { rq.oninput = () => { const pos = rq.selectionStart; recipeQuery = rq.value; renderReceitas(); const n = $('#rq'); n.focus(); n.setSelectionRange(pos, pos); }; }
  $$('[data-rcat]').forEach((b) => b.onclick = () => { const c = b.dataset.rcat; openRecipeCats.has(c) ? openRecipeCats.delete(c) : openRecipeCats.add(c); render(); });
  $$('[data-recipe]').forEach((b) => b.onclick = () => { recipeView = b.dataset.recipe; render(); });
}
function renderReceita(r) {
  const s = r.perServing || { kcal: 0, p: 0, c: 0, f: 0 };
  const T = dayTotals(today());
  app.innerHTML = `
    <button class="btn-ghost" id="rback" style="margin-top:12px">‹ Receitas</button>
    ${header(`${r.emoji || '🍴'} ${esc(r.name)}`, `${esc(r.serving || '1 porção')}${r.servings ? ` · rende ${r.servings} ${r.servings === 1 ? 'porção' : 'porções'}` : ''}${r.time ? ` · ${esc(r.time)}` : ''}`)}
    <div class="card">
      <div class="grid3 num" style="grid-template-columns:repeat(4,1fr)">
        <div><div class="tiny">kcal</div><b>${fmt(s.kcal)}</b></div>
        <div><div class="tiny">Proteína</div><b>${r0(s.p)} g</b></div>
        <div><div class="tiny">Carbo</div><b>${r0(s.c)} g</b></div>
        <div><div class="tiny">Gordura</div><b>${r0(s.f)} g</b></div>
      </div>
      <p class="tiny" style="margin-top:6px">Por porção. Hoje restam ${fmt(Math.max(0, T.remaining))} kcal.</p>
    </div>
    <div class="card">
      <h3>Ingredientes</h3>
      <ul style="margin:8px 0 0 18px;line-height:1.6">${(r.ingredients || []).map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
    </div>
    <div class="card">
      <h3>Modo de preparo</h3>
      <ol class="steps" style="margin-top:8px">${(r.steps || []).map((i) => `<li>${esc(i)}</li>`).join('')}</ol>
      ${r.tip ? `<div class="callout">💡 ${esc(r.tip)}</div>` : ''}
      ${r.source ? `<p class="tiny" style="margin-top:8px">Fonte: ${esc(r.source)}</p>` : ''}
    </div>
    <div class="card">
      <h3>Comi esta receita</h3>
      <div class="grid2">
        <div><label for="rqty">Quantidade</label><select id="rqty">
          ${[0.5, 1, 1.5, 2, 3].map((q) => `<option value="${q}" ${q === 1 ? 'selected' : ''}>${String(q).replace('.', ',')} ${q > 1 ? 'porções' : 'porção'}</option>`).join('')}</select></div>
        <div><label for="rtype">Refeição</label><select id="rtype">
          ${MEAL_TYPES.map((t) => `<option ${t === mealTypeByHour() ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      </div>
      <button class="full" id="rlog" style="margin-top:12px">Registrar ${fmt(s.kcal)} kcal</button>
    </div>`;
  bindCommon();
  const q = () => num($('#rqty').value) || 1;
  $('#rqty').onchange = () => { $('#rlog').textContent = `Registrar ${fmt(s.kcal * q())} kcal`; };
  $('#rback').onclick = () => { recipeView = null; render(); };
  $('#rlog').onclick = () => {
    const k = q(); const qt = String(k).replace('.', ',');
    const items = r.items?.length
      ? r.items.map((i) => ({ ...i, portion: k === 1 ? i.portion : `${i.portion} × ${qt}`, kcal: num(i.kcal) * k, protein_g: num(i.protein_g) * k, carbs_g: num(i.carbs_g) * k, fat_g: num(i.fat_g) * k }))
      : [{ name: r.name, portion: `${qt} ${k > 1 ? 'porções' : 'porção'}`, kcal: s.kcal * k, protein_g: s.p * k, carbs_g: s.c * k, fat_g: s.f * k }];
    logMeal({ type: $('#rtype').value, name: `${r.name} · ${qt} ${k > 1 ? 'porções' : 'porção'}`, kcal: s.kcal * k, p: s.p * k, c: s.c * k, f: s.f * k, items }, today());
    save(); toast(`Registrado ✅ ${fmt(s.kcal * k)} kcal em ${$('#rtype').value}`);
  };
}


/* ----- MEU PLANO ----- */
function activePlan() { return MEAL_PLANS.find((p) => p.id === S.planId) || MEAL_PLANS[0]; }
function planOption(type, ix) {
  const o = activePlan()?.meals?.[type]?.[ix]; if (!o) return null;
  const items = o.items.map(([name, qty, uix, med]) => {
    const f = allFoods().find((x) => x[0] === name); if (!f) return null;
    const it = foodItem(f, qty, uix);
    if (med) it.portion = `${med} (${r0(uix >= 0 && f[5][uix] ? qty * f[5][uix][1] : qty)} g)`;
    return it;
  }).filter(Boolean);
  const t = items.reduce((a, i) => ({ kcal: a.kcal + i.kcal, p: a.p + i.protein_g, c: a.c + i.carbs_g, f: a.f + i.fat_g }), { kcal: 0, p: 0, c: 0, f: 0 });
  return { type, ix, name: o.name, src: o.src, items, ...t };
}
function planPick(type) { return (S.planPick || {})[type] || 0; }
function planHint(type) {
  const o = planOption(type, planPick(type)); if (!o) return '';
  return `<div class="plan-hint" style="margin-top:8px;padding:8px 10px;border-radius:10px;background:var(--bg-2,rgba(127,127,127,.08))">
    <div class="tiny">📋 Sugestão do plano</div>
    <div class="row between" style="gap:8px">
      <div style="min-width:0;cursor:pointer" data-plan-edit="${type}|${o.ix}" role="button"><b style="font-size:14px">${esc(o.name)}</b><div class="tiny num">${fmt(o.kcal)} kcal · P ${r0(o.p)} · C ${r0(o.c)} · G ${r0(o.f)}</div></div>
      <button class="btn-2" style="min-height:34px;padding:6px 10px;white-space:nowrap" data-plan-edit="${type}|${o.ix}">Ver ›</button>
    </div></div>`;
}
function bindPlanButtons() {
  $$('[data-plan-eat]').forEach((b) => b.onclick = () => {
    const [type, ix] = b.dataset.planEat.split('|'); const o = planOption(type, +ix); if (!o) return;
    logMeal({ type, name: o.name, kcal: o.kcal, p: o.p, c: o.c, f: o.f, items: o.items.map((i) => ({ ...i, kcal: r0(i.kcal), protein_g: r1(i.protein_g), carbs_g: r1(i.carbs_g), fat_g: r1(i.fat_g) })) });
    save(); toast(`Registrado ✅ ${fmt(o.kcal)} kcal em ${type}`); render();
  });
  $$('[data-plan-edit]').forEach((b) => b.onclick = () => {
    const [type, ix] = b.dataset.planEdit.split('|'); const o = planOption(type, +ix); if (!o) return;
    draft = { type, name: o.name, thumb: null, confidence: null, notes: '', items: o.items.map((i) => ({ ...i })), fav: false };
    editCtx = null; tab = 'registrar'; render();
  });
  $$('[data-plan-pick]').forEach((b) => b.onclick = () => {
    const [type, ix] = b.dataset.planPick.split('|'); S.planPick = { ...(S.planPick || {}), [type]: +ix }; save(); render();
  });
}
function renderPlano() {
  const P = activePlan();
  const types = MEAL_TYPES.filter((t) => P?.meals?.[t]?.length);
  const picked = types.filter((t) => t !== 'Outros').map((t) => planOption(t, planPick(t))).filter(Boolean);
  const tot = picked.reduce((a, o) => ({ kcal: a.kcal + o.kcal, p: a.p + o.p, c: a.c + o.c, f: a.f + o.f }), { kcal: 0, p: 0, c: 0, f: 0 });
  const D = day();
  app.innerHTML = `
    <button class="btn-ghost" data-go="hoje" style="margin-top:12px">‹ Hoje</button>
    ${header('📋 Meu plano', esc(P?.name || ''))}
    ${MEAL_PLANS.length > 1 ? `<div class="card"><label for="plsel">Plano ativo</label><select id="plsel">${MEAL_PLANS.map((p) => `<option value="${p.id}" ${p.id === P.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>` : ''}
    <div class="card">
      <p class="tiny" style="margin:0 0 10px">${esc(P?.note || '')}</p>
      <div class="grid3 num" style="grid-template-columns:repeat(4,1fr)">
        <div><div class="tiny">Dia do plano</div><b>${fmt(tot.kcal)}</b> <span class="tiny">kcal</span></div>
        <div><div class="tiny">Proteína</div><b>${r0(tot.p)} g</b></div>
        <div><div class="tiny">Carbo</div><b>${r0(tot.c)} g</b></div>
        <div><div class="tiny">Gordura</div><b>${r0(tot.f)} g</b></div>
      </div>
      <p class="tiny" style="margin-top:8px">Aqui é só consulta: nada é lançado até você tocar em “Comi esta”. Somando a opção ⭐ de cada refeição. Toque em “Usar esta” para escolher a opção ⭐ de cada refeição.</p>
    </div>
    ${types.map((t) => {
      return `<h2 style="margin:22px 2px 6px">${t === 'Outros' && P.labels?.[t] ? '🌙' : MEAL_ICONS[t]} ${esc(P.labels?.[t] || t)}</h2>
      ${P.meals[t].map((_, ix) => { const o = planOption(t, ix); const on = planPick(t) === ix; return `
        <div class="card" style="${on ? 'outline:2px solid var(--accent);outline-offset:-2px' : ''}">
          <div class="row between" style="gap:8px"><h3 style="margin:0">${on ? '⭐ ' : ''}${esc(o.name)}</h3><b class="num" style="white-space:nowrap">${fmt(o.kcal)} kcal</b></div>
          <div class="tiny num">${o.src ? esc(o.src) : `Opção ${ix + 1}`} · P ${r0(o.p)} · C ${r0(o.c)} · G ${r0(o.f)}</div>
          <ul style="margin:8px 0 0 18px;line-height:1.6">${o.items.map((i) => `<li><b>${esc(i.portion)}</b> de ${esc(i.name)} <span class="tiny num">${fmt(i.kcal)} kcal</span></li>`).join('')}</ul>
          <button class="full" data-plan-eat="${t}|${ix}" style="margin-top:10px;white-space:nowrap">✅ Comi esta</button>
          <div class="row" style="gap:6px;margin-top:6px">
            <button class="btn-2" data-plan-edit="${t}|${ix}" style="flex:1;white-space:nowrap">✏️ Ajustar</button>
            ${on ? '' : `<button class="btn-2" data-plan-pick="${t}|${ix}" style="flex:1;white-space:nowrap">⭐ Usar esta</button>`}
          </div>
        </div>`; }).join('')}`;
    }).join('')}
    ${(P.guide || []).map(([title, lines]) => `<details class="card"><summary style="cursor:pointer;font-weight:600">📖 ${esc(title)}</summary><ul style="margin:10px 0 0 18px;line-height:1.6">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></details>`).join('')}
    <p class="tiny" style="margin:16px 4px">Lança no dia aberto na tela Hoje (${esc(prettyDate(viewDate))}). “Ajustar” abre a refeição para você mudar quantidades antes de salvar.</p>`;
  bindCommon(); bindPlanButtons();
  const sel = $('#plsel'); if (sel) sel.onchange = () => { S.planId = sel.value; save(); render(); };
}

/* ----- DOCE ----- */
const HEALTHY_SWEETS = [
  ['Chocolate 70% cacau (2 quadradinhos, 20 g)', 110, 'Coma devagar, com um café.'],
  ['Iogurte natural + mel + canela (170 g)', 140, '1 colher de chá de mel e canela a gosto.'],
  ['Banana assada com canela', 110, 'Banana em rodelas na airfryer 8 min, canela por cima.'],
  ['Morangos com 1 colher de chocolate derretido', 120, '10 morangos + 10 g de chocolate meio amargo.'],
  ['Picolé de fruta (sem leite)', 70, 'Prefira os de polpa, sem cobertura.'],
  ['“Sorvete” de banana congelada', 120, 'Bata 1 banana congelada com 1 colher de cacau.'],
  ['Mousse de whey + cacau', 150, '1 scoop whey + 1 colher de cacau + 100 ml de leite, bata e gele.'],
  ['Maçã com pasta de amendoim (1 colher de chá)', 130, 'Maçã fatiada + 7 g de pasta de amendoim.'],
];
let cravingResult = null;
let cravingPhoto = null;
function renderDoce() {
  const T = dayTotals(today());
  const rem = T.remaining;
  app.innerHTML = `
    ${header('Vontade de doce?', `Hoje: restam <b class="num">${fmt(Math.max(0, rem))}</b> kcal${rem < 0 ? ` (você está ${fmt(-rem)} acima)` : ''}`)}
    <div class="card">
      <label for="cw">O que você quer comer?</label>
      <input id="cw" placeholder="ex.: brigadeiro, 1 fatia de bolo de cenoura, sorvete…">
      <label class="photo-drop" for="cph" style="margin-top:10px;padding:14px">
        <span>${cravingPhoto ? `<img src="${cravingPhoto.thumb}" style="width:64px;height:64px;border-radius:10px;object-fit:cover" alt="">` : '📷 Foto do doce (opcional)'}</span>
      </label>
      <input id="cph" type="file" accept="image/*" class="hidden">
      <button class="full" id="cgo" style="margin-top:12px">Posso comer?</button>
    </div>
    <div id="cres">${cravingResult ? cravingHTML(cravingResult) : ''}</div>
    <div class="card">
      <h2>Opções mais leves que cabem agora</h2>
      <ul class="list">${HEALTHY_SWEETS.filter(([, k]) => k <= Math.max(rem, 0) + 20).map(([n, k, h]) => `
        <li><div class="grow"><div class="name" style="white-space:normal">${n}</div><div class="tiny">${h}</div></div>
        <b class="num">${k}</b><button class="btn-2" style="min-height:34px;padding:6px 10px" data-quick="${esc(n)}|${k}">+</button></li>`).join('')
        || '<li class="sub">Seu saldo de hoje está zerado. Que tal um chá ou café sem açúcar? Amanhã tem mais 😉</li>'}</ul>
    </div>`;
  $('#cph').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; cravingPhoto = (await prepPhotos([f]))[0]; renderDoce(); };
  $('#cgo').onclick = async (ev) => {
    const want = $('#cw').value.trim();
    if (!want && !cravingPhoto) return toast('Conte o que você quer comer.');
    const btn = ev.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Calculando…';
    const ctx = {
      horario: new Date().toTimeString().slice(0, 5),
      objetivo: `${S.profile.goal < currentWeight() ? 'perder' : 'manter/ganhar'} peso: ${currentWeight()} kg → ${S.profile.goal} kg`,
      meta_kcal_hoje: r0(T.target), consumido_kcal: r0(T.eaten.kcal), saldo_restante_kcal: r0(rem),
      proteina_g: `${r0(T.eaten.p)} de ${T.macroTarget.p}`,
      refeicoes_registradas: T.D.meals.map((m) => `${m.time} ${m.type}: ${m.name} (${m.kcal} kcal)`),
    };
    const content = [];
    if (cravingPhoto) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64(cravingPhoto.full) } });
    content.push({ type: 'text', text: `Contexto do dia:\n${JSON.stringify(ctx, null, 2)}\n\nVontade: ${want || '(ver foto)'}` });
    try {
      cravingResult = await claudeJSON({ system: CRAVING_SYSTEM, content, schema: CRAVING_SCHEMA, effort: 'low' });
      cravingResult._thumb = cravingPhoto?.thumb || null;
      cravingPhoto = null;
      renderDoce();
    } catch (e) {
      toast(e.message || String(e), 4500); btn.disabled = false; btn.textContent = 'Posso comer?';
    }
  };
  bindCravingButtons();
}
function cravingHTML(r) {
  const v = { pode: ['ok', '✅ Pode, sem culpa'], porcao_menor: ['warn', '⚖️ Pode, numa porção menor'], melhor_nao: ['bad', '🛑 Hoje melhor não'] }[r.verdict];
  return `<div class="verdict ${v[0]}">
    <h3>${v[1]}</h3>
    <div class="muted">${esc(r.desired_item)} ≈ <b class="num">${fmt(r.desired_kcal)} kcal</b>${r.recommended_portion ? ` · porção sugerida: <b>${esc(r.recommended_portion)}</b>` : ''}</div>
    <p style="margin-top:8px">${esc(r.message)}</p>
    ${r.verdict !== 'melhor_nao' ? `<button class="btn-2" style="margin-top:10px" data-quick="${esc(r.desired_item + (r.recommended_portion ? ' (' + r.recommended_portion + ')' : ''))}|${r0(r.desired_kcal)}|t">Registrar que comi</button>` : ''}
  </div>
  ${r.alternatives?.length ? `<div class="card"><h2>Alternativas mais saudáveis</h2><ul class="list">${r.alternatives.map((a) => `
    <li><div class="grow"><div class="name" style="white-space:normal">${esc(a.name)}</div><div class="tiny">${esc(a.how_to)}</div></div>
    <b class="num">${fmt(a.kcal)}</b><button class="btn-2" style="min-height:34px;padding:6px 10px" data-quick="${esc(a.name)}|${r0(a.kcal)}">+</button></li>`).join('')}</ul></div>` : ''}`;
}
function bindCravingButtons() {
  $$('[data-quick]').forEach((b) => b.onclick = () => {
    const [name, kcal, withThumb] = b.dataset.quick.split('|');
    const k = num(kcal);
    // estimativa de macros de doce: 55% carbo, 35% gordura, 10% proteína
    day(today()).meals.push({ id: uid(), type: 'Outros', name, time: new Date().toTimeString().slice(0, 5), kcal: r0(k),
      p: r1(k * 0.1 / 4), c: r1(k * 0.55 / 4), f: r1(k * 0.35 / 9), thumb: withThumb ? cravingResult?._thumb || null : null, items: [] });
    save(); cravingResult = null; toast('Registrado 🍫'); viewDate = today(); go('hoje');
  });
}

/* ----- PROGRESSO ----- */
let coachResult = null;
function weightChart() {
  const ws = [...S.weights].sort((a, b) => a.date.localeCompare(b.date)).slice(-60);
  if (ws.length < 2) return `<p class="sub">Registre seu peso algumas vezes por semana para ver o gráfico.</p>`;
  const W = 340, H = 160, pad = 26;
  const xs = ws.map((w) => new Date(w.date).getTime());
  const ys = ws.map((w) => w.kg).concat([S.profile.goal]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.floor(Math.min(...ys) - 0.5), y1 = Math.ceil(Math.max(...ys) + 0.5);
  const X = (t) => pad + ((t - x0) / Math.max(1, x1 - x0)) * (W - pad - 8);
  const Y = (v) => 8 + (1 - (v - y0) / Math.max(0.1, y1 - y0)) * (H - pad - 8);
  const path = ws.map((w, i) => `${i ? 'L' : 'M'}${X(new Date(w.date).getTime()).toFixed(1)},${Y(w.kg).toFixed(1)}`).join('');
  const gy = Y(S.profile.goal);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de peso">
    <line x1="${pad}" x2="${W - 8}" y1="${gy}" y2="${gy}" stroke="var(--accent)" stroke-dasharray="4 4"/>
    <text x="${W - 10}" y="${gy - 4}" text-anchor="end">meta ${S.profile.goal} kg</text>
    <text x="2" y="${Y(y1) + 4}">${y1}</text><text x="2" y="${Y(y0)}">${y0}</text>
    <path d="${path}" fill="none" stroke="var(--blue)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${ws.map((w) => `<circle cx="${X(new Date(w.date).getTime())}" cy="${Y(w.kg)}" r="3" fill="var(--blue)"/>`).join('')}
    <text x="${pad}" y="${H - 6}">${new Date(ws[0].date + 'T12:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</text>
    <text x="${W - 8}" y="${H - 6}" text-anchor="end">${new Date(ws[ws.length - 1].date + 'T12:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</text>
  </svg>`;
}
function weekChart() {
  const W = 340, H = 140, days = [];
  for (let i = 6; i >= 0; i--) { const d = addDays(today(), -i); const t = dayTotals(d); days.push({ d, kcal: t.eaten.kcal, target: t.target }); }
  const max = Math.max(...days.map((x) => Math.max(x.kcal, x.target))) * 1.1 || 1;
  const bw = (W - 20) / 7;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Calorias da semana">
    ${days.map((x, i) => {
      const h = (x.kcal / max) * (H - 30), ty = H - 20 - (x.target / max) * (H - 30), bx = 10 + i * bw;
      const c = x.kcal === 0 ? 'var(--line)' : x.kcal > x.target ? 'var(--bad)' : 'var(--accent)';
      return `<rect x="${bx + 6}" y="${H - 20 - h}" width="${bw - 12}" height="${Math.max(h, 2)}" rx="4" fill="${c}"/>
        <line x1="${bx + 2}" x2="${bx + bw - 2}" y1="${ty}" y2="${ty}" stroke="var(--ink-3)" stroke-dasharray="3 3"/>
        <text x="${bx + bw / 2}" y="${H - 5}" text-anchor="middle">${new Date(x.d + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'narrow' })}</text>`;
    }).join('')}
  </svg>`;
}
let weightHistoryOpen = false;
function weightImportBox() {
  return `<details style="margin-top:10px"><summary class="tiny">Importar várias pesagens de uma vez</summary>
    <p class="tiny" style="margin-top:6px">Uma por linha: <b>data peso gordura%</b> (gordura é opcional). Ex.: <span class="num">19/12/2026 87,60 27,5</span></p>
    <textarea id="wimp" rows="5" placeholder="19/12/2026 87,60 27,5" style="margin-top:6px"></textarea>
    <button class="full" id="wimpgo" style="margin-top:8px">Importar pesagens</button></details>`;
}
function parseWeightLines(text) {
  const out = [];
  for (const line of String(text).split(/\n+/)) {
    const m = line.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})\D+?(\d{2,3}(?:[.,]\d+)?)(?:\D+(\d{1,2}(?:[.,]\d+)?))?/);
    if (!m) continue;
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    const date = `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    const kg = num(m[4]); const fat = m[5] ? num(m[5]) : null;
    if (isNaN(new Date(date)) || date > today() || kg < 25 || kg > 400) continue;
    out.push({ date, kg, fat: fat > 2 && fat < 70 ? fat : null });
  }
  return out;
}
function weightHistory() {
  const ws = [...S.weights].sort((a, b) => b.date.localeCompare(a.date));
  if (!ws.length) return '';
  const wantsLoss = S.profile.goal < S.profile.startWeight;
  const kgTxt = (n) => String(n).replace('.', ',');
  return `<details style="margin-top:14px"${weightHistoryOpen ? ' open' : ''} id="whist">
    <summary>Histórico de pesagens (${ws.length})</summary>
    <ul class="list" style="margin-top:6px">${ws.map((w, i) => {
      const prev = ws[i + 1]; const dlt = prev ? r1(w.kg - prev.kg) : null;
      const cls = !dlt ? 'blue' : (dlt < 0) === wantsLoss ? '' : 'warn';
      return `<li>
        <div class="grow"><div class="name num">${kgTxt(w.kg)} kg</div>
          <div class="tiny">${new Date(w.date + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}${w.fat ? ` · gordura ${kgTxt(w.fat)}%` : ''}</div></div>
        ${dlt != null ? `<span class="pill ${cls} num">${dlt > 0 ? '+' : ''}${kgTxt(dlt)}</span>` : ''}
        <button class="btn-ghost" data-wedit="${w.date}">Editar</button>
        <button class="x" data-wdel="${w.date}" aria-label="Apagar pesagem">×</button>
      </li>`;
    }).join('')}</ul>
    ${weightImportBox()}
  </details>`;
}
function renderProgresso() {
  const p = S.profile, w = currentWeight(), P = plan();
  const t = weightTrend(21);
  const sug = adaptiveSuggestion();
  const toGo = r1(w - p.goal);
  let eta = '';
  const rate = t && Math.abs(t.perWeek) > 0.05 && Math.sign(t.perWeek) === Math.sign(-toGo) ? Math.abs(t.perWeek) : p.pace;
  if (Math.abs(toGo) > 0.2 && rate > 0) { const weeks = Math.abs(toGo) / rate; const d = new Date(); d.setDate(d.getDate() + weeks * 7); eta = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); }
  app.innerHTML = `
    ${header('Progresso', `${w} kg → meta ${p.goal} kg`)}
    <div class="card">
      <div class="grid3 num">
        <div><div class="tiny">Atual</div><b class="big" style="font-size:24px">${w}</b><span class="tiny"> kg</span></div>
        <div><div class="tiny">Falta</div><b class="big" style="font-size:24px">${Math.abs(toGo)}</b><span class="tiny"> kg</span></div>
        <div><div class="tiny">Tendência</div><b class="big" style="font-size:24px">${t ? (t.perWeek > 0 ? '+' : '') + r1(t.perWeek) : '—'}</b><span class="tiny"> kg/sem</span></div>
      </div>
      ${eta ? `<p class="tiny" style="margin-top:8px">No ritmo ${t ? 'atual' : 'planejado'}, você chega na meta por volta de <b>${eta}</b>.</p>` : ''}
      <div style="margin-top:12px">${weightChart()}</div>
      <div class="grid2" style="margin-top:12px">
        <div><label for="wkg" style="margin-top:0">Peso (kg)</label><input id="wkg" inputmode="decimal" placeholder="ex.: 87,6"></div>
        <div><label for="wdt" style="margin-top:0">Data</label><input id="wdt" type="date" value="${today()}" max="${today()}"></div>
      </div>
      <button class="full" id="wadd" style="margin-top:10px">Salvar pesagem</button>
      <p class="tiny" style="margin-top:6px">Pese-se de manhã, em jejum, após ir ao banheiro. O app usa a tendência, não o número de um dia.</p>
      ${weightHistory()}
    </div>

    <div class="card">
      <h2>Últimos 7 dias</h2>
      ${weekChart()}
      <p class="tiny">Barras = consumido · tracejado = meta do dia</p>
    </div>

    <div class="card">
      <h2>Ajuste automático da meta</h2>
      ${sug ? `<p class="muted" style="font-size:14px">Tendência real: <b>${sug.trend > 0 ? '+' : ''}${r1(sug.trend)} kg/sem</b> · planejado: <b>${sug.planned > 0 ? '+' : ''}${r1(sug.planned)} kg/sem</b> · registros: <b>${r0(sug.adherence * 100)}%</b> dos dias.</p>
        ${sug.adherence < 0.6 ? `<p class="tiny" style="margin-top:6px">Registre as refeições em mais dias para eu poder ajustar com segurança.</p>`
        : Math.abs(sug.change) < 50 ? `<p style="margin-top:6px">✅ Você está no ritmo. Mantenha a meta atual.</p>`
        : `<p style="margin-top:6px">Sugestão: <b>${sug.change > 0 ? '+' : ''}${sug.change} kcal/dia</b> na meta base.</p>
           <button class="full" style="margin-top:10px" data-apply="${sug.change}">Aplicar ajuste</button>`}`
        : `<p class="sub">Preciso de pelo menos 3 pesagens em 7+ dias para calcular sua tendência.</p>`}
      <p class="tiny" style="margin-top:10px">Meta base atual: <b class="num">${fmt(P.base)} kcal</b> (gasto estimado ${fmt(P.baseTdee)} ${P.losing ? '−' : P.gaining ? '+' : '±'} ${fmt(P.losing || P.gaining ? P.delta : 0)}${S.adjust ? ` ${S.adjust > 0 ? '+' : '−'} ${Math.abs(S.adjust)} de ajuste` : ''}).
      ${S.adjust ? `<button class="btn-ghost" id="resetadj">Zerar ajustes</button>` : ''}</p>
    </div>

    <div class="card">
      <h2>Revisão do coach (IA)</h2>
      <p class="sub">Analisa suas 2 últimas semanas: alimentação, treinos e peso.</p>
      <button class="full" id="coach" style="margin-top:10px">🧠 Pedir revisão</button>
      <div id="coachres">${coachResult ? coachHTML(coachResult) : ''}</div>
    </div>`;
  bindCommon();
  $('#wadd').onclick = () => {
    const kg = num($('#wkg').value); const d = $('#wdt').value || today();
    if (kg < 25 || kg > 400) return toast('Peso inválido.');
    if (d > today()) return toast('A data não pode ser no futuro.');
    const existed = S.weights.some((w) => w.date === d);
    addWeight(d, kg); save(); toast(existed ? 'Pesagem atualizada' : 'Peso salvo'); render();
  };
  const wh = $('#whist'); if (wh) wh.ontoggle = () => { weightHistoryOpen = wh.open; };
  const wi = $('#wimpgo'); if (wi) wi.onclick = () => {
    const rows = parseWeightLines($('#wimp').value);
    if (!rows.length) return toast('Não achei pesagens. Use: 19/12/2026 87,60 27,5');
    rows.forEach((r) => addWeight(r.date, r.kg, r.fat)); save();
    weightHistoryOpen = true; toast(`${rows.length} pesagens importadas ✅`); render();
  };
  $$('[data-wedit]').forEach((b) => b.onclick = () => {
    const d = b.dataset.wedit; const cur = S.weights.find((w) => w.date === d);
    const v = prompt(`Corrigir peso de ${new Date(d + 'T12:00').toLocaleDateString('pt-BR')} (kg):`, String(cur.kg).replace('.', ','));
    if (v == null) return; const kg = num(v);
    if (kg < 25 || kg > 400) return toast('Peso inválido.');
    addWeight(d, kg); save(); toast('Pesagem corrigida'); render();
  });
  $$('[data-wdel]').forEach((b) => b.onclick = () => {
    const d = b.dataset.wdel;
    if (!confirm(`Apagar a pesagem de ${new Date(d + 'T12:00').toLocaleDateString('pt-BR')}?`)) return;
    S.weights = S.weights.filter((w) => w.date !== d); save(); toast('Pesagem apagada'); render();
  });
  $$('[data-apply]').forEach((b) => b.onclick = () => { S.adjust = (S.adjust || 0) + num(b.dataset.apply); S.coachLog.push({ date: today(), headline: 'Ajuste automático', adjust: num(b.dataset.apply) }); save(); toast('Meta ajustada'); render(); });
  const ra = $('#resetadj'); if (ra) ra.onclick = () => { S.adjust = 0; save(); render(); };
  $('#coach').onclick = async (ev) => {
    const btn = ev.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Analisando…';
    const hist = [];
    for (let i = 14; i >= 0; i--) {
      const d = addDays(today(), -i); const x = S.days[d]; if (!x) continue; const tt = dayTotals(d);
      hist.push({ dia: d, meta: r0(tt.target), consumido: r0(tt.eaten.kcal), proteina_g: r0(tt.eaten.p), refeicoes: x.meals.length,
        gasto_ativo: r0(tt.activity), passos: x.health?.steps ?? null, treinos: x.acts.map((a) => `${a.name} ${a.minutes}min`) });
    }
    const ctx = {
      perfil: { sexo: p.sex, idade: p.age, altura_cm: p.height, peso_atual: w, meta_peso: p.goal, ritmo_kg_semana: p.pace },
      meta_base_kcal: r0(P.base), ajuste_atual: S.adjust, piso_kcal: P.floor, proteina_meta_g: P.protein,
      tendencia_peso_kg_sem: t ? r1(t.perWeek) : null, pesagens: S.weights.slice(-20), dias: hist,
    };
    try {
      coachResult = await claudeJSON({ system: COACH_SYSTEM, content: [{ type: 'text', text: JSON.stringify(ctx) }], schema: COACH_SCHEMA, effort: 'high' });
      render();
    } catch (e) { toast(e.message || String(e), 4500); btn.disabled = false; btn.textContent = '🧠 Pedir revisão'; }
  };
  $$('[data-coach-apply]').forEach((b) => b.onclick = () => {
    const a = num(b.dataset.coachApply); S.adjust = (S.adjust || 0) + a; S.coachLog.push({ date: today(), headline: coachResult.headline, adjust: a });
    coachResult = null; save(); toast('Meta ajustada pelo coach'); render();
  });
}
function coachHTML(r) {
  return `<div style="margin-top:14px">
    <h3>${esc(r.headline)}</h3>
    <p class="muted" style="margin-top:6px;font-size:15px">${esc(r.analysis)}</p>
    <ul style="margin:10px 0 0 18px;font-size:15px">${r.tips.map((t) => `<li style="margin:4px 0">${esc(t)}</li>`).join('')}</ul>
    <div class="callout"><b>Treino da semana:</b> ${esc(r.workout_plan)}</div>
    ${r.suggested_adjust_kcal ? `<button class="full" style="margin-top:10px" data-coach-apply="${r.suggested_adjust_kcal}">Aplicar ${r.suggested_adjust_kcal > 0 ? '+' : ''}${r.suggested_adjust_kcal} kcal na meta</button>` : `<p class="tiny" style="margin-top:8px">Sem mudança na meta por enquanto.</p>`}
  </div>`;
}

/* ----- AJUSTES / ONBOARDING ----- */
function renderAjustes() {
  const p = S.profile || { name: '', sex: 'm', age: 35, height: 175, startWeight: 85, goal: 78, pace: 0.5, factor: 1.2, eatback: 0.75 };
  const first = !S.profile;
  app.innerHTML = `
    ${header(first ? 'Bem-vindo 👋' : 'Ajustes', first ? 'Vamos calcular sua meta. Leva 1 minuto.' : '', first ? '' : `<button class="btn-2" style="min-height:36px" data-go="hoje">Fechar</button>`)}
    ${first ? cloudCard().replace('Entre com seu e-mail para guardar tudo na nuvem.', 'Já usa o FitCoach em outro celular? Entre com seu e-mail para trazer seus dados.') : ''}
    <div class="card">
      <h2>Seu perfil</h2>
      <label for="pn">Nome</label><input id="pn" value="${esc(p.name)}" autocomplete="given-name">
      <div class="grid2">
        <div><label for="ps">Sexo</label><select id="ps"><option value="m" ${p.sex === 'm' ? 'selected' : ''}>Masculino</option><option value="f" ${p.sex === 'f' ? 'selected' : ''}>Feminino</option></select></div>
        <div><label for="pa">Idade</label><input id="pa" inputmode="numeric" value="${p.age}"></div>
        <div><label for="ph2">Altura (cm)</label><input id="ph2" inputmode="numeric" value="${p.height}"></div>
        <div><label for="pw">Peso atual (kg)</label><input id="pw" inputmode="decimal" value="${first ? p.startWeight : currentWeight()}"></div>
        <div><label for="pg">Meta (kg)</label><input id="pg" inputmode="decimal" value="${p.goal}"></div>
        <div><label for="pp">Ritmo (kg/semana)</label><select id="pp">
          ${[[0.25, '0,25 · leve'], [0.5, '0,5 · recomendado'], [0.75, '0,75 · acelerado'], [1, '1,0 · agressivo']].map(([v, l]) => `<option value="${v}" ${p.pace == v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></div>
      </div>
      <label for="pf">Rotina fora dos treinos</label>
      <select id="pf">
        ${[[1.2, 'Sentado a maior parte do dia'], [1.3, 'Em pé / anda um pouco no trabalho'], [1.45, 'Trabalho físico / anda muito']].map(([v, l]) => `<option value="${v}" ${p.factor == v ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
      <label for="pe">Calorias de exercício que você “ganha de volta”</label>
      <select id="pe">${[[0.5, '50% (mais conservador)'], [0.75, '75% (recomendado)'], [1, '100%']].map(([v, l]) => `<option value="${v}" ${p.eatback == v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div id="preview" class="callout"></div>
    </div>

    <div class="card">
      <h2>Inteligência artificial</h2>
      <p class="tiny">As fotos são analisadas pelo Claude, da Anthropic. Crie uma chave em <b>console.anthropic.com</b> → API Keys e cole aqui. Ela fica salva só neste iPhone.</p>
      <label for="ak2">Chave da API</label>
      <input id="ak2" type="password" autocomplete="off" placeholder="sk-ant-…" value="${esc(S.settings.apiKey)}">
      <label for="am2">Modelo</label>
      <select id="am2">
        ${[['claude-opus-5-5', 'Claude Opus 5.5 · mais preciso'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5 · equilibrado'], ['claude-haiku-5-5', 'Claude Haiku 5.5 · mais barato']]
          .map(([v, l]) => `<option value="${v}" ${S.settings.model === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
      <label for="th">Aparência</label>
      <select id="th">${[['auto', 'Automática'], ['light', 'Clara'], ['dark', 'Escura']].map(([v, l]) => `<option value="${v}" ${S.settings.theme === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </div>

    <button class="full" id="psave" style="margin-top:14px">${first ? 'Começar' : 'Salvar'}</button>

    ${first ? '' : cloudCard()}
    ${first ? '' : `<div class="card">
      <h2>Seus dados</h2>
      <p class="tiny">${cloud ? 'Seus dados já estão na nuvem. Se quiser uma cópia extra, toque em Exportar' : 'Tudo fica guardado só neste aparelho. Toque em Exportar'} e escolha <b>Salvar em Arquivos → iCloud Drive</b> para ter uma cópia segura.
        ${S.settings.lastBackup ? `Último backup: <b>${new Date(S.settings.lastBackup + 'T12:00').toLocaleDateString('pt-BR')}</b>.` : '<b>Você ainda não fez nenhum backup.</b>'}</p>
      <div class="grid2" style="margin-top:10px">
        <button class="btn-2" id="exp">⬇️ Exportar backup</button>
        <label class="btn btn-2" for="imp" style="cursor:pointer">⬆️ Importar</label>
      </div>
      <input id="imp" type="file" accept="application/json,.json" class="hidden">
      <button class="btn-bad full" id="wipe" style="margin-top:10px">Apagar tudo</button>
    </div>`}

    <div class="card">
      <h2>Instalar no iPhone</h2>
      <ol class="steps"><li>Abra este endereço no <b>Safari</b>.</li><li>Toque em <b>Compartilhar</b> (quadrado com seta).</li><li>Escolha <b>Adicionar à Tela de Início</b>.</li></ol>
      <p class="tiny" style="margin-top:8px">Este app não substitui acompanhamento de nutricionista ou médico. Estimativas por foto têm margem de erro de ~10–20%.</p>
    </div>`;
  bindCommon();
  bindCloud();
  const read = () => ({
    name: $('#pn').value.trim(), sex: $('#ps').value, age: r0(num($('#pa').value)), height: r0(num($('#ph2').value)),
    startWeight: r1(num($('#pw').value)), goal: r1(num($('#pg').value)), pace: num($('#pp').value), factor: num($('#pf').value), eatback: num($('#pe').value),
  });
  const preview = () => {
    const q = read(); if (!q.age || !q.height || !q.startWeight) return;
    const B = bmr(q, q.startWeight), tdee = B * q.factor, losing = q.goal < q.startWeight, gaining = q.goal > q.startWeight;
    const d = Math.min(1000, (q.pace * 7700) / 7), floor = q.sex === 'f' ? 1200 : 1500;
    const base = Math.max(floor, tdee + (losing ? -d : gaining ? d : 0) + (S.adjust || 0));
    const weeks = Math.abs(q.startWeight - q.goal) / q.pace;
    $('#preview').innerHTML = `Metabolismo basal <b>${fmt(B)}</b> · gasto sem treino <b>${fmt(tdee)}</b><br>
      Sua meta: <b>${fmt(base)} kcal/dia</b> + bônus de exercício. ${weeks > 0.5 ? `Previsão: ~${Math.ceil(weeks)} semanas.` : ''}
      ${base === floor ? '<br><span class="tiny">Meta no piso de segurança — considere um ritmo menor.</span>' : ''}`;
  };
  $$('input,select', app).forEach((el) => el.addEventListener('input', preview)); preview();
  $('#psave').onclick = () => {
    const q = read();
    if (!q.age || !q.height || !q.startWeight || !q.goal) return toast('Preencha idade, altura, peso e meta.');
    const wasFirst = !S.profile;
    S.profile = { ...(S.profile || { startDate: today() }), ...q };
    if (wasFirst || !S.weights.length) addWeight(today(), q.startWeight);
    else if (q.startWeight !== currentWeight()) addWeight(today(), q.startWeight);
    S.settings.apiKey = $('#ak2').value.trim(); S.settings.model = $('#am2').value; S.settings.theme = $('#th').value;
    save(); toast('Salvo ✅'); go('hoje');
  };
  if (!first) {
    $('#exp').onclick = async () => {
      const data = { ...S, settings: { ...S.settings, apiKey: '' } };
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const file = new File([blob], `fitcoach-backup-${today()}.json`, { type: 'application/json' });
      // No iPhone abre a folha de compartilhar: "Salvar em Arquivos" guarda no iCloud Drive.
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: 'Backup FitCoach' }); S.settings.lastBackup = today(); save(); return; }
        catch (err) { if (err?.name === 'AbortError') return; }
      }
      S.settings.lastBackup = today(); save();
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `fitcoach-backup-${today()}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    $('#imp').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const data = JSON.parse(await f.text()); if (!data.profile) throw 0;
        const key = S.settings.apiKey; S = Object.assign(defaultState(), data); if (!S.settings.apiKey) S.settings.apiKey = key;
        save(); toast('Backup restaurado'); go('hoje');
      } catch { toast('Arquivo de backup inválido.'); }
    };
    $('#wipe').onclick = () => { if (confirm('Apagar todos os dados deste aparelho? Não dá para desfazer. (A cópia na nuvem continua lá.)')) { localStorage.removeItem(STORE_KEY); cloud = null; cloudStore(); S = defaultState(); go('ajustes'); } };
  }
}

/* ---------------- inicialização ---------------- */
// Importação via URL: ...?health=1&active=520&steps=9400&weight=82.4&date=2026-11-04
(() => {
  const q = new URLSearchParams(location.search);
  if (S.profile && (q.has('active') || q.has('steps') || q.has('weight'))) {
    const h = parseHealth([...q.entries()].map(([k, v]) => `${k}=${v}`).join(';'));
    if (applyHealth(h)) { tab = 'atividade'; setTimeout(() => toast('Dados do Saúde importados ✅'), 300); }
    history.replaceState(null, '', location.pathname);
  }
})();
render();
syncOnOpen();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
