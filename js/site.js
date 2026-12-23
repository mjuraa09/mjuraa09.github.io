// Site-wide behaviour (moved from inline scripts).

// Reveal sections once the page is ready.
// Starts as soon as the HTML is parsed and the fonts are in (so text doesn't jump),
// instead of waiting for every image, video and animation file ("load").
// Safety nets: at most 1.5s of waiting for fonts, and "load" as a fallback.
(function () {
  let started = false;
  function reveal() {
    if (started) return;
    started = true;
    document.body.classList.add("loaded");
    const sections = document.querySelectorAll('.reveal-section');
    sections.forEach((section, index) => {
      setTimeout(() => {
        section.classList.add('is-visible');
        // Po zakończeniu animacji - usuń filter całkowicie (fix dla backdrop-filter)
        setTimeout(() => {
          section.classList.add('animation-done');
        }, 900);
      }, 150 * index);
    });
  }
  const fontsReady = document.fonts ? document.fonts.ready : Promise.resolve();
  const maxWait = new Promise((resolve) => setTimeout(resolve, 1500));
  const domReady = document.readyState === "loading"
    ? new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve, { once: true }))
    : Promise.resolve();
  domReady.then(() => Promise.race([fontsReady, maxWait])).then(reveal);
  window.addEventListener("load", reveal);
})();

function reducedMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Smooth wheel scrolling (js/smooth-scroll.js + js/vendor/lenis.min.js), loaded from here so no
// page needs its own script tags. Skipped under reduced motion, on touch-first devices (no fine
// pointer), in the visual tests (window.__noSmoothScroll, tests/fixed-activity.js) and for a tab
// opened with ?smooth=0 (remembered for that tab; ?smooth=1 switches it back on), for comparing.
// The two files get the same ?v=<commit> as site.js itself (the deploy stamps only HTML URLs).
(function () {
  const src = document.currentScript && document.currentScript.src;
  const m = src && src.match(/^(.*\/)site\.js(\?[^#]*)?/);
  if (!m) return;
  const base = m[1], version = m[2] || '';
  let off = false;
  try {
    const q = new URLSearchParams(location.search).get('smooth');
    if (q !== null) sessionStorage.setItem('smooth', q === '0' ? '0' : '1');
    off = sessionStorage.getItem('smooth') === '0';
  } catch (e) { /* storage blocked: default (on) */ }
  if (off || window.__noSmoothScroll || reducedMotion() || !matchMedia('(pointer: fine)').matches) return;
  const load = (file, next) => {
    const s = document.createElement('script');
    s.src = base + file + version;
    s.onload = next;
    document.head.appendChild(s);
  };
  load('vendor/lenis.min.js', () => load('smooth-scroll.js'));
})();

// Home page portrait: css/custom.css ("Home hero") keeps its rounded bottom edge inside a low window
// and needs to know how far the page has scrolled to uncover the rest of the photo.
(function () {
  const photo = document.querySelector('.header-title-wrap > .div-block');
  if (!photo) return;
  let last = -1;
  const update = () => {
    const y = Math.min(Math.max(Math.round(window.scrollY), 0), 800);
    if (y !== last) photo.style.setProperty('--page-scroll', (last = y) + 'px');
  };
  // Again in the same frame: Lenis and smoothScrollTo move the page after its scroll event, and one
  // frame late the edge trembles (17px off at a wheel's speed).
  window.addEventListener('scroll', () => { update(); requestAnimationFrame(update); }, { passive: true });
  update();
})();

// One scroll for the whole site: the back-to-top button and the case-study steps.
//
// Only the last screenful is animated. A case study is ~22000px of full-bleed screenshots,
// and animating the whole way means painting all of them in a few hundred milliseconds —
// measured at 117ms and 200ms between frames, which is the stutter you see rather than a
// scroll. Jumping the bulk of the distance and gliding the final stretch costs about two
// screens of painting however far the target is, so every jump runs at the same speed and
// lands the same way. (For reference: Webflow's own anchor scroll takes 472*ln(d+125)-2000
// ms, ~2.4s across a case study, and the browser's native smooth scroll ~1.8s.)
// The braking is the same as the wheel's (Lenis, js/smooth-scroll.js): each moment the page covers
// a fixed share of what is left, so it slows down all the way in and sets down softly, ~1.1 s for
// a screen. GLIDE_RATE is Lenis' lerp * 60 per second: change the two together. The first 120 ms
// ramp up, so it doesn't set off with a jerk. A wheel, a finger, a scroll key or the mouse button
// (scrollbar) cancels it, so the page never fights someone who decided to scroll themselves, and
// a new glide replaces the one under way.
const GLIDE_RATE = 0.12 * 60;
const GLIDE_RAMP = 0.12; // seconds
let stopGlide = null;
function smoothScrollTo(top, done) {
  if (stopGlide) stopGlide();
  const max = document.documentElement.scrollHeight - window.innerHeight;
  top = Math.max(0, Math.min(Math.round(top), max));
  let start = window.scrollY;
  let dist = top - start;
  const finish = () => { if (done) done(); };
  // Drop any momentum Lenis still has from the wheel, or it keeps pulling the page back.
  if (window.__lenis) window.__lenis.scrollTo(window.scrollY, { immediate: true, force: true });
  if (reducedMotion() || Math.abs(dist) < 2) { window.scrollTo(0, top); finish(); return; }
  // Up to a couple of screens the whole way is animated; past that only the last screenful
  // is, and the rest is covered at once.
  const glide = Math.round(window.innerHeight * 1.1);
  let jumped = false;
  if (Math.abs(dist) > window.innerHeight * 2.5) {
    window.scrollTo(0, top - Math.sign(dist) * glide);
    start = window.scrollY;
    dist = top - start;
    jumped = true;
  }
  const keys = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '];
  const events = ['wheel', 'touchstart', 'mousedown', 'keydown'];
  let last = null;
  let t = 0;
  let stopped = false;
  function cleanup() {
    stopped = true;
    stopGlide = null;
    events.forEach((ev) => window.removeEventListener(ev, cancel));
  }
  function cancel(e) {
    if (e && e.type === 'keydown' && !keys.includes(e.key)) return;
    cleanup();
    finish();
  }
  events.forEach((ev) => window.addEventListener(ev, cancel, { passive: true }));
  stopGlide = cancel;
  // After a jump the browser still has a screen of case-study artwork to paint, which on a
  // long page costs over 100ms. Let that frame pass before the clock starts, so the stall
  // lands on a page standing still instead of halfway through the glide.
  let skip = jumped ? 2 : 0;
  function step(now) {
    if (stopped) return;
    if (skip > 0) { skip--; requestAnimationFrame(step); return; }
    // A slow frame holds the glide up instead of making it leap.
    if (last !== null) t += Math.min(now - last, 34) / 1000;
    last = now;
    const ran = t < GLIDE_RAMP ? t * t / (2 * GLIDE_RAMP) : t - GLIDE_RAMP / 2;
    const left = dist * Math.exp(-GLIDE_RATE * ran);
    // Not rounded: on a 2x screen half pixels keep the slow end of it smooth.
    if (Math.abs(left) > 0.5) { window.scrollTo(0, top - left); requestAnimationFrame(step); return; }
    window.scrollTo(0, top);
    cleanup();
    finish();
  }
  requestAnimationFrame(step);
}

// Back to top.
document.addEventListener('DOMContentLoaded', function () {
  document.querySelectorAll('.scroll-top-btn').forEach((btn) => {
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      smoothScrollTo(0);
    });
  });
});

// Case studies: the steps navigation (no-op on other pages).
// Clicking a step scrolls with smoothScrollTo() above instead of Webflow's scroll, whose
// duration grows with the distance (472*ln(d+125)-2000 ms — ~2.7 s from the end of the page
// to the top), and freezes the scrollspy until the scroll settles, so the highlight lands on
// the step you picked rather than flicking through every one it passes.
document.addEventListener('DOMContentLoaded', function () {
  const tabsContainer = document.querySelector('.steps-process');
  const tabs = document.querySelectorAll('.work-bottom-item');
  const sections = document.querySelectorAll('[data-section]');
  if (!tabsContainer || tabs.length === 0 || sections.length === 0) return;

  let currentActive = null;
  let locked = false;
  let unlockTimer = null;

  // Desktop sidebar: one marker on the rail slides to the current step (the CSS draws it
  // from --marker-y / --marker-h, ≥992 only). It appears in place the first time, and jumps
  // without sliding when the list reflows (resize, fonts), so only a step change animates.
  function placeMarker(tab, instant) {
    const list = tabsContainer.getBoundingClientRect();
    const r = tab.getBoundingClientRect();
    if (!r.height) return;
    const first = !tabsContainer.classList.contains('has-marker');
    if (first || instant) tabsContainer.classList.add('marker-instant');
    tabsContainer.style.setProperty('--marker-y', (r.top - list.top + 4) + 'px');
    tabsContainer.style.setProperty('--marker-h', (r.height - 8) + 'px');
    if (first || instant) {
      // Commit the position before transitions return (reading the pseudo-element's own
      // style: WebKit skips it on a plain layout flush and would still slide in from 0).
      void getComputedStyle(tabsContainer, '::before').transform;
      tabsContainer.classList.add('has-marker');
      tabsContainer.classList.remove('marker-instant');
    }
  }
  // Narrow screens: the strip's ends fade out while there is more to scroll that way.
  function updateFades() {
    const max = tabsContainer.scrollWidth - tabsContainer.clientWidth;
    tabsContainer.classList.toggle('fade-start', max > 1 && tabsContainer.scrollLeft > 1);
    tabsContainer.classList.toggle('fade-end', max > 1 && tabsContainer.scrollLeft < max - 1);
  }
  tabsContainer.addEventListener('scroll', updateFades, { passive: true });
  updateFades();
  if (document.fonts) document.fonts.ready.then(updateFades); // labels change width once fonts load

  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      const current = tabsContainer.querySelector('.w--current');
      if (current) placeMarker(current, true);
      updateFades();
    }).observe(tabsContainer);
  }

  function highlight(sectionId) {
    if (sectionId === currentActive) return;
    currentActive = sectionId;
    tabs.forEach((tab) => tab.classList.remove('w--current'));
    const activeTab = document.querySelector(`[data-tab="${sectionId}"]`);
    if (!activeTab) return;
    activeTab.classList.add('w--current');
    placeMarker(activeTab, false);
    // Keep the active step in view in the strip (it scrolls sideways on narrow screens),
    // its label just clear of the 40px fade at the start (the step has 16px of padding).
    const offset = activeTab.getBoundingClientRect().left - tabsContainer.getBoundingClientRect().left + tabsContainer.scrollLeft - 24;
    tabsContainer.scrollTo({ left: offset, behavior: 'smooth' });
  }

  const observer = new IntersectionObserver((entries) => {
    if (locked) return;
    entries.forEach((entry) => {
      if (entry.isIntersecting) highlight(entry.target.getAttribute('data-section'));
    });
  }, { rootMargin: '-30% 0px -60% 0px', threshold: 0 });
  sections.forEach((section) => observer.observe(section));

  // Webflow's anchor scroll is bound on `document`; the navbar's own "close the mobile menu"
  // handler is bound on this .w-nav-menu. Listening here and stopping the event lets the menu
  // still close while Webflow's scroll never runs.
  const menu = tabsContainer.closest('.w-nav-menu') || tabsContainer;
  menu.addEventListener('click', function (e) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest('.work-bottom-item');
    if (!link || !menu.contains(link)) return;
    const hash = link.getAttribute('href') || '';
    const target = hash.startsWith('#') && document.getElementById(hash.slice(1));
    if (!target) return;
    e.preventDefault();
    e.stopPropagation();

    if (stopGlide) stopGlide(); // its landing would unlock the scrollspy under this one
    highlight(target.getAttribute('data-section'));
    locked = true;
    clearTimeout(unlockTimer);
    const unlock = () => { locked = false; };
    // scroll-margin-top on the section keeps it clear of the sticky bars.
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
    smoothScrollTo(target.getBoundingClientRect().top + window.scrollY - margin, () => {
      // Let the observer catch up on the landing before it may overrule the highlight.
      unlockTimer = setTimeout(unlock, 60);
    });
    if (history.pushState) history.pushState(null, '', hash);
  });
});
