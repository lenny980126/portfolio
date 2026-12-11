/*
 * Portfolio analytics → GTM dataLayer
 *
 * Events pushed (all carry view_name; most carry section_name):
 *   virtual_page_view   every view shown (home or one of the 6 case studies), incl. first load
 *   portfolio_click     any link/button click: click_type, click_text, link_url
 *   section_view        a section was on screen for 1s for the first time in this view visit
 *   scroll_depth        25 / 50 / 75 / 90 % of the current view reached
 *   view_engagement     when a view is left or the tab is hidden: engaged_seconds, max_scroll_pct
 *   section_engagement  same moment, one per section with ≥1s on screen: section_seconds
 *   page_exit           tab hidden / page closed: exit_type, last section on screen, seconds
 *
 * Time only counts while the tab is visible. Times are sent as deltas, so a
 * tab that is hidden and shown again never double counts.
 */
(function () {
  'use strict';
  var dl = (window.dataLayer = window.dataLayer || []);
  var push = function (o) { dl.push(o); };
  var STEP = 1000;                       // time accounting tick (ms)
  var SCROLL_MARKS = [25, 50, 75, 90];

  function currentView() {
    var h = decodeURIComponent(location.hash.slice(1));
    var el = h && document.querySelector('[data-view="' + h.replace(/"/g, '') + '"]');
    return el ? h : 'home';
  }
  function viewRoot(v) {
    return v === 'home' ? document.getElementById('home') : document.querySelector('[data-view="' + v + '"]');
  }
  function viewTitle(v) {
    var el = viewRoot(v);
    return v === 'home' ? '메인' : (el && el.getAttribute('data-title')) || v;
  }

  // ---- name every trackable section once -------------------------------
  function slug(t) {
    return t.toLowerCase().replace(/[0-9]/g, '').replace(/&/g, 'and').trim().replace(/\s+/g, '_');
  }
  function nameSections() {
    var home = document.getElementById('home');
    if (home) {
      var hero = home.querySelector('.hero'); if (hero) hero.setAttribute('data-section', 'hero');
      var stats = home.querySelector('.stats'); if (stats) stats.setAttribute('data-section', 'key_numbers');
      ['about', 'experience', 'work', 'projects', 'skills', 'contact'].forEach(function (id) {
        var s = document.getElementById(id); if (s) s.setAttribute('data-section', id);
      });
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-view]'), function (art) {
      var h = art.querySelector('.d-hero'); if (h) h.setAttribute('data-section', 'intro');
      var k = art.querySelector('.kpis'); if (k) k.setAttribute('data-section', 'kpi');
      Array.prototype.forEach.call(art.querySelectorAll('.sec'), function (s) {
        var e = s.querySelector('.d-eyebrow');
        s.setAttribute('data-section', e ? slug(e.textContent) : 'section');
      });
      var n = art.querySelector('.pnav'); if (n) n.setAttribute('data-section', 'project_nav');
    });
  }
  function sectionsOf(v) {
    var root = viewRoot(v);
    return root ? Array.prototype.slice.call(root.querySelectorAll('[data-section]')) : [];
  }
  function sectionOf(el) {
    var s = el && el.closest && el.closest('[data-section]');
    return s ? s.getAttribute('data-section') : '(none)';
  }

  // ---- state for the view on screen -------------------------------------
  var state = null;      // {view, start, engagedMs, sentMs, maxScroll, marks:{}, secMs:{}, secSent:{}, seen:{}, last}
  var sessionMs = 0;

  function startView(v) {
    state = { view: v, engagedMs: 0, sentMs: 0, maxScroll: 0, marks: {}, secMs: {}, secSent: {}, seen: {}, last: '(none)' };
    push({
      event: 'virtual_page_view',
      view_name: v,
      page_title: viewTitle(v),
      page_path: location.pathname + (v === 'home' ? '' : '#' + v),
      page_location: location.origin + location.pathname + (v === 'home' ? '' : '#' + v)
    });
    measureScroll();
  }

  // send what has accumulated since the last flush (deltas only)
  function flush() {
    if (!state) return;
    var dMs = state.engagedMs - state.sentMs;
    if (dMs >= 1000) {
      push({ event: 'view_engagement', view_name: state.view, engaged_seconds: Math.round(dMs / 1000), max_scroll_pct: state.maxScroll });
      state.sentMs = state.engagedMs;
    }
    Object.keys(state.secMs).forEach(function (name) {
      var d = state.secMs[name] - (state.secSent[name] || 0);
      if (d >= 1000) {
        push({ event: 'section_engagement', view_name: state.view, section_name: name, section_seconds: Math.round(d / 1000) });
        state.secSent[name] = state.secMs[name];
      }
    });
  }

  // which sections count as "on screen": at least half of the section, or half of the screen
  function visibleSections() {
    var vh = window.innerHeight, out = [], best = null, bestPx = 0;
    sectionsOf(state.view).forEach(function (s) {
      var r = s.getBoundingClientRect();
      var px = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      if (px <= 0) return;
      if (px >= Math.min(r.height * 0.5, vh * 0.5)) out.push(s.getAttribute('data-section'));
      if (px > bestPx) { bestPx = px; best = s.getAttribute('data-section'); }
    });
    return { list: out, top: best || '(none)' };
  }

  function tick() {
    if (!state || document.visibilityState !== 'visible') return;
    state.engagedMs += STEP; sessionMs += STEP;
    var vis = visibleSections();
    state.last = vis.top;
    vis.list.forEach(function (name) {
      state.secMs[name] = (state.secMs[name] || 0) + STEP;
      if (!state.seen[name] && state.secMs[name] >= 1000) {
        state.seen[name] = true;
        push({ event: 'section_view', view_name: state.view, section_name: name });
      }
    });
  }

  function measureScroll() {
    if (!state) return;
    var doc = document.documentElement;
    var max = Math.max(1, doc.scrollHeight - window.innerHeight);
    var pct = Math.min(100, Math.round((window.scrollY / max) * 100));
    if (doc.scrollHeight <= window.innerHeight + 2) pct = 100;
    if (pct > state.maxScroll) state.maxScroll = pct;
    SCROLL_MARKS.forEach(function (m) {
      if (state.maxScroll >= m && !state.marks[m]) {
        state.marks[m] = true;
        push({ event: 'scroll_depth', view_name: state.view, scroll_pct: m, section_name: visibleSections().top });
      }
    });
  }

  // ---- exits ------------------------------------------------------------
  var exitSent = false;
  function sendExit(type) {
    if (!state || exitSent) return;
    exitSent = true;
    flush();
    push({
      event: 'page_exit',
      exit_type: type,                       // tab_hidden | page_unload
      view_name: state.view,
      section_name: state.last,              // the section most on screen when they left
      max_scroll_pct: state.maxScroll,
      engaged_seconds: Math.round(state.engagedMs / 1000),
      session_seconds: Math.round(sessionMs / 1000)
    });
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') sendExit('tab_hidden');
    else exitSent = false;                   // back on the tab: a later leave counts again
  });
  window.addEventListener('pagehide', function () { sendExit('page_unload'); });

  // ---- view changes (hash routing) --------------------------------------
  window.addEventListener('hashchange', function () {
    var v = currentView();
    if (state && v === state.view) return;   // #about, #work … on the main page are not new views
    flush();
    startView(v);
  });

  // ---- clicks -------------------------------------------------------------
  function clickType(a) {
    if (a.matches('a.card')) return 'project_card';
    if (a.hasAttribute('data-file')) return 'pdf_download';
    var href = a.getAttribute('href') || '';
    if (/^mailto:/i.test(href)) return 'email';
    if (a.closest('.pnav')) return 'project_nav';
    if (a.matches('.back')) return 'back_to_list';
    if (a.matches('.logo') || a.closest('.links')) return 'nav';
    if (/^https?:/i.test(href) && a.host && a.host !== location.host) return 'outbound';
    if (a.matches('.btn')) return 'cta';
    return 'link';
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a, button, .btn');
    if (!a) return;
    var text = (a.querySelector('h3') ? a.querySelector('h3').textContent : (a.innerText || a.textContent || '')).replace(/\s+/g, ' ').trim().slice(0, 100);
    push({
      event: 'portfolio_click',
      click_type: clickType(a),
      click_text: text,
      link_url: a.href || '',
      view_name: state ? state.view : currentView(),
      section_name: sectionOf(a)
    });
  }, true);

  // ---- go ---------------------------------------------------------------
  nameSections();
  startView(currentView());
  setInterval(tick, STEP);
  var scrollQueued = false;
  window.addEventListener('scroll', function () {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(function () { scrollQueued = false; measureScroll(); });
  }, { passive: true });
})();
