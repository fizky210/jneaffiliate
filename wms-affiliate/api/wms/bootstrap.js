const { getBearerUser, ROLE_MENUS } = require('../_lib/auth');
const { loadState, getStorageMode, getSupabaseConfig } = require('../_lib/db');
const { sanitizeStateForClient } = require('../_lib/wms-engine');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const user = getBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.' });
  }

  try {
    const state = await loadState();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    return res.status(200).json({
      user: { ...user, menus: ROLE_MENUS[user.role] || [] },
      storageMode: getStorageMode(),
      supabaseConfigured: getSupabaseConfig().configured,
      state: sanitizeStateForClient(state, user),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Gagal memuat data WMS.' });
  }
};
