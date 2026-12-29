function getSupabaseConfig() {
  const rawUrl = (process.env.SUPABASE_URL || '').trim();
  const url = rawUrl.replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || 'wms-outbound-photos').trim();
  const configured = Boolean(url && serviceRoleKey);
  return { url, serviceRoleKey, bucket, configured };
}

function supabaseHeaders(cfg, extra = {}) {
  const headers = {
    apikey: cfg.serviceRoleKey,
    ...extra,
  };
  // Legacy JWT keys (eyJ...) need Authorization: Bearer; new sb_secret_* keys must only use apikey
  if (!cfg.serviceRoleKey.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${cfg.serviceRoleKey}`;
  }
  return headers;
}

async function supabaseUploadObject(key, buffer, contentType = 'application/octet-stream') {
  const cfg = getSupabaseConfig();
  if (!cfg.configured) {
    throw new Error('Supabase is not configured');
  }
  const encodedPath = key.split('/').map(encodeURIComponent).join('/');
  const endpoint = `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodedPath}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: supabaseHeaders(cfg, {
      'Content-Type': contentType,
      'x-upsert': 'true',
    }),
    body: buffer,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Supabase Storage upload failed (${res.status}): ${errText}`);
  }

  return {
    key,
    url: `/api/file?key=${encodeURIComponent(key)}`,
  };
}

async function supabaseGetObject(key) {
  const cfg = getSupabaseConfig();
  if (!cfg.configured) {
    throw new Error('Supabase is not configured');
  }
  const encodedPath = key.split('/').map(encodeURIComponent).join('/');
  const endpoint = `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodedPath}`;

  const res = await fetch(endpoint, {
    method: 'GET',
    headers: supabaseHeaders(cfg),
  });

  if (res.status === 404 || res.status === 400) {
    return null;
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Supabase Storage fetch failed (${res.status}): ${errText}`);
  }

  const arrayBuffer = await res.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
  };
}

module.exports = {
  getSupabaseConfig,
  supabaseHeaders,
  supabaseUploadObject,
  supabaseGetObject,
};
