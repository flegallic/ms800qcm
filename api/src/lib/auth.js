const { HttpError } = require('./http');

// Azure Static Web Apps transmet l'utilisateur connecté dans cet en-tête.
function getPrincipal(request) {
  const header = request.headers.get('x-ms-client-principal');
  if (!header) return null;
  try {
    return JSON.parse(Buffer.from(header, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

// Double vérification : la route est déjà protégée par staticwebapp.config.json,
// mais on contrôle aussi le rôle côté API.
function requireAdmin(request) {
  const p = getPrincipal(request);
  if (!p || !Array.isArray(p.userRoles) || !p.userRoles.includes('admin')) {
    throw new HttpError(403, 'Accès réservé aux administrateurs');
  }
  return p;
}

module.exports = { getPrincipal, requireAdmin };
