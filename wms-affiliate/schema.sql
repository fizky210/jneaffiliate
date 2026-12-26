-- Supabase (PostgreSQL) Schema & Storage Setup for WMS Affiliate
-- Jalankan SQL ini di Supabase Dashboard -> SQL Editor -> New query -> Run

CREATE TABLE IF NOT EXISTS public.wms_state (
  id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Amankan tabel agar hanya bisa diakses oleh backend API (service_role)
ALTER TABLE public.wms_state ENABLE ROW LEVEL SECURITY;

-- Buat bucket Storage untuk foto dokumentasi outbound (private bucket, diakses aman lewat /api/file)
INSERT INTO storage.buckets (id, name, public)
VALUES ('wms-outbound-photos', 'wms-outbound-photos', false)
ON CONFLICT (id) DO NOTHING;
