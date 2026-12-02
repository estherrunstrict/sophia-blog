// 읽기 기록을 Google 드라이브에 보관해요. 저장소는 Google Apps Script 웹 앱이에요(scripts/cloud/Code.gs).
// 진행 기록, 노트 사진, 녹음, 카드 그림이 "시몬 책장/기록/<아이>/" 아래에 저장되고, 어느 기기에서든 다시 불러와요.
// 웹 앱 주소는 _config.yml의 kid.cloud(공개), 비밀 키는 기기마다 한 번 ?cloud=<키> 주소로 열어 이 기기에 넣어요.
(function () {
  'use strict';
  var KID = window.KID || {};
  var URL_ = KID.cloud || '';
  var LS = 'cloud-key';
  // ?cloud=<key>: keep the key on this device and take it out of the address bar.
  try {
    var m = location.search.match(/[?&]cloud=([A-Za-z0-9]{16,})/);
    if (m) {
      localStorage.setItem(LS, m[1]);
      var q = location.search.replace(/([?&])cloud=[^&]*&?/, '$1').replace(/[?&]$/, '');
      history.replaceState(null, '', location.pathname + q + location.hash);
    }
  } catch (e) { /* no storage: stays off */ }
  function key() { try { return localStorage.getItem(LS) || ''; } catch (e) { return ''; } }
  function on() { return !!(URL_ && key()); }
  function call(body) {
    body.key = key(); body.kid = KID.key || 'simon';
    // A plain-text POST needs no preflight; Apps Script answers through a redirect that allows any origin.
    return fetch(URL_, { method: 'POST', body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (!j || !j.ok) throw new Error((j && j.error) || 'cloud'); return j; });
  }
  function toB64(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result).split(',')[1] || ''); };
      fr.onerror = function () { reject(fr.error); };
      fr.readAsDataURL(blob);
    });
  }
  function fromB64(data, mime) {
    var bin = atob(data), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime || 'application/octet-stream' });
  }
  var pulled = null, cache = {};
  window.Cloud = {
    on: on,
    hasUrl: function () { return !!URL_; },
    // Saves the key on this device (for the home-screen app, which a link cannot reach) after checking it.
    connect: function (k) {
      k = String(k || '').trim();
      if (!URL_ || !/^[A-Za-z0-9]{16,}$/.test(k)) return Promise.reject(new Error('key'));
      try { localStorage.setItem(LS, k); } catch (e) { return Promise.reject(e); }
      pulled = null;
      return call({ action: 'pull' }).then(function (j) { pulled = Promise.resolve(j); return j; }, function (err) {
        try { localStorage.removeItem(LS); } catch (e) { /* nothing to undo */ }
        throw err;
      });
    },
    // Everything saved so far: {state, files: {path: {id, mime}}, cards: {id: {id}}}. Once per page.
    pull: function (fresh) {
      if (!on()) return Promise.resolve(null);
      if (fresh || !pulled) pulled = call({ action: 'pull' }).catch(function () { pulled = null; return null; });
      return pulled;
    },
    // Reading status without the key (no photos or recordings): every browser shows the same book and shelf.
    status: function () {
      if (!URL_) return Promise.resolve(null);
      return fetch(URL_, { method: 'POST', body: JSON.stringify({ action: 'status', kid: KID.key || 'simon' }) })
        .then(function (r) { return r.json(); }).then(function (j) { return j && j.ok ? j : null; }).catch(function () { return null; });
    },
    pushState: function (state) { return call({ action: 'state', state: state }); },
    pushFile: function (path, blob) {
      return toB64(blob).then(function (data) { return call({ action: 'file', path: path, mime: blob.type || 'application/octet-stream', data: data }); });
    },
    pushCards: function (list) { return list && list.length ? call({ action: 'cards', cards: list }) : Promise.resolve(null); },
    // A saved photo or recording as a Blob, or null.
    file: function (path) {
      return this.pull().then(function (p) {
        var f = p && p.files && p.files[path];
        if (!f) return null;
        if (cache[f.id]) return cache[f.id];
        return (cache[f.id] = call({ action: 'get', id: f.id }).then(function (j) { return fromB64(j.data, j.mime); }).catch(function () { delete cache[f.id]; return null; }));
      });
    },
    // The Drive copy of a card picture (public link), or ''.
    cardUrl: function (cards, id, big) {
      var c = cards && (cards[id + (big ? '' : ':s')] || cards[id] || cards[id + ':s']);
      return c ? 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(c.id) + '&sz=w' + (big ? 800 : 300) : '';
    }
  };
})();
