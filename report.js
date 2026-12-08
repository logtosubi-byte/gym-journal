/* Pure text and data helpers (no screen or storage code). Used by the app and the tests. */
(function (root) {
  'use strict';

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const TYPES = { strength: 'Strength Training', cardio: 'Cardio', rest: 'Rest Day', other: 'Other' };
  const PART_LIMIT = 3500; // characters per WhatsApp message before we offer parts

  const pad = (n) => String(n).padStart(2, '0');
  const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const isISO = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toISO(fromISO(s)) === s;
  const addDays = (s, n) => { const d = fromISO(s); d.setDate(d.getDate() + n); return toISO(d); };
  const weekStart = (s) => addDays(s, -((fromISO(s).getDay() + 6) % 7)); // Monday
  const shortDate = (s) => `${s.slice(8)} ${MONTHS[Number(s.slice(5, 7)) - 1]}`;
  const longDate = (s) => `${shortDate(s)} ${s.slice(0, 4)}`;
  const weekday = (s) => DAYS[fromISO(s).getDay()];

  const has = (v) => v !== null && v !== undefined && v !== '';

  /** "12 × 3", "12, 12, 10", "12 reps", "3 sets" or "" */
  function setsShort(e) {
    if (e.setReps && e.setReps.some(has)) return e.setReps.map((r) => (has(r) ? r : '–')).join(', ');
    if (has(e.reps) && has(e.sets)) return `${e.reps} × ${e.sets}`;
    if (has(e.reps)) return `${e.reps} reps`;
    if (has(e.sets)) return `${e.sets} sets`;
    return '';
  }

  function setsLong(e) {
    if (e.setReps && e.setReps.some(has)) return `Sets: ${setsShort(e)} reps`;
    if (has(e.reps) && has(e.sets)) return `Sets: ${e.sets} × ${e.reps} reps`;
    if (has(e.reps)) return `Reps: ${e.reps}`;
    if (has(e.sets)) return `Sets: ${e.sets}`;
    return '';
  }

  const oneLine = (s) => String(s || '').replace(/\s*\n\s*/g, ' ').trim();

  /** Apple Notes style: "NAME – 8 kg (12 × 3) – note" */
  function journalLine(e, upper) {
    const name = oneLine(e.name) || 'Exercise';
    let line = upper ? name.toUpperCase() : name;
    if (has(e.weight)) line += ` – ${e.weight} kg`;
    const s = setsShort(e);
    if (s) line += ` (${s})`;
    if (oneLine(e.notes)) line += ` – ${oneLine(e.notes)}`;
    return line;
  }

  function cardioText(w) {
    const c = w.cardio || {};
    const bits = [];
    if (oneLine(c.activity)) bits.push(oneLine(c.activity));
    if (has(c.minutes)) bits.push(`${c.minutes} min`);
    if (has(c.distance)) bits.push(`${c.distance} km`);
    return bits.join(', ');
  }

  /** Oldest first; same date keeps the order they were created. */
  const chronological = (a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0);

  function dailyReport(w) {
    const out = ['MY GYM JOURNAL', 'Daily Workout Report', `Date: ${longDate(w.date)}`];
    if (has(w.day)) out.push(`Workout Day: Day ${w.day}`);
    if (w.type === 'rest') {
      out.push('', 'REST DAY');
    } else {
      out.push(`Workout Type: ${TYPES[w.type] || TYPES.other}`);
      const c = w.type === 'cardio' ? cardioText(w) : '';
      if (c) out.push('', `Cardio: ${c}`);
      if (w.exercises.length) {
        out.push('');
        w.exercises.forEach((e, i) => {
          out.push(`${i + 1}. ${oneLine(e.name) || 'Exercise'}`);
          if (has(e.weight)) out.push(`    Weight: ${e.weight} kg`);
          if (setsLong(e)) out.push(`    ${setsLong(e)}`);
          if (oneLine(e.notes)) out.push(`    Note: ${oneLine(e.notes)}`);
        });
      }
    }
    if (String(w.notes || '').trim()) out.push('', 'General Notes:', String(w.notes).trim());
    return out.join('\n');
  }

  function dayBlock(w) {
    const out = [`${weekday(w.date).toUpperCase()} – ${shortDate(w.date).toUpperCase()}${has(w.day) ? ` (Day ${w.day})` : ''}`];
    if (w.type === 'rest') out.push('REST DAY');
    else {
      if (w.type === 'cardio') {
        const c = cardioText(w);
        out.push(c ? `CARDIO – ${c}` : 'CARDIO');
      } else if (!w.exercises.length) out.push((TYPES[w.type] || TYPES.other).toUpperCase());
      w.exercises.forEach((e, i) => out.push(`${i + 1}. ${journalLine(e, false)}`));
    }
    if (String(w.notes || '').trim()) out.push(`Notes: ${String(w.notes).trim()}`);
    return out.join('\n');
  }

  function summarise(list) {
    const dates = (type) => new Set(list.filter((w) => w.type === type).map((w) => w.date)).size;
    return {
      strength: list.filter((w) => w.type === 'strength').length,
      cardio: list.filter((w) => w.type === 'cardio').length,
      rest: dates('rest'),
      other: list.filter((w) => w.type === 'other').length,
      exercises: list.reduce((n, w) => n + (w.type === 'rest' ? 0 : w.exercises.length), 0),
    };
  }

  /**
   * Returns { count, text, parts }. parts are whole days grouped into messages; nothing is cut.
   * today: unrecorded days after it are never labelled "No entry".
   */
  function periodReport(all, from, to, opts) {
    const { noEntry = false, today = toISO(new Date()), limit = PART_LIMIT } = opts || {};
    const list = all.filter((w) => w.date >= from && w.date <= to).sort(chronological);
    const title = ['MY GYM JOURNAL', 'WEEKLY WORKOUT REPORT'];
    if (Math.round((fromISO(to) - fromISO(from)) / 864e5) > 6) title[1] = 'WORKOUT REPORT';
    const period = from.slice(0, 4) === to.slice(0, 4)
      ? `${shortDate(from)} – ${longDate(to)}` : `${longDate(from)} – ${longDate(to)}`;
    const header = [...title, `Period: ${period}`].join('\n');
    if (!list.length) {
      const text = `${header}\n\nNo workouts recorded in this period.`;
      return { count: 0, text, parts: [text] };
    }

    const blocks = [];
    const labelGaps = noEntry && Math.round((fromISO(to) - fromISO(from)) / 864e5) <= 62;
    if (labelGaps) {
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const same = list.filter((w) => w.date === d);
        if (same.length) same.forEach((w) => blocks.push(dayBlock(w)));
        else if (d <= today) blocks.push(`${weekday(d).toUpperCase()} – ${shortDate(d).toUpperCase()}\nNo entry`);
      }
    } else list.forEach((w) => blocks.push(dayBlock(w)));

    const s = summarise(list);
    const summary = ['SUMMARY',
      `Strength sessions: ${s.strength}`,
      `Cardio sessions: ${s.cardio}`,
      `Rest days: ${s.rest}`,
      ...(s.other ? [`Other sessions: ${s.other}`] : []),
      `Total exercises: ${s.exercises}`].join('\n');
    blocks.push(summary);

    const text = [header, ...blocks].join('\n\n');
    if (text.length <= limit) return { count: list.length, text, parts: [text] };

    const groups = [[]];
    let size = header.length + 20;
    for (const b of blocks) {
      const cur = groups[groups.length - 1];
      if (cur.length && size + b.length + 2 > limit) { groups.push([b]); size = header.length + 20 + b.length + 2; }
      else { cur.push(b); size += b.length + 2; }
    }
    const parts = groups.map((g, i) =>
      [groups.length > 1 ? `${header}\nPart ${i + 1} of ${groups.length}` : header, ...g].join('\n\n'));
    return { count: list.length, text, parts };
  }

  const normName = (s) => oneLine(s).toLowerCase().replace(/\s+/g, ' ');

  /** Most recent earlier session containing this exercise. */
  function previousFor(all, name, date, excludeId) {
    const key = normName(name);
    if (!key) return null;
    const earlier = all.filter((w) => w.id !== excludeId && w.date < date && w.type !== 'rest').sort(chronological);
    for (let i = earlier.length - 1; i >= 0; i--) {
      const hit = earlier[i].exercises.find((e) => normName(e.name) === key);
      if (hit) return { date: earlier[i].date, exercise: hit };
    }
    return null;
  }

  const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  const num = (v) => {
    if (!has(v)) return null;
    const n = Number(String(v).replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const str = (v) => (typeof v === 'string' ? v : '');

  /** Turns anything (form data or an imported file) into a safe, complete record. */
  function cleanWorkout(w) {
    if (!w || typeof w !== 'object' || !isISO(w.date)) throw new Error('An entry has a missing or invalid date.');
    const c = w.cardio || {};
    return {
      id: str(w.id) || uid(),
      date: w.date,
      day: num(w.day),
      type: Object.prototype.hasOwnProperty.call(TYPES, w.type) ? w.type : 'other',
      notes: str(w.notes).trim(),
      cardio: { activity: str(c.activity).trim(), minutes: num(c.minutes), distance: num(c.distance) },
      exercises: (Array.isArray(w.exercises) ? w.exercises : [])
        .filter((e) => e && typeof e === 'object')
        .map((e) => ({
          id: str(e.id) || uid(),
          name: str(e.name).trim(),
          weight: num(e.weight),
          reps: num(e.reps),
          sets: num(e.sets),
          setReps: Array.isArray(e.setReps) && e.setReps.some(has) ? e.setReps.map(num) : null,
          notes: str(e.notes).trim(),
        }))
        .filter((e) => e.name || has(e.weight) || has(e.reps) || has(e.sets) || e.setReps || e.notes),
      createdAt: Number(w.createdAt) || Date.now(),
      updatedAt: Number(w.updatedAt) || Date.now(),
    };
  }

  function parseBackup(text) {
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('This file is not a valid backup (it is not JSON). Choose the .json backup, not the CSV.'); }
    if (!data || data.app !== 'my-gym-journal' || !Array.isArray(data.workouts)) {
      throw new Error('This file is not a My Gym Journal backup.');
    }
    const seen = new Set();
    return data.workouts.map((w) => {
      const c = cleanWorkout(w);
      if (seen.has(c.id)) c.id = uid();
      seen.add(c.id);
      return c;
    });
  }

  const makeBackup = (list) => JSON.stringify(
    { app: 'my-gym-journal', version: 1, exportedAt: new Date().toISOString(), workouts: [...list].sort(chronological) }, null, 2);

  function toCSV(list) {
    const cell = (v) => {
      let s = has(v) ? String(v) : '';
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheets running it as a formula
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [['Date', 'Day', 'Type', 'Exercise', 'Weight (kg)', 'Reps', 'Sets', 'Exercise notes',
      'Cardio activity', 'Cardio minutes', 'Cardio km', 'General notes']];
    [...list].sort(chronological).forEach((w) => {
      (w.exercises.length ? w.exercises : [null]).forEach((e) => {
        const per = e && e.setReps;
        rows.push([w.date, w.day, TYPES[w.type], e && e.name, e && e.weight,
          e && (per ? e.setReps.join(' / ') : e.reps), e && (per ? e.setReps.length : e.sets), e && e.notes,
          w.cardio.activity, w.cardio.minutes, w.cardio.distance, w.notes]);
      });
    });
    return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
  }

  const api = {
    TYPES, PART_LIMIT, toISO, fromISO, isISO, addDays, weekStart, shortDate, longDate, weekday, has,
    setsShort, journalLine, cardioText, chronological, dailyReport, periodReport, summarise,
    previousFor, uid, num, cleanWorkout, parseBackup, makeBackup, toCSV,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Journal = api;
})(this);
