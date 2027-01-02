'use strict';
// Meus livros: os dados ficam na planilha; aqui só há uma cópia para abrir rápido e sem internet.
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ler = (k, d) => { try { return JSON.parse(localStorage.getItem('livros.' + k)) ?? d; } catch { return d; } };
const gravar = (k, v) => { try { localStorage.setItem('livros.' + k, JSON.stringify(v)); } catch {} };
const ST = ['Para ler', 'Lendo', 'Lido'];
const PLANILHA = 'https://docs.google.com/spreadsheets/d/1uixue48pSj7XgNBcedBQPIA7_C_Mipj9F3uYRADDMBo/edit';
let con = ler('conexao', null), livros = ler('copia', []), fila = ler('fila', []);
let tela = 'inicio', filtro = '', busca = '', rodando = false, aviso = 0;

const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const acha = (id) => livros.find((b) => b.id === id);
function dizer(t, fica) { clearTimeout(aviso); $('#sync').textContent = t; $('#sync').hidden = !t; if (t && !fica) aviso = setTimeout(() => { $('#sync').hidden = true; }, 2400); }

// ---------- planilha ----------
async function pedir(corpo, c = con) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 30000);
  try {
    // text/plain evita a consulta prévia de CORS, que o Apps Script não responde
    const r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...corpo, chave: c.chave }), signal: ctl.signal });
    return await r.json();
  } finally { clearTimeout(t); }
}
const erroTxt = (e) => e === 'chave' ? 'Chave incorreta. Confira em Ajustes.' : 'A planilha respondeu com erro.';
async function sincronizar(mostrar) {
  if (!con || rodando) return;
  rodando = true; if (mostrar || fila.length) dizer('Salvando na planilha…', true);
  let tinha = fila.length, r;
  try {
    do {
      const op = fila[0];
      r = await pedir(op || { acao: 'listar' });
      if (!r.ok) { dizer(erroTxt(r.erro) + (r.detalhe ? ' ' + r.detalhe : '')); return; }
      if (op) { fila.shift(); gravar('fila', fila); }
    } while (fila.length);
    livros = r.livros; gravar('copia', livros); desenhar(true);
    dizer(tinha ? 'Salvo na planilha' : mostrar ? 'Lista atualizada' : '');
    buscarCapas();
  } catch { dizer(fila.length ? 'Sem conexão. Salvo no aparelho, envio depois.' : 'Sem conexão. Mostrando a última lista.'); }
  finally { rodando = false; if (fila.length && navigator.onLine && r?.ok) sincronizar(); }
}
function enfileirar(op) { fila.push(op); gravar('fila', fila); gravar('copia', livros); sincronizar(); }
function salvar(id, c) {
  const b = acha(id); if (!b) return;
  if (c.status && c.status !== b.status) {
    if (c.status === 'Lendo' && !b.inicio) c.inicio = hoje();
    if (c.status === 'Lido') { c.fim = hoje(); if (b.paginas) c.pagina = b.paginas; }
    else if (b.fim) c.fim = '';
  }
  Object.assign(b, c); enfileirar({ acao: 'salvar', id, campos: c }); desenhar(true);
}

