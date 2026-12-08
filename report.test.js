// Run with: node --test tests/report.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const J = require('../js/report.js');

const sample = J.parseBackup(fs.readFileSync(path.join(__dirname, '../sample-data/my-notes-27-30-nov.json'), 'utf8'));

test('journal lines match the Apple Notes style', () => {
  assert.equal(J.journalLine(sample[0].exercises[0], true), 'MACHINE CHEST PRESS – 8 kg (12 × 3)');
  assert.equal(J.journalLine(sample[1].exercises[4], true), 'LEG RAISES (12 × 3) – Last set was hard');
});

test('daily report includes only entered fields', () => {
  const w = J.cleanWorkout({ date: '2026-12-08', day: 12, type: 'strength', notes: 'Felt tired.', exercises: [
    { name: 'Dumbbell Bicep Curls', weight: '5', setReps: ['12', '12', '10'], notes: 'Last set was hard' }, { name: 'Glute Bridge' }] });
  assert.equal(J.dailyReport(w), ['MY GYM JOURNAL', 'Daily Workout Report', 'Date: 08 Dec 2026', 'Workout Day: Day 12',
    'Workout Type: Strength Training', '', '1. Dumbbell Bicep Curls', '    Weight: 5 kg', '    Sets: 12, 12, 10 reps',
    '    Note: Last set was hard', '2. Glute Bridge', '', 'General Notes:', 'Felt tired.'].join('\n'));
});

test('rest and cardio reports', () => {
  assert.equal(J.dailyReport(sample[2]), 'MY GYM JOURNAL\nDaily Workout Report\nDate: 29 Nov 2026\nWorkout Day: Day 6\n\nREST DAY');
  const c = J.cleanWorkout({ date: '2026-12-01', type: 'cardio', cardio: { activity: 'Treadmill', minutes: '20', distance: '1,5' } });
  assert.match(J.dailyReport(c), /Cardio: Treadmill, 20 min, 1.5 km/);
});

test('weekly report: order, summary and no invented entries', () => {
  const r = J.periodReport([...sample].reverse(), '2026-11-23', '2026-11-29', { noEntry: false });
  assert.ok(r.text.indexOf('FRIDAY – 27 NOV (Day 4)') < r.text.indexOf('SATURDAY – 28 NOV (Day 5)'));
  assert.match(r.text, /Strength sessions: 2\nCardio sessions: 0\nRest days: 1\nTotal exercises: 11/);
  assert.doesNotMatch(r.text, /No entry|30 NOV/);
  const gaps = J.periodReport(sample, '2026-11-30', '2026-12-06', { noEntry: true, today: '2026-12-02' });
  assert.equal((gaps.text.match(/No entry/g) || []).length, 2, 'future days are not labelled');
});

test('empty period', () => {
  const r = J.periodReport(sample, '2026-10-01', '2026-10-07', { noEntry: true });
  assert.equal(r.count, 0);
  assert.match(r.text, /No workouts recorded/);
});

test('long report is split into parts without losing a line', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ ...sample[1], id: `x${i}`, date: J.addDays('2026-11-01', i) }));
  const r = J.periodReport(many, '2026-11-01', '2026-11-30');
  assert.ok(r.parts.length > 1);
  assert.ok(r.parts.every((p) => p.length <= J.PART_LIMIT));
  const body = (t) => t.split('\n').filter((l) => l && !/^(MY GYM JOURNAL|WORKOUT REPORT|Period:|Part \d)/.test(l));
  assert.deepEqual(r.parts.flatMap(body), body(r.text));
});

test('backup round trip, CSV and bad files', () => {
  assert.deepEqual(J.parseBackup(J.makeBackup(sample)), sample);
  assert.equal(J.toCSV(sample).trim().split('\r\n').length, 1 + 5 + 6 + 1 + 1);
  assert.match(J.toCSV([J.cleanWorkout({ date: '2026-12-01', notes: '=1+1' })]), /'=1\+1/);
  assert.throws(() => J.parseBackup('hello'), /not a valid backup/);
  assert.throws(() => J.parseBackup('{"workouts":[]}'), /not a My Gym Journal/);
  assert.throws(() => J.parseBackup('{"app":"my-gym-journal","workouts":[{"date":"2026-02-31"}]}'), /invalid date/);
});

test('previous session lookup', () => {
  const p = J.previousFor(sample, ' machine chest  press', '2026-12-08');
  assert.equal(p.exercise.weight, 8);
  assert.equal(J.previousFor(sample, 'Machine Chest Press', '2026-11-27'), null);
});
