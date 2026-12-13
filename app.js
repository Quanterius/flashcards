/* Flash Cards app
 * ----------------
 * How it fits together:
 *   - Cards come from your Google Sheet through the Apps Script "messenger" (apiUrl in config.js).
 *   - A copy of the cards is kept on this device so the app still works offline.
 *   - Each "Got it" / "Missed it" is saved to a queue on this device first, then sent to the sheet.
 *     If you're offline, the queue waits and sends everything later.
 */
(function () {
  'use strict';

  const CFG = window.APP_CONFIG;
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------- Saving things on this device ---------- */
  const store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem('fc.' + key);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    },
    set(key, value) { localStorage.setItem('fc.' + key, JSON.stringify(value)); }
  };

  const DEFAULT_LABELS = { front: 'Question', back: 'Answer' };

  const state = {
    tabs: store.get('tabs', []),
    tab: store.get('tab', null),
    cards: [],
    labels: DEFAULT_LABELS,   // names of the two sides, from the sheet's A1 and B1 (e.g. English / Spanish)
    start: 'front',           // which side to show first: 'front' (column A) or 'back' (column B)
    filter: 'all',
    order: 'shuffle',
    mode: store.get('mode', 'study'),   // 'study' (flash cards) or 'test' (multiple choice)
    testCount: '10',
    session: null,
    flipped: false,
    busy: false,
    editing: null
  };

  /* ---------- Talking to the Google Sheet ---------- */
  async function apiGet(params) {
    const res = await fetch(CFG.apiUrl + '?' + new URLSearchParams(params));
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  async function apiPost(body) {
    const payload = Object.assign({}, body, { passcode: store.get('passcode', '') });
    // Sent as plain text on purpose: this avoids an extra browser security check Apps Script can't answer.
    const res = await fetch(CFG.apiUrl, { method: 'POST', body: JSON.stringify(payload) });
    const data = await res.json();
    if (!data.ok) {
      const err = new Error(data.error || 'Request failed');
      err.fromServer = true;
      throw err;
    }
    return data;
  }

  /* ---------- Progress queue ---------- */
  function queueResult(id, correct) {
    queueAction({ action: 'result', tab: state.tab, id: id, correct: correct });
  }

  function queueAction(item) {
    const q = store.get('queue', []);
    q.push(item);
    store.set('queue', q);
    updateSyncBadge();
    flushQueue();
  }

  let flushing = null;
  function flushQueue() {
    if (flushing) return flushing;
    flushing = (async () => {
      if (!store.get('passcode', '')) return;
      while (store.get('queue', []).length) {
        const item = store.get('queue', [])[0];
        try {
          await apiPost(item);
        } catch (e) {
          if (e.fromServer && /passcode/i.test(e.message)) {
            toast('Wrong passcode. Progress is kept on this device until you fix it in ⚙', true);
            break;
          }
          if (!e.fromServer || isTemporary(e.message)) break; // offline or Google busy. Try again later.
          // The sheet answered but refused this item (e.g. the card or tab was deleted or renamed,
          // or the Apps Script is an older version). Retrying would never work and would block
          // everything behind it, so drop this one item and carry on.
          toast('One saved result was skipped: ' + e.message, true);
        }
        const q = store.get('queue', []);
        q.shift();
        store.set('queue', q);
      }
    })().catch(() => {}).finally(() => { flushing = null; updateSyncBadge(); });
    return flushing;
  }

  // Errors from Google that mean "busy, try again later" rather than "this can never work".
  function isTemporary(msg) {
    return /lock|timed? ?out|too many times|try again|unavailable|server error|maximum execution/i.test(msg);
  }

  // Re-apply results that haven't reached the sheet yet, so the numbers stay right.
  function applyPending() {
    store.get('queue', []).forEach((item) => {
      if (item.action !== 'result' || item.tab !== state.tab) return;
      const c = state.cards.find((x) => x.id === item.id);
      if (c) c[item.correct ? 'correct' : 'missed']++;
    });
  }

  function updateSyncBadge() {
    const n = store.get('queue', []).length;
    const badge = $('#sync-badge');
    badge.hidden = n === 0;
    badge.textContent = n;
    $('#sync-status').textContent = n
      ? n + ' result' + (n === 1 ? '' : 's') + ' waiting to be saved to your sheet.'
      : 'All progress is saved to your sheet ✓';
    $('#passcode-banner').hidden = !!store.get('passcode', '');
  }

  /* ---------- Loading cards ---------- */
  async function loadAll(announce) {
    $('#btn-reload').classList.add('spinning');
    try {
      await flushQueue();
      const data = await apiGet({});
      state.tabs = data.tabs;
      store.set('tabs', state.tabs);
      if (state.tabs.indexOf(state.tab) === -1) state.tab = state.tabs[0];
      store.set('tab', state.tab);
      state.start = store.get('start.' + state.tab, 'front');
      await loadCards();
      if (announce) toast('Cards are up to date ✓');
    } catch (e) {
      toast(navigator.onLine ? 'Could not load cards: ' + e.message : 'Offline: showing saved cards', true);
    } finally {
      $('#btn-reload').classList.remove('spinning');
      renderHome();
      if ($('#view-manage').classList.contains('active')) renderManage();
    }
  }

  async function loadCards() {
    const data = await apiGet({ action: 'cards', tab: state.tab });
    state.cards = data.cards;
    state.labels = data.labels || DEFAULT_LABELS; // older Apps Script versions don't send labels
    store.set('cards.' + state.tab, state.cards);
    store.set('labels.' + state.tab, state.labels);
    applyPending();
  }

  function useCachedCards() {
    state.cards = store.get('cards.' + state.tab, []);
    state.labels = store.get('labels.' + state.tab, DEFAULT_LABELS);
    state.start = store.get('start.' + state.tab, 'front'); // remembered per subject
  }

  /* ---------- Helpers ---------- */
  function prettyName(tab) {
    return String(tab || '').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
  function isNew(c) { return c.correct + c.missed === 0; }
  function isMastered(c) { return c.correct - c.missed >= CFG.masteryLead; }
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  const FILTERS = [
    { value: 'all', label: '📚 All', test: () => true },
    { value: 'notmastered', label: '🎯 Not mastered', test: (c) => !isMastered(c) },
    { value: 'missed', label: '😬 Ones I\'ve missed', test: (c) => c.missed > 0 },
    { value: 'new', label: '✨ New', test: isNew }
  ];

  /* ---------- Views ---------- */
  function show(name) {
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
    $('#btn-back').hidden = name === 'home';
    $('#btn-manage').hidden = name !== 'home';
    $('#btn-reload').hidden = name === 'study' || name === 'test';
    window.scrollTo(0, 0);
  }

  function renderHome() {
    const sel = $('#subject');
    sel.innerHTML = '';
    state.tabs.forEach((t) => {
      const o = document.createElement('option');
      o.value = t;
      o.textContent = prettyName(t);
      sel.appendChild(o);
    });
    if (state.tab) sel.value = state.tab;

    const cards = state.cards;
    const counts = {
      total: cards.length,
      new: cards.filter(isNew).length,
      mastered: cards.filter(isMastered).length
    };
    counts.learning = counts.total - counts.new - counts.mastered;
    if (!cards.length && $('#btn-reload').classList.contains('spinning')) {
      $('#stats').innerHTML = '<p class="hint" style="grid-column: 1 / -1">Loading your cards… (the first load can take a few seconds)</p>';
    } else $('#stats').innerHTML =
      stat('total', counts.total, 'Cards') +
      stat('new', counts.new, 'New') +
      stat('learning', counts.learning, 'Learning') +
      stat('mastered', counts.mastered, 'Mastered');
    $('#mastery-hint').textContent =
      'A card is mastered once you\'ve got it right ' + CFG.masteryLead + ' more times than you\'ve missed it.';

    // Mode: flash cards or test
    const testMode = state.mode === 'test';
    const pool = modeCards();
    $$('#mode .mode-btn').forEach((b) => b.classList.toggle('selected', b.dataset.value === state.mode));
    $('#order-box').hidden = testMode;
    $('#start-box').hidden = testMode;
    $('#count-box').hidden = !testMode;
    const startBox = $('#start');
    startBox.innerHTML = '';
    ['front', 'back'].forEach((side) => {
      const b = document.createElement('button');
      b.className = 'choice' + (state.start === side ? ' selected' : '');
      b.dataset.value = side;
      b.textContent = state.labels[side];
      startBox.appendChild(b);
    });
    $('#btn-start').textContent = testMode ? 'Start test' : 'Start studying';
    $('#mode-hint').textContent = testMode
      ? (pool.length
        ? pool.length + ' cards have test questions. Pick the right answer out of 4. No flipping!'
        : 'No test questions yet. Add them in the sheet (columns G–L) or with ✎.')
      : 'Flip each card and say whether you got it.';

    const filterBox = $('#filter');
    filterBox.innerHTML = '';
    FILTERS.forEach((f) => {
      const n = pool.filter(f.test).length;
      const b = document.createElement('button');
      b.className = 'choice' + (state.filter === f.value ? ' selected' : '');
      b.dataset.value = f.value;
      b.innerHTML = f.label + ' <small>' + n + '</small>';
      b.disabled = n === 0;
      filterBox.appendChild(b);
    });
    // If the chosen filter has no cards, fall back to "All".
    const current = FILTERS.find((f) => f.value === state.filter);
    if (!pool.some(current.test)) {
      state.filter = 'all';
      filterBox.querySelector('[data-value="all"]').classList.add('selected');
    }
    $('#btn-start').disabled = pool.length === 0;
    updateSyncBadge();
  }

  function stat(cls, n, label) {
    return '<div class="stat ' + cls + '"><b>' + n + '</b><span>' + label + '</span></div>';
  }

  /* ---------- Studying ---------- */
  function startSession(ids) {
    if (!ids.length) return;
    state.session = { ids: ids, i: 0, right: 0, wrong: 0, missed: [], start: state.start };
    show('study');
    showCard();
  }

  function modeCards() {
    return state.mode === 'test' ? state.cards.filter((c) => c.test) : state.cards;
  }

  function startFromHome() {
    const f = FILTERS.find((x) => x.value === state.filter);
    let ids = modeCards().filter(f.test).map((c) => c.id);
    if (state.mode === 'test') {
      ids = shuffle(ids);
      if (state.testCount !== 'all') ids = ids.slice(0, Number(state.testCount));
      return startTest(ids);
    }
    if (state.order === 'shuffle') ids = shuffle(ids);
    startSession(ids);
  }

  /* ---------- Test mode (multiple choice) ---------- */
  function startTest(ids) {
    if (!ids.length) return;
    state.session = { mode: 'test', ids: ids, i: 0, right: 0, wrong: 0, missed: [], picks: {} };
    show('test');
    showQuestion();
  }

  function showQuestion() {
    const s = state.session;
    while (s.i < s.ids.length && !(currentCard() && currentCard().test)) s.i++;
    if (s.i >= s.ids.length) return finish();
    const c = currentCard();
    const t = c.test;
    state.answered = false;

    const card = document.createElement('div');
    card.className = 'qcard ' + t.type;
    card.innerHTML = '<div class="qtype">' + (t.type === 'blank' ? '✏️ Fill in the blank' : '🔤 Multiple choice') +
      '</div><div class="qtext"></div>';
    const qtext = card.querySelector('.qtext');
    if (t.type === 'blank' && t.question.includes('____')) {
      const parts = t.question.split('____');
      qtext.appendChild(document.createTextNode(parts[0]));
      const gap = document.createElement('span');
      gap.className = 'gap';
      gap.textContent = '______';
      qtext.appendChild(gap);
      qtext.appendChild(document.createTextNode(parts.slice(1).join('____')));
    } else {
      qtext.textContent = t.question;
    }

    // Leave out any wrong option typed the same as the answer (or as another wrong option).
    const options = shuffle([t.answer].concat(t.wrong)
      .filter((o, n, all) => all.findIndex((x) => x.trim().toLowerCase() === o.trim().toLowerCase()) === n));
    const list = document.createElement('div');
    list.className = 'options';
    options.forEach((text, n) => {
      const b = document.createElement('button');
      b.className = 'option';
      b.innerHTML = '<span class="letter">' + 'ABCD'[n] + '</span><span class="otext"></span>';
      b.querySelector('.otext').textContent = text;
      b.dataset.correct = text === t.answer ? '1' : '';
      b.addEventListener('click', () => choose(b));
      list.appendChild(b);
    });

    const feedback = document.createElement('div');
    feedback.className = 'feedback';

    const stage = $('#test-stage');
    stage.innerHTML = '';
    stage.appendChild(card);
    stage.appendChild(list);
    stage.appendChild(feedback);
    $('#btn-next').hidden = true;

    $('#test-counter').textContent = (s.i + 1) + ' / ' + s.ids.length;
    $('#test-progress-fill').style.width = (s.i / s.ids.length * 100) + '%';
    $('#test-right').textContent = '✓ ' + s.right;
    $('#test-wrong').textContent = '✗ ' + s.wrong;
  }

  function choose(btn) {
    if (state.answered) return;
    state.answered = true;
    const s = state.session;
    const c = currentCard();
    const correct = btn.dataset.correct === '1';
    const buttons = $$('#test-stage .option');
    buttons.forEach((b) => {
      b.disabled = true;
      if (b.dataset.correct === '1') b.classList.add('correct');
      else if (b !== btn) b.classList.add('dim');
    });

    const gap = $('#test-stage .gap');
    if (gap) {
      gap.textContent = c.test.answer;
      gap.classList.add('filled');
    }

    if (correct) {
      s.right++;
      confetti(btn.getBoundingClientRect());
      $('#test-stage .feedback').textContent = pick(['Correct! 🎉', 'Nailed it! ✨', 'Yes! 🙌', 'Exactly right! 💯']);
    } else {
      s.wrong++;
      s.missed.push(c.id);
      s.picks[c.id] = btn.querySelector('.otext').textContent;
      btn.classList.add('wrong');
      bigX();
      const card = $('#test-stage .qcard');
      card.classList.add('shake');
      setTimeout(() => card.classList.remove('shake'), 400);
      $('#test-stage .feedback').textContent = 'Not quite. The right answer is highlighted in green.';
    }

    c[correct ? 'correct' : 'missed']++;
    c.lastStudied = new Date().toISOString();
    store.set('cards.' + state.tab, state.cards);
    queueResult(c.id, correct);

    $('#test-right').textContent = '✓ ' + s.right;
    $('#test-wrong').textContent = '✗ ' + s.wrong;
    const next = $('#btn-next');
    next.textContent = s.i + 1 >= s.ids.length ? 'See my score →' : 'Next →';
    next.hidden = false;
    next.focus({ preventScroll: true });
  }

  async function nextQuestion() {
    if (!state.answered || state.busy) return;
    state.busy = true;
    const card = $('#test-stage .qcard');
    if (card) card.classList.add('leave');
    $$('#test-stage .option').forEach((b) => { b.style.transition = 'opacity 0.25s'; b.style.opacity = 0; });
    await wait(300);
    state.session.i++;
    state.busy = false;
    showQuestion();
  }

  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }

  function currentCard() {
    const s = state.session;
    return state.cards.find((c) => c.id === s.ids[s.i]);
  }

  function showCard() {
    const s = state.session;
    while (s.i < s.ids.length && !currentCard()) s.i++; // skip cards deleted mid-session
    if (s.i >= s.ids.length) return finish();
    const c = currentCard();
    state.flipped = false;

    const el = document.createElement('div');
    el.className = 'card enter';
    const len = Math.max(c.question.length, c.answer.length);
    if (len > 420) el.classList.add('xlong');
    else if (len > 180) el.classList.add('long');
    el.innerHTML =
      '<div class="stamp yes">GOT IT ✓</div><div class="stamp no">✗ MISSED</div>' +
      '<div class="card-inner">' +
        '<div class="face front"><div class="label"></div><div class="text"><span></span></div><div class="tap">Tap to flip</div></div>' +
        '<div class="face back"><div class="label"></div><div class="text"><span></span></div></div>' +
      '</div>';
    // "Start with" the second column swaps which side is shown first.
    const rev = s.start === 'back';
    el.querySelector('.front .label').textContent = state.labels[rev ? 'back' : 'front'];
    el.querySelector('.front .text span').textContent = rev ? c.answer : c.question;
    el.querySelector('.back .label').textContent = state.labels[rev ? 'front' : 'back'];
    el.querySelector('.back .text span').textContent = rev ? c.question : c.answer;
    el.addEventListener('animationend', (e) => {
      if (e.animationName === 'cardIn') el.classList.remove('enter');
    });

    const stage = $('#stage');
    stage.innerHTML = '';
    stage.appendChild(el);
    attachGestures(el);

    $('#grade').classList.remove('show');
    $('#study-hint').textContent = 'Tap the card to see the answer';
    $('#counter').textContent = (s.i + 1) + ' / ' + s.ids.length;
    $('#progress-fill').style.width = (s.i / s.ids.length * 100) + '%';
    $('#score-right').textContent = '✓ ' + s.right;
    $('#score-wrong').textContent = '✗ ' + s.wrong;
  }

  function flip() {
    const el = $('#stage .card');
    if (!el || state.busy) return;
    state.flipped = !el.classList.contains('flipped');
    el.classList.toggle('flipped', state.flipped);
    if (state.flipped) {
      $('#grade').classList.add('show');
      $('#study-hint').textContent = 'Swipe right if you got it, left if you missed it, or use the buttons';
    }
  }

  async function grade(correct, swiped) {
    const el = $('#stage .card');
    if (!el || state.busy || !state.flipped) return;
    state.busy = true;
    const s = state.session;
    const c = currentCard();

    if (correct) {
      s.right++;
      confetti(el.getBoundingClientRect());
    } else {
      s.wrong++;
      s.missed.push(c.id);
      bigX();
    }
    c[correct ? 'correct' : 'missed']++;
    c.lastStudied = new Date().toISOString();
    store.set('cards.' + state.tab, state.cards);
    queueResult(c.id, correct);

    $('#grade').classList.remove('show');
    $('#score-right').textContent = '✓ ' + s.right;
    $('#score-wrong').textContent = '✗ ' + s.wrong;

    if (!swiped) {
      if (!correct) {
        el.classList.add('shake');
        await wait(400);
        el.classList.remove('shake');
      }
      el.classList.add(correct ? 'exit-right' : 'exit-left');
    }
    await wait(450);
    s.i++;
    state.busy = false;
    showCard();
  }

  function finish() {
    const s = state.session;
    const total = s.right + s.wrong;
    const pct = total ? Math.round(s.right / total * 100) : 0;
    $('#progress-fill').style.width = '100%';
    let emoji = '💪', title = 'Keep going!';
    if (pct === 100) { emoji = '🏆'; title = 'Perfect score!'; }
    else if (pct >= 80) { emoji = '🎉'; title = 'Great job!'; }
    else if (pct >= 50) { emoji = '👍'; title = 'Nice work!'; }
    $('#done-emoji').textContent = emoji;
    $('#done-title').textContent = title;
    $('#done-score').innerHTML =
      '<b>' + s.right + ' / ' + total + '</b> correct (' + pct + '%)';
    const isTest = s.mode === 'test';
    if (isTest) $('#done-title').textContent = 'Test complete: ' + title;

    // In a test, list what was missed with the right answers.
    const review = $('#done-review');
    review.innerHTML = '';
    review.hidden = !(isTest && s.missed.length);
    if (isTest && s.missed.length) {
      const h = document.createElement('h3');
      h.textContent = 'Review what you missed';
      review.appendChild(h);
      s.missed.forEach((id) => {
        const c = state.cards.find((x) => x.id === id);
        if (!c || !c.test) return;
        const item = document.createElement('div');
        item.className = 'review-item';
        item.innerHTML = '<div class="rq"></div><div class="ra"></div><div class="ry"></div>';
        item.querySelector('.rq').textContent = c.test.question;
        item.querySelector('.ra').textContent = '✓ ' + c.test.answer;
        item.querySelector('.ry').textContent = '✗ You picked: ' + (s.picks[id] || '');
        review.appendChild(item);
      });
    }

    // Save a record of the test in the sheet's "Test Results" tab.
    if (isTest && total) {
      queueAction({
        action: 'testResult', tab: state.tab, score: s.right, total: total,
        missed: s.missed.map((id) => {
          const c = state.cards.find((x) => x.id === id);
          return c ? (c.test ? c.test.question : c.question) : id;
        })
      });
    }

    const retry = $('#btn-retry-missed');
    retry.hidden = s.missed.length === 0;
    retry.textContent = (isTest ? 'Retake the ' : 'Practice the ') + s.missed.length + ' I missed';
    $('#btn-again').textContent = isTest ? 'New test' : 'Study again';
    show('done');
    if (pct === 100) setTimeout(() => confettiRain(), 300);
  }

  /* ---------- Swipe & tap on the card ---------- */
  function attachGestures(el) {
    let startX = 0, startY = 0, dx = 0, down = false, dragging = false, pid = null;
    const yes = el.querySelector('.stamp.yes');
    const no = el.querySelector('.stamp.no');

    el.addEventListener('pointerdown', (e) => {
      if (state.busy) return;
      down = true; dragging = false; dx = 0; pid = e.pointerId;
      startX = e.clientX; startY = e.clientY;
    });

    el.addEventListener('pointermove', (e) => {
      if (!down || e.pointerId !== pid) return;
      dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!dragging && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
        dragging = true;
        el.setPointerCapture(pid);
        el.classList.add('dragging');
      }
      if (dragging && state.flipped) {
        el.style.transform = 'translateX(' + dx + 'px) rotate(' + (dx / 18) + 'deg)';
        yes.style.opacity = Math.max(0, Math.min(1, dx / 100));
        no.style.opacity = Math.max(0, Math.min(1, -dx / 100));
      }
    });

    function reset() {
      el.style.transition = 'transform 0.3s cubic-bezier(.2, 1.4, .4, 1)';
      el.style.transform = '';
      yes.style.opacity = 0; no.style.opacity = 0;
      setTimeout(() => { el.style.transition = ''; }, 300);
    }

    el.addEventListener('pointerup', (e) => {
      if (!down) return;
      down = false;
      el.classList.remove('dragging');
      if (!dragging) {
        // A tap (not a scroll) flips the card.
        if (Math.abs(e.clientY - startY) < 10 && Math.abs(e.clientX - startX) < 10) flip();
        return;
      }
      if (!state.flipped) {
        reset();
        $('#study-hint').textContent = 'Flip the card first, then swipe';
        return;
      }
      if (Math.abs(dx) > 90) {
        const right = dx > 0;
        el.style.transition = 'transform 0.4s ease-in, opacity 0.4s';
        el.style.transform = 'translateX(' + (right ? 140 : -140) + '%) rotate(' + (right ? 25 : -25) + 'deg)';
        el.style.opacity = 0;
        grade(right, true);
      } else {
        reset();
      }
    });

    el.addEventListener('pointercancel', () => {
      down = false;
      el.classList.remove('dragging');
      reset();
    });
  }

  /* ---------- Confetti & X ---------- */
  const canvas = $('#confetti');
  const ctx = canvas.getContext('2d');
  let particles = [];
  let animating = false;
  const COLORS = ['#ff5fa2', '#ffc93c', '#16c172', '#3aa0ff', '#6d4aff', '#ff8a5c'];

  function sizeCanvas() {
    canvas.width = window.innerWidth * devicePixelRatio;
    canvas.height = window.innerHeight * devicePixelRatio;
  }

  function confetti(rect) {
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 3;
    for (let i = 0; i < 90; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
      const speed = 6 + Math.random() * 9;
      particles.push(makeParticle(cx, cy, Math.cos(angle) * speed, Math.sin(angle) * speed));
    }
    animate();
  }

  function confettiRain() {
    for (let i = 0; i < 160; i++) {
      particles.push(makeParticle(Math.random() * window.innerWidth, -20 - Math.random() * 300,
        (Math.random() - 0.5) * 2, 2 + Math.random() * 3));
    }
    animate();
  }

  function makeParticle(x, y, vx, vy) {
    return {
      x: x, y: y, vx: vx, vy: vy,
      w: 6 + Math.random() * 6, h: 8 + Math.random() * 8,
      rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
      color: COLORS[Math.floor(Math.random() * COLORS.length)]
    };
  }

  function animate() {
    if (animating) return;
    animating = true;
    sizeCanvas();
    const step = () => {
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      particles.forEach((p) => {
        p.vy += 0.28; p.vx *= 0.99;
        p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 2)));
        ctx.restore();
      });
      particles = particles.filter((p) => p.y < window.innerHeight + 40);
      if (particles.length) requestAnimationFrame(step);
      else { ctx.clearRect(0, 0, window.innerWidth, window.innerHeight); animating = false; }
    };
    requestAnimationFrame(step);
  }

  function bigX() {
    const x = $('#bigx');
    x.classList.remove('show');
    void x.offsetWidth; // restart the animation
    x.classList.add('show');
  }

  /* ---------- Editing cards ---------- */
  function renderManage() {
    const term = $('#search').value.trim().toLowerCase();
    const list = $('#card-list');
    list.innerHTML = '';
    const shown = state.cards.filter((c) =>
      !term || c.question.toLowerCase().includes(term) || c.answer.toLowerCase().includes(term));
    $('#manage-count').textContent = shown.length + ' of ' + state.cards.length + ' cards in ' + prettyName(state.tab);
    shown.forEach((c, i) => {
      const li = document.createElement('li');
      li.style.animationDelay = Math.min(i, 15) * 0.02 + 's';
      li.innerHTML = '<div class="q"></div><div class="a"></div><div class="meta">' +
        '<span class="good">✓ ' + c.correct + '</span> &nbsp; <span class="bad">✗ ' + c.missed + '</span>' +
        (isMastered(c) ? ' &nbsp; ⭐ Mastered' : '') +
        (c.test ? ' &nbsp; 📝 Test question' : '') + '</div>';
      li.querySelector('.q').textContent = c.question;
      li.querySelector('.a').textContent = c.answer;
      li.addEventListener('click', () => openEditor(c));
      list.appendChild(li);
    });
  }

  function needPasscode() {
    if (store.get('passcode', '')) return false;
    toast('Enter your passcode first to make changes', true);
    openSettings();
    return true;
  }

  function openEditor(card) {
    if (needPasscode()) return;
    state.editing = card || null;
    $('#edit-title').textContent = card ? 'Edit card' : 'New card';
    $('#edit-q-label').textContent = state.labels.front;
    $('#edit-a-label').textContent = state.labels.back;
    $('#edit-q').value = card ? card.question : '';
    $('#edit-a').value = card ? card.answer : '';
    const t = (card && card.test) || null;
    $('#edit-ttype').value = t ? t.type : 'choice';
    $('#edit-tq').value = t && t.question !== card.question ? t.question : '';
    $('#edit-tanswer').value = t ? t.answer : '';
    ['#edit-tw1', '#edit-tw2', '#edit-tw3'].forEach((sel, i) => { $(sel).value = t ? (t.wrong[i] || '') : ''; });
    $('#edit-test-status').textContent = t ? '(set up)' : '(none yet)';
    $('#edit-test').open = false;
    $('#btn-delete').hidden = !card;
    $('#modal-edit').hidden = false;
    $('#edit-q').focus();
  }

  async function saveCard() {
    const q = $('#edit-q').value.trim();
    const a = $('#edit-a').value.trim();
    if (!q) { toast('The question can\'t be empty', true); return; }

    // Test question (optional)
    const tAnswer = $('#edit-tanswer').value.trim();
    const wrong = ['#edit-tw1', '#edit-tw2', '#edit-tw3'].map((s) => $(s).value.trim()).filter(Boolean);
    const tType = $('#edit-ttype').value;
    const tq = $('#edit-tq').value.trim();
    let test = null;
    if (tAnswer) {
      if (wrong.length < 3) { $('#edit-test').open = true; toast('Add 3 wrong options for the test question', true); return; }
      if (tType === 'blank' && !(tq || q).includes('____')) {
        $('#edit-test').open = true; toast('A fill-in-the-blank question needs ____ where the blank goes', true); return;
      }
      test = { type: tType, question: tq, answer: tAnswer, wrong: wrong };
    }

    const btn = $('#btn-save');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      if (state.editing) {
        const data = await apiPost({ action: 'update', tab: state.tab, id: state.editing.id, question: q, answer: a, test: test });
        Object.assign(state.editing, { question: data.card.question, answer: data.card.answer, test: data.card.test });
        toast('Card saved ✓');
      } else {
        const data = await apiPost({ action: 'add', tab: state.tab, question: q, answer: a, test: test });
        state.cards.push(data.card);
        toast('Card added ✓');
      }
      store.set('cards.' + state.tab, state.cards);
      closeModals();
      renderManage();
    } catch (e) {
      toast('Could not save: ' + e.message, true);
    } finally {
      btn.disabled = false; btn.textContent = 'Save';
    }
  }

  async function deleteCard() {
    const card = state.editing;
    if (!card || !confirm('Delete this card from your sheet? This can\'t be undone in the app.')) return;
    const btn = $('#btn-delete');
    btn.disabled = true;
    try {
      await apiPost({ action: 'delete', tab: state.tab, id: card.id });
      state.cards = state.cards.filter((c) => c.id !== card.id);
      store.set('cards.' + state.tab, state.cards);
      closeModals();
      renderManage();
      toast('Card deleted');
    } catch (e) {
      toast('Could not delete: ' + e.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------- Settings ---------- */
  function openSettings() {
    $('#passcode').value = store.get('passcode', '');
    updateSyncBadge();
    $('#modal-settings').hidden = false;
  }

  async function savePasscode() {
    const code = $('#passcode').value.trim();
    const btn = $('#btn-save-passcode');
    store.set('passcode', code);
    btn.disabled = true; btn.textContent = 'Checking…';
    try {
      await apiPost({ action: 'check' });
      toast('Passcode works ✓');
      closeModals();
      await flushQueue();
    } catch (e) {
      toast(e.fromServer ? 'That passcode is not right' : 'Could not check (are you online?)', true);
    } finally {
      btn.disabled = false; btn.textContent = 'Save';
      updateSyncBadge();
    }
  }

  function closeModals() { $$('.modal').forEach((m) => { m.hidden = true; }); }

  /* ---------- Toast messages ---------- */
  let toastTimer;
  function toast(msg, bad) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('bad', !!bad);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  /* ---------- Buttons & keys ---------- */
  function wireUp() {
    document.title = CFG.name;
    $('#app-name').textContent = CFG.name;

    $('#subject').addEventListener('change', async (e) => {
      state.tab = e.target.value;
      store.set('tab', state.tab);
      useCachedCards();
      renderHome();
      try { await loadCards(); } catch (err) { /* offline: keep cached cards */ }
      renderHome();
    });

    $('#filter').addEventListener('click', (e) => {
      const b = e.target.closest('.choice');
      if (!b || b.disabled) return;
      state.filter = b.dataset.value;
      $$('#filter .choice').forEach((x) => x.classList.toggle('selected', x === b));
    });
    $('#start').addEventListener('click', (e) => {
      const b = e.target.closest('.choice');
      if (!b) return;
      state.start = b.dataset.value;
      store.set('start.' + state.tab, state.start);
      $$('#start .choice').forEach((x) => x.classList.toggle('selected', x === b));
    });
    $('#order').addEventListener('click', (e) => {
      const b = e.target.closest('.choice');
      if (!b) return;
      state.order = b.dataset.value;
      $$('#order .choice').forEach((x) => x.classList.toggle('selected', x === b));
    });

    $('#btn-start').addEventListener('click', startFromHome);
    $('#btn-right').addEventListener('click', () => grade(true));
    $('#btn-wrong').addEventListener('click', () => grade(false));
    $('#btn-retry-missed').addEventListener('click', () => {
      const ids = shuffle(state.session.missed.slice());
      if (state.session.mode === 'test') startTest(ids); else startSession(ids);
    });
    $('#btn-next').addEventListener('click', nextQuestion);
    $('#mode').addEventListener('click', (e) => {
      const b = e.target.closest('.mode-btn');
      if (!b) return;
      state.mode = b.dataset.value;
      store.set('mode', state.mode);
      renderHome();
    });
    $('#count').addEventListener('click', (e) => {
      const b = e.target.closest('.choice');
      if (!b) return;
      state.testCount = b.dataset.value;
      $$('#count .choice').forEach((x) => x.classList.toggle('selected', x === b));
    });
    $('#btn-again').addEventListener('click', startFromHome);
    $('#btn-home').addEventListener('click', () => { show('home'); renderHome(); });
    $('#btn-back').addEventListener('click', () => { show('home'); renderHome(); });

    $('#btn-reload').addEventListener('click', () => loadAll(true));
    $('#btn-manage').addEventListener('click', () => { $('#search').value = ''; show('manage'); renderManage(); });
    $('#btn-settings').addEventListener('click', openSettings);
    $('#search').addEventListener('input', renderManage);
    $('#btn-add').addEventListener('click', () => openEditor(null));
    $('#btn-save').addEventListener('click', saveCard);
    $('#btn-delete').addEventListener('click', deleteCard);
    $('#btn-save-passcode').addEventListener('click', savePasscode);
    $('#passcode').addEventListener('keydown', (e) => { if (e.key === 'Enter') savePasscode(); });

    $$('[data-close]').forEach((b) => b.addEventListener('click', closeModals));
    $$('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) closeModals(); }));

    document.addEventListener('keydown', (e) => {
      if (!$$('.modal').every((m) => m.hidden)) {
        if (e.key === 'Escape') closeModals();
        return;
      }
      if ($('#view-test').classList.contains('active')) {
        const n = '1234'.indexOf(e.key) + 1 || 'abcd'.indexOf(e.key.toLowerCase()) + 1;
        if (n && !state.answered) {
          const b = $$('#test-stage .option')[n - 1];
          if (b) choose(b);
        } else if ((e.key === 'Enter' || e.key === ' ') && state.answered) {
          e.preventDefault();
          nextQuestion();
        } else if (e.key === 'Escape') { show('home'); renderHome(); }
        return;
      }
      if (!$('#view-study').classList.contains('active')) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); }
      else if (e.key === 'ArrowRight') grade(true);
      else if (e.key === 'ArrowLeft') grade(false);
      else if (e.key === 'Escape') { show('home'); renderHome(); }
    });

    window.addEventListener('online', () => flushQueue());
    window.addEventListener('resize', () => { if (animating) sizeCanvas(); });
  }

  /* ---------- Start ---------- */
  wireUp();
  if (state.tab) useCachedCards();
  $('#btn-reload').classList.add('spinning');
  renderHome();
  loadAll(false);

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
