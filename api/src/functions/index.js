const { app } = require('@azure/functions');
const { wrap } = require('../lib/http');
const h = require('../lib/handlers');

// NB : le préfixe de route "admin" est réservé par Azure Functions,
// les routes d'administration sont donc sous /api/manage/...
const routes = [
  // Administration (rôle "admin" exigé — voir staticwebapp.config.json)
  ['manageQuestionsList', 'GET', 'manage/questions', h.listQuestions],
  ['manageQuestionsCreate', 'POST', 'manage/questions', h.createQuestion],
  ['manageQuestionsUpdate', 'PUT', 'manage/questions/{id}', h.updateQuestion],
  ['manageQuestionsDelete', 'DELETE', 'manage/questions/{id}', h.deleteQuestion],
  ['manageQuestionsImport', 'POST', 'manage/import', h.importQuestions],
  ['manageSessionsList', 'GET', 'manage/sessions', h.listSessions],
  ['manageSessionsCreate', 'POST', 'manage/sessions', h.createSession],
  ['manageSessionsDetail', 'GET', 'manage/sessions/{token}', h.getSessionDetail],
  ['manageSessionsDelete', 'DELETE', 'manage/sessions/{token}', h.deleteSession],

  // Candidat (accès par lien unique)
  ['sessionInfo', 'GET', 'session/{token}', h.sessionInfo],
  ['sessionStart', 'POST', 'session/{token}/start', h.sessionStart],
  ['sessionQuestion', 'GET', 'session/{token}/question', h.sessionQuestion],
  ['sessionAnswer', 'POST', 'session/{token}/answer', h.sessionAnswer],
  ['sessionEvent', 'POST', 'session/{token}/event', h.sessionEvent],
];

for (const [name, method, route, handler] of routes) {
  app.http(name, { methods: [method], authLevel: 'anonymous', route, handler: wrap(handler) });
}
