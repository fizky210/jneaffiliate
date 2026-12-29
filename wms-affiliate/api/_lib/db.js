const fs = require('fs');
const path = require('path');
const { hashPassword } = require('./auth');
const { getSupabaseConfig, supabaseHeaders } = require('./supabase');

const TMP_FILE = path.join('/tmp', 'wms-affiliate-db.json');

function dayOffsetIso(daysAgo, hour = 9) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, 15, 0, 0);
  return d.toISOString();
}

const INITIAL_ITEM_MASTER = [
  { sku: '6500141', namaItem: 'Lifree Pad Penghemat Pants - 15 pads' },
  { sku: '6500142', namaItem: 'Lifree Pad Penghemat Perekat - 15 pads' },
  { sku: '6503009', namaItem: 'Mamypoko Skin Comfort Pants M 32' },
  { sku: '6503029', namaItem: 'Lifree Pad Perlak Antibacterial isi 7 Pcs' },
  { sku: '6503311', namaItem: 'Charm Pembalut Safe Night 29cm Wing 30 pads' },
  { sku: '6503733', namaItem: 'CHARM COOLING FRESH 23CM W 15C' },
  { sku: '6503860', namaItem: 'Lifree Popok Dewasa Perekat L 24 E-Box' },
  { sku: '6503865', namaItem: 'Deli-Joy Sendok Tuna Cklg Salmon 10gx4' },
  { sku: '6503866', namaItem: 'DELI JOY SENDOK TUNA CKLG SEAFOOD' },
  { sku: '6504064', namaItem: 'Deli-Joy Creamy Tuna Ayam (14gx4) ID' },
  { sku: '6504225', namaItem: 'DELI JOY POUCH TUNA & KATSUOBUSHI 61G' },
  { sku: '6504627', namaItem: 'Mamypoko Royal Soft Organic Cotton Pants S 32' },
  { sku: '6504641', namaItem: 'Mamypoko Royal Soft Organic Cotton Pants M 34 Girl' },
  { sku: '6504646', namaItem: 'Mamypoko Royal Soft Organic Cotton Pants L 28 Boy' },
  { sku: '6504786', namaItem: 'Deli-Joy Jelly Sup Ikan Kakap 14gx4' },
  { sku: '6505260', namaItem: 'LIFREE CELANA EXTRA L16 H' },
  { sku: '6505272', namaItem: 'Lifree Popok Dewasa Celana Extra L4' },
  { sku: '6505304', namaItem: 'CHARM SAFE NIGHT DAUN SIRIH 29CM W 17P' },
  { sku: '6505373', namaItem: 'Lifree Popok Dewasa Celana Ekstra Serap L 24 E-Box' },
  { sku: '6505607', namaItem: 'Deli-Joy Dry Ayam Tuna Teri 500g' },
  { sku: '6505608', namaItem: 'Deli-Joy Makanan Kucing Kering Adult Ayam Tuna Topping Teri & Salmon 500 Gr' },
  { sku: '6505610', namaItem: 'Deli Joy Dry Food 50 Gr' },
  { sku: '6505640', namaItem: 'Charm Safe Night 29cm Non-Gathers 18P' },
  { sku: '6505762', namaItem: 'Charm Cooling Fresh 23cm 15P' },
  { sku: '6505970', namaItem: 'Lifree Popok Perekat L7' },
  { sku: '6505992', namaItem: 'Popok Dewasa Lifree Perekat - L 15' },
];