// ---------- capas e dados dos livros ----------
const limpo = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
async function catalogo(q) {
  const r = await fetch('https://www.googleapis.com/books/v1/volumes?maxResults=10&printType=books&q=' + encodeURIComponent(q));
  if (!r.ok) throw new Error(r.status);
  return ((await r.json()).items || []).map(({ volumeInfo: v }) => ({ titulo: v.title || '', autor: (v.authors || []).join(', '), paginas: v.pageCount || 0, resumo: v.description || '', capa: (v.imageLinks?.thumbnail || '').replace('http:', 'https:').replace('&edge=curl', '') }));
}
let capasOn = false;
async function buscarCapas() {
  if (capasOn) return; capasOn = true;
  const tentei = ler('semcapa', {});
  try {
    for (const b of livros.filter((b) => !b.capa && Date.now() - (tentei[b.id] || 0) > 7 * 864e5)) {
      const t = limpo(b.titulo.split(':')[0]), a = limpo(b.autor.split(/,| e /)[0]).split(' ').pop();
      const achou = (await catalogo(`intitle:${t} inauthor:${a}`)).find((x) => x.capa && limpo(x.titulo).startsWith(t) && limpo(x.autor).includes(a));
      if (achou && acha(b.id)) salvar(b.id, { capa: achou.capa, ...(!acha(b.id).paginas && achou.paginas ? { paginas: achou.paginas } : {}) });
      else { tentei[b.id] = Date.now(); gravar('semcapa', tentei); }
    }
  } catch {} finally { capasOn = false; }
}
const capa = (b, g = '') => `<span class="cv ${g}" aria-hidden="true">${esc((b.titulo || '?')[0].toUpperCase())}${/^https:\/\//.test(b.capa || '') ? `<img src="${esc(b.capa)}" alt="" loading="lazy">` : ''}</span>`;
document.addEventListener('error', (e) => { if (e.target.matches?.('.cv img')) e.target.remove(); }, true);

