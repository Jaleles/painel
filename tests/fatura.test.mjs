import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './harness.mjs';

const exp = (id, date, value, extra = {}) => ({ id: String(id), date, desc: 'x' + id, cat: 'Alimentação', value, ciclo: 'cartao', competencia: date.slice(0, 7), fixedId: null, origem: '', ...extra });

// Caso real de 10/2026: a fatura da Itaú fechou com compras até 30/10; as de 31/10 ficaram para a próxima
function cenario() {
  const app = load({ today: '2026-11-03T12:00:00' });
  app.setState({
    startDate: '2026-09-30', endDate: '2026-10-31', initialSpent: 0,
    expenses: [exp(1, '2026-09-30', 100), exp(2, '2026-10-15', 2287.28), exp(3, '2026-10-31', 97.35), exp(4, '2026-10-12', 500, { ciclo: 'contas' })]
  });
  return app;
}

test('fatura: anotado até o último dia incluído, ignorando Contas e o que veio depois', () => {
  const app = cenario();
  assert.equal(app.fn('anotadoAte')('2026-10-30'), 2387.28);
  assert.equal(app.fn('anotadoAte')('2026-10-31'), 2484.63);
});

test('fatura: fechar em 30/10 abre o próximo ciclo em 31/10 e guarda anotado × faturado', () => {
  const app = cenario();
  const r = app.fn('fecharFatura')({ fim: '2026-10-30', valor: 2387.28, proximoFim: '2026-11-30' });
  assert.ok(r.registro);
  assert.equal(app.state.startDate, '2026-10-31');
  assert.equal(app.state.endDate, '2026-11-30');
  assert.equal(app.state.initialSpent, 0);
  assert.deepEqual([...app.fn('cartaoCycleExpenses')().map(e => e.id)], ['3']);   // a compra de 31/10 já está no ciclo novo
  const f = app.state.faturas[0];
  assert.equal(f.anotado, 2387.28); assert.equal(f.faturado, 2387.28); assert.equal(f.diff, 0);
  assert.equal(f.inicio, '2026-09-30'); assert.equal(f.fim, '2026-10-30');
});

test('fatura: diferença entre anotado e faturado, e valor opcional', () => {
  const app = cenario();
  const r = app.fn('resumoFechamento')('2026-10-31', 2387.28);
  assert.equal(r.diff, 97.35);                        // anotou 97,35 a mais (compras de 31/10)
  assert.equal(app.fn('resumoFechamento')('2026-10-30', NaN).diff, null);
});

test('fatura: recusa datas inválidas e não altera nada', () => {
  const app = cenario();
  assert.match(app.fn('fecharFatura')({ fim: '2026-09-01', proximoFim: '2026-11-30' }).erro, /antes do início/);
  assert.match(app.fn('fecharFatura')({ fim: '2026-10-30', proximoFim: '2026-10-30' }).erro, /próximo ciclo/);
  assert.equal(app.state.startDate, '2026-09-30');
  assert.equal(app.state.faturas.length, 0);
});
