const { HttpError } = require('./http');

const TABLE = 'questions';
const PK = 'q';
const DIFFICULTIES = ['facile', 'moyen', 'difficile'];

function clampInt(v, min, max, def) {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return def;
  return Math.min(max, Math.max(min, n));
}

/**
 * Valide et normalise une question.
 * Accepte deux formats pour les options :
 *  - options: [{ text, correct }]
 *  - options: ["A", "B"], correct: [0]
 */
function validateQuestion(input) {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Question invalide');
  const errors = [];

  const text = String(input.text || '').trim();
  if (!text) errors.push("L'énoncé est obligatoire");
  if (text.length > 4000) errors.push("L'énoncé dépasse 4000 caractères");

  const code = String(input.code || '').replace(/\s+$/, '');
  if (code.length > 8000) errors.push("L'extrait de code dépasse 8000 caractères");
  const codeLang = String(input.codeLang || '').trim().slice(0, 30);

  const type = input.type === 'multiple' ? 'multiple' : 'single';

  let options = [];
  let correct = [];
  const raw = Array.isArray(input.options) ? input.options : [];
  if (raw.length && typeof raw[0] === 'object' && raw[0] !== null) {
    raw.forEach((o, i) => {
      options.push(String(o.text || '').trim());
      if (o.correct) correct.push(i);
    });
  } else {
    options = raw.map((o) => String(o || '').trim());
    correct = Array.isArray(input.correct) ? input.correct.map((n) => parseInt(n, 10)) : [];
  }

  if (options.length < 2) errors.push('Il faut au moins 2 réponses');
  if (options.length > 10) errors.push('10 réponses maximum');
  if (options.some((o) => !o)) errors.push('Une réponse est vide');
  if (options.some((o) => o.length > 1000)) errors.push('Une réponse dépasse 1000 caractères');

  correct = [...new Set(correct)].filter((i) => Number.isInteger(i) && i >= 0 && i < options.length).sort((a, b) => a - b);
  if (correct.length === 0) errors.push('Cochez au moins une bonne réponse');
  if (type === 'single' && correct.length > 1) errors.push('Choix unique : une seule bonne réponse possible');

  const category = String(input.category || 'Général').trim().slice(0, 60) || 'Général';
  const difficulty = DIFFICULTIES.includes(input.difficulty) ? input.difficulty : 'moyen';
  const timeLimit = clampInt(input.timeLimit, 10, 1800, 60);
  const points = clampInt(input.points, 1, 100, 1);
  const active = input.active === undefined ? true : Boolean(input.active);

  if (errors.length) throw new HttpError(400, errors.join(' · '), errors);

  return { text, code, codeLang, type, options, correct, category, difficulty, timeLimit, points, active };
}

function toEntity(q) {
  return {
    partitionKey: PK,
    rowKey: q.id,
    text: q.text,
    code: q.code,
    codeLang: q.codeLang,
    type: q.type,
    options: JSON.stringify(q.options),
    correct: JSON.stringify(q.correct),
    category: q.category,
    difficulty: q.difficulty,
    timeLimit: q.timeLimit,
    points: q.points,
    active: q.active,
    createdAt: q.createdAt,
    updatedAt: q.updatedAt,
  };
}

function fromEntity(e) {
  return {
    id: e.rowKey,
    text: e.text || '',
    code: e.code || '',
    codeLang: e.codeLang || '',
    type: e.type === 'multiple' ? 'multiple' : 'single',
    options: JSON.parse(e.options || '[]'),
    correct: JSON.parse(e.correct || '[]'),
    category: e.category || 'Général',
    difficulty: e.difficulty || 'moyen',
    timeLimit: e.timeLimit || 60,
    points: e.points || 1,
    active: e.active !== false,
    createdAt: e.createdAt || '',
    updatedAt: e.updatedAt || '',
  };
}

// Version envoyée au candidat : jamais les bonnes réponses, options dans l'ordre mélangé.
function candidateView(q, order) {
  return {
    id: q.id,
    text: q.text,
    code: q.code,
    codeLang: q.codeLang,
    type: q.type,
    options: order.map((i) => q.options[i]),
  };
}

module.exports = { TABLE, PK, validateQuestion, toEntity, fromEntity, candidateView };