// ---------- telas ----------
function desenhar(atualizacao) {
  $('#nav').hidden = !con;
  for (const b of $('#nav').children) b.dataset.t === tela ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  $('#cats').innerHTML = [...new Set(livros.map((b) => b.categoria).filter(Boolean))].sort().map((c) => `<option value="${esc(c)}">`).join('');
  if (!con) return conectar();
  if (atualizacao && (tela === 'novo' || tela === 'ajustes' || $('#app').contains(document.activeElement) && document.activeElement.matches('input'))) return;
  ({ inicio, livros: lista, novo, ajustes })[tela]();
}
function inicio() {
  const lendo = livros.filter((b) => b.status === 'Lendo'), quero = livros.filter((b) => b.status === 'Para ler'), ano = String(new Date().getFullYear());
  const lidos = livros.filter((b) => b.status === 'Lido');
  $('#app').innerHTML = `<div class="top"><h1>Meus livros</h1></div>
  ${lendo.map((b) => { const p = b.paginas ? Math.min(100, Math.round(b.pagina / b.paginas * 100)) : 0; return `<section class="card"><button class="txt now" data-abrir="${esc(b.id)}" style="width:100%;color:inherit;text-align:left;padding:0">${capa(b, 'g')}<span style="flex:1"><span class="sub">Lendo agora</span><b>${esc(b.titulo)}</b><span class="sub">${esc(b.autor)}</span>${b.paginas ? `<span class="bar" style="display:block"><i style="width:${p}%"></i></span><span class="sub">Página ${b.pagina} de ${b.paginas} (${p}%)</span>` : ''}</span></button>
    <form class="upd" data-pag="${esc(b.id)}"><input type="number" inputmode="numeric" min="0" ${b.paginas ? `max="${b.paginas}"` : ''} placeholder="Parei na página" aria-label="Página em que parei em ${esc(b.titulo)}" required><button>Salvar</button></form></section>`; }).join('') || `<section class="card"><b>Nenhuma leitura em andamento</b><p class="sub" style="margin-top:4px">${quero.length ? 'Escolha um livro da fila abaixo para começar.' : 'Adicione um livro para começar.'}</p></section>`}
  <div class="two" style="margin-top:12px"><div class="card stat"><span class="sub">Lidos em ${ano}</span><b>${lidos.filter((b) => b.fim.startsWith(ano)).length}</b></div><div class="card stat"><span class="sub">Lidos no total</span><b>${lidos.length}</b></div></div>
  ${quero.length ? `<h2>Próximos da fila <span>${quero.length}</span></h2><div class="list">${quero.slice(0, 4).map((b) => `<div class="li"><button class="go" data-abrir="${esc(b.id)}">${capa(b)}<span><strong>${esc(b.titulo)}</strong><span class="sub">${esc(b.autor)}</span></span></button><button class="sec sm" data-comecar="${esc(b.id)}" aria-label="Começar ${esc(b.titulo)}">Começar</button></div>`).join('')}</div>${quero.length > 4 ? '<button class="txt" data-t="livros">Ver todos</button>' : ''}` : ''}`;
}
function lista() {
  $('#app').innerHTML = `<div class="top"><h1>Livros</h1></div><input id="q" type="search" placeholder="Buscar título, autor ou categoria" aria-label="Buscar" value="${esc(busca)}">
  <div class="seg" role="group" aria-label="Status">${['', ...ST].map((s) => `<button data-f="${s}" aria-pressed="${s === filtro}">${s || 'Todos'} ${livros.filter((b) => !s || b.status === s).length}</button>`).join('')}</div><div id="grupos"></div>`;
  grupos();
}
function grupos() {
  const q = limpo(busca), L = livros.filter((b) => (!filtro || b.status === filtro) && (!q || limpo(`${b.titulo} ${b.autor} ${b.categoria}`).includes(q))), g = {};
  L.forEach((b) => (g[b.categoria || 'Sem categoria'] ||= []).push(b));
  $('#grupos').innerHTML = Object.keys(g).sort((a, b) => a.localeCompare(b, 'pt-BR')).map((c) => `<h2>${esc(c)} <span>${g[c].length}</span></h2><div class="list">${g[c].map((b) => `<div class="li"><button class="go" data-abrir="${esc(b.id)}">${capa(b)}<span><strong>${esc(b.titulo)}</strong><span class="sub">${esc(b.autor)}${b.nota ? ` · nota ${b.nota}` : ''}</span></span></button><select data-st="${esc(b.id)}" data-v="${esc(b.status)}" aria-label="Status de ${esc(b.titulo)}">${ST.map((s) => `<option${s === b.status ? ' selected' : ''}>${s}</option>`).join('')}</select></div>`).join('')}</div>`).join('') || '<p class="empty">Nenhum livro encontrado.</p>';
}
function novo() {
  $('#app').innerHTML = `<div class="top"><h1>Adicionar livro</h1></div><form id="fb" class="upd" style="margin:0"><input id="bq" type="search" placeholder="Título ou autor" aria-label="Buscar no catálogo" required><button>Buscar</button></form><div id="res"></div>
  <form id="fn" class="card"><label style="margin-top:0" for="nt">Título</label><input id="nt" required maxlength="300"><label for="na">Autor</label><input id="na" maxlength="300">
  <div class="two"><div><label for="nc">Categoria</label><input id="nc" list="cats" required maxlength="80" autocomplete="off"></div><div><label for="np">Páginas</label><input id="np" type="number" inputmode="numeric" min="0"></div></div>
  <label for="ns">Status</label><select id="ns">${ST.map((s) => `<option>${s}</option>`).join('')}</select><label for="ni">Quem indicou</label><input id="ni" maxlength="200"><button class="full">Salvar livro</button></form>`;
}
function ajustes() {
  $('#app').innerHTML = `<div class="top"><h1>Ajustes</h1></div><section class="card"><b>Planilha</b><p class="sub">${fila.length ? `${fila.length} alteração(ões) esperando envio.` : 'Tudo salvo.'}</p><div class="two" style="margin-top:12px"><button id="sinc">Atualizar</button><button class="sec" id="abrirpl">Abrir planilha</button></div></section>
  <section class="card"><b>Conexão</b><p class="sub">A conexão fica só neste aparelho.</p><button class="txt bad" id="sair">Desconectar</button></section>`;
}
function conectar() {
  $('#app').innerHTML = `<div class="top"><h1>Meus livros</h1></div><form id="fc" class="card"><b>Conectar à planilha</b><p class="sub" style="margin-top:4px">Só é preciso uma vez em cada aparelho.</p>
  <label for="cu">Link do app da Web (termina em /exec)</label><input id="cu" type="url" required placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"><label for="cc">Chave</label><input id="cc" required autocomplete="off" autocapitalize="off" spellcheck="false"><p id="ce" role="alert" style="color:var(--bad);margin-top:10px"></p><button class="full" id="cb">Conectar</button></form>`;
}
const estrela = '<svg viewBox="0 0 24 24" aria-hidden="true"><path stroke-linejoin="round" d="M12 2.6l2.900 6 6.600.9-4.800 4.600 1.200 6.500L12 17.400l-5.900 3.200 1.200-6.500L2.500 9.500l6.600-.9z"/></svg>';
function ficha(id) {
  const b = acha(id), d = $('#ficha'); if (!b) return;
  d.dataset.id = id;
  d.innerHTML = `<div class="now">${capa(b, 'g')}<div><b>${esc(b.titulo)}</b><p class="sub">${esc(b.autor)}</p>${b.indicado ? `<p class="sub">Indicado por ${esc(b.indicado)}</p>` : ''}</div></div>
  <div class="seg" role="group" aria-label="Status">${ST.map((s) => `<button data-s="${s}" aria-pressed="${s === b.status}">${s}</button>`).join('')}</div>
  ${b.resumo ? `<p style="margin-top:14px">${esc(b.resumo.slice(0, 600))}</p>` : ''}
  <label>Nota</label><div class="stars" role="group" aria-label="Nota">${[1, 2, 3, 4, 5].map((n) => `<button data-n="${n}" class="${n <= b.nota ? 'on' : ''}" aria-label="Nota ${n}" aria-pressed="${n === b.nota}">${estrela}</button>`).join('')}</div>
  <div class="two"><div><label for="ep">Página atual</label><input id="ep" data-c="pagina" type="number" inputmode="numeric" min="0" value="${b.pagina || ''}"></div><div><label for="et">Total de páginas</label><input id="et" data-c="paginas" type="number" inputmode="numeric" min="0" value="${b.paginas || ''}"></div></div>
  <label for="ea">Anotações</label><textarea id="ea" data-c="anotacoes" maxlength="5000">${esc(b.anotacoes)}</textarea>
  <label for="ec">Categoria</label><input id="ec" data-c="categoria" list="cats" maxlength="80" value="${esc(b.categoria)}"><label for="ek">Link da capa</label><input id="ek" data-c="capa" type="url" value="${esc(b.capa)}">
  <button class="full" data-x="fechar">Concluir</button><button class="txt bad" data-x="remover">Remover livro</button>`;
  if (!d.open) { d.showModal(); d.scrollTop = 0; }
}

