(function () {
  const $ = (id) => document.getElementById(id);
  const { renderQuestion } = window.QuizRender;
  const state = { questions: [], sessions: [], editing: null, draft: null };

  const EVENT_LABELS = {
    blur: 'Perte de focus de la fenêtre',
    hidden: 'Onglet / fenêtre masqué',
    copy: 'Tentative de copie',
    cut: 'Tentative de couper',
    paste: 'Tentative de collage',
    contextmenu: 'Clic droit',
    fullscreenExit: 'Sortie du plein écran',
    devtools: 'Ouverture outils développeur',
    printscreen: "Touche capture d'écran",
  };
  const STATUS = {
    pending: ['En attente', 'badge-grey'],
    in_progress: ['En cours', 'badge-blue'],
    finished: ['Terminé', 'badge-green'],
    expired: ['Expiré', 'badge-red'],
  };

  // ─────────────── Utilitaires ───────────────
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
  const linkFor = (token) => `${location.origin}/?t=${encodeURIComponent(token)}`;

  async function api(path, method = 'GET', body) {
    const res = await fetch(`/api/manage${path}`, {
      method,
      cache: 'no-store',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const isJson = (res.headers.get('content-type') || '').includes('json');
    if (!isJson) {
      // Session expirée : SWA redirige vers la page de connexion.
      if (res.redirected || res.status === 401) location.reload();
      throw new Error(`Erreur ${res.status}`);
    }
    const data = await res.json();
    if (!res.ok) {
      const err = new Error(data.error || `Erreur ${res.status}`);
      err.details = data.details;
      throw err;
    }
    return data;
  }

  function toast(msg, isError) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.toggle('toast-error', !!isError);
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (t.hidden = true), 3500);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('Lien copié dans le presse-papiers');
    } catch {
      prompt('Copiez le lien :', text);
    }
  }

  // ─────────────── Onglets ───────────────
  document.querySelectorAll('.tab').forEach((btn) =>
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-panel').forEach((p) => (p.hidden = p.id !== `tab-${btn.dataset.tab}`));
      if (btn.dataset.tab === 'candidates') loadSessions();
    })
  );

  // ═══════════════════════════ QUESTIONS ═══════════════════════════
  function categories() {
    return [...new Set(state.questions.map((q) => q.category))].sort((a, b) => a.localeCompare(b, 'fr'));
  }

  async function loadQuestions() {
    state.questions = await api('/questions');
    renderQuestions();
    renderCategoryControls();
  }

  function renderCategoryControls() {
    const cats = categories();
    const sel = $('q-filter-cat');
    const current = sel.value;
    sel.innerHTML = '<option value="">Toutes les catégories</option>' + cats.map((c) => `<option>${esc(c)}</option>`).join('');
    sel.value = cats.includes(current) ? current : '';
    $('cat-list').innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join('');

    const checked = new Set([...document.querySelectorAll('#session-cats input:checked')].map((i) => i.value));
    $('session-cats').innerHTML = cats
      .map((c) => {
        const n = state.questions.filter((q) => q.active && q.category === c).length;
        return `<label class="chip"><input type="checkbox" value="${esc(c)}" ${checked.has(c) ? 'checked' : ''}> ${esc(c)} <span class="muted">(${n})</span></label>`;
      })
      .join('') || '<span class="muted">Aucune question active.</span>';
    updatePoolInfo();
    $('count-questions').textContent = state.questions.length || '';
  }

  function updatePoolInfo() {
    const cats = [...document.querySelectorAll('#session-cats input:checked')].map((i) => i.value);
    const pool = state.questions.filter((q) => q.active && (!cats.length || cats.includes(q.category)));
    const count = parseInt(document.querySelector('#session-form [name=count]').value, 10) || 0;
    const picked = Math.min(count, pool.length);
    const seconds = pool.length ? Math.round((pool.reduce((a, q) => a + q.timeLimit, 0) / pool.length) * picked) : 0;
    $('session-pool').textContent = pool.length
      ? `${picked} question(s) tirée(s) au hasard parmi ${pool.length} · durée max. ≈ ${Math.ceil(seconds / 60)} min`
      : 'Aucune question active dans cette sélection.';
  }

  function renderQuestions() {
    const search = $('q-search').value.trim().toLowerCase();
    const cat = $('q-filter-cat').value;
    const rows = state.questions.filter(
      (q) => (!cat || q.category === cat) && (!search || (q.text + ' ' + q.code + ' ' + q.options.join(' ')).toLowerCase().includes(search))
    );
    $('q-empty').hidden = state.questions.length > 0;
    $('q-table').closest('.table-wrap').hidden = state.questions.length === 0;
    $('q-table').querySelector('tbody').innerHTML =
      rows
        .map(
          (q) => `
      <tr class="${q.active ? '' : 'row-inactive'}">
        <td class="cell-text"><a href="#" data-action="edit" data-id="${q.id}">${esc(q.text.length > 110 ? q.text.slice(0, 110) + '…' : q.text)}</a>
          ${q.code ? '<span class="tag">code</span>' : ''}</td>
        <td><span class="tag">${esc(q.category)}</span> <span class="muted small">${esc(q.difficulty)}</span></td>
        <td>${q.type === 'multiple' ? 'Multiple' : 'Unique'}</td>
        <td>${q.timeLimit}s</td>
        <td>${q.points}</td>
        <td><label class="switch"><input type="checkbox" data-action="toggle" data-id="${q.id}" ${q.active ? 'checked' : ''}><span></span></label></td>
        <td class="actions">
          <button class="btn btn-ghost btn-small" data-action="edit" data-id="${q.id}">Modifier</button>
          <button class="btn btn-ghost btn-small" data-action="duplicate" data-id="${q.id}">Dupliquer</button>
          <button class="btn btn-ghost btn-small btn-danger" data-action="delete" data-id="${q.id}">Supprimer</button>
        </td>
      </tr>`
        )
        .join('') || `<tr><td colspan="7" class="muted pad">Aucune question ne correspond.</td></tr>`;
  }

  $('q-search').addEventListener('input', renderQuestions);
  $('q-filter-cat').addEventListener('change', renderQuestions);
  $('btn-new-question').addEventListener('click', () => openEditor(null));
  document.querySelector('[data-action="new-question"]').addEventListener('click', () => openEditor(null));

  $('q-table').addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.dataset.action === 'toggle') return;
    e.preventDefault();
    const q = state.questions.find((x) => x.id === el.dataset.id);
    if (!q) return;
    if (el.dataset.action === 'edit') openEditor(q);
    if (el.dataset.action === 'duplicate') openEditor({ ...q, id: null, text: q.text + ' (copie)' });
    if (el.dataset.action === 'delete') {
      if (!confirm(`Supprimer définitivement cette question ?\n\n« ${q.text.slice(0, 120)} »`)) return;
      try {
        await api(`/questions/${q.id}`, 'DELETE');
        toast('Question supprimée');
        loadQuestions();
      } catch (err) { toast(err.message, true); }
    }
  });

  $('q-table').addEventListener('change', async (e) => {
    if (e.target.dataset.action !== 'toggle') return;
    const q = state.questions.find((x) => x.id === e.target.dataset.id);
    try {
      await api(`/questions/${q.id}`, 'PUT', { ...q, active: e.target.checked });
      q.active = e.target.checked;
      renderQuestions();
      renderCategoryControls();
    } catch (err) {
      e.target.checked = !e.target.checked;
      toast(err.message, true);
    }
  });

  // ─────────────── Éditeur ───────────────
  const form = $('q-form');
  const field = (n) => form.elements[n];

  function openEditor(q) {
    state.editing = q && q.id ? q.id : null;
    const lastCat = $('q-filter-cat').value || (state.questions.at(-1) || {}).category || '';
    state.draft = q
      ? {
          text: q.text, code: q.code, codeLang: q.codeLang, type: q.type,
          options: q.options.map((t, i) => ({ text: t, correct: q.correct.includes(i) })),
          category: q.category, difficulty: q.difficulty, timeLimit: q.timeLimit, points: q.points, active: q.active,
        }
      : {
          text: '', code: '', codeLang: '', type: 'single',
          options: [{ text: '', correct: true }, { text: '', correct: false }, { text: '', correct: false }, { text: '', correct: false }],
          category: lastCat, difficulty: 'moyen', timeLimit: 60, points: 1, active: true,
        };
    const d = state.draft;
    $('q-form-title').textContent = state.editing ? 'Modifier la question' : 'Nouvelle question';
    ['text', 'code', 'codeLang', 'type', 'category', 'difficulty', 'timeLimit', 'points'].forEach((k) => (field(k).value = d[k]));
    field('active').checked = d.active;
    $('q-form-error').hidden = true;
    renderOptionsEditor();
    renderPreview();
    $('dlg-question').showModal();
    field('text').focus();
  }

  function renderOptionsEditor() {
    const d = state.draft;
    const box = $('q-options');
    box.innerHTML = '';
    d.options.forEach((o, i) => {
      const row = document.createElement('div');
      row.className = 'option-row' + (o.correct ? ' is-correct' : '');
      row.innerHTML = `
        <label class="opt-correct" title="Bonne réponse"><input type="${d.type === 'multiple' ? 'checkbox' : 'radio'}" name="correct" ${o.correct ? 'checked' : ''}><span>${'ABCDEFGHIJ'[i]}</span></label>
        <input type="text" class="opt-input" maxlength="1000" placeholder="Réponse ${'ABCDEFGHIJ'[i]}">
        <button type="button" class="btn btn-ghost btn-small" title="Monter" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="btn btn-ghost btn-small btn-danger" title="Supprimer" ${d.options.length <= 2 ? 'disabled' : ''}>✕</button>`;
      const [check, text, up, del] = [row.querySelector('input[name=correct]'), row.querySelector('.opt-input'), ...row.querySelectorAll('button')];
      text.value = o.text;
      text.addEventListener('input', () => { o.text = text.value; renderPreview(); });
      check.addEventListener('change', () => {
        if (d.type === 'single') d.options.forEach((x) => (x.correct = false));
        o.correct = check.checked;
        renderOptionsEditor();
        renderPreview();
      });
      up.addEventListener('click', () => {
        [d.options[i - 1], d.options[i]] = [d.options[i], d.options[i - 1]];
        renderOptionsEditor();
        renderPreview();
      });
      del.addEventListener('click', () => {
        d.options.splice(i, 1);
        renderOptionsEditor();
        renderPreview();
      });
      box.appendChild(row);
    });
    $('btn-add-option').disabled = d.options.length >= 10;
  }

  function renderPreview() {
    const d = state.draft;
    const box = $('preview-question');
    box.innerHTML = '';
    const showAnswers = $('preview-show-answers').checked;
    box.appendChild(
      renderQuestion(
        { text: d.text, code: d.code, codeLang: d.codeLang, type: d.type, options: d.options.map((o) => o.text) },
        { interactive: !showAnswers, correct: showAnswers ? d.options.map((o, i) => (o.correct ? i : -1)).filter((i) => i >= 0) : null, name: 'preview' }
      )
    );
    const t = parseInt(d.timeLimit, 10) || 0;
    $('preview-timer').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }

  // Empêche "Entrée" dans un champ de fermer la fenêtre.
  form.addEventListener('submit', (e) => {
    if (!e.submitter || e.submitter.value !== 'cancel') e.preventDefault();
  });

  const DRAFT_FIELDS = ['text', 'code', 'codeLang', 'type', 'category', 'difficulty', 'timeLimit', 'points', 'active'];
  form.addEventListener('input', (e) => {
    const n = e.target.name;
    if (!state.draft || !DRAFT_FIELDS.includes(n)) return;
    if (n === 'active') state.draft.active = e.target.checked;
    else state.draft[n] = e.target.value;
    if (n === 'type') {
      if (state.draft.type === 'single') {
        let found = false;
        state.draft.options.forEach((o) => { if (o.correct && !found) found = true; else o.correct = false; });
      }
      renderOptionsEditor();
    }
    renderPreview();
  });
  $('preview-show-answers').addEventListener('change', renderPreview);
  $('btn-add-option').addEventListener('click', () => {
    state.draft.options.push({ text: '', correct: false });
    renderOptionsEditor();
    renderPreview();
    [...document.querySelectorAll('#q-options .opt-input')].at(-1).focus();
  });

  $('btn-save-question').addEventListener('click', async () => {
    const d = state.draft;
    const errors = [];
    if (!d.text.trim()) errors.push("L'énoncé est obligatoire");
    if (d.options.some((o) => !o.text.trim())) errors.push('Une réponse est vide');
    if (!d.options.some((o) => o.correct)) errors.push('Cochez au moins une bonne réponse');
    const err = $('q-form-error');
    if (errors.length) {
      err.textContent = errors.join(' · ');
      err.hidden = false;
      return;
    }
    const payload = { ...d, timeLimit: parseInt(d.timeLimit, 10), points: parseInt(d.points, 10) };
    const btn = $('btn-save-question');
    btn.disabled = true;
    try {
      if (state.editing) await api(`/questions/${state.editing}`, 'PUT', payload);
      else await api('/questions', 'POST', payload);
      $('dlg-question').close();
      toast(state.editing ? 'Question mise à jour' : 'Question ajoutée');
      await loadQuestions();
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  // ─────────────── Import / export ───────────────
  $('btn-import').addEventListener('click', () => {
    $('import-text').value = '';
    $('import-file').value = '';
    $('import-error').hidden = true;
    $('dlg-import').showModal();
  });
  $('import-file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (f) $('import-text').value = await f.text();
  });
  $('btn-do-import').addEventListener('click', async () => {
    const err = $('import-error');
    err.hidden = true;
    let data;
    try {
      data = JSON.parse($('import-text').value);
    } catch {
      err.textContent = "Le contenu n'est pas un JSON valide.";
      err.hidden = false;
      return;
    }
    try {
      const res = await api('/import', 'POST', data);
      $('dlg-import').close();
      toast(`${res.imported} question(s) importée(s)`);
      loadQuestions();
    } catch (e) {
      err.innerHTML = esc(e.message) + (e.details ? '<ul>' + e.details.slice(0, 15).map((d) => `<li>${esc(d)}</li>`).join('') + '</ul>' : '');
      err.hidden = false;
    }
  });
  $('btn-export').addEventListener('click', () => {
    const out = state.questions.map((q) => ({
      text: q.text, code: q.code || undefined, codeLang: q.codeLang || undefined, type: q.type,
      options: q.options.map((t, i) => (q.correct.includes(i) ? { text: t, correct: true } : { text: t })),
      category: q.category, difficulty: q.difficulty, timeLimit: q.timeLimit, points: q.points, active: q.active,
    }));
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `questions-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // ═══════════════════════════ CANDIDATS ═══════════════════════════
  $('session-cats').addEventListener('change', updatePoolInfo);
  document.querySelector('#session-form [name=count]').addEventListener('input', updatePoolInfo);

  $('session-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const s = await api('/sessions', 'POST', {
        candidateName: f.candidateName.value,
        candidateEmail: f.candidateEmail.value,
        count: f.count.value,
        validityDays: f.validityDays.value,
        shuffleOptions: f.shuffleOptions.checked,
        categories: [...document.querySelectorAll('#session-cats input:checked')].map((i) => i.value),
      });
      const url = linkFor(s.token);
      $('link-name').textContent = s.candidateName;
      $('link-url').value = url;
      $('link-expires').textContent = fmtDate(s.expiresAt);
      const body = `Bonjour ${s.candidateName},\n\nVoici le lien vers votre test technique (${s.total} questions) :\n${url}\n\nCe lien est personnel et valable jusqu'au ${fmtDate(s.expiresAt)}. Prévoyez un moment au calme : une fois démarré, le test doit être terminé.\n\nBonne chance !`;
      $('link-mailto').href = `mailto:${encodeURIComponent(s.candidateEmail || '')}?subject=${encodeURIComponent('Votre test technique')}&body=${encodeURIComponent(body)}`;
      $('dlg-link').showModal();
      f.candidateName.value = '';
      f.candidateEmail.value = '';
      loadSessions();
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });
  $('btn-copy-link').addEventListener('click', () => copy($('link-url').value));
  $('btn-refresh').addEventListener('click', () => loadSessions());

  async function loadSessions() {
    try {
      state.sessions = await api('/sessions');
    } catch (e) {
      return toast(e.message, true);
    }
    $('count-candidates').textContent = state.sessions.length || '';
    $('s-empty').hidden = state.sessions.length > 0;
    $('s-table').querySelector('tbody').innerHTML = state.sessions
      .map((s) => {
        const [label, cls] = STATUS[s.status] || [s.status, 'badge-grey'];
        const pct = s.maxScore ? Math.round((s.score / s.maxScore) * 100) : null;
        const progress = s.status === 'in_progress' ? ` <span class="muted small">${s.answered}/${s.total}</span>` : '';
        return `<tr>
          <td><strong>${esc(s.candidateName)}</strong><div class="muted small">${esc(s.candidateEmail)}</div></td>
          <td>${fmtDate(s.createdAt)}</td>
          <td><span class="badge ${cls}">${label}</span>${progress}</td>
          <td>${pct === null ? '—' : `<strong>${s.score}/${s.maxScore}</strong> <span class="score ${pct >= 70 ? 'good' : pct >= 50 ? 'mid' : 'bad'}">${pct}%</span>`}</td>
          <td>${s.alerts ? `<span class="badge badge-red">${s.alerts}</span>` : '<span class="muted">0</span>'}</td>
          <td class="actions">
            ${s.status === 'pending' || s.status === 'in_progress' ? `<button class="btn btn-ghost btn-small" data-action="copy" data-token="${s.token}">Copier le lien</button>` : ''}
            <button class="btn btn-ghost btn-small" data-action="detail" data-token="${s.token}">Détails</button>
            <button class="btn btn-ghost btn-small btn-danger" data-action="delete" data-token="${s.token}">Supprimer</button>
          </td></tr>`;
      })
      .join('');
  }

  $('s-table').addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const s = state.sessions.find((x) => x.token === el.dataset.token);
    if (el.dataset.action === 'copy') copy(linkFor(s.token));
    if (el.dataset.action === 'detail') openSession(s.token);
    if (el.dataset.action === 'delete') {
      if (!confirm(`Supprimer définitivement le test de ${s.candidateName} et ses résultats ?`)) return;
      try {
        await api(`/sessions/${encodeURIComponent(s.token)}`, 'DELETE');
        toast('Test supprimé');
        loadSessions();
      } catch (err) { toast(err.message, true); }
    }
  });

  async function openSession(token) {
    let s;
    try {
      s = await api(`/sessions/${encodeURIComponent(token)}`);
    } catch (e) {
      return toast(e.message, true);
    }
    const [label, cls] = STATUS[s.status] || [s.status, ''];
    $('sd-title').textContent = s.candidateName;
    const body = $('sd-body');
    const pct = s.maxScore ? Math.round((s.score / s.maxScore) * 100) : null;
    const answered = s.details.filter((d) => d.answer);
    const totalTime = answered.reduce((a, d) => a + (d.answer.timeMs || 0), 0);
    const eventEntries = Object.entries(s.events || {}).filter(([, n]) => n > 0);

    body.innerHTML = `
      <div class="stats">
        <div><span class="muted small">Statut</span><span class="badge ${cls}">${label}</span></div>
        <div><span class="muted small">Score</span><strong>${pct === null ? '—' : `${s.score}/${s.maxScore} (${pct}%)`}</strong></div>
        <div><span class="muted small">Bonnes réponses</span><strong>${answered.filter((d) => d.answer.correct).length} / ${s.total}</strong></div>
        <div><span class="muted small">Temps total</span><strong>${Math.floor(totalTime / 60000)} min ${String(Math.round((totalTime % 60000) / 1000)).padStart(2, '0')} s</strong></div>
        <div><span class="muted small">Démarré</span><strong>${fmtDate(s.startedAt)}</strong></div>
        <div><span class="muted small">Terminé</span><strong>${fmtDate(s.finishedAt)}</strong></div>
      </div>
      <h3>Comportement pendant le test</h3>
      ${eventEntries.length
        ? `<div class="chips">${eventEntries.map(([k, n]) => `<span class="badge badge-red">${esc(EVENT_LABELS[k] || k)} × ${n}</span>`).join(' ')}</div>
           <details class="log"><summary>Journal détaillé (${s.eventLog.length})</summary><ul>${s.eventLog
             .map((ev) => `<li><span class="muted">${new Date(ev.t).toLocaleTimeString('fr-FR')}</span> · Q${ev.q} · ${esc(EVENT_LABELS[ev.type] || ev.type)}</li>`)
             .join('')}</ul></details>`
        : '<p class="muted">Aucun événement suspect enregistré.</p>'}
      <p class="muted small">Navigateur : ${esc(s.userAgent || '—')} · IP : ${esc(s.ip || '—')} · Lien : <a href="#" data-copy="${esc(linkFor(s.token))}">copier</a></p>
      <h3>Réponses</h3>
      <div id="sd-answers"></div>`;

    body.querySelector('[data-copy]').addEventListener('click', (e) => { e.preventDefault(); copy(e.target.dataset.copy); });

    const list = body.querySelector('#sd-answers');
    s.details.forEach((d) => {
      const card = document.createElement('div');
      card.className = 'answer-card';
      const a = d.answer;
      let badge = '<span class="badge badge-grey">Pas encore répondu</span>';
      if (a) {
        if (a.missing) badge = '<span class="badge badge-grey">Question supprimée</span>';
        else if (a.timedOut) badge = '<span class="badge badge-red">Temps écoulé</span>';
        else badge = a.correct ? '<span class="badge badge-green">Correct</span>' : '<span class="badge badge-red">Incorrect</span>';
      }
      const time = a && !a.missing ? `${Math.round(a.timeMs / 1000)}s / ${d.question ? d.question.timeLimit : '?'}s` : '';
      const relatedEvents = (s.eventLog || []).filter((ev) => ev.q === d.index + 1).length;
      card.innerHTML = `<div class="answer-head"><strong>Q${d.index + 1}</strong>
        ${d.question ? `<span class="tag">${esc(d.question.category)}</span>` : ''}
        ${badge} <span class="muted small">${time}</span>
        ${relatedEvents ? `<span class="badge badge-red">${relatedEvents} alerte(s)</span>` : ''}</div>`;
      if (d.question) {
        card.appendChild(renderQuestion(d.question, { interactive: false, selected: a ? a.selected : [], correct: d.question.correct, name: 'sd' + d.index }));
      }
      list.appendChild(card);
    });
    $('dlg-session').showModal();
  }

  // ─────────────── Démarrage ───────────────
  fetch('/.auth/me')
    .then((r) => r.json())
    .then((d) => { if (d.clientPrincipal) $('user-name').textContent = d.clientPrincipal.userDetails; })
    .catch(() => {});
  loadQuestions().catch((e) => toast(e.message, true));
  loadSessions();
})();
