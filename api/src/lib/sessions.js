const crypto = require('crypto');
const store = require('./store');
const Q = require('./questions');
const { HttpError } = require('./http');

const TABLE = 'sessions';
const PK = 's';
// Marge réseau tolérée après la fin du chrono d'une question.
const GRACE_MS = 5000;
const MAX_LOG = 200;
const NO_SAVE = Symbol('NO_SAVE');

function newToken() {
  return crypto.randomBytes(18).toString('base64url');
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function fromEntity(e) {
  return {
    token: e.rowKey,
    candidateName: e.candidateName || '',
    candidateEmail: e.candidateEmail || '',
    items: JSON.parse(e.items || '[]'),
    current: e.current || 0,
    answers: JSON.parse(e.answers || '[]'),
    status: e.status || 'pending',
    createdAt: e.createdAt || '',
    createdBy: e.createdBy || '',
    expiresAt: e.expiresAt || '',
    startedAt: e.startedAt || null,
    finishedAt: e.finishedAt || null,
    qStartedAt: e.qStartedAt || null,
    score: typeof e.score === 'number' ? e.score : null,
    maxScore: typeof e.maxScore === 'number' ? e.maxScore : null,
    events: JSON.parse(e.events || '{}'),
    eventLog: JSON.parse(e.eventLog || '[]'),
    userAgent: e.userAgent || '',
    ip: e.ip || '',
  };
}

function toEntity(s) {
  return {
    partitionKey: PK,
    rowKey: s.token,
    candidateName: s.candidateName,
    candidateEmail: s.candidateEmail,
    items: JSON.stringify(s.items),
    current: s.current,
    answers: JSON.stringify(s.answers),
    status: s.status,
    createdAt: s.createdAt,
    createdBy: s.createdBy,
    expiresAt: s.expiresAt,
    startedAt: s.startedAt,
    finishedAt: s.finishedAt,
    qStartedAt: s.qStartedAt,
    score: s.score,
    maxScore: s.maxScore,
    events: JSON.stringify(s.events),
    eventLog: JSON.stringify(s.eventLog),
    userAgent: s.userAgent,
    ip: s.ip,
  };
}

function isExpired(s, now = Date.now()) {
  return s.status === 'pending' && s.expiresAt && now > Date.parse(s.expiresAt);
}

function displayStatus(s) {
  return isExpired(s) ? 'expired' : s.status;
}

function summary(s) {
  const alerts = Object.values(s.events || {}).reduce((a, b) => a + b, 0);
  return {
    token: s.token,
    candidateName: s.candidateName,
    candidateEmail: s.candidateEmail,
    status: displayStatus(s),
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
    startedAt: s.startedAt,
    finishedAt: s.finishedAt,
    score: s.score,
    maxScore: s.maxScore,
    total: s.items.length,
    answered: s.answers.length,
    alerts,
  };
}

async function load(token) {
  if (!token || token.length > 64) throw new HttpError(404, 'Lien invalide');
  const e = await store.getOne(TABLE, PK, token);
  if (!e) throw new HttpError(404, 'Lien invalide ou supprimé');
  return { entity: e, session: fromEntity(e) };
}

/**
 * Lecture / modification / écriture avec contrôle de concurrence (ETag).
 * Évite qu'un événement "perte de focus" écrase une réponse envoyée au même moment.
 */
async function mutate(token, fn) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const { entity, session } = await load(token);
    const result = await fn(session);
    if (result === NO_SAVE) return {};
    try {
      await store.replaceIfMatch(TABLE, toEntity(session), entity.etag);
      return result;
    } catch (e) {
      if (e.statusCode === 412) continue;
      throw e;
    }
  }
  throw new HttpError(409, 'Conflit, veuillez réessayer');
}

// Cache des questions pour la durée d'une requête.
function questionLoader() {
  const cache = new Map();
  return async (id) => {
    if (!cache.has(id)) {
      const e = await store.getOne(Q.TABLE, Q.PK, id);
      cache.set(id, e ? Q.fromEntity(e) : null);
    }
    return cache.get(id);
  };
}

function finish(s) {
  s.status = 'finished';
  s.finishedAt = new Date().toISOString();
  s.qStartedAt = null;
  s.score = s.answers.reduce((a, x) => a + (x.points || 0), 0);
  s.maxScore = s.answers.reduce((a, x) => a + (x.maxPoints || 0), 0);
}

/**
 * Applique les règles côté serveur : question supprimée => ignorée,
 * chrono dépassé => réponse "temps écoulé", fin du test => calcul du score.
 */
async function advance(s, getQ, now = Date.now()) {
  while (s.status === 'in_progress') {
    if (s.current >= s.items.length) {
      finish(s);
      break;
    }
    const item = s.items[s.current];
    const q = await getQ(item.id);
    if (!q) {
      s.answers.push({ qid: item.id, selected: [], correct: false, timedOut: false, missing: true, timeMs: 0, points: 0, maxPoints: 0 });
      s.current++;
      s.qStartedAt = null;
      continue;
    }
    if (!s.qStartedAt) break;
    const elapsed = now - Date.parse(s.qStartedAt);
    if (elapsed > q.timeLimit * 1000 + GRACE_MS) {
      s.answers.push({ qid: item.id, selected: [], correct: false, timedOut: true, timeMs: q.timeLimit * 1000, points: 0, maxPoints: q.points });
      s.current++;
      s.qStartedAt = null;
      continue;
    }
    break;
  }
}

module.exports = {
  TABLE, PK, GRACE_MS, MAX_LOG, NO_SAVE,
  newToken, shuffle, fromEntity, toEntity, isExpired, summary, load, mutate, questionLoader, advance, finish,
};
