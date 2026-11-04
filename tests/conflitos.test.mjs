import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './harness.mjs';

const exp = (id, value, extra = {}) => ({ id, date: '2026-10-10', desc: 'd' + id, cat: 'Outros', value, ciclo: 'cartao', competencia: '2026-10', fixedId: null, origem: '', ...extra });

// Planilha na última sincronização: 1=10, 2=20, 3=30. `appOps` = o que o app tem na fila.
function prepara(app, serverList, appOps) {
  const base = app.fn('buildSigs')([exp('1', 10), exp('2', 20), exp('3', 30)].map(app.fn('normalizeExpense')));
  app.setState({ sigs: base, outbox: [] });
  appOps.forEach(([k, a, b]) => app.fn('enqueueRaw')(k, a, b));
  return serverList.map(app.fn('normalizeExpense'));
}

test('conflito: planilha mudou o lançamento que o app também editou', () => {
  const app = load();
  const server = prepara(app, [exp('1', 10), exp('2', 22), exp('3', 30)], [['exp:2', 'saveExpense', { item: exp('2', 99) }]]);
  const c = app.fn('detectConflicts')(server, app.state.outbox, app.state.sigs);
  assert.equal(c.length, 1);
  assert.equal(c[0].id, '2'); assert.equal(c[0].planilha.value, 22); assert.equal(c[0].app.value, 99);
});

test('sem conflito: planilha igual à última sincronização, ou os dois lados já iguais', () => {
  const app = load();
  const server = prepara(app, [exp('1', 10), exp('2', 20), exp('3', 30)], [['exp:2', 'saveExpense', { item: exp('2', 99) }], ['exp:3', 'deleteExpense', { id: '3' }]]);
  assert.equal(app.fn('detectConflicts')(server, app.state.outbox, app.state.sigs).length, 0);
  const server2 = prepara(app, [exp('1', 10), exp('2', 99), exp('3', 30)], [['exp:2', 'saveExpense', { item: exp('2', 99) }]]);
  assert.equal(app.fn('detectConflicts')(server2, app.state.outbox, app.state.sigs).length, 0);
});

test('conflito: planilha excluiu o que o app editou, e planilha editou o que o app excluiu', () => {
  const app = load();
  const server = prepara(app, [exp('1', 10), exp('3', 31)], [['exp:2', 'saveExpense', { item: exp('2', 99) }], ['exp:3', 'deleteExpense', { id: '3' }]]);
  const c = app.fn('detectConflicts')(server, app.state.outbox, app.state.sigs);
  assert.deepEqual(plain(c).map(x => [x.id, x.planilha === null, x.app === null]), [['2', true, false], ['3', false, true]]);
});

test('conflito retido: sai da fila, fica guardado e a planilha vale', () => {
  const app = load();
  const server = prepara(app, [exp('1', 10), exp('2', 22), exp('3', 30)],
    [['exp:2', 'saveExpense', { item: exp('2', 99) }], ['exp:1', 'saveExpense', { item: exp('1', 11) }]]);
  assert.equal(app.fn('quarantineConflicts')(server), 1);
  assert.deepEqual(plain(app.state.outbox).map(o => o.k), ['exp:1']);        // a edição sem conflito continua indo
  assert.equal(app.state.conflitos.length, 1);
  app.fn('applyServerData')({ config: {}, expenses: [exp('1', 10), exp('2', 22), exp('3', 30)], fixedItems: [] });
  const byId = Object.fromEntries(plain(app.state.expenses).map(e => [e.id, e.value]));
  assert.deepEqual(byId, { 1: 11, 2: 22, 3: 30 });                           // 2 = planilha; 1 = edição do app reaplicada
});

test('sem sincronização anterior (sem assinaturas) nada é tratado como conflito', () => {
  const app = load();
  app.setState({ sigs: {} });
  app.fn('enqueueRaw')('exp:2', 'saveExpense', { item: exp('2', 99) });
  assert.equal(app.fn('detectConflicts')([exp('2', 22)].map(app.fn('normalizeExpense')), app.state.outbox, app.state.sigs).length, 0);
});
