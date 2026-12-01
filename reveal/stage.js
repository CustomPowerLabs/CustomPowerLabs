// Board stage: mounts the layer reveal (reveal.js) on every [data-board-stage] block.
// Nothing heavy loads until a stage is near the screen. Until the board is live, and
// whenever it cannot run (no WebGL2, a failed download), the still image stays.
//
// Markup: .board-view holds the still image; each .board-info[data-board] describes one
// board (data-manifest = its folder, data-poster, data-ratio = width / height); buttons
// with [data-board-pick] switch between them. The stylesheet is section 19 of styles.css.

const VERSION = new URL(import.meta.url).search;      // carries the page's ?v= stamp on to reveal.js
const small = () => window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 900;
const saveData = () => !!(navigator.connection && navigator.connection.saveData);

let effect = null;                                    // the reveal module, fetched once
const loadEffect = () => (effect ||= import('./reveal.js' + VERSION));

function setup(stage) {
  const view = stage.querySelector('.board-view');
  const poster = view.querySelector('.board-poster');
  const infos = [...stage.querySelectorAll('.board-info[data-board]')];
  const picks = [...stage.querySelectorAll('[data-board-pick]')];
  const hint = stage.querySelector('.board-hint');
  if (!view || !infos.length) return;

  let current = infos.find((i) => !i.hidden) || infos[0];
  let live = null;        // { reveal, canvas }
  let wanted = false;     // the stage has been near the screen (or the visitor asked for it)
  let token = 0;          // guards against a slow load finishing after a switch

  const state = (name) => {
    view.classList.remove('is-loading', 'is-live', 'is-failed');
    if (name) view.classList.add(name);
  };

  function unmount() {
    token++;
    if (!live) return;
    try { live.reveal.destroy(); } catch (e) { /* already gone */ }
    live.canvas.remove();
    live = null;
  }

  async function mount() {
    if (!('WebGL2RenderingContext' in window)) { state('is-failed'); return; }
    const my = ++token;
    const info = current;
    state('is-loading');
    let mod;
    try { mod = await loadEffect(); } catch (e) { if (my === token) state('is-failed'); return; }
    if (my !== token) return;

    // a fresh canvas each time: a destroyed WebGL context cannot be reused
    const canvas = document.createElement('canvas');
    canvas.className = 'board-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', info.dataset.label || 'Circuit board. Move the pointer over it to look down through its copper layers.');
    view.insertBefore(canvas, poster.nextSibling);

    const lite = small();
    const reveal = mod.mountReveal(canvas, info.dataset.manifest + (lite ? 'manifest-2k.json' : 'manifest.json'), {
      mask: 'black',
      background: stage.dataset.background || null,   // null: a clear canvas, the page shows through
      padding: lite ? 0.05 : Number(stage.dataset.padding || 0.1),
      tilt: lite ? 6 : 9,
    });
    live = { reveal, canvas };
    try {
      await reveal.ready;
    } catch (e) {
      if (my === token) { unmount(); state('is-failed'); }
      return;
    }
    if (my !== token) return;
    state('is-live');
    const touched = () => { stage.classList.add('is-touched'); canvas.removeEventListener('pointermove', touched); };
    canvas.addEventListener('pointermove', touched);
  }

  function show(id) {
    const next = infos.find((i) => i.dataset.board === id);
    if (!next || next === current) return;
    current = next;
    for (const i of infos) i.hidden = i !== next;
    for (const p of picks) p.setAttribute('aria-pressed', String(p.dataset.boardPick === id));
    stage.style.setProperty('--board-ratio', next.dataset.ratio || '1.36');
    stage.classList.remove('is-touched');
    unmount();
    state('');
    if (next.dataset.poster) {
      const p = next.dataset.poster;
      poster.srcset = p.replace(/.webp$/, '-800.webp') + ' 800w, ' + p + ' 1600w';
      poster.src = p;
      poster.alt = next.dataset.posterAlt || '';
    }
    if (wanted) mount();
  }

  for (const p of picks) p.addEventListener('click', () => show(p.dataset.boardPick));
  if (hint && window.matchMedia('(hover: none)').matches) hint.textContent = hint.dataset.touch || hint.textContent;

  const start = () => { if (!wanted) { wanted = true; mount(); } };
  const ask = stage.querySelector('[data-board-load]');
  if (ask) ask.addEventListener('click', () => { ask.hidden = true; start(); });

  if (saveData() && ask) { ask.hidden = false; return; }   // data saver on: wait to be asked
  if (!('IntersectionObserver' in window)) { start(); return; }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { io.disconnect(); start(); }
  }, { rootMargin: '600px 0px' });
  io.observe(view);
}

document.querySelectorAll('[data-board-stage]').forEach(setup);
