/* Screens and buttons. */
(function () {
  'use strict';
  const J = window.Journal;
  const DRAFT = 'gym-journal-draft';
  const BACKUP_AT = 'gym-journal-last-backup';
  const main = document.getElementById('main');
  const tabs = document.getElementById('tabs');

  let workouts = [];
  let draft = null; // { w, isNew, original }
  const filters = { q: '', from: '', to: '', type: 'all' };
  const share = { mode: 'week', from: '', to: '', noEntry: true };

  const today = () => J.toISO(new Date());
  const newestFirst = () => [...workouts].sort((a, b) => J.chronological(b, a));
  const byId = (id) => workouts.find((w) => w.id === id);
  const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* optional convenience only */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };

  /* ---------- tiny DOM helper (text is never treated as HTML) ---------- */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat().filter((c) => c !== null && c !== undefined && c !== false));
    return el;
  }
  const btn = (label, onclick, cls, extra) => h('button', { type: 'button', class: `btn ${cls || ''}`, onclick, ...extra }, label);
  const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
  const input = (type, value, oninput, extra) =>
    h('input', { type, value: value ?? '', oninput: (e) => oninput(e.target.value), ...extra });
  // type=text with a number keypad, so "7,5" and half-typed values are not wiped by the browser
  const numberInput = (value, oninput, decimal, extra) =>
    input('text', value, oninput, { inputmode: decimal ? 'decimal' : 'numeric', autocomplete: 'off', ...extra });

  function toast(msg) {
    document.querySelector('.toast')?.remove();
    const t = h('div', { class: 'toast', role: 'status' }, msg);
    document.body.append(t);
    setTimeout(() => t.remove(), 2800);
  }

  function ask(title, message, choices) {
    return new Promise((resolve) => {
      const done = (v) => { overlay.remove(); resolve(v); };
      const overlay = h('div', { class: 'overlay' },
        h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
          h('h2', {}, title),
          message ? h('p', {}, message) : null,
          choices.map((c) => btn(c.label, () => done(c.value), c.cls)),
          btn('Cancel', () => done(null), 'ghost')));
      document.body.append(overlay);
    });
  }
  const confirmAsk = async (title, message, yes, cls) =>
    (await ask(title, message, [{ label: yes, value: true, cls: cls || 'primary' }])) === true;

  /* ---------- sharing ---------- */
  const waLink = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('Report copied. Paste it into WhatsApp.'); return true; }
    catch {
      const ta = h('textarea', { value: text, class: 'offscreen', readonly: true });
      document.body.append(ta);
      ta.select(); ta.setSelectionRange(0, text.length);
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
      toast(ok ? 'Report copied. Paste it into WhatsApp.' : 'Could not copy. Press and hold the text to copy it.');
      return ok;
    }
  }

  function reportSheet(text, note) {
    const close = () => overlay.remove();
    const overlay = h('div', { class: 'overlay' },
      h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Report' },
        h('h2', {}, 'Your report'),
        note ? h('p', {}, note) : null,
        h('pre', { class: 'report' }, text),
        h('a', { class: 'btn wa', href: waLink(text), target: '_blank', rel: 'noopener' }, 'Open WhatsApp'),
        btn('Copy Report', () => copyText(text)),
        btn('Close', close, 'ghost')));
    document.body.append(overlay);
  }

  // Never sends anything: it only hands the text to the share sheet or WhatsApp.
  async function shareText(text) {
    if (navigator.share) {
      try { await navigator.share({ text }); return; }
      catch (err) { if (err && err.name === 'AbortError') return; }
      reportSheet(text, 'The share menu did not open. Use one of these instead.');
      return;
    }
    window.open(waLink(text), '_blank', 'noopener');
    reportSheet(text, 'If WhatsApp did not open, tap Open WhatsApp or copy the report.');
  }

  const dailyLabel = (w) => (w.date === today() ? 'Share Today’s Workout on WhatsApp' : 'Share This Workout on WhatsApp');
  const shareButton = (w) => btn(dailyLabel(w), (e) => { e.stopPropagation(); shareText(J.dailyReport(w)); }, 'wa');

  /* ---------- journal card ---------- */
  const heading = (w) => `${J.shortDate(w.date)}${J.has(w.day) ? ` (Day ${w.day})` : ''}`;

  function journalBody(w, withPrevious) {
    const parts = [];
    if (w.type === 'rest') parts.push(h('p', { class: 'badge' }, 'REST'));
    else {
      if (w.type === 'cardio') {
        const c = J.cardioText(w);
        parts.push(h('p', { class: 'badge' }, 'CARDIO'), c ? h('p', {}, c) : null);
      } else if (!w.exercises.length) parts.push(h('p', { class: 'badge' }, J.TYPES[w.type].toUpperCase()));
      if (w.exercises.length) {
        parts.push(h('ol', {}, w.exercises.map((e) => {
          const prev = withPrevious ? J.previousFor(workouts, e.name, w.date, w.id) : null;
          return h('li', {}, J.journalLine(e, true).replace(/ × /g, '\u00a0×\u00a0'), prev ? previousLine(prev, e) : null);
        })));
      }
    }
    if (w.notes) parts.push(h('p', { class: 'notes' }, w.notes));
    return parts;
  }

  function previousLine(prev, current) {
    const p = prev.exercise;
    const what = [J.has(p.weight) ? `${p.weight} kg` : 'bodyweight', J.setsShort(p)].filter(Boolean).join(', ');
    const now = current && J.has(current.weight) ? `Current: ${current.weight} kg · ` : '';
    return h('small', { class: 'prev' }, `${now}Previous (${J.shortDate(prev.date)}): ${what}`);
  }

  const card = (w) => h('article', { class: 'card', 'data-id': w.id },
    h('button', { type: 'button', class: 'card-open', onclick: () => go(`#view/${w.id}`) },
      h('h3', {}, heading(w), h('span', { class: 'chev' }, '›')), journalBody(w)),
    shareButton(w));

  /* ---------- creating and editing ---------- */
  const blankExercise = () => ({ id: J.uid(), name: '', weight: '', reps: '', sets: '', setReps: null, notes: '' });

  function nextDay(date) {
    const prior = [...workouts].filter((w) => J.has(w.day) && w.date <= date).sort(J.chronological).pop();
    if (!prior) return '';
    return prior.date === date ? prior.day : prior.day + 1;
  }

  function blankWorkout(type) {
    return {
      id: J.uid(), date: today(), day: nextDay(today()), type, notes: '',
      cardio: { activity: '', minutes: '', distance: '' },
      exercises: type === 'strength' ? [blankExercise()] : [], createdAt: Date.now(),
    };
  }

  // The form is saved as you type, so a phone call or app switch does not lose it.
  const keepDraft = () => { if (draft) store.set(DRAFT, JSON.stringify(draft)); };
  const dropDraft = () => { draft = null; store.del(DRAFT); };
  const isDirty = () => draft && JSON.stringify(draft.w) !== draft.original;

  async function startForm(w, isNew, startsDirty) {
    if (isDirty() && !(await confirmAsk('Discard unsaved workout?', 'You have a workout that is not saved yet.', 'Discard it', 'danger'))) return;
    draft = { w: JSON.parse(JSON.stringify(w)), isNew, original: startsDirty ? '' : JSON.stringify(w) };
    if (startsDirty) keepDraft(); else store.del(DRAFT);
    go('#form');
  }

  function copyWorkout(source) {
    const w = JSON.parse(JSON.stringify(source));
    w.id = J.uid(); w.date = today(); w.day = nextDay(today()); w.createdAt = Date.now();
    w.exercises.forEach((e) => { e.id = J.uid(); });
    startForm(w, true, true);
  }

  async function pickPrevious() {
    const options = newestFirst().filter((w) => w.type !== 'rest').slice(0, 8);
    if (!options.length) { toast('No earlier workout to copy yet.'); return; }
    const id = await ask('Copy Previous Workout', 'Pick one. You can change anything before saving. For older ones, use History.',
      options.map((w) => ({
        label: `${heading(w)} · ${w.exercises.length ? w.exercises.map((e) => e.name).filter(Boolean).slice(0, 2).join(', ') : J.TYPES[w.type]}`,
        value: w.id, cls: 'left',
      })));
    if (id) copyWorkout(byId(id));
  }

  async function persist(w) {
    await DB.put(w);
    workouts = await DB.all();
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  }

  async function saveDraft(button) {
    const raw = draft.w;
    if (!J.isISO(raw.date)) { toast('Please choose a date.'); return; }
    const copy = JSON.parse(JSON.stringify(raw));
    if (copy.type === 'rest') {
      const filled = J.cleanWorkout({ ...copy, type: 'strength' }).exercises.length;
      if (filled && !(await confirmAsk('Save as Rest Day?', `The ${filled} exercise(s) in this form will not be kept.`, 'Save as Rest Day'))) return;
      copy.exercises = [];
    }
    if (copy.type !== 'cardio') copy.cardio = {};
    copy.updatedAt = Date.now();
    const clean = J.cleanWorkout(copy);
    if ((draft.isNew || byId(clean.id)?.date !== clean.date) && workouts.some((w) => w.date === clean.date && w.id !== clean.id)) {
      const ok = await confirmAsk('Already an entry on this date',
        `${J.longDate(clean.date)} already has a workout. The old one will stay; this is saved as a second entry.`, 'Save as second entry');
      if (!ok) return;
    }
    button.disabled = true;
    try { await persist(clean); }
    catch { button.disabled = false; toast('Could not save. Check that your phone has free space.'); return; }
    dropDraft();
    toast('Workout saved');
    location.replace(`#view/${clean.id}`);
  }

  async function restDay() {
    const date = today();
    const existing = workouts.filter((w) => w.date === date);
    if (existing.some((w) => w.type === 'rest')) { toast('Today is already saved as a rest day.'); return; }
    const ok = await confirmAsk('Save today as a Rest Day?',
      existing.length ? 'Today already has an entry. It will stay, and a rest entry will be added.' : J.longDate(date), 'Save Rest Day');
    if (!ok) return;
    const w = J.cleanWorkout(blankWorkout('rest'));
    try { await persist(w); } catch { toast('Could not save. Check that your phone has free space.'); return; }
    toast('Rest day saved');
    go(`#view/${w.id}`);
  }

  async function deleteWorkout(w) {
    if (!(await confirmAsk('Delete this entry?', `${heading(w)} will be permanently removed.`, 'Delete', 'danger'))) return;
    await DB.remove(w.id);
    workouts = await DB.all();
    toast('Entry deleted');
    go('#history');
  }

  /* ---------- screens ---------- */
  function homeScreen() {
    const todays = workouts.filter((w) => w.date === today()).sort(J.chronological);
    const day = [...todays].reverse().find((w) => J.has(w.day))?.day;
    const recent = newestFirst().slice(0, 4);
    return [
      h('header', {}, h('h1', {}, 'MY GYM JOURNAL'),
        h('p', { class: 'sub' }, `${J.weekday(today())}, ${J.longDate(today())}${J.has(day) ? ` · Day ${day}` : ''}`)),
      isDirty() ? h('div', { class: 'card notice' },
        h('p', {}, `Unsaved workout for ${J.shortDate(draft.w.date)}`),
        h('div', { class: 'row' }, btn('Resume', () => go('#form'), 'primary'),
          btn('Discard', async () => {
            if (await confirmAsk('Discard unsaved workout?', '', 'Discard', 'danger')) { dropDraft(); render(); }
          }))) : null,
      btn('+ Add Workout', () => startForm(blankWorkout('strength'), true), 'primary big'),
      h('div', { class: 'row' }, btn('REST DAY', restDay, 'big'), btn('CARDIO', () => startForm(blankWorkout('cardio'), true), 'big')),
      h('div', { class: 'row' }, btn('Copy Previous Workout', pickPrevious), btn('Share Report', () => go('#share'))),
      h('h2', {}, 'Recent'),
      recent.length ? recent.map(card) : h('p', { class: 'empty' }, 'No workouts yet. Tap “+ Add Workout” to start.'),
      workouts.length ? btn('View All History', () => go('#history'), 'ghost') : null,
    ];
  }

  function historyScreen() {
    const results = h('div', {});
    const clear = btn('Clear filters', () => { Object.assign(filters, { q: '', from: '', to: '', type: 'all' }); render(); }, 'ghost');
    function update() {
      clear.hidden = !(filters.q || filters.from || filters.to || filters.type !== 'all');
      const q = filters.q.trim().toLowerCase();
      const list = newestFirst().filter((w) =>
        (filters.type === 'all' || w.type === filters.type) &&
        (!filters.from || w.date >= filters.from) &&
        (!filters.to || w.date <= filters.to) &&
        (!q || w.exercises.some((e) => e.name.toLowerCase().includes(q))));
      results.replaceChildren(
        h('p', { class: 'sub count' }, `${list.length} ${list.length === 1 ? 'entry' : 'entries'}`),
        ...(list.length ? list.map(card) : [h('p', { class: 'empty' }, workouts.length ? 'Nothing matches these filters.' : 'No workouts yet.')]));
    }
    const search = input('search', filters.q, (v) => { filters.q = v; update(); }, { placeholder: 'Search exercise name', 'aria-label': 'Search exercise name' });
    const from = input('date', filters.from, (v) => { filters.from = v; update(); });
    const to = input('date', filters.to, (v) => { filters.to = v; update(); });
    const chips = h('div', { class: 'chips' },
      [['all', 'All'], ['strength', 'Strength'], ['cardio', 'Cardio'], ['rest', 'Rest']].map(([v, label]) =>
        h('button', {
          type: 'button', class: `chip ${filters.type === v ? 'on' : ''}`, 'aria-pressed': String(filters.type === v),
          onclick: () => { filters.type = v; render(); },
        }, label)));
    update();
    return [
      h('header', {}, h('h1', {}, 'History')),
      btn('Share a Week’s Report', () => go('#share'), 'wa'),
      search, chips,
      h('div', { class: 'row' }, field('From', from), field('To', to)),
      clear,
      results,
    ];
  }

  const backBar = (label, hash) => h('nav', { class: 'topbar' }, btn(`‹ ${label}`, () => go(hash), 'link'));

  function viewScreen(id) {
    const w = byId(id);
    if (!w) return [backBar('History', '#history'), h('p', { class: 'empty' }, 'That entry no longer exists.')];
    return [
      backBar('Home', '#home'),
      h('article', { class: 'card detail' },
        h('h1', {}, heading(w)),
        h('p', { class: 'sub' }, `${J.weekday(w.date)} ${J.longDate(w.date)} · ${J.TYPES[w.type]}`),
        journalBody(w, true)),
      shareButton(w),
      btn('Preview / Copy Report', () => reportSheet(J.dailyReport(w))),
      h('div', { class: 'row' }, btn('Edit', () => startForm(w, false)), btn('Copy Workout', () => copyWorkout(w))),
      btn('Delete', () => deleteWorkout(w), 'danger ghost'),
    ];
  }

  function exerciseEditor(e, i, rerender) {
    const w = draft.w;
    const set = (key) => (v) => { e[key] = v; keepDraft(); };
    const prevBox = h('div', {});
    const showPrev = () => {
      const prev = J.previousFor(workouts, e.name, w.date, w.id);
      prevBox.replaceChildren(...(prev ? [previousLine(prev)] : []));
    };
    showPrev();
    const move = (by) => { w.exercises.splice(i, 1); w.exercises.splice(i + by, 0, e); keepDraft(); rerender(); };
    const perSet = Array.isArray(e.setReps);
    const resize = (v) => {
      const n = Math.min(Math.floor(J.num(v) || 0), 20);
      if (n < 1) return false;
      e.setReps = Array.from({ length: n }, (_, k) => e.setReps[k] ?? e.reps ?? '');
      return true;
    };

    return h('section', { class: 'card exercise', 'aria-label': `Exercise ${i + 1}` },
      h('div', { class: 'ex-head' }, h('strong', {}, `Exercise ${i + 1}`),
        h('span', {},
          btn('↑', () => move(-1), 'icon', { disabled: i === 0, 'aria-label': 'Move up' }),
          btn('↓', () => move(1), 'icon', { disabled: i === w.exercises.length - 1, 'aria-label': 'Move down' }),
          btn('✕', async () => {
            if ((e.name || e.notes) && !(await confirmAsk('Delete this exercise?', e.name, 'Delete', 'danger'))) return;
            w.exercises.splice(i, 1); keepDraft(); rerender();
          }, 'icon danger', { 'aria-label': 'Delete exercise' }))),
      field('Exercise name', input('text', e.name, (v) => { e.name = v; keepDraft(); showPrev(); },
        { list: 'names', autocapitalize: 'words', placeholder: 'e.g. Machine Chest Press', class: 'ex-name' })),
      prevBox,
      h('div', { class: 'row three' },
        field('Weight (kg)', numberInput(e.weight, set('weight'), true, { class: 'ex-weight', placeholder: '–' })),
        perSet ? null : field('Reps', numberInput(e.reps, set('reps'), false, { class: 'ex-reps', placeholder: '–' })),
        field('Sets', numberInput(perSet ? e.setReps.length : e.sets, (v) => {
          if (!perSet) { e.sets = v; keepDraft(); }
        }, false, {
          class: 'ex-sets', placeholder: '–',
          onchange: perSet ? (ev) => { resize(ev.target.value); keepDraft(); rerender(); } : null,
        }))),
      h('label', { class: 'check' },
        h('input', {
          type: 'checkbox', checked: perSet,
          onchange: (ev) => {
            if (ev.target.checked) { e.setReps = []; if (!resize(e.sets)) resize(3); }
            else { e.sets = e.setReps.length; e.reps = e.setReps[0]; e.setReps = null; }
            keepDraft(); rerender();
          },
        }), 'Different reps per set'),
      perSet ? h('div', { class: 'setgrid' }, e.setReps.map((r, k) =>
        field(`Set ${k + 1}`, numberInput(r, (v) => { e.setReps[k] = v; keepDraft(); }, false, { class: 'ex-setrep' })))) : null,
      field('Notes (optional)', input('text', e.notes, set('notes'), { class: 'ex-notes', placeholder: 'e.g. Last set was hard' })));
  }

  function formScreen() {
    if (!draft) { location.replace('#home'); return []; }
    const w = draft.w;
    const set = (key) => (v) => { w[key] = v; keepDraft(); };
    const rerender = () => { const y = window.scrollY; render(); window.scrollTo(0, y); };
    const names = [...new Set(newestFirst().flatMap((x) => x.exercises.map((e) => e.name)).filter(Boolean))];
    const cancel = async () => {
      if (isDirty() && !(await confirmAsk('Discard changes?', 'What you typed will not be saved.', 'Discard', 'danger'))) return;
      const back = draft.isNew ? '#home' : `#view/${w.id}`;
      dropDraft(); go(back);
    };
    const save = (e) => saveDraft(e.currentTarget);

    return [
      h('nav', { class: 'topbar' }, btn('Cancel', cancel, 'link'),
        h('strong', {}, draft.isNew ? 'New Workout' : 'Edit Workout'), btn('Save', save, 'link bold')),
      h('div', { class: 'row' },
        field('Date', input('date', w.date, set('date'), { id: 'f-date', onchange: rerender })),
        field('Day number (optional)', numberInput(w.day, set('day'), false, { id: 'f-day' }))),
      field('Workout type', h('select', {
        id: 'f-type',
        onchange: (e) => {
          w.type = e.target.value;
          if (w.type === 'strength' && !w.exercises.length) w.exercises.push(blankExercise());
          keepDraft(); rerender();
        },
      }, Object.entries(J.TYPES).map(([v, label]) => h('option', { value: v, selected: w.type === v }, label)))),
      w.type === 'cardio' ? h('section', { class: 'card' },
        field('Cardio activity (optional)', input('text', w.cardio.activity, (v) => { w.cardio.activity = v; keepDraft(); }, { id: 'f-activity', placeholder: 'e.g. Treadmill walk' })),
        h('div', { class: 'row' },
          field('Minutes', numberInput(w.cardio.minutes, (v) => { w.cardio.minutes = v; keepDraft(); }, true, { id: 'f-minutes' })),
          field('Distance (km)', numberInput(w.cardio.distance, (v) => { w.cardio.distance = v; keepDraft(); }, true, { id: 'f-distance' })))) : null,
      w.type !== 'rest' ? [
        h('datalist', { id: 'names' }, names.map((n) => h('option', { value: n }))),
        w.exercises.map((e, i) => exerciseEditor(e, i, rerender)),
        btn('+ Add Exercise', () => {
          w.exercises.push(blankExercise()); keepDraft(); rerender();
          const all = main.querySelectorAll('.ex-name'); all[all.length - 1].focus();
        }, 'add'),
      ] : h('p', { class: 'empty' }, 'Rest day: just save. Add a note below if you like.'),
      field('General notes (optional)', h('textarea', { id: 'f-notes', rows: 3, value: w.notes, oninput: (e) => set('notes')(e.target.value) })),
      btn('Save Workout', save, 'primary big'),
      btn('Cancel', cancel, 'ghost'),
    ];
  }

  function shareScreen() {
    if (!share.from) { share.from = J.weekStart(today()); share.to = J.addDays(share.from, 6); }
    const week = (start) => { share.mode = 'week'; share.from = start; share.to = J.addDays(start, 6); render(); };
    const output = h('div', {});

    function update() {
      if (!J.isISO(share.from) || !J.isISO(share.to) || share.from > share.to) {
        output.replaceChildren(h('p', { class: 'empty' }, 'Choose a start date that is on or before the end date.'));
        return;
      }
      const r = J.periodReport(workouts, share.from, share.to, { noEntry: share.noEntry });
      if (!r.count) {
        output.replaceChildren(h('p', { class: 'empty' }, 'No workouts recorded in this period. Select another week or date range.'));
        return;
      }
      const many = r.parts.length > 1;
      output.replaceChildren(
        ...(many ? [
          h('div', { class: 'card notice' },
            h('p', {}, `This report is long, so it is split into ${r.parts.length} messages. Nothing is cut. Send each part, copy the full report, or pick a shorter date range.`),
            r.parts.map((p, i) => h('div', { class: 'row' },
              btn(`Share Part ${i + 1}`, () => shareText(p), 'wa'), btn(`Copy Part ${i + 1}`, () => copyText(p))))),
          btn('Copy Full Report', () => copyText(r.text)),
        ] : [
          btn('Share Weekly Report on WhatsApp', () => shareText(r.text), 'wa big'),
          btn('Copy Weekly Report', () => copyText(r.text)),
        ]),
        h('h2', {}, 'Preview Report'),
        h('pre', { class: 'report', id: 'preview' }, r.text));
    }

    const dates = share.mode === 'week'
      ? h('div', { class: 'weeknav' },
        btn('‹', () => week(J.addDays(share.from, -7)), 'icon', { 'aria-label': 'Previous week' }),
        h('strong', {}, `${J.shortDate(share.from)} – ${J.longDate(share.to)}`),
        btn('›', () => week(J.addDays(share.from, 7)), 'icon', { 'aria-label': 'Next week' }))
      : h('div', { class: 'row' },
        field('From', input('date', share.from, (v) => { share.from = v; update(); }, { id: 's-from' })),
        field('To', input('date', share.to, (v) => { share.to = v; update(); }, { id: 's-to' })));
    update();

    return [
      backBar('Home', '#home'),
      h('header', {}, h('h1', {}, 'Share Weekly Report')),
      h('div', { class: 'chips' },
        [['This week', () => week(J.weekStart(today())), share.mode === 'week' && share.from === J.weekStart(today())],
          ['Last week', () => week(J.addDays(J.weekStart(today()), -7)), share.mode === 'week' && share.from === J.addDays(J.weekStart(today()), -7)],
          ['Date range', () => { share.mode = 'range'; render(); }, share.mode === 'range']]
          .map(([label, fn, on]) => h('button', { type: 'button', class: `chip ${on ? 'on' : ''}`, onclick: fn }, label))),
      share.mode === 'week' ? h('p', { class: 'sub' }, 'Select another week with the arrows.') : null,
      dates,
      h('label', { class: 'check' }, h('input', {
        type: 'checkbox', checked: share.noEntry,
        onchange: (e) => { share.noEntry = e.target.checked; update(); },
      }), 'Show unrecorded days as “No entry”'),
      output,
    ];
  }

  async function exportFile(name, type, content) {
    const file = new File([content], name, { type });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; }
      catch (err) { if (err && err.name === 'AbortError') return false; }
    }
    const url = URL.createObjectURL(file);
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return true;
  }

  async function importBackup(file) {
    let incoming;
    try { incoming = J.parseBackup(await file.text()); }
    catch (err) { await ask('Cannot import', err.message, []); return; }
    if (!incoming.length) { await ask('Nothing to import', 'This backup has no entries.', []); return; }
    const have = new Set(workouts.map((w) => w.id));
    const fresh = incoming.filter((w) => !have.has(w.id));
    let mode = 'add';
    if (workouts.length) {
      mode = await ask('Import backup', `The file has ${incoming.length} entries. This phone has ${workouts.length}.`, [
        { label: `Add ${fresh.length} missing (keeps everything)`, value: 'add', cls: 'primary' },
        { label: 'Replace all with this file', value: 'replace', cls: 'danger' },
      ]);
      if (!mode) return;
      if (mode === 'replace' && !(await confirmAsk('Replace all entries?',
        `Your ${workouts.length} current entries will be removed and replaced by the ${incoming.length} in the file.`, 'Yes, replace', 'danger'))) return;
    } else if (!(await confirmAsk('Import backup?', `${incoming.length} entries will be added.`, 'Import'))) return;
    try {
      if (mode === 'replace') await DB.replaceAll(incoming); else await DB.addMany(fresh);
    } catch { toast('Import failed. Nothing was changed.'); return; }
    workouts = await DB.all();
    dropDraft();
    toast(mode === 'replace' ? 'Backup restored' : `Added ${fresh.length} entries`);
    render();
  }

  function settingsScreen() {
    const last = store.get(BACKUP_AT);
    const picker = h('input', {
      type: 'file', accept: '.json,application/json', id: 'import-file', class: 'offscreen',
      onchange: async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await importBackup(f); },
    });
    return [
      h('header', {}, h('h1', {}, 'Settings')),
      h('h2', {}, 'Backup and restore'),
      h('p', { class: 'sub' }, `${workouts.length} entries on this phone. Last backup: ${last && J.isISO(last) ? J.longDate(last) : 'never'}.`),
      btn('Export Backup (JSON)', async () => {
        if (await exportFile(`gym-journal-backup-${today()}.json`, 'application/json', J.makeBackup(workouts))) {
          store.set(BACKUP_AT, today()); render();
        }
      }, 'primary'),
      btn('Import Backup', () => picker.click()), picker,
      btn('Export CSV (for Excel)', () => exportFile(`gym-journal-${today()}.csv`, 'text/csv', J.toCSV(workouts))),
      h('h2', {}, 'Your data'),
      h('div', { class: 'card' },
        h('p', {}, 'Entries are stored only on this device. There is no account, no server copy and no sync between devices.'),
        h('p', {}, 'They can be lost if you clear Safari website data, delete this app from the Home Screen, or reset or lose the phone. Export a backup every week and save it to Files or iCloud Drive.'),
        h('p', {}, 'Use the Home Screen app for logging. It may keep its data separately from the Safari tab.')),
      h('h2', {}, 'Danger zone'),
      btn('Delete All Data', async () => {
        if (!(await confirmAsk('Delete all data?', `All ${workouts.length} entries will be removed from this phone.`, 'Continue', 'danger'))) return;
        if (!(await confirmAsk('Are you sure?', 'This cannot be undone unless you have a backup file.', 'Delete everything', 'danger'))) return;
        await DB.clear(); workouts = []; dropDraft(); store.del(BACKUP_AT);
        toast('All data deleted'); render();
      }, 'danger'),
    ];
  }

  /* ---------- navigation ---------- */
  function render() {
    const [name, arg] = location.hash.slice(1).split('/');
    const screens = { home: homeScreen, history: historyScreen, settings: settingsScreen, form: formScreen, share: shareScreen, view: () => viewScreen(arg) };
    const screen = screens[name] ? name : 'home';
    document.querySelectorAll('.overlay').forEach((o) => o.remove());
    main.replaceChildren(...screens[screen]().flat(3).filter(Boolean));
    tabs.hidden = screen === 'form';
    tabs.querySelectorAll('a').forEach((a) => {
      const on = a.hash === `#${screen}`;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
  // Refresh "today" if the app was left open overnight.
  let shownOn = today();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || today() === shownOn) return;
    shownOn = today(); share.from = '';
    if (location.hash !== '#form' && !document.querySelector('.overlay')) render();
  });

  (async function start() {
    try { workouts = await DB.all(); }
    catch {
      main.replaceChildren(h('p', { class: 'empty' }, 'Storage is not available. Open the app outside Private Browsing, then reload.'));
      return;
    }
    try { draft = JSON.parse(store.get(DRAFT)); if (draft && !draft.w) draft = null; } catch { draft = null; }
    render();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  })();
})();
