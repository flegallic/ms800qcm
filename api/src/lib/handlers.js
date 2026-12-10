const crypto = require('crypto');
const store = require('./store');
const Q = require('./questions');
const S = require('./sessions');
const { HttpError, readBody } = require('./http');
const { requireAdmin } = require('./auth');

const EVENT_TYPES = ['blur', 'hidden', 'copy', 'cut', 'paste', 'contextmenu', 'fullscreenExit', 'devtools', 'printscreen'];

// ───────────────────────────── Admin : questions ─────────────────────────────

async function listQuestions(req) {
  requireAdmin(req);
  const all = (await store.listAll(Q.TABLE, Q.PK)).map(Q.fromEntity);
  all.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  return all;
}

async function createQuestion(req) {
  requireAdmin(req);
  const data = Q.validateQuestion(await readBody(req));
  const now = new Date().toISOString();
  const q = { ...data, id: crypto.randomUUID(), createdAt: now, updatedAt: now };
  await store.upsert(Q.TABLE, Q.toEntity(q));
  return q;
}

async function updateQuestion(req) {
  requireAdmin(req);
  const id = req.params.id;
  const existing = await store.getOne(Q.TABLE, Q.PK, id);
  if (!existing) throw new HttpError(404, 'Question introuvable');
  const data = Q.validateQuestion(await readBody(req));
  const q = { ...data, id, createdAt: existing.createdAt, updatedAt: new Date().toISOString() };
  await store.upsert(Q.TABLE, Q.toEntity(q));
  return q;
}

async function deleteQuestion(req) {
  requireAdmin(req);
  await store.removeOne(Q.TABLE, Q.PK, req.params.id);
  return { deleted: true };
}

async function importQuestions(req) {
  requireAdmin(req);
  const body = await readBody(req);
  const list = Array.isArray(body) ? body : body.questions;
  if (!Array.isArray(list) || !list.length) throw new HttpError(400, 'Le fichier doit contenir une liste de questions');
  if (list.length > 500) throw new HttpError(400, '500 questions maximum par import');

  const valid = [];
  const errors = [];
  list.forEach((item, i) => {
    try {
      valid.push(Q.validateQuestion(item));
    } catch (e) {
      errors.push(`Question ${i + 1} : ${e.message}`);
    }
  });
  if (errors.length) throw new HttpError(400, `${errors.length} question(s) invalide(s), rien n'a été importé`, errors);

  const now = new Date().toISOString();
  for (let i = 0; i < valid.length; i += 20) {
    await Promise.all(
      valid.slice(i, i + 20).map((d) => store.upsert(Q.TABLE, Q.toEntity({ ...d, id: crypto.randomUUID(), createdAt: now, updatedAt: now })))
    );
  }
  return { imported: valid.length };
}

// ───────────────────────────── Admin : candidats ─────────────────────────────

async function listSessions(req) {
  requireAdmin(req);
  const all = (await store.listAll(S.TABLE, S.PK)).map(S.fromEntity).map(S.summary);
  all.sort((a, b) => (a.createdAt > b.createdAt ? -1 : 1));
  return all;
}

async function createSession(req) {
  const admin = requireAdmin(req);
  const body = await readBody(req);
  const candidateName = String(body.candidateName || '').trim().slice(0, 120);
  if (!candidateName) throw new HttpError(400, 'Le nom du candidat est obligatoire');
  const candidateEmail = String(body.candidateEmail || '').trim().slice(0, 200);
  const count = Math.min(100, Math.max(1, parseInt(body.count, 10) || 20));
  const validityDays = Math.min(60, Math.max(1, parseInt(body.validityDays, 10) || 7));
  const categories = Array.isArray(body.categories) ? body.categories.map(String) : [];
  const shuffleOptions = body.shuffleOptions !== false;

  let pool = (await store.listAll(Q.TABLE, Q.PK)).map(Q.fromEntity).filter((q) => q.active);
  if (categories.length) pool = pool.filter((q) => categories.includes(q.category));
  if (!pool.length) throw new HttpError(400, 'Aucune question active ne correspond à ces critères');

  const picked = S.shuffle(pool).slice(0, count);
  const now = new Date();
  const session = {
    token: S.newToken(),
    candidateName,
    candidateEmail,
    items: picked.map((q) => {
      const order = q.options.map((_, i) => i);
      return { id: q.id, order: shuffleOptions ? S.shuffle(order) : order };
    }),
    current: 0,
    answers: [],
    status: 'pending',
    createdAt: now.toISOString(),
    createdBy: admin.userDetails || '',
    expiresAt: new Date(now.getTime() + validityDays * 86400000).toISOString(),
    startedAt: null,
    finishedAt: null,
    qStartedAt: null,
    score: null,
    maxScore: null,
    events: {},
    eventLog: [],
    userAgent: '',
    ip: '',
  };
  await store.upsert(S.TABLE, S.toEntity(session));
  return S.summary(session);
}

