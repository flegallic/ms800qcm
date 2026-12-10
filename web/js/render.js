// Rendu d'une question — partagé entre la page candidat et l'aperçu admin,
// pour que l'admin voie exactement ce que verra le candidat.
(function () {
  const LETTERS = 'ABCDEFGHIJ';

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // Texte avec `code inline` entre backticks (sans HTML : sûr contre l'injection).
  function richText(container, text) {
    String(text || '').split('`').forEach((part, i) => {
      if (!part) return;
      container.appendChild(i % 2 ? el('code', 'inline-code', part) : document.createTextNode(part));
    });
    return container;
  }

  /**
   * @param q  { text, code, codeLang, type, options: [string] }
   * @param o  { interactive, onChange(Set), selected: number[], correct: number[], name }
   */
  function renderQuestion(q, o = {}) {
    const root = el('div', 'q');
    root.appendChild(richText(el('div', 'q-text'), q.text || 'Énoncé de la question…'));

    if (q.code && q.code.trim()) {
      const pre = el('pre', 'q-code');
      if (q.codeLang) pre.dataset.lang = q.codeLang;
      pre.appendChild(el('code', '', q.code));
      root.appendChild(pre);
    }

    root.appendChild(el('div', 'q-hint', q.type === 'multiple' ? 'Plusieurs réponses possibles' : 'Une seule réponse'));

    const list = el('div', 'q-options');
    const selected = new Set(o.selected || []);
    const correct = o.correct ? new Set(o.correct) : null;
    const name = o.name || 'opt-' + Math.random().toString(36).slice(2);

    (q.options || []).forEach((text, i) => {
      const label = el('label', 'opt');
      const input = el('input');
      input.type = q.type === 'multiple' ? 'checkbox' : 'radio';
      input.name = name;
      input.value = String(i);
      input.checked = selected.has(i);
      input.disabled = !o.interactive;
      label.appendChild(input);
      label.appendChild(el('span', 'opt-letter', LETTERS[i] || '?'));
      label.appendChild(richText(el('span', 'opt-text'), text || '…'));
      if (selected.has(i)) label.classList.add('is-selected');
      if (correct && correct.has(i)) label.classList.add('is-correct');
      if (correct && selected.has(i) && !correct.has(i)) label.classList.add('is-wrong');

      if (o.interactive) {
        input.addEventListener('change', () => {
          if (q.type === 'multiple') {
            input.checked ? selected.add(i) : selected.delete(i);
          } else {
            selected.clear();
            selected.add(i);
          }
          list.querySelectorAll('.opt').forEach((l, j) => l.classList.toggle('is-selected', selected.has(j)));
          if (o.onChange) o.onChange(new Set(selected));
        });
      }
      list.appendChild(label);
    });
    root.appendChild(list);
    return root;
  }

  window.QuizRender = { renderQuestion, richText, el };
})();
