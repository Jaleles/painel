import { state } from '../estado.js';
import { expenseCompetencia, fillList, sumValues } from './comum.js';
import { $, el, fmtDateBR, formatBRL, monthLabel, sanitizeDateStr } from '../util.js';

/* ════════════ HISTÓRICO ════════════ */

// Filtra os lançamentos. Com competência escolhida, ela define o período (as datas são ignoradas).
function filterExpenses({ start, end, term = '', cat = '', ciclo = '', comp = '' }) {
  const t = term.trim().toLowerCase();
  return state.expenses.filter(e =>
    (comp ? expenseCompetencia(e) === comp : (e.date >= start && e.date <= end)) &&
    (!cat || e.cat === cat) && (!ciclo || e.ciclo === ciclo) &&
    (!t || e.desc.toLowerCase().includes(t)));
}

// Total por categoria, do maior para o menor (devoluções/estornos negativos entram na soma)
function categoryTotals(list) {
  const map = new Map();
  list.forEach(e => {
    const c = map.get(e.cat) || { cat: e.cat, total: 0, count: 0 };
    c.total += Number(e.value) || 0; c.count++;
    map.set(e.cat, c);
  });
  const total = [...map.values()].reduce((a, c) => a + c.total, 0);
  return [...map.values()].sort((a, b) => b.total - a.total)
    .map(c => ({ ...c, total: Math.round(c.total * 100) / 100, pct: total > 0 ? (c.total / total) * 100 : 0 }));
}

function renderCategoryReport(list) {
  const box = $('histCatReport');
  box.innerHTML = '';
  const rows = categoryTotals(list);
  $('histCatInfo').textContent = rows.length ? `${rows.length} categoria(s)` : '';
  if (!rows.length) { box.append(el('div', { class: 'empty' }, 'Nada por aqui.')); return; }
  rows.forEach(r => box.append(el('div', { class: 'item' },
    el('div', { class: 'item-info', style: 'flex:1' },
      el('span', { class: 'item-title' }, r.cat),
      el('div', { class: 'bar', style: 'margin-top:4px' }, el('i', { style: `width:${Math.min(100, Math.max(0, r.pct)).toFixed(1)}%` })),
      el('div', { class: 'item-sub' }, el('span', {}, `${r.count} lançamento(s) · ${r.pct.toFixed(0)}%`))),
    el('div', { class: 'item-right' }, el('span', { class: 'item-val' }, formatBRL(r.total))))));
}

function renderHistory() {
  const start = sanitizeDateStr($('histStartDate').value);
  const end = sanitizeDateStr($('histEndDate').value);
  const comp = $('histCompFilter').value || '';
  if (!comp && (!start || !end)) return;
  const filtered = filterExpenses({
    start, end, comp,
    term: $('histSearchText').value, cat: $('histCatFilter').value, ciclo: $('histCicloFilter').value
  });
  $('histTotalValue').textContent = formatBRL(sumValues(filtered));
  $('histSummaryInfo').textContent = comp
    ? `${filtered.length} lançamento(s) da competência ${monthLabel(comp)}`
    : `${filtered.length} lançamento(s) entre ${fmtDateBR(start)} e ${fmtDateBR(end)}`;
  renderCategoryReport(filtered);
  fillList($('historyExpenseList'), filtered, `Nada encontrado para o filtro. (Total na base: ${state.expenses.length})`, { showCiclo: true });
}

export { categoryTotals, filterExpenses, renderHistory };
