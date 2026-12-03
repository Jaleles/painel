import { commit } from '../app.js';
import { state } from '../estado.js';
import { addMonths, addMonthsDate, parcelaInfo } from './comum.js';
import { syncExpense } from '../sync.js';
import { $, formatBRL, monthShort, showToast, toISODate, uid } from '../util.js';

/* ════════════ PARCELAMENTO (Contas e Cartão) ════════════ */
function readParcelamento(prefix) {
  if (!$(prefix + 'ParcOn').checked) return null;
  const total = parseInt($(prefix + 'ParcN').value, 10);
  if (!(total >= 2 && total <= 72)) { showToast('Informe o número de parcelas (2 a 72).', { error: true }); return false; }
  return { total, valueIsTotal: $(prefix + 'ParcMode').value === 'total' };
}
function resetParcelamento(prefix) {
  $(prefix + 'ParcOn').checked = false;
  $(prefix + 'ParcN').value = '';
  $(prefix + 'ParcMode').value = 'parcela';
  $(prefix + 'ParcFields').classList.add('hidden');
}
/* No cartão a parcela já está na fatura desde o 1º dia do ciclo. Como o fechamento muda todo mês, os ciclos
   futuros são projetados (fim atual + N meses) e as parcelas 2, 3… ficam datadas no PRIMEIRO dia do ciclo em que
   caem. "Fechei a fatura" (e o botão em Ajustes) recalcula essas datas com o fechamento real. Só vale para o Cartão. */
const diaSeguinte = iso => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + 1); return toISODate(d); };

// Posição do ciclo que contém a data: 0 = ciclo atual, 1 = próximo… e -1 = anterior, -2…
function cicloIndice(iso) {
  if (iso < state.startDate) { let m = 1; while (m < 240 && iso < addMonthsDate(state.startDate, -m)) m++; return -m; }
  if (iso <= state.endDate) return 0;
  let k = 1; while (k < 240 && iso > addMonthsDate(state.endDate, k)) k++;
  return k;
}
// 1º dia do ciclo k (0 = atual; futuros projetados). Ciclos passados: null (a data fica como está)
function inicioDoCiclo(k) {
  if (k < 0) return null;
  return k === 0 ? state.startDate : diaSeguinte(addMonthsDate(state.endDate, k - 1));
}
// Recalcula a data das parcelas 2+ do Cartão (a posição vem da parcela 1 do grupo; sem ela, da própria data).
// Devolve as parcelas que mudaram, para o chamador enviar à planilha.
function alinharParcelasCartao() {
  const primeiras = new Map();
  state.expenses.forEach(e => { const p = parcelaInfo(e); if (p && p.n === 1 && e.ciclo === 'cartao') primeiras.set(p.group, e.date); });
  const alteradas = [];
  state.expenses.forEach((e, idx) => {
    const p = parcelaInfo(e);
    if (!p || p.n < 2 || e.ciclo !== 'cartao') return;
    const d1 = primeiras.get(p.group);
    const alvo = inicioDoCiclo(d1 ? cicloIndice(d1) + p.n - 1 : cicloIndice(e.date));
    if (!alvo || alvo === e.date) return;
    state.expenses[idx] = { ...e, date: alvo };
    alteradas.push(state.expenses[idx]);
  });
  return alteradas;
}

// Gera todas as parcelas de uma vez, uma por mês (data e competência avançam juntas)
function addParcelas({ desc, cat, date, competencia, value, ciclo, fixedId, total, valueIsTotal }) {
  const group = uid();
  const cents = Math.round(value * 100);
  const per = valueIsTotal ? Math.floor(cents / total) : cents;
  const base = Date.now();
  const created = [];
  const kBase = ciclo === 'cartao' ? cicloIndice(date) : null;
  for (let i = 0; i < total; i++) {
    const v = valueIsTotal && i === total - 1 ? cents - per * (total - 1) : per;
    const dataParcela = i > 0 && kBase !== null ? inicioDoCiclo(kBase + i) : null;
    const exp = {
      id: String(base + i), date: dataParcela || addMonthsDate(date, i), desc: `${desc} (parc ${i + 1}/${total})`, cat,
      value: v / 100, ciclo, competencia: addMonths(competencia, i), fixedId, origem: `parcela:${group}:${i + 1}/${total}`
    };
    state.expenses.push(exp);
    created.push(exp);
  }
  commit();
  (async () => { for (const e of created) await syncExpense('addExpense', e, { silent: true }); })();
  showToast(`🧩 ${total} parcelas de ${formatBRL(per / 100)} lançadas (${monthShort(competencia)} a ${monthShort(addMonths(competencia, total - 1))}).`, { duration: 5000 });
}

export { addParcelas, alinharParcelasCartao, readParcelamento, resetParcelamento };
