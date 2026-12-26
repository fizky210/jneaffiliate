const { getBearerUser } = require('../_lib/auth');
const { loadState, saveState } = require('../_lib/db');
const { executeAction, sanitizeStateForClient } = require('../_lib/wms-engine');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const user = getBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Sesi tidak valid. Silakan login ulang.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const { action, payload } = body;
    if (!action) {
      return res.status(400).json({ error: 'Parameter action wajib dikirim.' });
    }

    const state = await loadState();
    const result = executeAction(state, user, action, payload || {});
    await saveState(state);

    return res.status(200).json({
      ok: true,
      message: result.message,
      data: result.data || null,
      state: sanitizeStateForClient(state, user),
    });
  } catch (err) {
    const status = err.status || 500;
    return res.status(status).json({ error: err.message || 'Terjadi kesalahan saat memproses aksi.' });
  }
};