async function getSessionDetail(req) {
  requireAdmin(req);
  const { session: s } = await S.load(req.params.token);
  const getQ = S.questionLoader();
  const details = await Promise.all(
    s.items.map(async (item, i) => ({
      index: i,
      question: await getQ(item.id),
      answer: s.answers[i] || null,
    }))
  );
  return {
    ...S.summary(s),
    events: s.events,
    eventLog: s.eventLog,
    userAgent: s.userAgent,
    ip: s.ip,
    createdBy: s.createdBy,
    details,
  };
}

async function deleteSession(req) {
  requireAdmin(req);
  await store.removeOne(S.TABLE, S.PK, req.params.token);
  return { deleted: true };
}

// ───────────────────────────── Candidat ─────────────────────────────

async function sessionInfo(req) {
  const { session: s } = await S.load(req.params.token);
  const getQ = S.questionLoader();
  const qs = await Promise.all(s.items.map((it) => getQ(it.id)));
  const totalSeconds = qs.reduce((a, q) => a + (q ? q.timeLimit : 0), 0);
  return {
    candidateName: s.candidateName,
    total: s.items.length,
    answered: s.answers.length,
    status: S.isExpired(s) ? 'expired' : s.status,
    maxMinutes: Math.ceil(totalSeconds / 60),
  };
}

async function sessionStart(req) {
  const ua = String(req.headers.get('user-agent') || '').slice(0, 300);
  const ip = String(req.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 60);
  let status;
  await S.mutate(req.params.token, async (s) => {
    if (S.isExpired(s)) throw new HttpError(410, 'Ce lien a expiré');
    status = s.status;
    if (s.status !== 'pending') return S.NO_SAVE;
    s.status = status = 'in_progress';
    s.startedAt = new Date().toISOString();
    s.userAgent = ua;
    s.ip = ip;
    return {};
  });
  return { status };
}

async function sessionQuestion(req) {
  return S.mutate(req.params.token, async (s) => {
    if (s.status === 'pending') throw new HttpError(409, "Le test n'a pas encore démarré");
    if (s.status === 'finished') return { done: true };
    const getQ = S.questionLoader();
    const now = Date.now();
    await S.advance(s, getQ, now);
    if (s.status === 'finished') return { done: true };

    const item = s.items[s.current];
    const q = await getQ(item.id);
    if (!s.qStartedAt) s.qStartedAt = new Date(now).toISOString();
    const remainingMs = Math.max(0, q.timeLimit * 1000 - (now - Date.parse(s.qStartedAt)));
    return {
      done: false,
      index: s.current,
      total: s.items.length,
      timeLimit: q.timeLimit,
      remainingMs,
      question: Q.candidateView(q, item.order),
    };
  });
}

async function sessionAnswer(req) {
  const body = await readBody(req);
  return S.mutate(req.params.token, async (s) => {
    if (s.status !== 'in_progress') {
      if (s.status === 'finished') return { done: true };
      throw new HttpError(409, "Le test n'a pas encore démarré");
    }
    const getQ = S.questionLoader();
    const now = Date.now();
    await S.advance(s, getQ, now);
    if (s.status === 'finished') return { done: true };

    const item = s.items[s.current];
    // Pas de retour en arrière : on n'accepte qu'une réponse à la question en cours.
    if (item.id !== body.questionId || !s.qStartedAt) return { done: false, stale: true };

    const q = await getQ(item.id);
    const displayed = Array.isArray(body.selected) ? body.selected : [];
    const selected = [...new Set(displayed.map((d) => parseInt(d, 10)).filter((d) => d >= 0 && d < item.order.length))]
      .map((d) => item.order[d])
      .sort((a, b) => a - b);
    const elapsed = now - Date.parse(s.qStartedAt);
    const timedOut = elapsed > q.timeLimit * 1000 + S.GRACE_MS;
    const correct = !timedOut && selected.length === q.correct.length && selected.every((v, i) => v === q.correct[i]);

    s.answers.push({
      qid: item.id,
      selected,
      correct,
      timedOut,
      timeMs: Math.min(elapsed, q.timeLimit * 1000),
      points: correct ? q.points : 0,
      maxPoints: q.points,
    });
    s.current++;
    s.qStartedAt = null;
    if (s.current >= s.items.length) S.finish(s);
    return { done: s.status === 'finished' };
  });
}

async function sessionEvent(req) {
  const body = await readBody(req);
  const type = String(body.type || '');
  if (!EVENT_TYPES.includes(type)) throw new HttpError(400, 'Événement inconnu');
  return S.mutate(req.params.token, async (s) => {
    if (s.status !== 'in_progress') return S.NO_SAVE;
    s.events[type] = (s.events[type] || 0) + 1;
    s.eventLog.push({ t: new Date().toISOString(), type, q: s.current + 1 });
    if (s.eventLog.length > S.MAX_LOG) s.eventLog.splice(0, s.eventLog.length - S.MAX_LOG);
    return { recorded: true };
  });
}

module.exports = {
  listQuestions, createQuestion, updateQuestion, deleteQuestion, importQuestions,
  listSessions, createSession, getSessionDetail, deleteSession,
  sessionInfo, sessionStart, sessionQuestion, sessionAnswer, sessionEvent,
};
