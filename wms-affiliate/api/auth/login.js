const { loadState } = require('../_lib/db');
const { verifyPassword, signToken, ROLE_MENUS } = require('../_lib/auth');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!username || !password) {
      return res.status(400).json({ error: 'Username dan password wajib diisi.' });
    }

    const state = await loadState();
    const user = state.users.find((u) => u.username.toLowerCase() === username && u.active !== false);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Username atau password salah.' });
    }

    const sessionUser = {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      menus: ROLE_MENUS[user.role] || [],
    };
    const token = signToken(sessionUser);

    return res.status(200).json({ token, user: sessionUser });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Gagal memproses login.' });
  }
};
