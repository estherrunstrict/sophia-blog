// This week's two books, the reading mission (book activities and a notebook photo for Simon, a drawn report for
// Sophia), and the shelf that opens once the photo is in.
// Everything is kept on the iPad (localStorage + IndexedDB) and, when this device has the cloud key, copied to
// Google Drive through assets/cloud.js: progress, the notebook photo, recordings and every card picture. A finished
// book opens its record (card, photo, activity answers, recordings) from the shelf on any device.
// The guardian's GitHub link is still what tells the weekly job (.claude/skills/weekly-books) that the book is finished.
(function () {
  'use strict';

  var dataEl = document.getElementById('quest-data');
  var quest = document.getElementById('quest');
  if (!dataEl || !quest) return;
  var DATA = JSON.parse(dataEl.textContent);
  var weekly = DATA.weekly || {};
  var books = weekly.books || [];
  // The two books picked ahead on the 책 추가 page (assets/nextbooks.js). When there are any, Simon chooses
  // between them instead of this week's pair.
  var NB = window.NextBooks;
  var reserved = NB ? NB.pair() : [];
  var KEY = 'readcheck:quest:v1';
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- dates (local time, YYYY-MM-DD) ----------
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function parse(s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  var today = ymd(new Date());
  function nextSaturday(after) {
    var d = parse(after);
    do { d.setDate(d.getDate() + 1); } while (d.getDay() !== 6);
    return ymd(d);
  }
  function korDate(s) { var d = parse(s); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + '일월화수목금토'[d.getDay()] + '요일'; }

  // 이/가, 은/는 after a Korean word.
  function hasFinal(word) {
    var c = String(word).trim().slice(-1).charCodeAt(0);
    return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
  }
  function iga(w) { return w + (hasFinal(w) ? '이' : '가'); }
  function gradeLabel(g) {
    var m = String(g || '').match(/^(초|중|고)(\d)$/);
    if (!m) return '초등학생';
    return { 초: '초등학교', 중: '중학교', 고: '고등학교' }[m[1]] + ' ' + m[2] + '학년';
  }

  // ---------- state ----------
  var state;
  try { state = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { state = null; }
  state = state || { history: [] };
  state.history = state.history || [];
  // 체험 모드 (?try=책주소): 그 책을 다 읽은 것처럼 팩 뜯기를 해 봐요. 메모리에서만 돌고 iPad 기록은 건드리지 않아요.
  var TRIAL = (function () {
    var m = location.search.match(/[?&]try=([^&]+)/);
    if (!m) return null;
    var slug = decodeURIComponent(m[1]);
    return books.filter(function (b) { return b.slug === slug; })[0] || (NB && NB.book(slug)) || null;
  })();
  if (TRIAL) {
    var tb = TRIAL;
    state = { week: weekly.proposed, binder: {}, history: [{ slug: tb.slug, title: tb.title, author: tb.author, genre: tb.genre, pages: tb.pages, about: tb.about, isbn: tb.isbn,
      cover: tb.cover, book_type: tb.book_type, size_mm: tb.size_mm, power: tb.power, card: tb.card, opened: !tb.card,
      week: weekly.proposed, pickedAt: today, doneAt: today, trial: true }] };
  }
  function store() { if (TRIAL) return; try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode: works until reload */ } }
  function save() {
    if (TRIAL) return;
    if (state.pick && (state.acts || state.finale)) {
      state.actsBy = state.actsBy || {};
      state.actsBy[state.pick] = { acts: state.acts || {}, finale: state.finale || {} };
    }
    state.updatedAt = Date.now(); store(); later();
  }
  // A new week or a new book starts a fresh mission but keeps the shelf, the card binder and what was uploaded.
  function fresh(extra) {
    var s = { history: state.history, binder: state.binder || {}, up: state.up || {}, actsBy: state.actsBy || {}, week: weekly.proposed };
    Object.keys(extra || {}).forEach(function (k) { s[k] = extra[k]; });
    return s;
  }
  // Cards from packs opened before the binder was kept safe: put every opened pack's cards back (once per book).
  (function () {
    if (TRIAL) return;
    state.binder = state.binder || {};
    var changed = false;
    state.history.forEach(function (h) {
      if (!h.opened || !h.pulls || !h.pulls.length || h.binned) return;
      var all = h.pulls.every(function (e) { return state.binder[e.id + (e.rev ? ':r' : '')]; });
      if (!all) h.pulls.forEach(function (e) {
        var k = e.id + (e.rev ? ':r' : '');
        var b = state.binder[k] || (state.binder[k] = { id: e.id, name: e.name, code: e.code, rev: !!e.rev, book: !!e.book, label: e.label, img: e.img, big: e.big, game: e.game, n: 0 });
        b.n++;
      });
      h.binned = true; changed = true;
    });
    if (changed) store();
  })();
  // Books finished before activity answers were kept in the shelf record: take them from the mission state.
  (function () {
    var h = state.history[state.history.length - 1];
    if (!TRIAL && h && !h.acts && state.pick === h.slug && (state.acts || state.finale)) {
      h.acts = state.acts || {}; h.finale = state.finale || {}; h.photo = !!state.photo; store();
    }
    // A book can only go on the shelf after every board is finished, and a card only sticks in its right slot,
    // so a shelved book whose answers were lost (or kept per book in actsBy) gets them back.
    var BA = window.BookActivities, changed = false;
    state.history.forEach(function (x) {
      if (TRIAL || x.trial || (x.acts && Object.keys(x.acts).some(function (k) { return x.acts[k] && Object.keys(x.acts[k].placed || {}).length; }))) return;
      var kept = state.actsBy && state.actsBy[x.slug];
      if (kept && Object.keys(kept.acts || {}).length) { x.acts = kept.acts; if (!x.finale || x.finale.sit == null) x.finale = kept.finale || x.finale || {}; changed = true; return; }
      var d = BA && BA.get(x.slug);
      if (!d || !x.doneAt) return;
      x.acts = {};
      d.activities.forEach(function (a) {
        var st = { placed: {}, out: {}, voice: true, restored: true };
        a.chips.forEach(function (c, i) { if (c.to) st.placed[i] = c.to; else st.out[i] = true; });
        x.acts[a.id] = st;
      });
      changed = true;
    });
    if (changed) store();
  })();

  // ---------- report photo in IndexedDB ----------
  function db() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
      var req = indexedDB.open('simon-books', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('reports'); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function putPhoto(slug, blob) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction('reports', 'readwrite');
        tx.objectStore('reports').put(blob, slug);
        tx.oncomplete = resolve; tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function getPhoto(slug) {
    return db().then(function (d) {
      return new Promise(function (resolve) {
        var req = d.transaction('reports').objectStore('reports').get(slug);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { resolve(null); };
      });
    }).catch(function () { return null; });
  }

  // Phone photos are huge; 1600 px on the long side is plenty to read handwriting.
  function shrink(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { resolve(b || file); }, 'image/jpeg', 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  // ---------- the 3D book ----------
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // The spine takes the colour of the cover's left edge, so each book looks like itself from the side.
  function paintSpine(stage) {
    var img = $('.front img', stage);
    if (!img) return;
    function go() {
      try {
        var c = document.createElement('canvas'); c.width = 8; c.height = 32;
        var x = c.getContext('2d');
        x.drawImage(img, 0, 0, Math.max(1, img.naturalWidth * 0.05), img.naturalHeight, 0, 0, 8, 32);
        var px = x.getImageData(0, 0, 8, 32).data, r = 0, g = 0, b = 0, n = px.length / 4;
        for (var i = 0; i < px.length; i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; }
        r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
        stage.style.setProperty('--spine', 'rgb(' + r + ',' + g + ',' + b + ')');
        stage.style.setProperty('--spine-ink', (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#1f2a5c' : '#fff');
      } catch (e) { /* tainted canvas: keep the default spine */ }
    }
    if (img.complete && img.naturalWidth) go(); else img.addEventListener('load', go, { once: true });
  }

  function wireBook(stage) {
    var el = $('.book3d', stage), b3 = $('.b3', stage);
    if (!el || el.dataset.wired) return;
    el.dataset.wired = '1';
    var FRONT = -26, BACK = 154;
    var ry = FRONT, rx = 3, start = null;
    function set() { b3.style.setProperty('--ry', ry + 'deg'); b3.style.setProperty('--rx', rx + 'deg'); }
    function facingBack() { return Math.cos((ry - FRONT) * Math.PI / 180) < 0; }
    function sync() {
      var back = facingBack();
      stage.classList.toggle('is-flipped', back);
      el.setAttribute('aria-pressed', String(back));
    }
    function poke() {
      stage.classList.remove('is-poked'); void stage.offsetWidth; stage.classList.add('is-poked');
    }
    function flip() {
      ry += facingBack() ? 180 : 180; // always turn the same way, like turning a real book over
      set(); sync(); poke();
    }
    function snap() {
      var base = facingBack() ? BACK : FRONT;
      ry = base + 360 * Math.round((ry - base) / 360); rx = 3; set(); sync();
    }
    el.addEventListener('pointerdown', function (e) {
      if (e.button > 0) return;
      start = { x: e.clientX, y: e.clientY, ry: ry, rx: rx, moved: false, id: e.pointerId };
    });
    el.addEventListener('pointermove', function (e) {
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!start.moved) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        start.moved = true; el.classList.add('is-dragging');
        try { el.setPointerCapture(start.id); } catch (err) { /* ignore */ }
      }
      ry = start.ry + dx * 0.7; rx = clamp(start.rx - dy * 0.3, -24, 24); set();
    });
    function end() {
      if (!start) return;
      var moved = start.moved; start = null;
      el.classList.remove('is-dragging');
      if (moved) snap(); else flip();
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', function () { if (start) { start.moved = true; end(); } });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); }
      if (e.key === 'ArrowLeft') { ry -= 25; set(); sync(); }
      if (e.key === 'ArrowRight') { ry += 25; set(); sync(); }
    });
    el.addEventListener('animationend', function () { el.classList.remove('drop'); });
    stage.addEventListener('animationend', function () { stage.classList.remove('is-poked'); });
    paintSpine(stage);
    set();
  }

  // ---------- views ----------
  var views = { choose: $('[data-view=choose]'), read: $('[data-view=read]'), pack: $('[data-view=pack]'), done: $('[data-view=done]') };
  function show(name) {
    Object.keys(views).forEach(function (k) { views[k].hidden = k !== name; });
    var zone = document.getElementById('shelf');
    // The shelf stays open once a book is on it; only an empty shelf waits for the first finished book.
    var hasBook = (DATA.shelf || []).length > 0 || state.history.some(function (h) { return !h.trial && (h.opened || !h.card); });
    var locked = (name === 'read' || name === 'pack') && !hasBook;
    zone.classList.toggle('is-locked', locked);
    $('[data-lock]', zone).hidden = !locked;
    $('[data-lock]', zone).textContent = name === 'pack' ? '카드를 받으면 책장이 열려요' : (KID.young ? '독후감을 넣으면 책장이 열려요' : '활동과 노트 사진을 마치면 책장이 열려요');
  }

  function bookBy(slug) {
    return reserved.filter(function (b) { return b.slug === slug; })[0] || books.filter(function (b) { return b.slug === slug; })[0];
  }

  var KID = window.KID || { name: '시몬', ni: '시몬이' };
  function promptFor(b) {
    var who = KID.name, whoI = KID.ni || iga(KID.name);
    if (KID.young) return [
      '너는 ' + gradeLabel(weekly.grade) + ' ' + who + '의 독서 친구야. ' + whoI + ' ' + b.author + '의 「' + b.title + '」' + (hasFinal(b.title) ? '을' : '를') + ' 다 읽고 종이에 그림 독후감을 그렸어. 사진을 함께 올릴게. 보호자가 옆에서 읽어 줄 거야.',
      '책 소개: ' + (b.about || ''),
      '',
      '먼저 그림에 무엇이 있는지 다정하게 말해 주고, 쓴 글자가 있으면 그대로 옮겨 적어 줘.',
      '그다음 아래 순서로 이야기해 줘. 한 번에 질문은 하나만 하고, ' + whoI + ' 대답하면 다음으로 넘어가.',
      '1. 이 장면을 왜 골랐는지 물어봐 줘.',
      '2. 그때 주인공의 마음이 어땠을지 물어봐 줘.',
      '3. 이야기에서 맨 처음, 그다음, 마지막에 무슨 일이 있었는지 차례대로 말해 보게 해 줘.',
      '4. 나라면 어떻게 했을지 물어봐 줘.',
      '5. 마지막으로 그림 독후감에서 멋진 점 두 가지를 칭찬해 줘.',
      '',
      '1학년도 알아듣는 아주 쉬운 말로, 짧게, 다정하게 이야기해 줘. 답을 먼저 알려 주지 말고 스스로 생각하게 해 줘.'
    ].join('\n');
    return [
      '너는 ' + gradeLabel(weekly.grade) + ' ' + who + '의 독서 친구야. ' + whoI + ' ' + b.author + '의 「' + b.title + '」' + (hasFinal(b.title) ? '을' : '를') + ' 다 읽고 종이에 손으로 독후감을 썼어. 사진을 함께 올릴게.',
      '책 소개: ' + (b.about || ''),
      '',
      '먼저 사진 속 독후감을 그대로 옮겨 적어 줘. 글씨를 읽기 어려운 곳은 [?]로 두고 ' + who + '에게 물어봐.',
      '그다음 아래 순서로 대화해 줘. 한 번에 질문은 하나만 하고, ' + whoI + ' 대답하면 다음으로 넘어가.',
      '1. 독후감에서 ' + whoI + ' 가장 하고 싶은 말을 한 문장으로 다시 말해 보게 해 줘.',
      '2. 그렇게 생각한 까닭을 책 속 장면이나 문장에서 찾게 해 줘.',
      '3. 다른 사람이라면 어떻게 생각할지 반대 의견을 하나 들려주고, ' + whoI + ' 어떻게 대답할지 물어봐 줘.',
      '4. 이야기의 처음, 가운데, 끝이 어떻게 이어지는지 ' + who + '의 말로 정리하게 해 줘.',
      '5. 마지막으로 독후감에서 잘한 점 두 가지와 다음에 해 볼 점 한 가지를 알려 줘.',
      '',
      '답을 먼저 알려 주지 말고, ' + whoI + ' 스스로 생각하도록 물어봐 줘. 쉬운 말로, 다정하게 이야기해 줘.'
    ].join('\n');
  }

  function markdownFor(b, started, finished) {
    function q(s) { return JSON.stringify(String(s || '').trim()); }
    var lines = ['---', 'title: ' + q(b.title), 'author: ' + q(b.author), 'status: finished'];
    if (b.genre) lines.push('genre: ' + q(b.genre));
    if (b.pages) lines.push('pages: ' + Number(b.pages));
    if (started) lines.push('started: ' + started);
    lines.push('finished: ' + finished, 'summary: ' + q(b.about));
    if (b.cover) lines.push('cover: ' + q(b.cover));
    if (b.isbn) lines.push('isbn: ' + q(b.isbn));
    if (b.buddy) lines.push('buddy: ' + q(b.buddy));
    if (b.buddy_art) lines.push('buddy_art: ' + q(b.buddy_art));
    if (b.book_type) lines.push('book_type: ' + b.book_type);
    if (b.size_mm) lines.push('size_mm: [' + b.size_mm.join(', ') + ']');
    if (b.power) lines.push('power: ' + q(b.power));
    if (b.card && (b.card.art || b.card.image)) {
      lines.push('card:');
      ['tcg_id', 'name', 'name_ko', 'rarity_label', 'set', 'image', 'image_small', 'pack', 'art', 'move'].forEach(function (k) { if (b.card[k]) lines.push('  ' + k + ': ' + q(b.card[k])); });
      lines.push('  number: ' + Number(b.card.number || 0), '  rarity: ' + (b.card.rarity === 'SR' ? 'SR' : 'R'));
    }
    lines.push('published: true', '---', '');
    return lines.join('\n') + '\n';
  }

  // Simon's books get per-book activities (assets/activities.js) and a notebook finale instead of a written report.
  // They are made after the book is chosen; until then the activity step says they are on the way.
  var ACTS = window.BookActivities;
  // Simon always; Sophia when her book has activities (otherwise her drawn report stays).
  function actFlow() { return !!ACTS && (!KID.young || !!ACTS.get(state.pick)); }
  function actProgress() { return ACTS ? ACTS.progress(state.pick, state.acts) : { done: 0, total: 0 }; }
  function where(what) { return what + (hasFinal(what) ? '은' : '는') + (window.Cloud && Cloud.on() ? ' 이 iPad와 보호자의 구글 드라이브에 저장돼요.' : ' 이 iPad에 저장돼요.'); }
  function renderActs(b) {
    var on = actFlow();
    $('.mission [data-step=act]').hidden = !on;
    $('.mission [data-step=write]').hidden = on;
    $('.mission [data-step=talk]').hidden = on;
    $('[data-finale]').hidden = !on;
    if (!on) return;
    state.acts = state.acts || {}; state.finale = state.finale || {};
    var has = !!ACTS.get(b.slug);
    $('[data-acts-note]').textContent = has
      ? '카드를 톡톡 붙여 책 내용을 정리하고, 정리한 것을 내 목소리로 말해 녹음해요. ' + where('녹음')
      : '「' + b.title + '」에 맞는 활동을 만들고 있어요. 보호자: Claude에게 "' + b.title + ' 활동 만들어"라고 말해 주세요. 그동안 책을 읽어요!';
    ACTS.mount($('[data-acts]'), b.slug, state.acts, function () { save(); syncSteps(); });
    var fd = ACTS.get(b.slug);
    $('[data-photo-title]').textContent = (fd && fd.finale && fd.finale.title) || '나만의 문장 정리';
    $('[data-photo-text]').textContent = has ? '마지막 활동이에요. 고른 상황에서 쓸 문장을 진짜 노트에 쓰고, 사진을 찍어 올려요. ' + where('사진') : '책 속 활동이 준비되면 함께 열려요.';
    ACTS.mountFinale($('[data-finale]'), b.slug, state.finale, function () { save(); syncSteps(); });
    $('.file-btn').firstChild.textContent = '노트 사진 찍기';
  }

  var photoUrl = null;
  function renderRead() {
    var b = state.pickBook;
    var stageWrap = $('[data-read-stage]');
    var src = $('.pick[data-slug="' + b.slug + '"] .stage');
    stageWrap.textContent = '';
    if (src) {
      var clone = src.cloneNode(true);
      $$('[data-wired]', clone).forEach(function (n) { n.removeAttribute('data-wired'); });
      $('.book3d', clone).classList.remove('drop');
      stageWrap.replaceWith(clone);
      clone.setAttribute('data-read-stage', '');
      wireBook(clone);
    } else {
      // The week moved on before this book was finished: draw it from what was saved.
      stageWrap.className = 'stage';
      stageWrap.style.cssText = '--w:' + b.size_mm[0] + ';--h:' + b.size_mm[1] + ';--d:' + b.size_mm[2];
      stageWrap.innerHTML = '<div class="book3d" tabindex="0" role="button" aria-pressed="false"><div class="b3"><div class="face front"><img alt="" draggable="false"></div>' +
        '<div class="face back"><p class="back-power"></p><p class="back-about"></p></div><div class="face spine"><span></span></div>' +
        '<div class="face edge"></div><div class="face top"></div><div class="face bottom"></div></div></div>';
      $('.front img', stageWrap).src = DATA.base + b.cover;
      $('.back-power', stageWrap).textContent = b.power || '';
      $('.back-about', stageWrap).textContent = b.about || '';
      $('.spine span', stageWrap).textContent = b.title;
      $('.book3d', stageWrap).setAttribute('aria-label', b.title + ' 뒤집어 보기');
      wireBook(stageWrap);
    }
    $('[data-read-title]').textContent = b.title + ' 읽는 중';
    renderActs(b);
    var qn = actFlow() ? (actProgress().total ? '퀘스트 ' + (actProgress().total + 2) + '개를' : '퀘스트를 다') : '퀘스트 네 개를';
    $('[data-read-sub]').textContent = b.card ? qn + ' 깨면 ' + BookCard.series(b) + ' 팩을 뜯어 ' + BookCard.cardName(b) + ' 카드를 받아요.' : '다 읽고 독후감을 쓰면 책장으로 가요.';
    var goal = $('[data-read-pack]');
    goal.parentNode.hidden = !b.card;
    if (b.card) fillPack(goal, b, ['아직 못 열어요!', '독후감을 쓰면 열려요!', (b.card.rarity_label || (b.card.rarity === 'SR' ? '슈퍼 레어' : '레어')) + ' 카드가 들어 있어요!']);
    $('[data-prompt]').textContent = promptFor(b);
    syncSteps();
    if (state.photo) media(b.slug, 'notebook', function () { return getPhoto(b.slug); }).then(function (blob) { if (blob) showPhoto(blob); });
  }

  function syncSteps() {
    var li = function (s) { return $('.mission [data-step=' + s + ']'); };
    if (actFlow()) {
      var pr = actProgress(), all = pr.total > 0 && pr.done >= pr.total;
      li('act').classList.toggle('is-done', all);
      li('photo').classList.toggle('is-done', !!state.photo);
      li('photo').classList.toggle('is-locked', !pr.total);
      $('.file-btn').classList.toggle('is-off', !pr.total);
      $('[data-shelve]').disabled = !(all && state.photo);
      $('[data-repick-wrap]').hidden = !!state.photo || pr.done > 0;
      var tot = (pr.total || 5) + 2, got = pr.done + (state.photo ? 1 : 0);
      $('[data-xp-fill]').style.width = (got / tot * 100) + '%';
      $('[data-xp-text]').textContent = got + '/' + tot;
      $('.mission [data-step=shelve] p').textContent = all && state.photo ? '다 했어요! 책장에 꽂아요.' : '책 속 활동을 모두 하고 노트 사진을 넣으면 책이 내 책장으로 가요.';
      return;
    }
    li('write').classList.toggle('is-done', !!state.written || !!state.photo);
    li('photo').classList.toggle('is-done', !!state.photo);
    li('talk').classList.toggle('is-locked', !state.photo);
    $('[data-copy-prompt]').disabled = !state.photo;
    $('[data-shelve]').disabled = !state.photo;
    $('[data-repick-wrap]').hidden = !!state.photo;
    li('talk').classList.toggle('is-done', !!state.photo && !!state.talked);
    var n = (state.written || state.photo ? 1 : 0) + (state.photo ? 1 : 0) + (state.photo && state.talked ? 1 : 0);
    $('[data-xp-fill]').style.width = (n / 4 * 100) + '%';
    $('[data-xp-text]').textContent = n + '/4';
  }

  var photoBlob = null;
  function showPhoto(blob) {
    photoBlob = blob;
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = URL.createObjectURL(blob);
    var img = $('[data-photo-preview]');
    img.src = photoUrl; img.hidden = false;
    var file = new File([blob], 'report.jpg', { type: 'image/jpeg' });
    var share = $('[data-share]');
    share.hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
  }

  function renderDone() {
    var last = state.history[state.history.length - 1];
    if (!last) { show('choose'); return; }
    var nextDay = weekly.proposed && weekly.proposed > last.doneAt ? weekly.proposed : nextSaturday(last.doneAt);
    var img = $('[data-done-buddy]'), holder = $('[data-done-card]');
    holder.textContent = '';
    if (last.card && window.BookCard) {
      var dc = BookCard.make(last, DATA.cardTotal, DATA.base, false);
      dc.setAttribute('data-gyro', '');
      holder.append(dc); holder.hidden = false; img.hidden = true;
    } else {
      holder.hidden = true;
      if (last.buddy_art) { img.src = DATA.base + last.buddy_art; img.alt = last.buddy || ''; img.hidden = false; } else img.hidden = true;
    }
    $('[data-done-title]').textContent = last.card ? iga(BookCard.cardName(last)) + ' 카드 도감에 들어갔어요!' : iga(last.buddy || '책콩') + ' 책장에 왔어요!';
    reserved = NB ? NB.pair() : [];
    $('[data-next-cta]').hidden = !reserved.length;
    $('[data-next-hint]').hidden = !!reserved.length || !NB;
    if ($('[data-guardian-tail]')) $('[data-guardian-tail]').hidden = !!reserved.length;
    $('[data-done-sub]').textContent = reserved.length
      ? '골라 둔 ' + (reserved.length === 2 ? '두 권' : '책') + ' 중에서 다음 책을 골라 바로 시작해요.'
      : '다음 책 두 권은 ' + korDate(nextDay) + '에 와요.';
    var onServer = (DATA.shelf || []).some(function (s) { return s.slug === last.slug || s.title === last.title; });
    $('[data-guardian]').hidden = onServer;
    var md = markdownFor(last, last.pickedAt, last.doneAt);
    $('[data-github]').href = 'https://github.com/' + DATA.repo + '/new/main/' + (DATA.booksDir || '_books') + '?filename=' + encodeURIComponent(last.slug + '.md') + '&value=' + encodeURIComponent(md);
  }

  // ---------- the card pack: tear the top strip, the card slides out face down, tap to flip ----------
  var audio = null;
  function sound(kind) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      var t = audio.currentTime, g = audio.createGain();
      g.connect(audio.destination);
      if (kind === 'blip') {
        var bo = audio.createOscillator();
        bo.type = 'square'; bo.frequency.setValueAtTime(660, t); bo.frequency.exponentialRampToValueAtTime(1320, t + 0.08);
        bo.connect(g); g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        bo.start(t); bo.stop(t + 0.15);
      } else if (kind === 'rip') {
        var len = Math.floor(audio.sampleRate * 0.32), buf = audio.createBuffer(1, len, audio.sampleRate), d = buf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.6) * (0.6 + 0.4 * Math.sin(i / 90));
        var src = audio.createBufferSource(), f = audio.createBiquadFilter();
        f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 0.7;
        src.buffer = buf; src.connect(f); f.connect(g); g.gain.value = 0.5; src.start(t);
      } else {
        [880, 1320, 1760].forEach(function (hz, k) {
          var o = audio.createOscillator(), og = audio.createGain();
          o.type = 'triangle'; o.frequency.value = hz; o.connect(og); og.connect(g);
          og.gain.setValueAtTime(0, t + k * 0.09); og.gain.linearRampToValueAtTime(0.18, t + k * 0.09 + 0.02); og.gain.exponentialRampToValueAtTime(0.001, t + k * 0.09 + 0.6);
          o.start(t + k * 0.09); o.stop(t + k * 0.09 + 0.65);
        });
      }
    } catch (e) { /* no sound is fine */ }
  }

  function renderPack() {
    var last = state.history[state.history.length - 1];
    var c = last.card || {};
    var stage = $('[data-pack-stage]');
    var hint = $('[data-pack-hint]'), collect = $('[data-collect]');
    stage.textContent = '';
    stage.className = 'pack-stage type-' + (last.book_type || '') + ' rarity-' + (c.rarity === 'SR' ? 'SR' : 'R');
    stage.style.setProperty('--p', 0);
    collect.hidden = true;
    $('[data-pack-title]').textContent = '책을 다 읽은 선물이 왔어요!';
    $('[data-pack-sub]').textContent = '팩 윗부분을 손가락으로 쭉 밀어서 뜯어요.';
    hint.textContent = '';

    var back = document.createElement('div'); back.className = 'pack-back';
    var tray = $('[data-pack-tray]');
    if (tray) tray.textContent = '';
    // A real card: the pack holds 10 real cards from the same set, the book's card last. The draw is kept, so
    // reloading the page does not deal a new pack.
    var deck = !!(c.image && window.BoosterPack), pulls = null, card;
    if (deck) {
      if (!last.pulls) {
        var sid = String(c.tcg_id || '').split('-')[0];
        last.pulls = BoosterPack.draw((DATA.pools || {})[sid], c);
        save();
      }
      pulls = last.pulls;
      BoosterPack.preload(pulls);
      card = document.createElement('div'); card.className = 'pack-card pack-deck';
      pulls.forEach(function (e, i) {
        var rc = BoosterPack.make(e, true);
        rc.classList.add('is-down');
        rc.style.setProperty('--sx', (i * 0.8).toFixed(1) + 'px');
        rc.style.setProperty('--sy', (i * 1.1).toFixed(1) + 'px');
        rc.style.zIndex = String(pulls.length - i);
        rc.setAttribute('data-gyro', '');
        BookCard.wire(rc);
        card.append(rc);
      });
    } else {
      card = BookCard.make(last, DATA.cardTotal, DATA.base, false);
      card.classList.add('pack-card', 'is-face-down');
      card.setAttribute('data-gyro', '');
    }
    var front = document.createElement('div'); front.className = 'pack-front';
    front.innerHTML = '<img class="pack-art" alt="" draggable="false"><span class="bp-rays"></span><span class="pack-shine"></span><span class="pack-logo">책콩<br>카드</span><span class="bp-series"></span><span class="pack-note">' + (c.rarity === 'SR' ? '★★ 슈퍼 레어' : '★ 레어') + ' 1장</span><span class="pack-book"></span>';
    if (c.pack) {
      stage.classList.add('is-real');
      stage.style.setProperty('--pack', 'url("' + c.pack.replace(/"/g, '') + '")');
      front.innerHTML = '<span class="pack-crinkle"></span><span class="pack-shine"></span>';
    } else {
      $('.pack-art', front).src = DATA.base + c.art;
      $('.bp-series', front).textContent = BookCard.series(last);
    }
    if ($('.pack-book', front)) $('.pack-book', front).textContent = '「' + last.title + '」 다 읽은 기념';
    var top = document.createElement('div'); top.className = 'pack-top';
    top.tabIndex = 0; top.setAttribute('role', 'button'); top.setAttribute('aria-label', '카드 팩 뜯기');
    top.innerHTML = '<span class="rip"></span>';
    var line = document.createElement('div'); line.className = 'tear-line';
    stage.append(back, card, front, top, line);

    var p = 0, drag = null, opened = false, revealed = false;
    function setP(v) { p = clamp(v, 0, 1); stage.style.setProperty('--p', p.toFixed(3)); }
    function open() {
      if (opened) return;
      opened = true; setP(1);
      stage.classList.remove('is-dragging');
      stage.classList.add('is-torn');
      sound('rip');
      $('[data-pack-sub]').textContent = '와, 카드가 나와요!';
      var wait = reduce ? 0 : 1;
      setTimeout(function () { stage.classList.add('is-rising'); }, 380 * wait);
      setTimeout(function () {
        stage.classList.add('is-out');
        if (deck) { $('[data-pack-title]').textContent = '카드 ' + pulls.length + '장이 나왔어요!'; markTop(); }
        else hint.textContent = '카드를 톡 눌러서 뒤집어요';
      }, 1700 * wait);
    }
    // ---------- one card at a time: tap to turn it over, tap again to put it in the tray ----------
    var at = 0, faceUp = false, good = 0;
    function topCard() { return card.children[at]; }
    function markTop() {
      var t = topCard(); if (!t) return;
      t.classList.add('is-top');
      hint.textContent = '톡 눌러서 카드를 뒤집어요 (' + (at + 1) + '/' + pulls.length + ')';
    }
    function cheer(text, big) {
      var flash = document.createElement('div'); flash.className = 'flash';
      var burst = document.createElement('div'); burst.className = 'burst';
      var colors = ['#ffc83d', '#ff7aa8', '#1fb5c4', '#4f7dff', '#fff'];
      for (var i = 0; i < (big ? 16 : 10); i++) {
        var s = document.createElement('i'), a = (i / (big ? 16 : 10)) * Math.PI * 2 + Math.random() * 0.3, d = (big ? 120 : 90) + Math.random() * 100;
        s.style.setProperty('--x', Math.round(Math.cos(a) * d) + 'px');
        s.style.setProperty('--y', Math.round(Math.sin(a) * d) + 'px');
        s.style.setProperty('--r', Math.round(Math.random() * 360) + 'deg');
        s.style.setProperty('--c', colors[i % colors.length]);
        burst.append(s);
      }
      $$('.rare-banner', stage).forEach(function (n) { n.remove(); });
      var banner = document.createElement('div'); banner.className = 'rare-banner'; banner.textContent = text;
      stage.append(flash, burst, banner);
      setTimeout(function () { flash.remove(); burst.remove(); }, 1200);
      if (!big) setTimeout(function () { banner.remove(); }, 1900);
    }
    function deckTap() {
      if (!stage.classList.contains('is-out') || revealed) return;
      var t = topCard(), e = pulls[at];
      if (!t) return;
      if (!faceUp) {
        faceUp = true;
        t.classList.remove('is-down');
        BookCard.recenter();
        if (e.book) { reveal(); return; }
        if (BoosterPack.isHit(e)) { good++; sound('chime'); cheer(BoosterPack.label(e) + '!', false); }
        else sound('blip');
        hint.textContent = BoosterPack.label(e) + ' · ' + e.name + ' — 톡 누르면 다음 카드';
        return;
      }
      faceUp = false;
      t.classList.remove('is-top'); t.classList.add('is-gone');
      if (tray) tray.append(BoosterPack.mini(e));
      at++;
      markTop();
    }
    function reveal() {
      if (revealed || !stage.classList.contains('is-out')) return;
      revealed = true;
      card.classList.remove('is-face-down');
      stage.classList.add('is-revealed');
      sound('chime');
      if (deck) {
        cheer((c.rarity_label || BoosterPack.label(pulls[at])) + '!', true);
        var extra = good ? ' · 좋은 카드 ' + good + '장 더!' : '';
        $('[data-pack-title]').textContent = BookCard.cardName(last) + ' 카드를 받았어요!';
        $('[data-pack-sub]').textContent = '「' + last.title + '」 · ' + (c.set || '') + ' 팩 ' + pulls.length + '장' + extra;
        hint.textContent = '카드를 손가락으로 기울이면 반짝여요';
        collect.hidden = false;
        return;
      }
      var flash = document.createElement('div'); flash.className = 'flash';
      var burst = document.createElement('div'); burst.className = 'burst';
      var colors = ['#ffc83d', '#ff7aa8', '#1fb5c4', '#4f7dff', '#fff'];
      for (var i = 0; i < 16; i++) {
        var s = document.createElement('i'), a = (i / 16) * Math.PI * 2 + Math.random() * 0.3, d = 120 + Math.random() * 110;
        s.style.setProperty('--x', Math.round(Math.cos(a) * d) + 'px');
        s.style.setProperty('--y', Math.round(Math.sin(a) * d) + 'px');
        s.style.setProperty('--r', Math.round(Math.random() * 360) + 'deg');
        s.style.setProperty('--c', colors[i % colors.length]);
        burst.append(s);
      }
      var banner = document.createElement('div'); banner.className = 'rare-banner';
      banner.textContent = (c.rarity_label || (c.rarity === 'SR' ? '슈퍼 레어' : '레어')) + '!';
      stage.append(flash, burst, banner);
      setTimeout(function () { flash.remove(); burst.remove(); }, 1200);
      $('[data-pack-title]').textContent = BookCard.cardName(last) + ' 카드를 받았어요!';
      $('[data-pack-sub]').textContent = '「' + last.title + '」 · ' + (c.set ? c.set + ' · ' + (c.rarity_label || '') : 'No.' + ('00' + (c.number || 0)).slice(-3) + ' · ' + (c.move || ''));
      hint.textContent = '카드를 손가락으로 기울이면 반짝여요';
      collect.hidden = false;
      BookCard.recenter();
    }

    stage.addEventListener('pointerdown', function (e) {
      if (opened) return;
      var r = stage.getBoundingClientRect();
      if (e.clientY - r.top > r.height * 0.3) return; // only the top of the pack tears
      drag = { x: e.clientX, w: r.width, id: e.pointerId, from: p, moved: false };
    });
    stage.addEventListener('pointermove', function (e) {
      if (!drag || opened) return;
      var dx = Math.abs(e.clientX - drag.x);
      if (dx > 6 && !drag.moved) {
        drag.moved = true;
        stage.classList.add('is-dragging');
        try { stage.setPointerCapture(drag.id); } catch (err) { /* ignore */ }
      }
      if (!drag.moved) return;
      setP(drag.from + dx / (drag.w * 0.75));
      if (p >= 1) { drag = null; open(); }
    });
    function letGo() {
      if (!drag || opened) return;
      var moved = drag.moved, from = drag.from;
      drag = null;
      stage.classList.remove('is-dragging');
      if (!moved) return; // a tap: the click handler tears a bit
      if (p > 0.6) open(); else setP(from);
      stage.dataset.dragged = '1';
    }
    stage.addEventListener('pointerup', letGo);
    stage.addEventListener('pointercancel', letGo);
    // A tap is a user gesture: ask for the iPad's tilt here, and let taps on the strip tear it bit by bit.
    stage.addEventListener('click', function (e) {
      BookCard.enableGyro();
      if (stage.dataset.dragged) { delete stage.dataset.dragged; return; }
      if (!opened && e.target.closest('.pack-top') && p < 0.05) { setP(0.34); hint.textContent = '조금만 더! 쭉 밀어 봐요'; return; }
      if (!opened && e.target.closest('.pack-top') && p < 1) { setP(p + 0.34); if (p >= 1) open(); return; }
      if (opened) { if (deck) deckTap(); else reveal(); }
    });
    top.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    card.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (deck) deckTap(); else reveal(); } });
    card.tabIndex = 0;
  }

  // ---------- shelf: server books plus ones finished on this iPad but not saved yet, as a row of 3D books ----------
  var shelfApi = null;
  function abs(u) { return !u ? '' : /:\/\//.test(u) ? u : DATA.base + u; }
  function renderShelf() {
    var mountEl = $('[data-shelf3d]');
    if (!mountEl || !window.Shelf3D) return;
    var server = DATA.shelf || [], list = [];
    server.forEach(function (s) {
      var h = state.history.filter(function (x) { return x.slug === s.slug || x.title === s.title; })[0];
      list.push({ id: s.slug, title: s.title, author: s.author, cover: abs(s.cover || (h && h.cover)), size: s.size_mm || (h && h.size_mm), url: s.url,
        sticker: KID.young && s.buddy_art ? abs(s.buddy_art) : '', sub: s.finished ? s.finished.replace(/-/g, '.') + ' 다 읽음' : '다 읽음', hist: !!h });
    });
    state.history.forEach(function (h) {
      if (h.trial || server.some(function (s) { return s.slug === h.slug || s.title === h.title; })) return;
      if (h.card && !h.opened) return;
      list.push({ id: h.slug, title: h.title, author: h.author, cover: abs(h.cover), size: h.size_mm, sticker: KID.young && h.buddy_art ? abs(h.buddy_art) : '',
        sub: h.doneAt ? String(h.doneAt).replace(/-/g, '.') + ' 다 읽음' : '다 읽음', hist: true });
    });
    var done = list.length;
    list.forEach(function (it, i) { it.mark = String(i + 1); });
    var pb = state.pick && !state.doneAt && state.pickBook;
    if (pb && !list.some(function (x) { return x.id === pb.slug; })) {
      list.push({ id: pb.slug, title: pb.title, author: pb.author, cover: abs(pb.cover), size: pb.size_mm, mark: '', reading: true, tag: '읽는 중', tagTone: 'accent', sub: '지금 읽는 중' });
    }
    var keep = shelfApi && shelfApi.active() && shelfApi.active().id, start = done ? done - 1 : 0;
    list.forEach(function (it, i) { if (it.id === keep) start = i; });
    function open(it) {
      if (it.reading) { window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); return; }
      if (it.hist) openRecord(it.id, it.url || '');
      else if (it.url) location.href = it.url;
    }
    shelfApi = Shelf3D.mount(mountEl, list, {
      label: '나만의 책장', start: start,
      empty: '다 읽은 책이 여기에 한 권씩 꽂혀요.',
      onOpen: open,
      actions: function (it) {
        if (it.reading) return [{ text: '이번 책 하러 가기', primary: true, onClick: function () { open(it); } }];
        return [{ text: it.hist ? '내 기록 보기' : '책 보기', primary: true, onClick: function () { open(it); } }];
      }
    });
    $('[data-shelf-count]').textContent = done ? '다 읽은 책 ' + done + '권' : '다 읽은 책이 여기에 모여요';
    renderBinder();
  }

  // ---------- the binder: every card from every pack, best first ----------
  function renderBinder() {
    var zone = $('[data-binder-zone]'), list = $('[data-binder]');
    if (!zone || !list || !window.BoosterPack) return;
    var all = Object.keys(state.binder || {}).map(function (k) { return state.binder[k]; });
    zone.hidden = !all.length;
    list.textContent = '';
    all.sort(function (a, b) { return BoosterPack.rank(b) - BoosterPack.rank(a) || a.name.localeCompare(b.name); });
    var total = 0;
    all.forEach(function (e) { total += e.n; var li = document.createElement('li'); li.append(BoosterPack.mini(e, e.n)); list.append(li); });
    $('[data-binder-count]').textContent = '카드 ' + total + '장 · ' + all.length + '종류';
  }

  function decide() {
    if (state.pick && !state.doneAt && state.pickBook) { show('read'); renderRead(); return; }
    var last = state.history[state.history.length - 1];
    if (last && last.card && !last.opened && window.BookCard) { show('pack'); renderPack(); return; }
    if (reserved.length && !TRIAL) { showNext(); return; }
    var waiting = last && (!weekly.proposed || last.week === weekly.proposed || today < weekly.proposed);
    if (waiting) { show('done'); renderDone(); return; }
    if (!books.length) { quest.hidden = true; return; }
    if (state.week !== weekly.proposed) { state = fresh(); save(); }
    show('choose');
  }

  // ---------- the reserved books on the choose screen (same markup as reading.html's weekly pair) ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pickHTML(b) {
    var sz = b.size_mm || [150, 215, 14], c = b.card || {};
    var front = b.cover ? '<img src="' + esc(DATA.base + b.cover) + '" alt="" draggable="false">'
      : '<span class="drawn-cover cover-' + (b.title.length % 5) + '"><b>' + esc(b.title) + '</b><i>' + esc(b.author) + '</i></span>';
    return '<article class="pick" data-slug="' + esc(b.slug) + '"><div class="arena">' +
      '<div class="pack-slot" data-pack-for="' + esc(b.slug) + '"></div>' +
      '<div class="stage" style="--w:' + sz[0] + ';--h:' + sz[1] + ';--d:' + Math.max(6, sz[2]) + '">' +
      '<div class="book3d drop" tabindex="0" role="button" aria-pressed="false" aria-label="' + esc(b.title) + ' 뒤집어 보기"><div class="b3">' +
      '<div class="face front">' + front + '</div>' +
      '<div class="face back"><p class="back-power">' + esc(b.power) + '</p><p>' + esc(b.author) + (b.publisher ? ' · ' + esc(b.publisher) : '') + '</p></div>' +
      '<div class="face spine"><span>' + esc(b.title) + '</span></div><div class="face edge"></div><div class="face top"></div><div class="face bottom"></div>' +
      '</div></div></div></div>' +
      '<span class="type">' + esc(b.tier) + '</span>' +
      '<h2>' + esc(b.title) + '</h2>' +
      '<p class="pick-meta"><span>' + esc(b.author) + '</span>' + (b.pages ? '<span>' + b.pages + '쪽</span>' : '') + (b.size_mm ? '<span>' + sz[0] / 10 + ' × ' + sz[1] / 10 + ' cm</span>' : '') + '</p>' +
      '<p class="pick-reward">10장 중 확정 <b>' + esc(c.name_ko) + '</b> 카드 <span class="rare-tag rarity-SR">' + esc(c.rarity_label) + '</span></p>' +
      '<p class="pick-set">' + esc(c.set) + ' 팩</p>' +
      '<button type="button" class="action spark big" data-choose="' + esc(b.slug) + '">이 책 읽을래요</button></article>';
  }
  function showNext() {
    reserved = NB ? NB.pair() : [];
    if (!reserved.length) return false;
    var duel = $('.duel', views.choose);
    duel.classList.remove('is-decided');
    duel.innerHTML = reserved.map(pickHTML).join(reserved.length === 2 ? '<div class="vs" aria-hidden="true"><span>VS</span></div>' : '');
    $('.q-kicker', views.choose).textContent = '골라 둔 다음 책';
    $('.q-title', views.choose).textContent = reserved.length === 2 ? '다음엔 어떤 팩을 뜯을까?' : '다음 책은 이거예요!';
    $('.q-sub', views.choose).textContent = '책 추가에서 미리 골라 둔 책이에요. 한 권을 골라 다 읽으면, 그 책의 진짜 팩을 뜯어 카드 10장을 받아요. 팩을 톡 눌러 보세요!';
    wirePicks();
    show('choose');
    return true;
  }

  // ---------- actions ----------
  function wirePicks() {
    $$('.pick .stage').forEach(wireBook);
    $$('.pick .pack-slot[data-pack-for]').forEach(function (slot) {
      var b = bookBy(slot.getAttribute('data-pack-for'));
      if (!b || !b.card) return;
      var nm = BookCard.cardName(b);
      fillPack(slot, b, [(b.card.rarity_label || (b.card.rarity === 'SR' ? '슈퍼 레어' : '레어')) + ' 확정!', '다 읽으면 열 수 있어요!', iga(nm) + ' 기다려요!']);
    });
  }

  // ---------- the choose screen: each book's own series pack, with its card peeking out ----------
  function sparkle(host) {
    var burst = document.createElement('div'); burst.className = 'burst small-burst';
    var colors = ['#ffc83d', '#ff7aa8', '#1fb5c4', '#fff'];
    for (var i = 0; i < 9; i++) {
      var s = document.createElement('i'), a = (i / 9) * Math.PI * 2 + Math.random() * 0.4, d = 60 + Math.random() * 50;
      s.style.setProperty('--x', Math.round(Math.cos(a) * d) + 'px');
      s.style.setProperty('--y', Math.round(Math.sin(a) * d) + 'px');
      s.style.setProperty('--r', Math.round(Math.random() * 360) + 'deg');
      s.style.setProperty('--c', colors[i % colors.length]);
      burst.append(s);
    }
    host.append(burst);
    setTimeout(function () { burst.remove(); }, 1000);
  }
  function bubble(host, text) {
    var old = $('.bubble', host); if (old) old.remove();
    var el = document.createElement('span'); el.className = 'bubble'; el.textContent = text;
    host.append(el);
    setTimeout(function () { el.remove(); }, 1800);
  }
  function fillPack(slot, b, lines) {
    if (!window.BookCard || !b || !b.card) return;
    slot.textContent = '';
    var p = BookCard.makePack(b, DATA.base);
    p.setAttribute('data-gyro', '');
    p.tabIndex = 0; p.setAttribute('role', 'button');
    p.setAttribute('aria-label', BookCard.series(b) + ' 팩 살펴보기');
    slot.append(p);
    var k = 0;
    function poke() {
      BookCard.enableGyro();
      p.classList.remove('is-peek'); void p.offsetWidth; p.classList.add('is-peek');
      sound('blip'); sparkle(slot); bubble(slot, lines[k++ % lines.length]);
    }
    p.addEventListener('click', poke);
    p.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); poke(); } });
    p.addEventListener('animationend', function (e) { if (e.animationName === 'peek') p.classList.remove('is-peek'); });
  }
  if (!(reserved.length && !TRIAL)) wirePicks();

  function trainer() {
    var el = $('[data-trainer]');
    if (!el) return;
    var server = DATA.shelf || [];
    var n = server.filter(function (s) { return s.card; }).length;
    state.history.forEach(function (h) {
      if (h.card && h.opened && !server.some(function (s) { return s.slug === h.slug || s.title === h.title; })) n++;
    });
    el.textContent = '카드 ' + n + '/' + (DATA.cardTotal || 0);
    el.hidden = false;
    return n;
  }


  // ---------- Google Drive copy (assets/cloud.js, scripts/cloud/Code.gs) ----------
  var CLOUD = window.Cloud, syncing = false, again = false, syncTimer = null;
  function later() { if (TRIAL || !CLOUD || !CLOUD.on()) return; clearTimeout(syncTimer); syncTimer = setTimeout(sync, 2500); }
  function extOf(type) { return /mp4|m4a|aac/.test(type) ? 'm4a' : /webm/.test(type) ? 'webm' : /ogg/.test(type) ? 'ogg' : /png/.test(type) ? 'png' : 'jpg'; }
  function ups(slug) { state.up = state.up || {}; return state.up[slug] || (state.up[slug] = {}); }
  function upOne(slug, name, blob) {
    var u = ups(slug);
    if (!blob || !blob.size || u[name] === blob.size) return Promise.resolve();
    return CLOUD.pushFile('books/' + slug + '/' + name + '.' + extOf(blob.type), blob).then(function () { u[name] = blob.size; });
  }
  function actIds(slug) {
    var d = ACTS && ACTS.get(slug);
    return d ? d.activities.map(function (a) { return a.id; }).concat(['finale']) : [];
  }
  function bookFiles(slug) {
    var jobs = [getPhoto(slug).then(function (b) { return upOne(slug, 'notebook', b); })];
    actIds(slug).forEach(function (id) {
      jobs.push(ACTS.voice(slug + ':' + id).then(function (b) { return upOne(slug, 'voice-' + id, b); }));
    });
    return Promise.all(jobs.map(function (j) { return j.catch(function () { /* next time */ }); }));
  }
  function bigOf(e) {
    if (e.big) return e.big;
    var s = e.img || '';
    return /pokemontcg\.io\/.*\/[^/_]+\.png$/.test(s) ? s.replace(/\.png$/, '_hires.png') : s.replace('/normal/', '/large/');
  }
  function cardList(h) {
    var out = [];
    if (h.card && h.card.image) out.push({ id: h.card.tcg_id, url: h.card.image, big: true, name: h.card.name });
    (h.pulls || []).forEach(function (e) { var u = bigOf(e); if (u) out.push({ id: e.id, url: u, big: true, name: e.name }); });
    if (h.card && h.card.pack) out.push({ id: 'pack-' + String(h.card.tcg_id).split('-')[0], url: h.card.pack, big: true, name: (h.card.set || '') + ' pack' });
    return out;
  }
  // Another device's finished books and cards join this one's (the shelf and the binder only, never the current mission).
  function filled(v) { return v != null && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length); }
  function absorb(remote) {
    if (!remote) return false;
    var changed = false;
    (remote.history || []).forEach(function (r) {
      if (!r || !r.slug || r.trial) return;
      var h = state.history.filter(function (x) { return x.slug === r.slug; })[0];
      if (!h) { state.history.push(r); changed = true; return; }
      Object.keys(r).forEach(function (k) { if (!filled(h[k]) && filled(r[k])) { h[k] = r[k]; changed = true; } });
    });
    var rb = remote.binder || {};
    state.binder = state.binder || {};
    Object.keys(rb).forEach(function (k) {
      if (!state.binder[k] || (rb[k].n || 0) > (state.binder[k].n || 0)) { state.binder[k] = rb[k]; changed = true; }
    });
    return changed;
  }
  // The current mission (which book is being read and how far) follows the device that is furthest along:
  // a book still being read beats one already on the shelf, then the later pick, then the later change.
  var MISSION = ['week', 'pick', 'pickBook', 'pickedAt', 'acts', 'finale', 'photo', 'written', 'talked', 'doneAt', 'next'];
  function rank(s) {
    if (!s) return [-1, '', 0];
    var open = s.pick && !state.history.some(function (h) { return h.slug === s.pick; }) ? 1 : 0;
    return [open, s.pickedAt || '', s.updatedAt || 0];
  }
  function ahead(a, b) { for (var i = 0; i < 3; i++) { if (a[i] > b[i]) return true; if (a[i] < b[i]) return false; } return false; }
  function adoptMission(remote) {
    if (TRIAL || !remote || !ahead(rank(remote), rank(state))) return false;
    MISSION.forEach(function (k) { if (remote[k] !== undefined) state[k] = remote[k]; else delete state[k]; });
    state.updatedAt = remote.updatedAt;
    if (remote.next) { try { localStorage.setItem('readcheck:next:v1', JSON.stringify(remote.next)); } catch (e) { /* private mode */ } }
    store();
    return true;
  }
  function sync() {
    if (TRIAL || !CLOUD || !CLOUD.on()) return;
    try { state.next = JSON.parse(localStorage.getItem('readcheck:next:v1') || 'null') || undefined; } catch (e) { /* none */ }
    if (syncing) { again = true; return; }
    syncing = true;
    var slugs = state.history.map(function (h) { return h.slug; });
    if (state.pick && slugs.indexOf(state.pick) === -1) slugs.push(state.pick);
    var p = Promise.resolve();
    slugs.forEach(function (slug) { p = p.then(function () { return bookFiles(slug); }); });
    state.history.forEach(function (h) {
      if (!h.opened || !h.card || ups(h.slug).cards) return;
      p = p.then(function () { return CLOUD.pushCards(cardList(h)); }).then(function () { ups(h.slug).cards = 1; }).catch(function () { /* next time */ });
    });
    p.then(function () { return CLOUD.pushState(state); })
      .then(function (j) {
        var r = j && j.state;
        if (absorb(r)) { renderShelf(); trainer(); }
        if (adoptMission(r)) { location.reload(); return; }
        store();
      })
      .catch(function () { /* offline: try again on the next change */ })
      .then(function () { syncing = false; if (again) { again = false; later(); } });
  }

  // ---------- a finished book's record: card, notebook photo, activity answers, recordings ----------
  function media(slug, name, local) {
    return local().then(function (b) {
      if (b) return b;
      if (!CLOUD || !CLOUD.on()) return null;
      return CLOUD.pull().then(function (p) {
        var files = (p && p.files) || {}, pre = 'books/' + slug + '/' + name + '.';
        var path = Object.keys(files).filter(function (k) { return k.indexOf(pre) === 0; })[0];
        return path ? CLOUD.file(path) : null;
      });
    }).catch(function () { return null; });
  }
  function audioInto(host, slug, id) {
    media(slug, 'voice-' + id, function () { return ACTS ? ACTS.voice(slug + ':' + id) : Promise.resolve(null); }).then(function (b) {
      if (!b) { host.innerHTML = '<span class="rv-none">녹음 없음</span>'; return; }
      var a = document.createElement('audio'); a.controls = true; a.src = URL.createObjectURL(b); host.textContent = ''; host.append(a);
    });
  }
  var recSheet = null;
  function closeRecord() { if (recSheet) { recSheet.remove(); recSheet = null; document.documentElement.classList.remove('sheet-open'); } }
  function openRecord(slug, href) {
    var h = state.history.filter(function (x) { return x.slug === slug; })[0];
    if (!h) { if (href) location.href = href; return; }
    closeRecord();
    recSheet = document.createElement('div');
    recSheet.className = 'act-sheet rv-sheet';
    recSheet.setAttribute('role', 'dialog'); recSheet.setAttribute('aria-modal', 'true'); recSheet.setAttribute('aria-label', h.title + ' 기록');
    var d = ACTS && ACTS.get(slug), sit = ACTS && h.finale ? ACTS.situation(slug, h.finale) : null;
    var html = '<div class="act-panel"><header class="act-head"><div><h2>' + esc(h.title) + '</h2><p class="act-tags">' +
      (h.pickedAt ? '<span>' + esc(korDate(h.pickedAt)) + ' 시작</span>' : '') + (h.doneAt ? '<span>' + esc(korDate(h.doneAt)) + ' 다 읽음</span>' : '') +
      '</p></div><button type="button" class="act-close" aria-label="닫기">✕</button></header>' +
      '<div class="rv-top"><div class="rv-cover"><img alt=""></div><figure class="rv-photo"><figcaption>나만의 문장 정리 노트</figcaption><p class="rv-wait">사진을 불러오고 있어요…</p></figure></div>';
    if (sit) html += '<section class="rv-sec"><h3>고른 상황</h3><p class="rv-sit">' + esc(sit.text) + '</p><div class="rv-audio" data-voice="finale"></div></section>';
    if (d) {
      html += '<section class="rv-sec"><h3>책 속 활동</h3>' + d.activities.map(function (a) {
        var st = (h.acts || {})[a.id] || {}, placed = st.placed || {};
        var rows = a.slots.map(function (s) {
          var got = Object.keys(placed).filter(function (ci) { return placed[ci] === s.id; }).map(function (ci) { return a.chips[ci] ? a.chips[ci].text : ''; });
          return '<li><b>' + esc(s.label) + '</b><span>' + (got.length ? got.map(esc).join('<br>') : '<i>비어 있어요</i>') + '</span></li>';
        }).join('');
        return '<article class="rv-act"><h4>' + esc(a.title) + (st.restored ? ' <small class="rv-restored">다 맞힌 답으로 복원했어요</small>' : '') + '</h4><ul>' + rows + '</ul><p class="rv-q">' + esc(a.record) + '</p><div class="rv-audio" data-voice="' + esc(a.id) + '"></div></article>';
      }).join('') + '</section>';
    }
    if (href) html += '<p class="rv-more"><a class="linkish" href="' + esc(href) + '">책 페이지 열기</a></p>';
    if (CLOUD && !CLOUD.on()) html += '<p class="rv-note">이 기기에는 아직 드라이브 키가 없어요. 다른 기기의 기록을 보려면 보호자가 저장소 주소를 한 번 열어 주세요.</p>';
    recSheet.innerHTML = html + '</div>';
    document.body.append(recSheet);
    document.documentElement.classList.add('sheet-open');
    var cov = $('.rv-cover img', recSheet);
    cov.alt = h.title + ' 표지';
    if (h.cover) cov.src = (/:\/\//.test(h.cover) ? '' : DATA.base) + h.cover; else $('.rv-cover', recSheet).remove();
    media(slug, 'notebook', function () { return getPhoto(slug); }).then(function (b) {
      var fig = $('.rv-photo', recSheet); if (!fig) return;
      var wait = $('.rv-wait', fig);
      if (!b) { wait.textContent = CLOUD && CLOUD.on() ? '저장된 노트 사진이 없어요.' : '노트 사진은 사진을 찍은 iPad에 있어요.'; return; }
      var img = document.createElement('img'); img.alt = h.title + ' 노트 사진'; img.src = URL.createObjectURL(b); wait.replaceWith(img);
    });
    $$('[data-voice]', recSheet).forEach(function (n) { audioInto(n, slug, n.getAttribute('data-voice')); });
    recSheet.addEventListener('click', function (e) { if (e.target === recSheet || e.target.closest('.act-close')) closeRecord(); });
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeRecord();
  });
  quest.addEventListener('click', function (e) {
    var t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-choose')) {
      var b = bookBy(t.getAttribute('data-choose'));
      if (!b) return;
      state = fresh({ pick: b.slug, pickBook: b, pickedAt: today });
      save();
      if (b.fromNext && NB) NB.take(b.slug);
      var card = t.closest('.pick');
      card.classList.add('is-chosen');
      card.parentNode.classList.add('is-decided');
      sound('chime');
      setTimeout(function () { show('read'); renderRead(); renderShelf(); window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); }, reduce ? 0 : 900);
    }
    if (t.hasAttribute('data-collect')) {
      var lh = state.history[state.history.length - 1];
      if (lh) {
        lh.opened = true; lh.binned = true;
        // Every card from the pack goes into the binder; the same card again only adds to its count.
        (lh.pulls || []).forEach(function (e) {
          state.binder = state.binder || {};
          var k = e.id + (e.rev ? ':r' : '');
          var b = state.binder[k] || (state.binder[k] = { id: e.id, name: e.name, code: e.code, rev: !!e.rev, book: !!e.book, label: e.label, img: e.img, big: e.big, game: e.game, n: 0 });
          b.n++;
        });
      }
      save();
      show('done'); renderDone(); renderShelf(); trainer();
      window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
      return;
    }
    if (t.hasAttribute('data-open-record')) { var lr = state.history[state.history.length - 1]; if (lr) openRecord(lr.slug); return; }
    if (t.hasAttribute('data-next-choose')) {
      if (showNext()) window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
      return;
    }
    if (t.hasAttribute('data-mark-written')) { state.written = true; save(); syncSteps(); }
    if (t.hasAttribute('data-repick')) {
      // A reserved book goes back to its place in the list.
      var back = state.pickBook;
      if (back && back.fromNext && NB) { var sl = NB.slots(), fi = sl.indexOf(null); if (fi !== -1 && sl.indexOf(back.slug) === -1) NB.put(fi, back.slug); }
      state = fresh(); save();
      location.reload();
    }
    if (t.hasAttribute('data-copy-prompt')) { copy($('[data-prompt]').textContent, t); state.talked = true; save(); syncSteps(); }
    if (t.hasAttribute('data-share') && photoBlob) {
      var file = new File([photoBlob], (state.pick || 'report') + '-독후감.jpg', { type: 'image/jpeg' });
      navigator.share({ files: [file], text: $('[data-prompt]').textContent, title: state.pickBook.title + ' 독후감' }).catch(function () { /* closed */ });
      state.talked = true; save(); syncSteps();
    }
    if (t.hasAttribute('data-shelve') && state.photo && !t.disabled) {
      var pb = state.pickBook;
      state.history.push({ slug: pb.slug, title: pb.title, author: pb.author, genre: pb.genre, pages: pb.pages, about: pb.about, isbn: pb.isbn,
        cover: pb.cover, buddy: pb.buddy, buddy_art: pb.buddy_art, book_type: pb.book_type, size_mm: pb.size_mm,
        power: pb.power, card: pb.card, opened: !pb.card,
        week: state.week, pickedAt: state.pickedAt, doneAt: today,
        acts: state.acts || null, finale: state.finale || null, photo: !!state.photo });
      state.doneAt = today;
      save();
      if (pb.card && window.BookCard) { show('pack'); renderPack(); } else { show('done'); renderDone(); renderShelf(); }
      window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    }
  });

  $('[data-photo-input]').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    shrink(f).then(function (blob) {
      showPhoto(blob);
      return putPhoto(state.pick, blob).catch(function () { /* still usable this visit */ });
    }).then(function () {
      state.photo = true; state.written = true; save(); syncSteps();
    });
    e.target.value = '';
  });

  function copy(text, btn) {
    function done() { var old = btn.textContent; btn.textContent = '복사했어요'; setTimeout(function () { btn.textContent = old; }, 1600); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
    function fallback() {
      var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.append(ta); ta.select(); ta.setSelectionRange(0, text.length);
      try { document.execCommand('copy'); done(); } catch (err) { /* nothing more to try */ }
      ta.remove();
    }
  }

  if (TRIAL) {
    var note = document.createElement('p'); note.className = 'trial-note';
    note.innerHTML = '<b>체험 모드</b> 「<span></span>」을 다 읽은 것처럼 팩을 뜯어 봐요. 기록은 남지 않아요. ' +
      '<a class="linkish" href="?try=' + encodeURIComponent(TRIAL.slug) + '">다시 뜯기</a> · <a class="linkish" href="' + DATA.base + '/reading/">체험 끝내기</a>';
    $('span', note).textContent = TRIAL.title;
    quest.prepend(note);
  }
  decide();
  renderShelf();
  trainer();
  // The guardian connects this device (or the home-screen app, which a setup link cannot reach) by pasting the key.
  function cloudLine() {
    var line = $('[data-cloud-line]');
    if (!line || !CLOUD || !CLOUD.hasUrl() || TRIAL) return;
    line.hidden = false;
    $('[data-cloud-connect]', line).hidden = CLOUD.on();
    $('[data-cloud-ok]', line).hidden = !CLOUD.on();
  }
  cloudLine();
  var connectBtn = $('[data-cloud-connect]');
  if (connectBtn) connectBtn.addEventListener('click', function () {
    var k = window.prompt('보호자: 드라이브 키를 붙여 넣어 주세요');
    if (!k) return;
    var msg = $('[data-cloud-msg]');
    msg.textContent = ' 확인하고 있어요…';
    CLOUD.connect(k).then(function (p) {
      msg.textContent = ' 연결했어요! 이 화면을 1분쯤 열어 두면 기록이 드라이브로 가요.';
      cloudLine();
      if (absorb(p && p.state)) { store(); renderShelf(); trainer(); }
      if (state.pick && !state.doneAt && state.pickBook) renderActs(state.pickBook);
      sync();
    }, function () { msg.textContent = ' 키가 맞지 않아요. 다시 확인해 주세요.'; });
  });
  // Pull what other devices saved, then copy anything new from this one.
  if (!TRIAL && CLOUD && !CLOUD.on() && CLOUD.hasUrl()) {
    // No key on this device: still show the same book and shelf as Simon's iPad (read only).
    CLOUD.status().then(function (p) {
      var r = p && p.state;
      if (absorb(r)) { store(); renderShelf(); trainer(); }
      if (adoptMission(r)) location.reload();
    });
  }
  if (!TRIAL && CLOUD && CLOUD.on()) {
    CLOUD.pull().then(function (p) {
      var r = p && p.state;
      if (absorb(r)) { store(); renderShelf(); trainer(); }
      if (adoptMission(r)) { location.reload(); return; }
      sync();
    });
  }
})();
