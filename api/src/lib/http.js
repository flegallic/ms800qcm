class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function json(status, body) {
  return {
    status,
    jsonBody: body,
    headers: { 'Cache-Control': 'no-store' },
  };
}

function wrap(handler) {
  return async (request, context) => {
    try {
      const result = await handler(request, context);
      return json(200, result === undefined ? {} : result);
    } catch (err) {
      if (err instanceof HttpError) {
        return json(err.status, { error: err.message, details: err.details });
      }
      (context && context.error ? context.error : console.error)(err);
      return json(500, { error: 'Erreur serveur' });
    }
  };
}

async function readBody(request) {
  try {
    const text = await request.text();
    return text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, 'Corps de requête JSON invalide');
  }
}

module.exports = { HttpError, json, wrap, readBody };
