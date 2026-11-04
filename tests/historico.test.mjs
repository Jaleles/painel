import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './harness.mjs';

const exp = (id, date, value, extra = {}) => ({ id: String(id), date, desc: 'x' + id, cat: 'Alimentação', value, ciclo: 'cartao', competencia: date.slice(0, 7), fixedId: null, origem: '', ...extra });
const base = () => [
  exp(1, '2026-09-30', 13, { competencia: '2026-10' }),      // compra de 30/09 que entrou na fatura de outubro
  exp(2, '2026-10-05', 150, { cat: 'Transporte' }),
  exp(3, '2026-10-20', 50, { cat: 'Alimentação' }),
  exp(4, '2026-11-03', 190, { cat: 'Serviços', competencia: '2026-11' }),
  exp(5, '2026-10-12', 500, { cat: 'Moradia', ciclo: 'contas' })
];

test('histórico: competência define o período e ignora as datas', () => {
  const app = load();
  app.setState({ expenses: base() });
  const f = app.fn('filterExpenses');
  assert.deepEqual([...f({ start: '2026-10-01', end: '2026-10-31', comp: '2026-10' }).map(e => e.id)].sort(), ['1', '2', '3', '5']);
  assert.deepEqual([...f({ start: '2026-10-01', end: '2026-10-31' }).map(e => e.id)].sort(), ['2', '3', '5']);   // só por data, a de 30/09 fica fora
  assert.deepEqual([...f({ comp: '2026-10', ciclo: 'cartao' }).map(e => e.id)].sort(), ['1', '2', '3']);
});

test('histórico: total por categoria, do maior para o menor, com percentual', () => {
  const app = load();
  app.setState({ expenses: base() });
  const rows = plain(app.fn('categoryTotals')(app.state.expenses.filter(e => e.competencia === '2026-10')));
  assert.deepEqual(rows.map(r => [r.cat, r.total, r.count]), [['Moradia', 500, 1], ['Transporte', 150, 1], ['Alimentação', 63, 2]]);
  assert.equal(Math.round(rows.reduce((a, r) => a + r.pct, 0)), 100);
});

test('telas novas desenham sem erro (histórico, faturas fechadas, aviso de conflitos)', () => {
  const app = load();
  app.setState({
    expenses: base(),
    faturas: [{ id: '1', inicio: '2026-09-30', fim: '2026-10-30', anotado: 2387.28, faturado: 2387.28, diff: 0, fechadoEm: '2026-11-03' },
              { id: '2', inicio: '2026-08-31', fim: '2026-09-29', anotado: 100, faturado: null, diff: null, fechadoEm: '2026-10-01' }],
    conflitos: [{ id: '2', planilha: null, app: { id: '2', date: '2026-10-05', desc: 'x2', value: 150 } }]
  });
  document.getElementById('histCompFilter').value = '2026-10';
  app.fn('renderHistory')();
  assert.match(app.text('histSummaryInfo'), /competência/);
  assert.match(app.text('histCatInfo'), /3 categoria/);
  app.fn('renderFaturas')();
  app.fn('renderConflitos')();
  assert.match(String(document.getElementById('conflitosBanner').children[0]), /1 lançamento\(s\) mudaram na planilha/);   // o navegador simulado guarda o texto em children
});
