import { test } from 'node:test';
import assert from 'node:assert/strict';
import { salaryCivilDate, salaryFortnightForDate, previousSalaryFortnight } from './salaryFortnight.ts';

test('primeira quinzena de dezembro não inclui dia 30 de novembro', () => {
  assert.deepEqual(salaryFortnightForDate('2026-12-10'), {
    competenceStart: '2026-12-01', competenceEnd: '2026-12-15',
    sourceStart: '2026-12-01', sourceEnd: '2026-12-15',
  });
});
test('dia 31 pertence à primeira quinzena seguinte e mantém data física', () => {
  const january = salaryFortnightForDate('2026-12-31');
  assert.deepEqual(january, {
    competenceStart: '2027-01-01', competenceEnd: '2027-01-15',
    sourceStart: '2026-12-31', sourceEnd: '2027-01-15',
  });
  assert.deepEqual(january, salaryFortnightForDate('2027-01-15'));
  assert.equal(salaryFortnightForDate('2026-12-30').sourceEnd, '2026-12-30');
});
test('fevereiro termina em 28 ou 29, março não herda dias inexistentes', () => {
  assert.equal(salaryFortnightForDate('2027-02-28').sourceEnd, '2027-02-28');
  assert.equal(salaryFortnightForDate('2028-02-29').sourceEnd, '2028-02-29');
  assert.equal(salaryFortnightForDate('2027-03-01').sourceStart, '2027-03-01');
});
test('última quinzena civil encerrada em 10/12, 16/12 e 31/12', () => {
  assert.equal(previousSalaryFortnight('2026-12-10').competenceStart, '2026-11-16');
  assert.equal(previousSalaryFortnight('2026-12-16').competenceEnd, '2026-12-15');
  assert.equal(previousSalaryFortnight('2026-12-31').competenceEnd, '2026-12-30');
});
test('todo dia físico pertence a exatamente uma janela consecutiva em 2026–2028', () => {
  for (let date = new Date('2026-01-01T00:00:00Z'); date < new Date('2029-01-01T00:00:00Z'); date.setUTCDate(date.getUTCDate() + 1)) {
    const day = date.toISOString().slice(0, 10);
    const period = salaryFortnightForDate(day);
    assert.ok(period.sourceStart <= day && day <= period.sourceEnd);
    const next = new Date(period.sourceEnd + 'T00:00:00Z');
    next.setUTCDate(next.getUTCDate() + 1);
    assert.equal(salaryFortnightForDate(next.toISOString().slice(0, 10)).sourceStart, next.toISOString().slice(0, 10));
  }
});
test('data São Paulo e rejeição de datas inexistentes', () => {
  assert.equal(salaryCivilDate(new Date('2027-01-01T01:00:00Z')), '2026-12-31');
  assert.throws(() => salaryFortnightForDate('2027-02-29'));
  assert.throws(() => salaryFortnightForDate('2026-12-32'));
});
