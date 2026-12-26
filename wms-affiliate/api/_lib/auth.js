const crypto = require('crypto');

const SECRET = process.env.AUTH_SECRET || 'wms-affiliate-local-dev-secret-2026';

function hashPassword(password, salt = 'wms-salt-2026') {
  return crypto.createHash('sha256').update(`${salt}:${password}`).digest('hex');
}

function verifyPassword(password, storedHash) {
  if (!storedHash) return false;
  return hashPassword(password) === storedHash;
}

function signToken(payloadObj) {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 7; // 7 days
  const body = Buffer.from(JSON.stringify({ ...payloadObj, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function getBearerUser(req) {
  const auth = req.headers.authorization || req.headers.Authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  return verifyToken(auth.slice(7).trim());
}

const ROLE_MENUS = {
  SUPER_ADMIN: [
    'dashboard',
    'input-so',
    'pickup',
    'inbound',
    'putaway',
    'order',
    'picking',
    'outbound',
    'inventory',
    'tracking-pickup',
    'tracking-outbound',
    'users',
  ],
  PETUGAS_PICKUP: ['pickup'],
  PETUGAS_ADMIN: ['input-so', 'inbound', 'putaway', 'order', 'picking'],
  PETUGAS_OUTBOUND: ['outbound'],
  POV_CUSTOMER: ['dashboard', 'tracking-pickup', 'tracking-outbound'],
};

module.exports = {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  getBearerUser,
  ROLE_MENUS,
};
