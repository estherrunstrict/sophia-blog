// Book activities on the reading page: per-book boards Simon fills by touch (tap a card, tap where it goes),
// a voice recording after each board, and the closing step: a situation, my own sentences in a real notebook,
// a one-minute talk. The boards come from _data/activities/<slug>.yml, made after the book is chosen
// (.claude/skills/book-activities). Recordings are kept on this iPad (IndexedDB "book-voice"); assets/quest.js copies them to Google Drive.
(function () {
  'use strict';
  var dataEl = document.getElementById('activities-data');
  var ALL = {};
  try { ALL = JSON.parse(dataEl ? dataEl.textContent : '{}') || {}; } catch (e) { ALL = {}; }
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Sticker icons drawn with Google Flow (assets/img/activities, list in _data/activity_icons.yml).
  var BASE = (function () { try { return JSON.parse(document.getElementById('quest-data').textContent).base || ''; } catch (e) { return ''; } })();
  function iconName(a) { return a.icon || (a.chain ? 'chain' : a.kind); }
  function img(name, cls) { return '<img class="' + (cls || 'act-ico') + '" src="' + BASE + '/assets/img/activities/' + esc(name) + '.webp" alt="" draggable="false">'; }

  // ---------- sounds ----------
  var ac = null;
  function tone(ok) {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      var t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
      o.type = ok ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(ok ? 660 : 220, t);
      o.frequency.exponentialRampToValueAtTime(ok ? 1320 : 180, t + 0.12);
      o.connect(g); g.connect(ac.destination);
      g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      o.start(t); o.stop(t + 0.26);
    } catch (e) { /* no sound is fine */ }
  }

  // ---------- voice storage ----------
  function vdb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
      var req = indexedDB.open('book-voice', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('voice'); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function putVoice(key, blob) {
    return vdb().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction('voice', 'readwrite'); tx.objectStore('voice').put(blob, key);
        tx.oncomplete = resolve; tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function getVoice(key) {
    return vdb().then(function (d) {
      return new Promise(function (resolve) {
        var req = d.transaction('voice').objectStore('voice').get(key);
        req.onsuccess = function () { resolve(req.result || null); }; req.onerror = function () { resolve(null); };
      });
    }).catch(function () { return null; });
  }

  // A recorder widget: big button, time, playback. max in seconds; countdown shows the time left.
  function recorder(host, key, opts) {
    opts = opts || {};
    var max = opts.max || 120;
    host.innerHTML = '<div class="rec">' +
      '<button type="button" class="rec-btn" aria-pressed="false"><span class="rec-dot"></span><span class="rec-label">녹음 시작</span></button>' +
      '<span class="rec-time" aria-live="polite"></span>' +
      '<audio class="rec-audio" controls hidden></audio>' +
      '<button type="button" class="linkish rec-skip" hidden>녹음이 안 돼요: 소리 내어 말했어요</button></div>';
    var btn = $('.rec-btn', host), label = $('.rec-label', host), time = $('.rec-time', host), audio = $('.rec-audio', host), skip = $('.rec-skip', host);
    var mr = null, chunks = [], timer = null, left = 0, url = null;
    var can = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
    if (!can) { btn.disabled = true; skip.hidden = false; time.textContent = '이 브라우저는 녹음을 못 해요'; }
    function fmt(s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
    function show(blob) {
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob); audio.src = url; audio.hidden = false;
      label.textContent = '다시 녹음';
    }
    getVoice(key).then(function (b) { if (b) show(b); });
    function stop() { if (mr && mr.state !== 'inactive') mr.stop(); }
    btn.addEventListener('click', function () {
      if (mr && mr.state === 'recording') { stop(); return; }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        var type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].filter(function (t) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t); })[0];
        mr = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
        chunks = [];
        mr.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        mr.onstop = function () {
          clearInterval(timer);
          stream.getTracks().forEach(function (t) { t.stop(); });
          btn.classList.remove('is-on'); btn.setAttribute('aria-pressed', 'false');
          host.classList.remove('is-recording');
          var blob = new Blob(chunks, { type: mr.mimeType || 'audio/mp4' });
          if (!blob.size) { time.textContent = '소리가 안 들어갔어요. 다시 해 봐요'; return; }
          time.textContent = opts.countdown ? fmt(max - left) + ' 동안 말했어요' : fmt(max - left);
          show(blob);
          putVoice(key, blob).catch(function () { /* still playable this visit */ });
          if (opts.onDone) opts.onDone();
        };
        mr.start(500);
        left = max;
        btn.classList.add('is-on'); btn.setAttribute('aria-pressed', 'true');
        host.classList.add('is-recording');
        label.textContent = '그만';
        time.textContent = opts.countdown ? fmt(left) + ' 남았어요' : '0:00';
        timer = setInterval(function () {
          left--;
          time.textContent = opts.countdown ? fmt(Math.max(0, left)) + ' 남았어요' : fmt(max - left);
          if (opts.countdown) host.style.setProperty('--left', String(left / max));
          if (left <= 0) stop();
        }, 1000);
      }).catch(function () {
        time.textContent = '마이크를 쓸 수 없어요. 설정에서 마이크를 허락해 주세요';
        skip.hidden = false;
      });
    });
    skip.addEventListener('click', function () { if (opts.onDone) opts.onDone(true); skip.textContent = '좋아요!'; });
  }

  // ---------- one board ----------
  // Chips keep a fixed shuffled order (seeded by the activity id) so a reload looks the same.
  function order(n, seed) {
    var h = 0; for (var i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    var a = []; for (var k = 0; k < n; k++) a.push(k);
    for (var j = n - 1; j > 0; j--) { h = (h * 1103515245 + 12345) >>> 0; var r = h % (j + 1); var t = a[j]; a[j] = a[r]; a[r] = t; }
    return a;
  }
  function needed(act) { return act.chips.filter(function (c) { return c.to; }).length; }
  function placedCount(act, st) {
    var p = (st && st.placed) || {};
    return Object.keys(p).filter(function (k) { return act.chips[k] && act.chips[k].to; }).length;
  }
  function boardDone(act, st) { return placedCount(act, st) >= needed(act); }
  function actDone(act, st) { return !!st && boardDone(act, st) && !!st.voice; }

  function boardHTML(act) {
    var slots = act.slots.map(function (s, i) {
      return '<button type="button" class="slot" data-slot="' + esc(s.id) + '" style="--i:' + i + ';--n:' + act.slots.length + '">' +
        '<span class="slot-label">' + esc(s.label) + '</span><span class="slot-fill"><i class="slot-empty">여기에 붙여요</i></span></button>';
    });
    if (act.kind === 'web' || act.kind === 'radial') {
      var n = act.slots.length, svg = '<svg class="board-lines" viewBox="-50 -50 100 100" aria-hidden="true">';
      for (var i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2 - Math.PI / 2;
        svg += '<line x1="0" y1="0" x2="' + (Math.cos(a) * 46).toFixed(1) + '" y2="' + (Math.sin(a) * 46).toFixed(1) + '"' + (act.kind === 'radial' ? ' marker-end="url(#ah)"' : '') + '/>';
      }
      if (act.kind === 'web') {
        [12, 22, 32, 42].forEach(function (r) {
          var pts = [];
          for (var k = 0; k < n * 2; k++) { var b = (k / (n * 2)) * Math.PI * 2 - Math.PI / 2; pts.push((Math.cos(b) * r).toFixed(1) + ',' + (Math.sin(b) * r).toFixed(1)); }
          svg += '<polygon points="' + pts.join(' ') + '"/>';
        });
        for (var m = 0; m < n; m++) { var c = ((m + 0.5) / n) * Math.PI * 2 - Math.PI / 2; svg += '<line x1="0" y1="0" x2="' + (Math.cos(c) * 46).toFixed(1) + '" y2="' + (Math.sin(c) * 46).toFixed(1) + '"/>'; }
      } else {
        svg = svg.replace('<svg class="board-lines" viewBox="-50 -50 100 100" aria-hidden="true">', '<svg class="board-lines" viewBox="-50 -50 100 100" aria-hidden="true"><defs><marker id="ah" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker></defs>');
      }
      svg += '</svg>';
      return '<div class="board board-radial kind-' + act.kind + '">' + svg + '<div class="board-center">' + esc(act.center || '') + '</div>' + slots.join('') + '</div>';
    }
    if (act.kind === 'flow') return '<div class="board board-flow' + (act.chain ? ' is-chain' : '') + '" style="--cols:' + act.slots.length + '">' + slots.join('') + '</div>';
    return '<div class="board board-sort' + (act.venn ? ' is-venn' : '') + '" style="--cols:' + act.slots.length + '">' + slots.join('') + '</div>';
  }

  // ---------- the sheet that holds one activity ----------
  var sheet = null;
  function openSheet(slug, act, st, onChange) {
    if (sheet) sheet.remove();
    sheet = document.createElement('div');
    sheet.className = 'act-sheet';
    sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-label', act.title);
    sheet.innerHTML = '<div class="act-panel">' +
      '<header class="act-head"><span class="act-icon">' + img(iconName(act)) + '</span><div><h2>' + esc(act.title) + '</h2>' +
      '<p class="act-tags"><span>' + esc(act.level) + '</span><span>' + esc(act.skill) + '</span>' + (act.when ? '<span>' + esc(act.when) + '</span>' : '') + '</p></div>' +
      '<button type="button" class="act-close" aria-label="닫기">✕</button></header>' +
      '<p class="act-intro"><b>1</b> ' + esc(act.intro) + ' 카드를 톡 누르고, 붙일 칸을 톡 눌러요.</p>' +
      '<div class="act-work">' + boardHTML(act) +
      '<div class="act-side"><p class="act-msg" aria-live="polite"></p><div class="tray"></div></div></div>' +
      '<section class="act-say"><p class="act-intro say-head"><b>2</b> ' + img('mic', 'say-ico') + ' 말해 보기</p><p class="say-q">' + esc(act.record) + '</p><div class="say-rec"></div></section>' +
      '<div class="row-actions center"><button type="button" class="action spark act-finish">다 했어요</button></div></div>';
    document.body.append(sheet);
    document.documentElement.classList.add('sheet-open');
    var tray = $('.tray', sheet), msg = $('.act-msg', sheet), say = $('.act-say', sheet);
    st.placed = st.placed || {}; st.out = st.out || {};
    var picked = null;
    order(act.chips.length, act.id).forEach(function (ci) {
      var c = act.chips[ci];
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'chip'; b.dataset.chip = ci; b.textContent = c.text;
      if (st.out[ci]) return;
      if (st.placed[ci]) { put(b, st.placed[ci]); return; }
      tray.append(b);
    });
    function put(b, slotId) {
      var slot = $('.slot[data-slot="' + slotId + '"]', sheet);
      if (!slot) return;
      var fill = $('.slot-fill', slot), empty = $('.slot-empty', fill);
      if (empty) empty.remove();
      b.classList.add('is-placed'); b.classList.remove('is-picked'); b.disabled = true;
      fill.append(b);
      slot.classList.add('has-chip');
    }
    function sync() {
      var done = boardDone(act, st);
      tray.classList.toggle('has-chips', !!tray.querySelector('.chip'));
      say.classList.toggle('is-locked', !done);
      $('.say-q', say).textContent = done ? act.record : '먼저 카드를 다 붙이면 열려요.';
      if (done && !tray.querySelector('.chip')) tray.innerHTML = '<p class="tray-done">카드를 다 붙였어요! 이제 말해 봐요.</p>';
      else if (done) tray.classList.add('only-traps');
    }
    function check(slotEl) {
      if (!picked) { msg.textContent = '먼저 아래 카드 하나를 톡 눌러요.'; return; }
      var ci = +picked.dataset.chip, c = act.chips[ci], to = slotEl.dataset.slot;
      if (!c.to) {
        tone(false);
        msg.innerHTML = img('trap', 'msg-ico') + ' 이 일은 책에 없었어요! 함정 카드예요.';
        st.out[ci] = true; picked.classList.add('is-out');
        var gone = picked; setTimeout(function () { gone.remove(); sync(); }, 450);
      } else if (c.to === to) {
        tone(true);
        msg.textContent = '맞아요!';
        st.placed[ci] = to; put(picked, to);
        slotEl.classList.remove('is-pop'); void slotEl.offsetWidth; slotEl.classList.add('is-pop');
      } else {
        tone(false);
        msg.textContent = '여기는 아닌 것 같아요. 책 내용을 다시 떠올려 봐요.';
        slotEl.classList.remove('is-wrong'); void slotEl.offsetWidth; slotEl.classList.add('is-wrong');
        return;
      }
      picked = null; onChange(); sync();
    }
    sheet.addEventListener('click', function (e) {
      var chip = e.target.closest('.chip');
      if (chip && !chip.disabled) {
        if (picked) picked.classList.remove('is-picked');
        picked = picked === chip ? null : chip;
        if (picked) { picked.classList.add('is-picked'); msg.textContent = '이 카드를 붙일 칸을 눌러요.'; }
        return;
      }
      var slot = e.target.closest('.slot');
      if (slot) { check(slot); return; }
      if (e.target.closest('.act-close') || e.target.closest('.act-finish') || e.target === sheet) close();
    });
    function close() {
      sheet.remove(); sheet = null;
      document.documentElement.classList.remove('sheet-open');
      onChange();
    }
    document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape' && sheet) { close(); document.removeEventListener('keydown', esc); } });
    recorder($('.say-rec', sheet), slug + ':' + act.id, { max: 120, onDone: function () { st.voice = true; onChange(); } });
    sync();
  }

  // ---------- public ----------
  window.BookActivities = {
    voice: getVoice,
    get: function (slug) { var d = ALL[slug]; return d && d.activities && d.activities.length ? d : null; },
    progress: function (slug, acts) {
      var d = this.get(slug); if (!d) return { done: 0, total: 0 };
      acts = acts || {};
      return { done: d.activities.filter(function (a) { return actDone(a, acts[a.id]); }).length, total: d.activities.length };
    },
    // Tiles for every activity of the book; tapping one opens its board.
    mount: function (host, slug, acts, onChange) {
      var d = this.get(slug);
      host.textContent = '';
      if (!d) return;
      function draw() {
        host.innerHTML = d.activities.map(function (a) {
          var st = acts[a.id], done = actDone(a, st), bd = boardDone(a, st);
          return '<button type="button" class="act-tile' + (done ? ' is-done' : '') + '" data-act="' + esc(a.id) + '">' +
            '<span class="act-icon">' + img(iconName(a)) + '</span><span class="act-body"><b>' + esc(a.title) + '</b>' +
            '<small>' + esc(a.level) + (a.when ? ' · ' + esc(a.when) : '') + '</small>' +
            '<span class="act-state"><i class="' + (bd ? 'ok' : '') + '">카드 ' + placedCount(a, st) + '/' + needed(a) + '</i><i class="' + (st && st.voice ? 'ok' : '') + '">' + img('mic', 'pill-ico') + (st && st.voice ? '말했어요' : '말하기') + '</i></span></span></button>';
        }).join('');
      }
      draw();
      host.onclick = function (e) {
        var t = e.target.closest('[data-act]'); if (!t) return;
        var a = d.activities.filter(function (x) { return x.id === t.dataset.act; })[0];
        acts[a.id] = acts[a.id] || {};
        openSheet(slug, a, acts[a.id], function () { draw(); onChange(); });
      };
    },
    // The closing step: pick a situation, write in the notebook, say it in one minute.
    mountFinale: function (host, slug, fin, onChange) {
      var d = this.get(slug), f = d && d.finale;
      host.textContent = '';
      if (!f) return;
      var secs = f.seconds || 60, talk = secs % 60 ? secs + '초' : (secs / 60) + '분';
      host.innerHTML = '<p class="fin-intro">' + esc(f.intro) + '</p>' +
        '<div class="situations" role="radiogroup" aria-label="상황 고르기">' + f.situations.map(function (s, i) {
          return '<button type="button" class="situation" role="radio" aria-checked="false" data-sit="' + i + '">' + (s.icon ? img(s.icon, 'sit-ico') : '<span>' + esc(s.emoji) + '</span>') + '<span class="sit-text">' + esc(s.text) + '</span></button>';
        }).join('') + '</div>' +
        '<div class="fin-frame" hidden>' + img('notebook', 'fin-ico') + '<p><b>노트에 이렇게 써요</b> (' + esc(f.hint || (talk + ' 동안 말할 수 있게 4~6문장')) + ')</p><ol>' + f.frame.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol></div>' +
        '<div class="fin-say" hidden>' + img('timer', 'fin-ico') + '<p><b>' + talk + ' 말하기</b> 노트를 보며 소리 내어 말해요. ' + talk + (talk.slice(-1) === '분' ? '이' : '가') + ' 지나면 저절로 멈춰요.</p><div class="fin-rec"></div></div>';
      function pick(i) {
        fin.sit = i;
        Array.prototype.forEach.call(host.querySelectorAll('.situation'), function (b) {
          var on = +b.dataset.sit === i; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on));
        });
        $('.fin-frame', host).hidden = false; $('.fin-say', host).hidden = false;
      }
      if (fin.sit != null) pick(fin.sit);
      host.onclick = function (e) {
        var t = e.target.closest('.situation'); if (!t) return;
        pick(+t.dataset.sit); onChange();
      };
      recorder($('.fin-rec', host), slug + ':finale', { max: secs, countdown: true, onDone: function () { fin.spoke = true; onChange(); } });
    },
    situation: function (slug, fin) {
      var d = this.get(slug); return d && d.finale && fin && fin.sit != null ? d.finale.situations[fin.sit] : null;
    }
  };
})();