// ---------- ações ----------
const ir = (t) => { tela = t; desenhar(); scrollTo(0, 0); };
document.addEventListener('click', (e) => {
  const d = $('#ficha'); if (e.target === d) return d.close();
  const b = e.target.closest('button'); if (!b) return; const x = b.dataset;
  if (x.t) ir(x.t);
  else if (x.abrir) ficha(x.abrir);
  else if (x.comecar) salvar(x.comecar, { status: 'Lendo' });
  else if (x.f !== undefined) { filtro = x.f; lista(); }
  else if (x.s) { salvar(d.dataset.id, { status: x.s }); ficha(d.dataset.id); }
  else if (x.n) { const n = +x.n; salvar(d.dataset.id, { nota: acha(d.dataset.id)?.nota === n ? 0 : n }); ficha(d.dataset.id); }
  else if (x.x === 'fechar') d.close();
  else if (x.x === 'remover') { if (confirm('Remover este livro da planilha?')) { const id = d.dataset.id; d.close(); livros = livros.filter((l) => l.id !== id); enfileirar({ acao: 'remover', id }); desenhar(); } }
  else if (x.r) { const l = achados[+x.r]; for (const [i, v] of [['nt', l.titulo], ['na', l.autor], ['np', l.paginas || '']]) $('#' + i).value = v; escolhido = l; $('#res').innerHTML = ''; $('#nc').focus(); }
  else if (b.id === 'sinc') sincronizar(true).then(() => tela === 'ajustes' && ajustes());
  else if (b.id === 'abrirpl') open(PLANILHA, '_blank', 'noopener');
  else if (b.id === 'sair' && confirm(fila.length ? 'Há alterações que ainda não foram para a planilha e serão perdidas. Desconectar?' : 'Desconectar este aparelho? Os livros continuam na planilha.')) { con = null; livros = []; fila = []; ['conexao', 'copia', 'fila', 'semcapa'].forEach((k) => localStorage.removeItem('livros.' + k)); tela = 'inicio'; desenhar(); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.st) salvar(t.dataset.st, { status: t.value });
  else if (t.dataset.c) { const k = t.dataset.c, v = k === 'pagina' || k === 'paginas' ? Math.max(0, Math.round(+t.value || 0)) : t.value.trim(); salvar($('#ficha').dataset.id, { [k]: v }); }
});
document.addEventListener('input', (e) => { if (e.target.id === 'q') { busca = e.target.value; grupos(); } });
let achados = [], escolhido = null;
document.addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target;
  if (f.dataset.pag) {
    const b = acha(f.dataset.pag), p = Math.round(+f.elements[0].value); document.activeElement.blur();
    salvar(b.id, b.paginas && p >= b.paginas ? { status: 'Lido' } : { pagina: p });
  } else if (f.id === 'fb') {
    $('#res').innerHTML = '<p class="empty">Buscando…</p>';
    try { achados = (await catalogo($('#bq').value)).filter((x) => x.titulo).slice(0, 6); if (!$('#res')) return;
      $('#res').innerHTML = achados.length ? `<div class="list" style="margin-top:12px">${achados.map((b, i) => `<div class="li"><button class="go" data-r="${i}">${capa(b)}<span><strong>${esc(b.titulo)}</strong><span class="sub">${esc(b.autor)}${b.paginas ? ` · ${b.paginas} páginas` : ''}</span></span></button></div>`).join('')}</div>` : '<p class="empty">Nada encontrado. Preencha abaixo.</p>';
    } catch { if ($('#res')) $('#res').innerHTML = '<p class="empty">O catálogo não respondeu. Preencha abaixo.</p>'; }
  } else if (f.id === 'fn') {
    const titulo = $('#nt').value.trim(), status = $('#ns').value; if (!titulo) return;
    const l = escolhido && escolhido.titulo === titulo ? escolhido : {};
    const c = { titulo, autor: $('#na').value.trim(), categoria: $('#nc').value.trim(), status, pagina: 0, paginas: +$('#np').value || 0, nota: 0, anotacoes: '', inicio: status === 'Lendo' ? hoje() : '', fim: status === 'Lido' ? hoje() : '', resumo: (l.resumo || '').replace(/<[^>]+>/g, '').slice(0, 1500), indicado: $('#ni').value.trim(), fonte: '', capa: l.capa || '' };
    const id = crypto.randomUUID(); livros.push({ id, ...c }); escolhido = null; filtro = ''; busca = ''; enfileirar({ acao: 'adicionar', id, campos: c }); ir('livros');
  } else if (f.id === 'fc') {
    const c = { url: $('#cu').value.trim(), chave: $('#cc').value.trim() }, er = (t) => { $('#ce').textContent = t; $('#cb').disabled = false; $('#cb').textContent = 'Conectar'; };
    if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(c.url)) return er('O link precisa começar com https://script.google.com e terminar em /exec.');
    $('#cb').disabled = true; $('#cb').textContent = 'Conectando…';
    try { const r = await pedir({ acao: 'listar' }, c); if (!r.ok) return er(r.erro === 'chave' ? 'Chave incorreta.' : 'A planilha respondeu com erro. ' + (r.detalhe || '')); con = c; gravar('conexao', c); livros = r.livros; gravar('copia', livros); ir('inicio'); buscarCapas(); }
    catch { er('Não consegui acessar. Confira se a implantação está com acesso "Qualquer pessoa".'); }
  }
});
addEventListener('online', () => sincronizar());
document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
desenhar(); sincronizar();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
