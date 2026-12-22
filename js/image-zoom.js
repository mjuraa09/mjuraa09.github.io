// Case studies: a round button in the corner of every image, video and GIF opens it full screen.
// Styles: "Image zoom" at the end of css/case-alt.css. Without this file the page is as before.
//
// Two sizes in the viewer: the whole image fitted to the screen, and "actual size" (the 1800px
// export pixel for pixel; a video or GIF at its own width), panned by dragging, scrolling or the
// arrow keys. A click on the image or the magnifier switches between them; Esc, the X or a click
// beside the image closes it.
// A video is not copied: the element itself moves into the viewer and back, so it plays on without
// a second download. A still of its frame (<canvas>) holds its place on the page meanwhile.
// No button: header videos (not in a .project-image) and anything marked data-no-zoom.
document.addEventListener('DOMContentLoaded', function () {
  if (!document.body.classList.contains('case-alt') || typeof HTMLDialogElement !== 'function') return;

  const FULL = 1800;       // width of the largest export; the SVGs (vector) are shown at it too
  const MAX_STEP = 3.5;    // on a phone, zoom no further than this many times the fitted size
  const DURATION = 320;
  const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';   // --case-ease
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  // Nucleo UI outline, 18px: arrows-expand, magnifier-plus / -minus, xmark.
  const icon = (d) => '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" ' +
    'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const EXPAND = icon('<path d="M7 2.75H2.75V7M2.75 2.75 7 7M11 15.25h4.25V11M15.25 15.25 11 11M11 2.75h4.25V7M15.25 2.75 11 7M7 15.25H2.75V11M2.75 15.25 7 11"/>');
  const LENS = icon('<circle cx="7.75" cy="7.75" r="5.5"/><path d="M15.75 15.75l-4.111-4.111M10.25 7.75h-5"/><path class="img-zoom-plus" d="M7.75 5.25v5"/>');
  const CLOSE = icon('<path d="M14 4 4 14M4 4l10 10"/>');

  const images = Array.from(document.querySelectorAll('.project-image')).map((box) => ({
    box: box,
    img: box.querySelector('img.hero-image, video.media, img.media:not([data-no-zoom])'),
  })).filter((x) => x.img);
  if (!images.length) return;

  let dialog, stage, frame, caption, toggle, closeBtn;
  let source = null;       // the image on the page the viewer was opened from (for a video, its stand-in)
  let video = null;        // the page's video while it is in the viewer
  let own = null;          // a video or GIF: its file's width is the actual size, not FULL
  let opener = null;       // its button: gets the focus back (Safari doesn't focus a clicked button itself)
  let ratio = 4 / 3;
  let zoomed = false;
  let closing = false;

  function label(box) {
    const item = box.closest('.img-description');
    const text = item && item.querySelector('.work-info-text');
    if (text && text.textContent.trim()) return text.textContent.trim();
    const section = box.closest('[data-section]');
    const title = section && section.querySelector('h1, h2, h3');
    return title ? title.textContent.trim() : '';
  }

  images.forEach(({ box, img }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'img-zoom-open';
    const name = label(box);
    btn.setAttribute('aria-label', 'View full screen' + (name ? ': ' + name : ''));
    btn.innerHTML = EXPAND;
    btn.addEventListener('click', () => open(img, name, btn));
    box.classList.add('has-zoom');
    box.appendChild(btn);
  });

  function build() {
    dialog = document.createElement('dialog');
    dialog.className = 'img-zoom';
    dialog.setAttribute('data-lenis-prevent', '');   // the wheel pans the image, not the page
    dialog.innerHTML =
      '<div class="img-zoom-stage"><div class="img-zoom-frame"></div></div>' +
      '<div class="img-zoom-bar"><p class="img-zoom-caption"></p>' +
      '<button type="button" class="img-zoom-btn" data-zoom-toggle>' + LENS + '</button>' +
      '<button type="button" class="img-zoom-btn" data-zoom-close aria-label="Close">' + CLOSE + '</button></div>';
    document.body.appendChild(dialog);
    stage = dialog.querySelector('.img-zoom-stage');
    frame = dialog.querySelector('.img-zoom-frame');
    caption = dialog.querySelector('.img-zoom-caption');
    toggle = dialog.querySelector('[data-zoom-toggle]');
    closeBtn = dialog.querySelector('[data-zoom-close]');

    closeBtn.addEventListener('click', close);
    toggle.addEventListener('click', () => setZoom(!zoomed));
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    dialog.addEventListener('close', unlock);   // also when the browser closes it by itself
    window.addEventListener('resize', () => { if (dialog.open && !closing) layout(); });
    dialog.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!step) return;
      e.preventDefault();
      stage.scrollBy({ left: step[0] * 120, top: step[1] * 120, behavior: reduced.matches ? 'auto' : 'smooth' });
    });

    // Mouse: drag to pan; a press that didn't move is a click. Touch scrolls the stage natively.
    let drag = null;
    let moved = false;
    stage.addEventListener('pointerdown', (e) => {
      moved = false;
      if (e.pointerType !== 'mouse' || e.button !== 0 || !zoomed) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop };
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved) { moved = true; stage.setPointerCapture(drag.id); stage.classList.add('is-dragging'); }
      stage.scrollLeft = drag.left - dx;
      stage.scrollTop = drag.top - dy;
    });
    const drop = () => { drag = null; stage.classList.remove('is-dragging'); };
    stage.addEventListener('pointerup', drop);
    stage.addEventListener('pointercancel', drop);
    stage.addEventListener('dragstart', (e) => e.preventDefault());
    stage.addEventListener('click', (e) => {
      if (moved) { moved = false; return; }
      if (!frame.contains(e.target)) { close(); return; }
      if (!toggle.hidden) setZoom(!zoomed, e);
    });
  }

  function sizes() {
    const css = getComputedStyle(stage);
    const w = stage.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    const h = stage.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
    const max = (own && (own.videoWidth || own.naturalWidth)) || FULL;
    const fit = Math.min(w, h * ratio, max);
    return { fit: fit, full: Math.min(max, fit * MAX_STEP) };
  }

  function layout() {
    const s = sizes();
    toggle.hidden = s.full < s.fit * 1.15;   // a big screen already shows it at (nearly) full size
    if (toggle.hidden) zoomed = false;
    frame.style.width = Math.round(zoomed ? s.full : s.fit) + 'px';
    dialog.classList.toggle('is-zoomed', zoomed);
    dialog.classList.toggle('can-zoom', !toggle.hidden);
    toggle.setAttribute('aria-label', zoomed ? 'Fit to screen' : 'Actual size');
  }

  // Play the frame from an older box on screen to where it is now.
  function play(from, to, options) {
    if (reduced.matches || !frame.animate) return null;
    const pose = (r) => 'translate(' + (r.left - to.left) + 'px,' + (r.top - to.top) + 'px) scale(' + r.width / to.width + ')';
    return frame.animate(
      options && options.reverse ? [{ transform: 'none' }, { transform: pose(from) }] : [{ transform: pose(from) }, { transform: 'none' }],
      { duration: DURATION, easing: EASE, fill: options && options.reverse ? 'forwards' : 'none' });
  }

  function setZoom(on, point) {
    const before = frame.getBoundingClientRect();
    zoomed = on;
    layout();
    // Keep the clicked spot under the pointer; from the button, the middle of the image.
    const now = frame.getBoundingClientRect();
    const x = point ? point.clientX : before.left + before.width / 2;
    const y = point ? point.clientY : before.top + before.height / 2;
    const k = now.width / before.width;
    stage.scrollLeft += now.left + (x - before.left) * k - x;
    stage.scrollTop += now.top + (y - before.top) * k - y;
    play(before, frame.getBoundingClientRect());
  }

  function open(img, name, btn) {
    if (!dialog) build();
    if (dialog.open) return;
    source = img;
    opener = btn;
    zoomed = false;
    closing = false;
    own = img.matches('.media') ? img : null;
    const from = img.getBoundingClientRect();
    const w = img.videoWidth || img.naturalWidth || Number(img.getAttribute('width')) || 4;
    const h = img.videoHeight || img.naturalHeight || Number(img.getAttribute('height')) || 3;
    ratio = w / h;
    frame.style.aspectRatio = w + ' / ' + h;
    if (img.matches('video')) takeVideo(img); else copyImage(img, name);
    frame.getAnimations().forEach((a) => a.cancel());
    caption.textContent = name;
    dialog.setAttribute('aria-label', name || 'Image');

    lock();
    dialog.classList.remove('is-closing');
    dialog.showModal();
    layout();
    closeBtn.focus({ preventScroll: true });
    play(from, frame.getBoundingClientRect());
  }

  function copyImage(img, name) {
    // The copy already on the page shows at once, the 1800px one covers it when it arrives.
    const picture = img.closest('picture');
    const copy = (picture || img).cloneNode(true);
    const big = copy.matches('img') ? copy : copy.querySelector('img');
    copy.querySelectorAll('source').forEach((s) => { s.sizes = FULL + 'px'; });
    if (big.srcset) big.sizes = FULL + 'px';
    big.loading = 'eager';
    big.className = '';
    big.alt = img.alt || name;
    frame.style.backgroundImage = 'url("' + (img.currentSrc || img.src) + '")';
    frame.replaceChildren(copy);
  }

  // Moved within one task the video doesn't even pause; play() is for a phone that blocked autoplay.
  function takeVideo(el) {
    video = el;
    source = document.createElement('canvas');
    source.className = el.className;
    source.setAttribute('aria-hidden', 'true');
    source.width = el.videoWidth || 4;
    source.height = el.videoHeight || 3;
    if (el.poster) source.style.background = 'url("' + el.poster + '") center / cover';
    still();
    el.replaceWith(source);
    frame.replaceChildren(el);
    resume();
  }
  function returnVideo() {
    if (!video) return;
    source.replaceWith(video);
    resume();
    video = null;
  }
  function still() {
    if (video.readyState >= 2) source.getContext('2d').drawImage(video, 0, 0, source.width, source.height);
  }
  function resume() {
    const started = video.play();
    if (started) started.catch(() => {});
  }

  function close() {
    if (closing || !dialog.open) return;
    closing = true;
    if (video) still();   // the page shows the frame the video has reached, not the one it left at
    const r = source.getBoundingClientRect();
    const onScreen = r.width && r.bottom > 0 && r.top < window.innerHeight;
    const back = onScreen && play(r, frame.getBoundingClientRect(), { reverse: true });
    dialog.classList.add('is-closing');
    const end = () => { returnVideo(); if (dialog.open) dialog.close(); };
    if (reduced.matches) end();
    else if (back) back.finished.then(end, end);
    else setTimeout(end, 200);
  }

  // The page behind stays put (and doesn't shift where scrollbars take up room).
  function lock() {
    const bar = window.innerWidth - document.documentElement.clientWidth;
    document.documentElement.style.setProperty('--zoom-scrollbar', bar + 'px');
    document.documentElement.classList.add('zoom-open');
    if (window.__lenis) window.__lenis.stop();
  }
  function unlock() {
    closing = false;
    document.documentElement.classList.remove('zoom-open');
    if (window.__lenis) window.__lenis.start();
    returnVideo();
    frame.replaceChildren();
    frame.style.backgroundImage = '';
    if (opener) opener.focus({ preventScroll: true });
  }
});
