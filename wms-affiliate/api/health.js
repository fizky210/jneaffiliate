const { getStorageMode, getSupabaseConfig } = require('./_lib/db');

module.exports = async function handler(req, res) {
  const sb = getSupabaseConfig();
  res.status(200).json({
    ok: true,
    runtime: 'vercel-serverless',
    storageMode: getStorageMode(),
    supabaseConfigured: sb.configured,
    supabaseBucket: sb.bucket,
    timestamp: new Date().toISOString(),
  });
};
