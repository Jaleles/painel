import { renderCurrentLists } from './app.js';
import { normalizeExpense, persist, state } from './estado.js';
import { closeModal, openModal } from './modal.js';
import { applyOp, enqueue } from './sync.js';
import { $, el, fmtDateBR, formatBRL, round2, showToast } from './util.js';

/* ════════════ CONFLITOS COM A PLANILHA ════════════
   Como a planilha é editada à mão, o mesmo lançamento pode mudar nos dois lados. Antes de enviar o que está
   na fila, o app compara o que a planilha tem agora com o que ela tinha na última sincronização (state.sigs).
   Se mudou, a alteração do app NÃO é enviada: fica guardada aqui para o usuário escolher, e a planilha vale. */

const expSig = e => [e.date, e.desc, round2(Number(e.value) || 0).toFixed(2), e.cat, e.ciclo, e.competencia].join('|');

function buildSigs(expenses) {
  const sigs = {};
  expenses.forEach(e => { sigs[e.id] = expSig(e); });
  return sigs;
}

// serverExpenses: lançamentos já normalizados que a planilha tem agora.
function detectConflicts(serverExpenses, outbox, sigs) {
  const byId = new Map(serverExpenses.map(e => [e.id, e]));
  const found = [];
  outbox.forEach(op => {
    if (op.action !== 'saveExpense' && op.action !== 'deleteExpense') return;
    const id = String(op.action === 'saveExpense' ? op.body.item.id : op.body.id);
    const base = sigs && sigs[id];
    if (base === undefined) return;                       // nunca sincronizado: não há o que comparar
    const srv = byId.get(id) || null;
    const app = op.action === 'saveExpense' ? normalizeExpense(op.body.item) : null;
    const srvSig = srv ? expSig(srv) : null;
    if (srvSig === base) return;                          // planilha não mudou desde a última sincronização
    if (op.action === 'saveExpense' && srv && srvSig === expSig(app)) return;   // os dois lados já iguais
    if (op.action === 'deleteExpense' && !srv) return;    // os dois lados já excluíram
    found.push({ k: op.k, id, planilha: srv, app });
  });
  return found;
}

// Tira da fila as alterações em conflito e guarda para revisão. Devolve quantas foram retidas.
function quarantineConflicts(serverExpenses) {
  const found = detectConflicts(serverExpenses, state.outbox, state.sigs);
  if (!found.length) return 0;
  const ks = new Set(found.map(c => c.k));
  state.outbox = state.outbox.filter(o => !ks.has(o.k));
  const ids = new Set(found.map(c => c.id));
  state.conflitos = [...state.conflitos.filter(c => !ids.has(c.id)), ...found.map(({ k, ...c }) => c)];
  persist();
  return found.length;
}

const resumo = e => e ? `${fmtDateBR(e.date)} · ${e.desc} · ${formatBRL(e.value)}` : 'excluído';

function renderConflitos() {
  const n = (state.conflitos || []).length;
  const b = $('conflitosBanner');
  b.classList.toggle('show', n > 0);
  b.textContent = '';
  if (!n) return;
  b.append(`⚠️ ${n} lançamento(s) mudaram na planilha enquanto você também alterou no app. Mantive a versão da planilha e guardei a sua. `,
    el('button', { class: 'link-btn', style: 'color:inherit;text-decoration:underline', onclick: abrirConflitos }, 'Revisar'));
}

function abrirConflitos() {
  const box = $('confList');
  box.innerHTML = '';
  state.conflitos.forEach(c => box.append(el('div', { class: 'item', style: 'flex-direction:column;align-items:stretch;gap:6px' },
    el('div', { class: 'item-sub' }, el('span', {}, '📄 Planilha: ' + resumo(c.planilha))),
    el('div', { class: 'item-sub' }, el('span', {}, '📱 App: ' + resumo(c.app))),
    el('div', { class: 'btn-row' },
      el('button', { class: 'btn ghost', onclick: () => resolver(c.id, false) }, 'Manter a da planilha'),
      el('button', { class: 'btn', onclick: () => resolver(c.id, true) }, 'Usar a do app')))));
  openModal('confModal');
}

function resolver(id, usarApp) {
  const c = state.conflitos.find(x => x.id === id);
  if (!c) return;
  state.conflitos = state.conflitos.filter(x => x.id !== id);
  if (usarApp) {
    if (c.app) { applyOp({ action: 'saveExpense', body: { item: c.app } }); enqueue('exp:' + id, 'saveExpense', { item: c.app }); }
    else { applyOp({ action: 'deleteExpense', body: { id } }); enqueue('exp:' + id, 'deleteExpense', { id }); }
  }
  persist();
  renderConflitos();
  renderCurrentLists();
  if (state.conflitos.length) abrirConflitos(); else closeModal('confModal');
  showToast(usarApp ? 'Usando a versão do app (será enviada à planilha).' : 'Mantida a versão da planilha.');
}

function bindConflitos() { /* os botões são criados em abrirConflitos */ }

export { bindConflitos, buildSigs, detectConflicts, expSig, quarantineConflicts, renderConflitos, resolver };
