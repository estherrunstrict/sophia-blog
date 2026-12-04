// One shelf for books and cards, after the Stripe Press catalogue: a row of 3D spines (or cards seen edge-on),
// the chosen one turned to face you, its title large above the row and its actions in a bar below.
// Shelf3D.mount(root, items, opts) / Shelf3D.book(item) for a single standing book.
(function () {
  'use strict';
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var tones = {};

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // The spine takes its colour from the left edge of the cover, where a real spine starts.
  function tone(src, done) {
    if (!src) return done(null);
    if (tones[src]) return done(tones[src]);
    var img = new Image();
    img.onload = function () {
      try {
        var c = document.createElement('canvas'); c.width = 6; c.height = 24;
        var x = c.getContext('2d');
        x.drawImage(img, 0, 0, Math.max(2, img.naturalWidth * 0.06), img.naturalHeight, 0, 0, 6, 24);
        var d = x.getImageData(0, 0, 6, 24).data, r = 0, g = 0, b = 0, n = 0;
        for (var i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
        r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
        tones[src] = { bg: 'rgb(' + r + ',' + g + ',' + b + ')', light: (0.299 * r + 0.587 * g + 0.114 * b) > 150 };
        done(tones[src]);
      } catch (e) { done(null); }
    };
    img.onerror = function () { done(null); };
    img.src = src;
  }

  // Real proportions from the book's size in mm; spines are drawn a little thicker than life so a title fits.
  function dims(it, H, kind) {
    if (kind === 'card') { var ch = H * 0.94; return { w: Math.round(ch * 0.716), h: Math.round(ch), d: 5 }; }
    var s = it.size || [150, 215, 14], k = H / 230;
    return { w: Math.round(s[0] * k), h: Math.round(s[1] * k), d: Math.round(Math.max(H * 0.15, Math.min(H * 0.3, s[2] * k * 2.4))) };
  }

  function face(it) {
    var f = el('span', 's3-front');
    if (it.cover) { var im = el('img'); im.src = it.cover; im.alt = ''; im.draggable = false; im.loading = 'lazy'; if (it.noref) im.referrerPolicy = 'no-referrer'; f.append(im); }
    else { f.classList.add('is-drawn'); f.append(el('b', '', it.title), el('i', '', it.author || '')); }
    if (it.sticker) { var st = el('img', 's3-sticker'); st.src = it.sticker; st.alt = ''; f.append(st); }
    if (it.onError && f.firstChild && f.firstChild.tagName === 'IMG') it.onError(f.firstChild);
    return f;
  }

  function box(it, kind, mark) {
    var b = el('span', 's3-box');
    var spine = el('span', 's3-spine');
    if (kind === 'card') {
      var back = el('span', 's3-back'); if (it.back) { var bi = el('img'); bi.src = it.back; bi.alt = ''; bi.loading = 'lazy'; back.append(bi); }
      b.append(face(it), back, spine, el('span', 's3-edge'), el('span', 's3-top'));
      return b;
    }
    spine.append(el('b', '', it.title));
    if (it.author) spine.append(el('i', '', it.author));
    spine.append(el('em', '', mark || ''));
    if (it.cover) spine.style.setProperty('--art', 'url("' + it.cover.replace(/"/g, '%22') + '")');
    tone(it.cover, function (t) {
      if (!t) return;
      spine.style.setProperty('--tone', t.bg);
      b.style.setProperty('--tone', t.bg);
      spine.classList.toggle('is-light', t.light);
    });
    b.append(face(it), el('span', 's3-back'), spine, el('span', 's3-edge'), el('span', 's3-top'), el('span', 's3-bottom'));
    return b;
  }

  // A single book standing at an angle (the two reserved books on 책 추가).
  function book(it, H) {
    var wrap = el('span', 's3-solo');
    var d = dims(it, H || 220, 'book');
    wrap.style.cssText = '--w:' + d.w + 'px;--h:' + d.h + 'px;--d:' + d.d + 'px';
    wrap.append(box(it, 'book', ''));
    return wrap;
  }

  function mount(root, items, opts) {
    opts = opts || {};
    var kind = opts.kind || 'book';
    var mark = (window.KID && KID.en ? KID.en.charAt(0) : 'S');
    root.textContent = '';
    root.classList.add('s3');
    root.setAttribute('data-kind', kind);
    var titles = el('div', 's3-titles'); titles.setAttribute('aria-hidden', 'true');
    var track = el('div', 's3-track'); titles.append(track);
    var stage = el('div', 's3-stage'); stage.tabIndex = 0;
    stage.setAttribute('role', 'listbox'); stage.setAttribute('aria-label', opts.label || '책장');
    var row = el('div', 's3-row'); stage.append(row);
    var bar = el('div', 's3-bar');
    var now = el('p', 's3-now');
    var prev = el('button', 's3-step', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', '앞으로');
    var next = el('button', 's3-step', '›'); next.type = 'button'; next.setAttribute('aria-label', '뒤로');
    var nowText = el('span', 's3-now-text');
    now.append(prev, next, nowText);
    var acts = el('div', 's3-acts');
    bar.append(now, acts);
    var detail = el('div', 's3-detail');
    root.append(titles, stage, bar, detail);

    var cur = Math.max(0, Math.min(items.length - 1, opts.start || 0));
    var nodes = [], names = [], sizes = [];

    function layout() {
      var W = stage.clientWidth || root.clientWidth || 800;
      var H = Math.round(Math.max(200, Math.min(kind === 'card' ? 360 : 380, W * (W < 600 ? 0.62 : 0.34), (window.innerHeight || 800) * (kind === 'card' ? 0.44 : 0.5))));
      root.style.setProperty('--stage-h', H + 'px');
      sizes = items.map(function (it) { return dims(it, H, kind); });
      nodes.forEach(function (n, i) {
        var d = sizes[i];
        n.style.setProperty('--w', d.w + 'px'); n.style.setProperty('--h', d.h + 'px'); n.style.setProperty('--d', d.d + 'px');
        n.style.setProperty('--slot', (kind === 'card' ? Math.round(d.w * 0.3) : d.d) + 'px');
      });
      place();
    }

    function place() {
      if (!items.length) return;
      var W = stage.clientWidth, gap = kind === 'card' ? 6 : 4, x = 0, target = 0;
      sizes.forEach(function (d, i) {
        var slot = i === cur ? d.w : (kind === 'card' ? Math.round(d.w * 0.3) : d.d);
        if (i === cur) target = x + slot / 2;
        x += slot + (i === cur ? 28 : gap) + (i === cur - 1 ? 24 : 0);
      });
      row.style.transform = 'translateX(' + Math.round(W / 2 - target) + 'px)';
      var spans = track.children, left = 0, tTarget = 0;
      for (var j = 0; j < spans.length; j++) { if (j === cur) tTarget = left + spans[j].offsetWidth / 2; left += spans[j].offsetWidth; }
      track.style.transform = 'translateX(' + Math.round(titles.clientWidth / 2 - tTarget) + 'px)';
    }

    function go(i, quiet) {
      if (!items.length) return;
      cur = (i + items.length) % items.length;
      nodes.forEach(function (n, k) {
        n.classList.toggle('is-on', k === cur);
        n.classList.toggle('is-left', k < cur);
        n.classList.toggle('is-right', k > cur);
        n.setAttribute('aria-selected', String(k === cur));
        n.tabIndex = -1;
      });
      names.forEach(function (s, k) { s.classList.toggle('is-on', k === cur); });
      var it = items[cur];
      nowText.textContent = '';
      nowText.append(el('b', '', it.title));
      if (it.sub) nowText.append(el('small', '', it.sub));
      acts.textContent = '';
      (opts.actions ? opts.actions(it, cur) : []).forEach(function (a) {
        var b = el(a.href ? 'a' : 'button', 's3-act' + (a.primary ? ' is-primary' : ''), a.text);
        if (a.href) b.href = a.href; else b.type = 'button';
        if (a.disabled) b.disabled = true;
        if (a.onClick) b.addEventListener('click', function (e) { a.onClick(e, it, cur); });
        acts.append(b);
      });
      detail.textContent = '';
      var dn = opts.detail && opts.detail(it, cur);
      if (dn) detail.append(dn);
      detail.hidden = !dn;
      prev.disabled = items.length < 2; next.disabled = items.length < 2;
      place();
      if (!quiet && opts.onActive) opts.onActive(it, cur);
    }

    items.forEach(function (it, i) {
      var n = el('button', 's3-item');
      n.type = 'button'; n.setAttribute('role', 'option');
      n.setAttribute('aria-label', it.title + (it.sub ? ', ' + it.sub : ''));
      if (it.tag) { var t = el('span', 's3-tag' + (it.tagTone ? ' tone-' + it.tagTone : ''), it.tag); n.append(t); }
      if (it.dim) n.classList.add('is-dim');
      n.append(box(it, kind, it.mark != null ? it.mark : mark), el('span', 's3-shadow'));
      n.addEventListener('click', function () {
        if (i !== cur) { go(i); return; }
        if (opts.onOpen) opts.onOpen(it, i);
      });
      row.append(n); nodes.push(n);
      var s = el('span', 's3-name', it.title); track.append(s); names.push(s);
    });

    if (!items.length) {
      root.classList.add('is-empty');
      var empty = el('p', 's3-empty', opts.empty || '아직 비어 있어요.');
      stage.append(empty);
      bar.hidden = true;
      detail.hidden = true;
      return { go: function () {}, active: function () { return null; }, layout: function () {} };
    }

    prev.addEventListener('click', function () { go(cur - 1); });
    next.addEventListener('click', function () { go(cur + 1); });
    stage.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(cur - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(cur + 1); }
      else if ((e.key === 'Enter' || e.key === ' ') && e.target === stage && opts.onOpen) { e.preventDefault(); opts.onOpen(items[cur], cur); }
    });
    // Swipe sideways on a touch screen, or scroll sideways with a trackpad, to move along the shelf.
    var sx = null, sy = 0, moved = false;
    stage.addEventListener('pointerdown', function (e) { sx = e.clientX; sy = e.clientY; moved = false; });
    stage.addEventListener('pointerup', function (e) {
      if (sx == null) return;
      var dx = e.clientX - sx, dy = e.clientY - sy; sx = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { moved = true; var steps = Math.max(1, Math.min(4, Math.round(Math.abs(dx) / 90))); go(cur + (dx < 0 ? steps : -steps)); }
    });
    stage.addEventListener('click', function (e) { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
    // A two-finger swipe on a Mac trackpad moves one book per stroke and stops at either end of the shelf.
    // Every sideways wheel event over the shelf is taken, so the browser never reads it as "go back a page".
    var acc = 0, wheelAt = 0;
    stage.addEventListener('wheel', function (e) {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      var t = Date.now();
      if (t - wheelAt > 300) acc = 0;
      wheelAt = t;
      acc += e.deltaX;
      if (Math.abs(acc) < 50) return;
      var to = Math.max(0, Math.min(items.length - 1, cur + (acc > 0 ? 1 : -1)));
      acc = 0;
      if (to !== cur) go(to);
      wheelAt = t + 220;
    }, { passive: false });

    nodes.forEach(function (n) { n.classList.add('no-anim'); });
    layout();
    go(cur, true);
    requestAnimationFrame(function () { requestAnimationFrame(function () { nodes.forEach(function (n) { n.classList.remove('no-anim'); }); root.classList.add('is-ready'); }); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(layout, 120); });
    return { go: go, active: function () { return items[cur]; }, index: function () { return cur; }, layout: layout };
  }

  window.Shelf3D = { mount: mount, book: book, tone: tone, reduce: reduce };
})();
