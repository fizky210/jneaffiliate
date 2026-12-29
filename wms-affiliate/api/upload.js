const { getBearerUser } = require('../_lib/auth');
const { getSupabaseConfig, supabaseUploadObject } = require('../_lib/supabase');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const user = getBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const { filename, contentType, dataBase64, folder = 'outbound-photos' } = body;
    if (!dataBase64) {
      return res.status(400).json({ error: 'Data gambar wajib dikirim.' });
    }

    const cleanBase64 = String(dataBase64).replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length > 4 * 1024 * 1024) {
      return res.status(400).json({ error: 'Ukuran foto melebihi batas 4 MB.' });
    }

    const sb = getSupabaseConfig();
    if (!sb.configured) {
      const mime = contentType || 'image/jpeg';
      return res.status(200).json({
        ok: true,
        storage: 'inline-fallback',
        url: `data:${mime};base64,${cleanBase64}`,
      });
    }

    const safeName = String(filename || 'outbound-doc.jpg').replace(/[^a-zA-Z0-9._-]/g, '_');
    const key = `${folder}/${new Date().toISOString().slice(0, 10)}/${Date.now()}-${safeName}`;
    const mime = contentType || 'image/jpeg';

    try {
      const uploaded = await supabaseUploadObject(key, buffer, mime);
      return res.status(200).json({
        ok: true,
        storage: 'supabase-storage',
        key: uploaded.key,
        url: uploaded.url,
      });
    } catch (storageErr) {
      // Fallback to compact inline data URL (stored in Supabase DB JSONB) so pickup/outbound is never blocked
      if (buffer.length <= 900 * 1024) {
        return res.status(200).json({
          ok: true,
          storage: 'supabase-db-fallback',
          warning: storageErr.message,
          url: `data:${mime};base64,${cleanBase64}`,
        });
      }
      throw storageErr;
    }
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Gagal mengunggah foto ke Supabase Storage.' });
  }
};
