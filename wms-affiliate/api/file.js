const { supabaseGetObject, getSupabaseConfig } = require('./_lib/supabase');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const key = String(req.query.key || '').trim();
  if (!key || key.includes('..') || (!key.startsWith('outbound-photos/') && !key.startsWith('pickup-photos/'))) {
    return res.status(400).json({ error: 'Invalid file key' });
  }
  if (!getSupabaseConfig().configured) {
    return res.status(404).json({ error: 'Supabase Storage not configured' });
  }
  try {
    const obj = await supabaseGetObject(key);
    if (!obj) {
      return res.status(404).json({ error: 'File not found' });
    }
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.status(200).send(obj.buffer);
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to read from Supabase Storage' });
  }
};
