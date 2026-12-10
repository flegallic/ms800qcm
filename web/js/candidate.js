(function () {
  const $ = (id) => document.getElementById(id);
  const token = new URLSearchParams(location.search).get('t');
  const state = { info: null, data: null, selected: new Set(), timer: null, deadline: 0, submitting: false, monitoring: false };

  // ─────────────── Utilitaires ───────────────
  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => (s.hidden = s.id !== id));
  }

  function fail(message) {
    $('error-message').textContent = message;
    show('screen-error');
  }

  async function call(path, method = 'GET', body) {
    const res = await fetch(`/api/session/${encodeURIComponent(token)}${path}`, {
      method,
      cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch { /* réponse vide */ }
    if (!res.ok) {
      const err = new Error(data.error || 'Erreur réseau, veuillez réessayer.');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function withRetry(fn, tries = 3) {
    for (let i = 0; ; i++) {
      try { return await fn(); } catch (e) {
        if (e.status || i >= tries - 1) throw e;
        await new Promise((r) => setTimeout(r, 800 * (i + 1)));
      }
    }
  }

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (t.hidden = true), 3500);
  }

  function fmt(ms) {
    const s = Math.ceil(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  // ─────────────── Filigrane (dissuade les photos d'écran) ───────────────
  function watermark(name) {
    const w = $('watermark');
    const label = `${name} · ${new Date().toLocaleDateString('fr-FR')} · ${token.slice(0, 6)}`;
    w.innerHTML = '';
    for (let i = 0; i < 60; i++) {
      const s = document.createElement('span');
      s.textContent = label;
      w.appendChild(s);
    }
  }

  // ─────────────── Surveillance ───────────────
  function report(type) {
    if (!state.monitoring) return;
    fetch(`/api/session/${encodeURIComponent(token)}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type }),
      keepalive: true,
    }).catch(() => {});
  }

  function startMonitoring() {
    if (state.monitoring) return;
    state.monitoring = true;

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) report('hidden');
      else toast('Changement d\'onglet ou de fenêtre détecté — enregistré.');
    });
    window.addEventListener('blur', () => {
      report('blur');
      toast('Sortie de la fenêtre détectée — enregistré.');
    });
    ['copy', 'cut', 'paste', 'contextmenu'].forEach((type) =>
      document.addEventListener(type, (e) => {
        e.preventDefault();
        report(type);
        if (type !== 'contextmenu') toast('Le copier-coller est désactivé pendant le test.');
      })
    );
    document.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (e.key === 'PrintScreen') { report('printscreen'); return; }
      if (e.key === 'F12' || ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c'].includes(k))) {
        e.preventDefault();
        report('devtools');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && ['c', 'x', 'v', 'p', 's', 'u', 'a'].includes(k)) {
        e.preventDefault();
        const shortcut = { c: 'copy', x: 'cut', v: 'paste' }[k];
        if (shortcut) {
          report(shortcut);
          toast('Le copier-coller est désactivé pendant le test.');
        }
      }
    });
    document.addEventListener('fullscreenchange', () => {
      const out = !document.fullscreenElement;
      $('fs-banner').hidden = !out;
      if (out) report('fullscreenExit');
    });
  }

  function enterFullscreen() {
    const el = document.documentElement;
    if (el.requestFullscreen && !document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    }
  }

  // ─────────────── Déroulé ───────────────
  async function init() {
    if (!token) return fail('Lien invalide. Utilisez le lien exact reçu par e-mail.');
    try {
      state.info = await withRetry(() => call(''));
    } catch (e) {
      return fail(e.message);
    }
    const info = state.info;
    if (info.status === 'expired') return fail('Ce lien a expiré. Contactez la personne qui vous l\'a envoyé.');
    if (info.status === 'finished') return show('screen-done');

    $('intro-name').textContent = info.candidateName;
    $('intro-count').textContent = info.total;
    $('intro-duration').textContent = info.maxMinutes;
    watermark(info.candidateName);
    if (info.status === 'in_progress') {
      $('btn-start').textContent = `Reprendre le test (${info.answered}/${info.total} répondues)`;
    }
    $('consent').addEventListener('change', (e) => ($('btn-start').disabled = !e.target.checked));
    $('btn-start').addEventListener('click', start);
    $('btn-submit').addEventListener('click', () => submit(false));
    $('btn-fs').addEventListener('click', enterFullscreen);
    show('screen-intro');
  }

  async function start() {
    $('btn-start').disabled = true;
    enterFullscreen();
    try {
      await withRetry(() => call('/start', 'POST'));
      startMonitoring();
      await loadQuestion();
    } catch (e) {
      fail(e.message);
    }
  }

  async function loadQuestion() {
    const data = await withRetry(() => call('/question'));
    if (data.done) return finish();
    state.data = data;
    state.selected = new Set();
    state.submitting = false;

    $('quiz-progress').textContent = `Question ${data.index + 1} / ${data.total}`;
    $('quiz-status').textContent = '';
    $('btn-submit').disabled = true;
    const box = $('quiz-question');
    box.innerHTML = '';
    box.appendChild(
      QuizRender.renderQuestion(data.question, {
        interactive: true,
        onChange: (sel) => {
          state.selected = sel;
          $('btn-submit').disabled = sel.size === 0;
        },
      })
    );
    show('screen-quiz');
    window.scrollTo(0, 0);

    state.deadline = performance.now() + data.remainingMs;
    clearInterval(state.timer);
    tick();
    state.timer = setInterval(tick, 200);
  }

  function tick() {
    const remaining = Math.max(0, state.deadline - performance.now());
    const total = state.data.timeLimit * 1000;
    $('quiz-timer').textContent = fmt(remaining);
    $('quiz-timer').classList.toggle('warn', remaining < 10000);
    const bar = $('quiz-timebar');
    bar.style.width = `${(remaining / total) * 100}%`;
    bar.classList.toggle('warn', remaining < 10000);
    if (remaining <= 0) submit(true);
  }

  async function submit(auto) {
    if (state.submitting) return;
    state.submitting = true;
    clearInterval(state.timer);
    $('btn-submit').disabled = true;
    $('quiz-status').textContent = auto ? 'Temps écoulé — envoi…' : 'Envoi…';
    try {
      const res = await withRetry(() =>
        call('/answer', 'POST', { questionId: state.data.question.id, selected: [...state.selected] })
      );
      if (res.done) return finish();
      await loadQuestion();
    } catch (e) {
      $('quiz-status').textContent = e.message;
      state.submitting = false;
      setTimeout(() => loadQuestion().catch((err) => fail(err.message)), 1500);
    }
  }

  function finish() {
    clearInterval(state.timer);
    state.monitoring = false;
    $('fs-banner').hidden = true;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    show('screen-done');
  }

  init();
})();
