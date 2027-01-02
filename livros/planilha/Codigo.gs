/**
 * Meus livros: liga o app (GitHub Pages) a esta planilha.
 * Troque a chave abaixo no Apps Script. Nunca publique a chave verdadeira no GitHub.
 * @OnlyCurrentDoc
 */
const CHAVE = 'TROQUE-ESTA-CHAVE';
const ABA = 'Livros';
const COL = { titulo: 'Título', autor: 'Autor', categoria: 'Categoria', status: 'Status', pagina: 'Página atual', paginas: 'Total de páginas', nota: 'Nota', anotacoes: 'Anotações', inicio: 'Início', fim: 'Fim', resumo: 'Resumo', indicado: 'Indicado por', fonte: 'Fonte', capa: 'Capa (link)', id: 'ID' };
const NUMEROS = ['pagina', 'paginas', 'nota'];
const DATAS = ['inicio', 'fim'];

function doGet() { return resposta_({ ok: true, app: 'Meus livros' }); }

function doPost(e) {
  let p;
  try { p = JSON.parse(e.postData.contents); } catch (x) { return resposta_({ ok: false, erro: 'pedido' }); }
  if (CHAVE === 'TROQUE-ESTA-CHAVE' || p.chave !== CHAVE) return resposta_({ ok: false, erro: 'chave' });
  const trava = LockService.getScriptLock();
  try {
    trava.waitLock(20000);
    const t = tabela_();
    if (p.acao === 'salvar') salvar_(t, String(p.id), p.campos || {});
    else if (p.acao === 'adicionar') adicionar_(t, String(p.id), p.campos || {});
    else if (p.acao === 'remover') remover_(t, String(p.id));
    else if (p.acao !== 'listar') return resposta_({ ok: false, erro: 'acao' });
    SpreadsheetApp.flush();
    return resposta_({ ok: true, livros: listar_(tabela_()) });
  } catch (x) {
    return resposta_({ ok: false, erro: 'interno', detalhe: String(x && x.message || x) });
  } finally { trava.releaseLock(); }
}

function resposta_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function tabela_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const aba = ss.getSheetByName(ABA);
  if (!aba) throw new Error('Aba "' + ABA + '" não encontrada');
  const v = aba.getDataRange().getValues(), cab = v[0].map(String), idx = {};
  for (const k in COL) { idx[k] = cab.indexOf(COL[k]); if (idx[k] < 0) throw new Error('Coluna "' + COL[k] + '" não encontrada'); }
  return { aba: aba, linhas: v.slice(1), idx: idx, fuso: ss.getSpreadsheetTimeZone() };
}

function listar_(t) {
  const saida = [];
  t.linhas.forEach(function (l, i) {
    if (!String(l[t.idx.titulo]).trim()) return;
    if (!l[t.idx.id]) { l[t.idx.id] = Utilities.getUuid(); t.aba.getRange(i + 2, t.idx.id + 1).setValue(l[t.idx.id]); }
    const o = {};
    for (const k in COL) {
      const x = l[t.idx[k]];
      if (NUMEROS.indexOf(k) >= 0) o[k] = Number(x) || 0;
      else if (x instanceof Date) o[k] = Utilities.formatDate(x, t.fuso, 'yyyy-MM-dd');
      else o[k] = String(x);
    }
    saida.push(o);
  });
  return saida;
}

function valor_(t, k, x) {
  if (x === null || x === undefined || x === '') return '';
  if (NUMEROS.indexOf(k) >= 0) return Math.max(0, Math.round(Number(x) || 0)) || '';
  if (DATAS.indexOf(k) >= 0) return /^\d{4}-\d{2}-\d{2}$/.test(x) ? Utilities.parseDate(x, t.fuso, 'yyyy-MM-dd') : '';
  const s = String(x).slice(0, 5000);
  return /^[=+@]/.test(s) ? "'" + s : s; // texto nunca vira fórmula
}

function linha_(t, id) { for (let i = 0; i < t.linhas.length; i++) if (String(t.linhas[i][t.idx.id]) === id) return i + 2; return 0; }

function salvar_(t, id, campos) {
  const n = linha_(t, id);
  if (!n) return; // removido em outro aparelho
  for (const k in campos) if (COL[k] && k !== 'id') t.aba.getRange(n, t.idx[k] + 1).setValue(valor_(t, k, campos[k]));
}

function adicionar_(t, id, campos) {
  if (linha_(t, id)) return salvar_(t, id, campos); // reenvio do mesmo livro
  let n = 2;
  t.linhas.forEach(function (l, i) { if (String(l[t.idx.titulo]).trim()) n = i + 3; });
  if (n > t.aba.getMaxRows()) t.aba.insertRowAfter(t.aba.getMaxRows());
  for (const k in campos) if (COL[k] && k !== 'id') t.aba.getRange(n, t.idx[k] + 1).setValue(valor_(t, k, campos[k]));
  t.aba.getRange(n, t.idx.id + 1).setValue(id);
}

function remover_(t, id) { const n = linha_(t, id); if (n) t.aba.deleteRow(n); }
