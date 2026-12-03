import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './harness.mjs';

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

test('parcelas do Cartão: 2+ ficam no 1º dia de cada ciclo; Contas mantém a data', () => {
  const app = load({ today: '2026-11-23T12:00:00' });
  app.setState({ startDate: '2026-10-31', endDate: '2026-11-30' });
  app.fn('addParcelas')({ desc: 'TV', cat: 'Outros', date: '2026-11-23', competencia: '2026-11', value: 300, ciclo: 'cartao', fixedId: null, total: 3, valueIsTotal: true });
  app.fn('addParcelas')({ desc: 'Luz', cat: 'Outros', date: '2026-11-23', competencia: '2026-11', value: 100, ciclo: 'contas', fixedId: null, total: 2, valueIsTotal: false });
  const por = d => plain(app.state.expenses).filter(e => e.desc.startsWith(d)).map(e => e.date);
  assert.deepEqual(por('TV'), ['2026-11-23', '2026-12-01', '2026-12-31']);   // ciclos projetados: 30/11 + 1 mês = 30/12 → começa em 31/12
  assert.deepEqual(por('Luz'), ['2026-11-23', '2026-12-23']);
});

test('fatura: ao fechar, a parcela do novo ciclo passa a valer desde o 1º dia dele (fechamento real)', () => {
  const app = load({ today: '2026-11-23T12:00:00' });
  app.setState({ startDate: '2026-10-31', endDate: '2026-11-30' });
  app.fn('addParcelas')({ desc: 'TV', cat: 'Outros', date: '2026-11-23', competencia: '2026-11', value: 300, ciclo: 'cartao', fixedId: null, total: 3, valueIsTotal: true });
  const r = app.fn('fecharFatura')({ fim: '2026-12-02', proximoFim: '2027-01-02' });   // o banco fechou em 02/12
  assert.equal(r.parcelas.length, 2);
  assert.deepEqual(plain(app.state.expenses).map(e => e.date), ['2026-11-23', '2026-12-03', '2027-01-03']);
  assert.equal(app.fn('alinharParcelasCartao')().length, 0);   // repetir não muda mais nada
});

test('parcelas já lançadas no formato antigo (dia da compra) são realinhadas', () => {
  const app = load({ today: '2026-11-23T12:00:00' });
  const p = (n, date) => ({ ...exp(n, date, 100), desc: `TV (parc ${n}/3)`, origem: `parcela:g1:${n}/3`, competencia: date.slice(0, 7) });
  app.setState({ startDate: '2026-11-01', endDate: '2026-11-30', expenses: [p(1, '2026-10-23'), p(2, '2026-11-23'), p(3, '2026-12-23')] });
  const mudou = app.fn('alinharParcelasCartao')();
  assert.equal(mudou.length, 2);
  assert.deepEqual(plain(app.state.expenses).map(e => e.date), ['2026-10-23', '2026-11-01', '2026-12-01']);
});

test('fatura: recusa datas inválidas e não altera nada', () => {
  const app = cenario();
  assert.match(app.fn('fecharFatura')({ fim: '2026-09-01', proximoFim: '2026-11-30' }).erro, /antes do início/);
  assert.match(app.fn('fecharFatura')({ fim: '2026-10-30', proximoFim: '2026-10-30' }).erro, /próximo ciclo/);
  assert.equal(app.state.startDate, '2026-09-30');
  assert.equal(app.state.faturas.length, 0);
});
