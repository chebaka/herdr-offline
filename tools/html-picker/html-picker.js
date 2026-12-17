/*
 * HTML Picker 북마클릿
 *
 * 페이지에서 HTML 요소를 클릭해 고르면, 에이전트에게 붙여넣을 수정 요청문
 * (페이지 위치, 선택자, 요소 HTML, 사용자가 쓴 요청)을 클립보드에 복사한다.
 *
 * - 네트워크 요청 없음 (fetch, XHR, 이미지 로드 등 일절 없음)
 * - 페이지 DOM은 읽기만 하고, 자체 UI는 Shadow DOM 안에 따로 그린다
 * - 다시 실행하면 꺼진다
 *
 * 조작: 마우스를 올리면 강조, 클릭하면 선택, Shift+클릭은 여러 개 선택,
 *       Esc는 취소, 요청 입력창에서 Enter는 복사 (Shift+Enter는 줄바꿈)
 */
(function () {
  'use strict';

  var KEY = '__htmlPickerActive';
  if (window[KEY]) {
    window[KEY].stop();
    return;
  }

  var MAX_HTML = 1500;   // 요소 하나당 HTML 최대 글자 수
  var MAX_TEXT = 160;    // 요소 텍스트 미리보기 최대 글자 수
  var MAX_PICKS = 5;

  var picks = [];
  var hovered = null;
  var mode = 'pick'; // 'pick' | 'prompt'

  // ---------- UI (Shadow DOM) ----------
  var host = document.createElement('div');
  host.setAttribute('data-html-picker', '');
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
  var root = host.attachShadow({ mode: 'open' });
  root.innerHTML =
    '<style>' +
    ':host{all:initial}' +
    '*{box-sizing:border-box;font-family:system-ui,"Malgun Gothic",sans-serif}' +
    '.box{position:fixed;border:2px solid #2563eb;background:rgba(37,99,235,.12);pointer-events:none;display:none;border-radius:2px}' +
    '.picked{position:fixed;border:2px dashed #16a34a;background:rgba(22,163,74,.10);pointer-events:none;border-radius:2px}' +
    '.picked span{position:absolute;top:-18px;left:-2px;background:#16a34a;color:#fff;font-size:11px;padding:1px 5px;border-radius:3px}' +
    '.tag{position:fixed;background:#1e3a8a;color:#fff;font:12px/1.4 ui-monospace,Consolas,monospace;padding:2px 6px;border-radius:3px;pointer-events:none;display:none;max-width:60vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.bar{position:fixed;top:10px;left:50%;transform:translateX(-50%);background:#111827;color:#f9fafb;font-size:13px;padding:7px 14px;border-radius:8px;pointer-events:none;box-shadow:0 4px 14px rgba(0,0,0,.3)}' +
    '.panel{position:fixed;right:16px;bottom:16px;width:min(420px,calc(100vw - 32px));background:#fff;color:#111827;border:1px solid #d1d5db;border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.25);padding:12px;pointer-events:auto;display:none}' +
    '.panel h4{margin:0 0 6px;font-size:13px}' +
    '.panel .list{font:12px/1.5 ui-monospace,Consolas,monospace;color:#374151;max-height:90px;overflow:auto;margin-bottom:8px;word-break:break-all}' +
    '.panel textarea{width:100%;height:72px;resize:vertical;border:1px solid #d1d5db;border-radius:6px;padding:6px;font-size:13px}' +
    '.row{display:flex;gap:6px;justify-content:flex-end;margin-top:8px}' +
    'button{border:1px solid #d1d5db;background:#f9fafb;border-radius:6px;padding:5px 10px;font-size:12px;cursor:pointer}' +
    'button.primary{background:#2563eb;border-color:#2563eb;color:#fff}' +
    '.out{width:100%;height:160px;margin-top:8px;font:11px ui-monospace,Consolas,monospace;display:none}' +
    '</style>' +
    '<div class="box"></div><div class="tag"></div><div class="marks"></div>' +
    '<div class="bar">요소를 클릭하세요 · Shift+클릭: 여러 개 · Esc: 취소</div>' +
    '<div class="panel">' +
    '<h4>선택한 요소</h4><div class="list"></div>' +
    '<textarea placeholder="무엇을 바꿀지 적으세요 (예: 이 버튼 색을 회색으로, 글자 키우기)"></textarea>' +
    '<textarea class="out" readonly></textarea>' +
    '<div class="row"><button data-act="more">요소 추가</button><button data-act="cancel">취소</button><button class="primary" data-act="copy">복사 (Enter)</button></div>' +
    '</div>';

  var $ = function (sel) { return root.querySelector(sel); };
  var box = $('.box'), tag = $('.tag'), marks = $('.marks'), bar = $('.bar');
  var panel = $('.panel'), list = $('.list'), input = $('.panel textarea'), out = $('.out');
  document.documentElement.appendChild(host);

  // ---------- 선택자 만들기 ----------
  function cssEscape(s) {
    return window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/[^a-zA-Z0-9_-]/g, '\\$&');
  }
  function isUnique(sel) {
    try { return document.querySelectorAll(sel).length === 1; } catch (e) { return false; }
  }
  function stableClasses(el) {
    return Array.prototype.filter.call(el.classList || [], function (c) {
      // 상태 클래스나 자동 생성처럼 보이는 클래스는 뺀다
      return c.length < 40 && !/^(active|hover|focus|open|show|selected|is-|has-)/.test(c) && !/\d{4,}/.test(c);
    }).slice(0, 2);
  }
  function step(el) {
    var s = el.tagName.toLowerCase();
    var cls = stableClasses(el);
    if (cls.length) s += '.' + cls.map(cssEscape).join('.');
    var parent = el.parentElement;
    if (parent) {
      // 같은 부모 아래에서 이미 하나로 정해지면 nth-of-type은 붙이지 않는다
      var matching = Array.prototype.filter.call(parent.children, function (c) {
        return c.tagName === el.tagName && cls.every(function (k) { return c.classList.contains(k); });
      });
      if (matching.length > 1) {
        var same = Array.prototype.filter.call(parent.children, function (c) { return c.tagName === el.tagName; });
        s += ':nth-of-type(' + (same.indexOf(el) + 1) + ')';
      }
    }
    return s;
  }
  function selectorFor(el) {
    if (el.id && isUnique('#' + cssEscape(el.id))) return '#' + cssEscape(el.id);
    var parts = [];
    var cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement) {
      if (cur !== el && cur.id && isUnique('#' + cssEscape(cur.id))) {
        parts.unshift('#' + cssEscape(cur.id));
        break;
      }
      parts.unshift(step(cur));
      var sel = parts.join(' > ');
      if (isUnique(sel)) return sel;
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }
  function pathFor(el) {
    var parts = [];
    for (var cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) {
      var s = cur.tagName.toLowerCase();
      if (cur.id) s += '#' + cur.id;
      else if (cur.classList && cur.classList.length) s += '.' + Array.prototype.slice.call(cur.classList, 0, 2).join('.');
      parts.unshift(s);
    }
    return parts.join(' > ');
  }

  // ---------- 요소 정보 ----------
  function clip(s, n) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  function htmlFor(el) {
    var html = el.outerHTML;
    if (html.length <= MAX_HTML) return html;
    // 너무 길면 여는 태그 + 자식 요약 + 닫는 태그
    var open = html.slice(0, html.indexOf('>') + 1);
    var name = el.tagName.toLowerCase();
    var kids = Array.prototype.slice.call(el.children, 0, 8).map(function (c) {
      var o = c.outerHTML;
      return '  ' + (o.length > 160 ? o.slice(0, o.indexOf('>') + 1) + '…</' + c.tagName.toLowerCase() + '>' : o);
    });
    var more = el.children.length > 8 ? '\n  <!-- 자식 요소 ' + (el.children.length - 8) + '개 더 있음 -->' : '';
    return open + '\n' + kids.join('\n') + more + '\n</' + name + '>  <!-- 원본 ' + html.length + '자 중 일부 -->';
  }
  function pageLocation() {
    var href = location.href;
    if (location.protocol === 'file:') {
      try { return decodeURIComponent(location.pathname).replace(/^\/([A-Za-z]:)/, '$1'); } catch (e) { return href; }
    }
    return href;
  }
  function describe(el, i) {
    var r = el.getBoundingClientRect();
    return [
      '요소 ' + (i + 1) + ':',
      '- 선택자: ' + selectorFor(el),
      '- 경로: ' + pathFor(el),
      '- 텍스트: ' + (clip(el.innerText || el.textContent, MAX_TEXT) || '(없음)'),
      '- 화면 위치: x=' + Math.round(r.left) + ', y=' + Math.round(r.top + window.scrollY) + ', ' + Math.round(r.width) + 'x' + Math.round(r.height),
      '- HTML:',
      '```html',
      htmlFor(el),
      '```'
    ].join('\n');
  }
  function buildPrompt(request) {
    return [
      '[HTML 요소 수정 요청]',
      '페이지: ' + pageLocation(),
      '제목: ' + (document.title || '(없음)'),
      '요청: ' + (request.trim() || '(요청 내용을 여기에 적어주세요)'),
      '',
      picks.map(describe).join('\n\n'),
      '',
      '이 페이지의 소스 파일에서 위 요소를 찾아 요청대로 수정해줘. 선택자와 HTML은 브라우저에서 읽은 값이라 소스와 조금 다를 수 있어.'
    ].join('\n');
  }

  // ---------- 그리기 ----------
  function ours(el) { return el === host || (el && el.closest && el.closest('[data-html-picker]')); }
  function place(el) {
    if (!el) { box.style.display = tag.style.display = 'none'; return; }
    var r = el.getBoundingClientRect();
    box.style.cssText += ';display:block;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
    tag.textContent = selectorFor(el) + '  ' + Math.round(r.width) + '×' + Math.round(r.height);
    tag.style.display = 'block';
    tag.style.left = Math.max(0, r.left) + 'px';
    tag.style.top = (r.top > 24 ? r.top - 22 : r.bottom + 4) + 'px';
  }
  function drawMarks() {
    marks.innerHTML = '';
    picks.forEach(function (el, i) {
      var r = el.getBoundingClientRect();
      var m = document.createElement('div');
      m.className = 'picked';
      m.style.cssText = 'left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
      m.innerHTML = '<span>' + (i + 1) + '</span>';
      marks.appendChild(m);
    });
  }
  function showPanel() {
    mode = 'prompt';
    place(null);
    bar.style.display = 'none';
    list.textContent = picks.map(function (el, i) { return (i + 1) + '. ' + selectorFor(el); }).join('\n');
    list.style.whiteSpace = 'pre-wrap';
    panel.style.display = 'block';
    input.focus();
    setTimeout(function () { if (root.activeElement !== input) input.focus(); }, 0);
  }
  function backToPick() {
    mode = 'pick';
    panel.style.display = 'none';
    bar.style.display = 'block';
    bar.textContent = '추가할 요소를 클릭하세요 (' + picks.length + '/' + MAX_PICKS + ') · Esc: 취소';
  }

  // ---------- 복사 ----------
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    (document.body || document.documentElement).appendChild(ta);
    ta.focus();
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }
  function done(msg) {
    stop();
    var t = document.createElement('div');
    t.setAttribute('data-html-picker', '');
    t.textContent = msg;
    t.style.cssText = 'all:initial;position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#16a34a;color:#fff;font:13px system-ui,"Malgun Gothic",sans-serif;padding:8px 14px;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.3)';
    document.documentElement.appendChild(t);
    setTimeout(function () { t.remove(); }, 2500);
  }
  function copy() {
    var text = buildPrompt(input.value);
    window.__htmlPickerLast = text; // 복사가 막힌 환경에서 콘솔로 꺼내 쓸 수 있게
    // 1순위: execCommand (Enter·클릭 직후라 사용자 동작으로 인정된다)
    // 2순위: Clipboard API (응답이 없으면 1.5초 뒤 포기)
    // 둘 다 안 되면 직접 복사할 수 있게 글을 보여준다
    if (fallbackCopy(text)) return done('복사됨 — 에이전트 패인에 붙여넣으세요 (Ctrl+V / Ctrl+Shift+V)');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      var settled = false;
      var timer = setTimeout(function () { if (!settled) { settled = true; showManual(); } }, 1500);
      navigator.clipboard.writeText(text).then(
        function () { if (!settled) { settled = true; clearTimeout(timer); done('복사됨 — 에이전트 패인에 붙여넣으세요'); } },
        function () { if (!settled) { settled = true; clearTimeout(timer); showManual(); } }
      );
    } else {
      showManual();
    }
    function showManual() {
      out.style.display = 'block';
      out.value = text;
      out.focus();
      out.select();
      $('[data-act="copy"]').textContent = '닫기';
      $('[data-act="copy"]').onclick = stop;
    }
  }

  // ---------- 이벤트 ----------
  function onMove(e) {
    if (mode !== 'pick') return;
    var el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || ours(el) || el === document.documentElement) { hovered = null; place(null); return; }
    hovered = el;
    place(el);
  }
  function onClick(e) {
    if (ours(e.target) && mode === 'prompt') return; // 패널 버튼은 그대로
    if (mode !== 'pick') { e.preventDefault(); e.stopPropagation(); return; }
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (!hovered) return;
    if (picks.indexOf(hovered) === -1 && picks.length < MAX_PICKS) picks.push(hovered);
    drawMarks();
    if (e.shiftKey && picks.length < MAX_PICKS) {
      bar.textContent = picks.length + '개 선택됨 · Shift+클릭으로 더 · 그냥 클릭하면 완료';
      return;
    }
    showPanel();
  }
  function swallow(e) {
    if (mode === 'pick' && !ours(e.target)) { e.preventDefault(); e.stopPropagation(); }
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); stop(); return; }
    if (mode === 'prompt' && e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.composedPath()[0] === input) {
      e.preventDefault();
      copy();
    }
  }
  function onScroll() { if (picks.length) drawMarks(); if (mode === 'pick' && hovered) place(hovered); }

  root.addEventListener('click', function (e) {
    var act = e.target && e.target.getAttribute && e.target.getAttribute('data-act');
    if (act === 'copy') copy();
    else if (act === 'cancel') stop();
    else if (act === 'more') { if (picks.length < MAX_PICKS) backToPick(); }
  });

  var opts = { capture: true };
  document.addEventListener('mousemove', onMove, opts);
  document.addEventListener('click', onClick, opts);
  document.addEventListener('mousedown', swallow, opts);
  document.addEventListener('mouseup', swallow, opts);
  document.addEventListener('keydown', onKey, opts);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onScroll);

  function stop() {
    document.removeEventListener('mousemove', onMove, opts);
    document.removeEventListener('click', onClick, opts);
    document.removeEventListener('mousedown', swallow, opts);
    document.removeEventListener('mouseup', swallow, opts);
    document.removeEventListener('keydown', onKey, opts);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onScroll);
    host.remove();
    delete window[KEY];
  }

  window[KEY] = { stop: stop };
})();
