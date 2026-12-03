import { commit } from './app.js';
import { fillConfigForm, pushConfig } from './ajustes.js';
import { persist, state } from './estado.js';
import { addMonthsDate } from './gastos/comum.js';
import { alinharParcelasCartao } from './gastos/parcelas.js';
import { closeModal, openModal } from './modal.js';
import { syncExpense } from './sync.js';
import { $, el, fmtDateBR, formatBRL, parseMoneyInput, round2, sanitizeDateStr, showToast, toISODate } from './util.js';

/* ════════════ FECHAMENTO DA FATURA DO CARTÃO ════════════
   O banco fecha em datas diferentes a cada mês, então o ciclo é manual. Em vez de "virar +1 mês",
   o usuário informa o ÚLTIMO DIA que entrou na fatura (e, se quiser, o valor faturado):
   - o ciclo novo começa no dia seguinte (nenhuma compra fica sem ciclo);
   - guardamos anotado × faturado para conferir (lista em Ajustes).
   As faturas fechadas ficam só neste aparelho (state.faturas, incluso nos backups/exportações). */

const nextDay = iso => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + 1); return toISODate(d); };

// Anotado no ciclo atual até a data de fechamento (inclui o "gasto inicial")
function anotadoAte(fim) {
  const soma = state.expenses
    .filter(e => e.ciclo === 'cartao' && e.date >= state.startDate && e.date <= fim)
    .reduce((a, e) => a + (Number(e.value) || 0), 0);
  return round2(soma + Number(state.initialSpent || 0));
}

function resumoFechamento(fim, valor) {
  const anotado = anotadoAte(fim);
  const faturado = Number.isFinite(valor) && valor > 0 ? round2(valor) : null;
  return { inicio: state.startDate, fim, anotado, faturado, diff: faturado === null ? null : round2(anotado - faturado) };
}

// Fecha o ciclo atual em `fim` e abre o próximo; devolve o registro guardado ou uma mensagem de erro
function fecharFatura({ fim, valor = null, proximoFim }) {
  fim = sanitizeDateStr(fim); proximoFim = sanitizeDateStr(proximoFim);
  if (!fim) return { erro: 'Informe o último dia da fatura.' };
  if (fim < state.startDate) return { erro: `O fechamento não pode ser antes do início do ciclo (${fmtDateBR(state.startDate)}).` };
  const inicioNovo = nextDay(fim);
  if (!proximoFim || proximoFim < inicioNovo) return { erro: `O fim do próximo ciclo deve ser a partir de ${fmtDateBR(inicioNovo)}.` };
  const registro = { id: String(Date.now()), ...resumoFechamento(fim, valor), fechadoEm: new Date().toISOString().slice(0, 10) };
  state.faturas = [registro, ...(state.faturas || [])].slice(0, 36);
  state.startDate = inicioNovo;
  state.endDate = proximoFim;
  state.initialSpent = 0;
  const parcelas = alinharParcelasCartao();   // parcelas do novo ciclo passam a valer desde o 1º dia dele
  return { registro, parcelas };
}

/* ─── Tela ─── */
function abrirFechamento() {
  $('fecDate').value = state.endDate;
  $('fecValue').value = '';
  $('fecNextEnd').value = addMonthsDate(state.endDate, 1);
  atualizarPrevia();
  openModal('fecModal');
}
function atualizarPrevia() {
  const fim = sanitizeDateStr($('fecDate').value);
  const box = $('fecPreview');
  if (!fim || fim < state.startDate) { box.textContent = 'Informe o último dia incluído na fatura.'; return; }
  const valor = parseMoneyInput($('fecValue').value);
  const r = resumoFechamento(fim, valor);
  let txt = `Fatura de ${fmtDateBR(r.inicio)} a ${fmtDateBR(r.fim)}: anotado ${formatBRL(r.anotado)}.`;
  if (r.faturado !== null) {
    txt += r.diff === 0 ? ' Bate com a fatura.'
      : r.diff > 0 ? ` Você anotou ${formatBRL(r.diff)} a mais que a fatura.` : ` A fatura tem ${formatBRL(-r.diff)} a mais que o anotado.`;
  }
  txt += ` O novo ciclo começa em ${fmtDateBR(nextDay(fim))}.`;
  box.textContent = txt;
}
function onFecDate() {
  const fim = sanitizeDateStr($('fecDate').value);
  if (fim) $('fecNextEnd').value = addMonthsDate(fim, 1);
  atualizarPrevia();
}
function confirmarFechamento() {
  const valor = parseMoneyInput($('fecValue').value);
  const res = fecharFatura({ fim: $('fecDate').value, valor: Number.isFinite(valor) ? valor : null, proximoFim: $('fecNextEnd').value });
  if (res.erro) return showToast(res.erro, { error: true });
  closeModal('fecModal');
  res.parcelas.forEach(e => syncExpense('updateExpense', e));
  $('histStartDate').value = state.startDate; $('histEndDate').value = state.endDate;
  commit();
  pushConfig();
  fillConfigForm();
  renderFaturas();
  showToast(`Fatura fechada. Novo ciclo: ${fmtDateBR(state.startDate)} a ${fmtDateBR(state.endDate)}` +
    (res.parcelas.length ? ` · ${res.parcelas.length} parcela(s) ajustada(s)` : ''));
}

// Botão em Ajustes: recalcula as datas das parcelas do Cartão com o ciclo atual (serve também para as já lançadas)
function alinharAgora() {
  const alteradas = alinharParcelasCartao();
  if (!alteradas.length) return showToast('Nenhuma parcela precisou de ajuste.');
  alteradas.forEach(e => syncExpense('updateExpense', e));
  commit();
  showToast(`🧩 ${alteradas.length} parcela(s) alinhada(s) ao início do ciclo.`, { duration: 5000 });
}

function renderFaturas() {
  const box = $('faturasList');
  box.innerHTML = '';
  const list = state.faturas || [];
  if (!list.length) { box.append(el('div', { class: 'empty', style: 'padding:8px' }, 'Nenhuma fatura fechada pelo app ainda.')); return; }
  list.forEach(f => {
    const diff = f.diff;
    const tag = diff === null ? el('span', { class: 'tag' }, 'sem valor da fatura')
      : diff === 0 ? el('span', { class: 'tag ok' }, '✔ bateu')
      : el('span', { class: 'tag warn' }, (diff > 0 ? 'anotado +' : 'anotado −') + formatBRL(Math.abs(diff)));
    box.append(el('div', { class: 'item' },
      el('div', { class: 'item-info' },
        el('span', { class: 'item-title' }, `${fmtDateBR(f.inicio)} a ${fmtDateBR(f.fim)}`),
        el('div', { class: 'item-sub' }, el('span', {}, `anotado ${formatBRL(f.anotado)}` + (f.faturado !== null ? ` · fatura ${formatBRL(f.faturado)}` : '')), tag))));
  });
}

function bindFatura() {
  $('btnCloseInvoice').addEventListener('click', abrirFechamento);
  $('btnConfirmClose').addEventListener('click', confirmarFechamento);
  $('btnAlignParcelas').addEventListener('click', alinharAgora);
  $('fecDate').addEventListener('input', onFecDate);
  $('fecValue').addEventListener('input', atualizarPrevia);
}

export { anotadoAte, bindFatura, fecharFatura, renderFaturas, resumoFechamento };