function createInitialData() {
  const users = [
    {
      id: 'usr-1',
      username: 'superadmin',
      passwordHash: hashPassword('SuperAdmin@2026'),
      fullName: 'Raka Pratama (Super Admin)',
      role: 'SUPER_ADMIN',
      active: true,
      createdAt: dayOffsetIso(14),
    },
    {
      id: 'usr-2',
      username: 'pickup',
      passwordHash: hashPassword('Pickup@2026'),
      fullName: 'Budi Santoso (Armada Pickup)',
      role: 'PETUGAS_PICKUP',
      active: true,
      createdAt: dayOffsetIso(14),
    },
    {
      id: 'usr-3',
      username: 'admin',
      passwordHash: hashPassword('Admin@2026'),
      fullName: 'Siti Rahma (Admin Gudang)',
      role: 'PETUGAS_ADMIN',
      active: true,
      createdAt: dayOffsetIso(14),
    },
    {
      id: 'usr-4',
      username: 'outbound',
      passwordHash: hashPassword('Outbound@2026'),
      fullName: 'Dimas Wijaya (Checker Outbound)',
      role: 'PETUGAS_OUTBOUND',
      active: true,
      createdAt: dayOffsetIso(14),
    },
    {
      id: 'usr-5',
      username: 'customer',
      passwordHash: hashPassword('Customer@2026'),
      fullName: 'PT Affiliate Nusantara (Customer)',
      role: 'POV_CUSTOMER',
      active: true,
      createdAt: dayOffsetIso(14),
    },
  ];

  const racks = [
    ...Array.from({ length: 10 }, (_, i) => ({
      code: `GM-PL-${String(i + 1).padStart(2, '0')}`,
      zone: 'Zona PL - Pallet',
      capacity: 500,
      active: true,
    })),
    ...Array.from({ length: 10 }, (_, i) => ({
      code: `GM-STR-${String(i + 1).padStart(2, '0')}`,
      zone: 'Zona STR - Storage',
      capacity: 800,
      active: true,
    })),
  ];

  return {
    version: 1,
    users,
    racks,
    itemMaster: INITIAL_ITEM_MASTER.map((it) => ({ ...it })),
    salesOrders: [],
    inboundReceipts: [],
    putawayTasks: [],
    stockBatches: [],
    outboundOrders: [],
    auditLogs: [],
  };
}

function getStorageMode() {
  if (getSupabaseConfig().configured) return 'supabase';
  return 'ephemeral-tmp';
}

async function loadState() {
  const mode = getStorageMode();
  if (mode === 'supabase') {
    const cfg = getSupabaseConfig();
    const res = await fetch(`${cfg.url}/rest/v1/wms_state?id=eq.main&select=payload`, {
      method: 'GET',
      cache: 'no-store',
      headers: supabaseHeaders(cfg, { Accept: 'application/json', 'Cache-Control': 'no-cache' }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Supabase loadState failed (${res.status}): ${errText}`);
    }
    const rows = await res.json();
    if (Array.isArray(rows) && rows.length > 0 && rows[0].payload) {
      return typeof rows[0].payload === 'string' ? JSON.parse(rows[0].payload) : rows[0].payload;
    }
    const initial = createInitialData();
    await saveState(initial);
    return initial;
  }

  if (fs.existsSync(TMP_FILE)) {
    return JSON.parse(fs.readFileSync(TMP_FILE, 'utf8'));
  }
  const initial = createInitialData();
  fs.writeFileSync(TMP_FILE, JSON.stringify(initial, null, 2));
  return initial;
}

async function saveState(state) {
  const mode = getStorageMode();
  state.version = (state.version || 0) + 1;
  const now = new Date().toISOString();

  if (mode === 'supabase') {
    const cfg = getSupabaseConfig();
    const res = await fetch(`${cfg.url}/rest/v1/wms_state?on_conflict=id`, {
      method: 'POST',
      headers: supabaseHeaders(cfg, {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      }),
      body: JSON.stringify({
        id: 'main',
        payload: state,
        updated_at: now,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Supabase saveState failed (${res.status}): ${errText}`);
    }
    return;
  }

  fs.writeFileSync(TMP_FILE, JSON.stringify(state));
}

module.exports = {
  INITIAL_ITEM_MASTER,
  createInitialData,
  getStorageMode,
  getSupabaseConfig,
  loadState,
  saveState,
};
