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

function dayOffsetDate(daysAgo) {
  return dayOffsetIso(daysAgo).slice(0, 10);
}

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

  const salesOrders = [
    {
      id: 'so-1001',
      noSo: 'SO-2026-001',
      suratTugasNo: 'STP-SO-2026-001',
      lokasi: 'Hub Affiliate Jakarta Barat - Gudang Supplier A',
      tanggalPickup: dayOffsetDate(5),
      items: [
        { sku: 'SKU-AFF-101', namaItem: 'Serum Vitamin C 30ml', qty: 120 },
        { sku: 'SKU-AFF-102', namaItem: 'Earbuds Wireless Pro', qty: 60 },
      ],
      status: 'INBOUND_COMPLETED',
      createdBy: 'admin',
      createdAt: dayOffsetIso(5, 8),
      pickup: {
        startedBy: 'pickup',
        startedAt: dayOffsetIso(5, 9),
        arrivedAt: dayOffsetIso(5, 10),
        geotag: { lat: -6.175392, lng: 106.827153, accuracy: 14, capturedAt: dayOffsetIso(5, 10) },
        loadingChecks: { noSo: true, sku: true, namaItem: true, qty: true },
        loadingCompletedAt: dayOffsetIso(5, 11),
        handoverResult: 'SESUAI',
        handoverNotes: '',
        handoverAt: dayOffsetIso(5, 12),
      },
    },
    {
      id: 'so-1002',
      noSo: 'SO-2026-002',
      suratTugasNo: 'STP-SO-2026-002',
      lokasi: 'Hub Affiliate Bekasi - Distributor Utama',
      tanggalPickup: dayOffsetDate(2),
      items: [
        { sku: 'SKU-AFF-101', namaItem: 'Serum Vitamin C 30ml', qty: 80 },
        { sku: 'SKU-AFF-103', namaItem: 'Tumbler Vacuum 500ml', qty: 100 },
      ],
      status: 'INBOUND_COMPLETED',
      createdBy: 'admin',
      createdAt: dayOffsetIso(2, 8),
      pickup: {
        startedBy: 'pickup',
        startedAt: dayOffsetIso(2, 9),
        arrivedAt: dayOffsetIso(2, 10),
        geotag: { lat: -6.23827, lng: 106.975573, accuracy: 18, capturedAt: dayOffsetIso(2, 10) },
        loadingChecks: { noSo: true, sku: true, namaItem: true, qty: true },
        loadingCompletedAt: dayOffsetIso(2, 11),
        handoverResult: 'SESUAI',
        handoverNotes: '',
        handoverAt: dayOffsetIso(2, 12),
      },
    },
    {
      id: 'so-1003',
      noSo: 'SO-2026-003',
      suratTugasNo: 'STP-SO-2026-003',
      lokasi: 'Seller Hub Tangerang - Blok C3',
      tanggalPickup: dayOffsetDate(0),
      items: [
        { sku: 'SKU-AFF-102', namaItem: 'Earbuds Wireless Pro', qty: 40 },
        { sku: 'SKU-AFF-104', namaItem: 'Tripod Ringlight Studio', qty: 35 },
      ],
      status: 'PENDING_PICKUP',
      createdBy: 'admin',
      createdAt: dayOffsetIso(0, 8),
      pickup: null,
    },
  ];

  const inboundReceipts = [
    {
      id: 'inb-1001',
      noSo: 'SO-2026-001',
      putawayNo: 'STW-2026-001',
      manualEntry: false,
      lokasi: 'Hub Affiliate Jakarta Barat - Gudang Supplier A',
      receivedBy: 'admin',
      receivedAt: dayOffsetIso(5, 13),
      status: 'COMPLETED',
      lines: [
        { sku: 'SKU-AFF-101', namaItem: 'Serum Vitamin C 30ml', qty: 120, rackCode: 'GM-PL-01', putawayVerified: true },
        { sku: 'SKU-AFF-102', namaItem: 'Earbuds Wireless Pro', qty: 60, rackCode: 'GM-STR-01', putawayVerified: true },
      ],
    },
    {
      id: 'inb-1002',
      noSo: 'SO-2026-002',
      putawayNo: 'STW-2026-002',
      manualEntry: false,
      lokasi: 'Hub Affiliate Bekasi - Distributor Utama',
      receivedBy: 'admin',
      receivedAt: dayOffsetIso(2, 13),
      status: 'COMPLETED',
      lines: [
        { sku: 'SKU-AFF-101', namaItem: 'Serum Vitamin C 30ml', qty: 80, rackCode: 'GM-PL-02', putawayVerified: true },
        { sku: 'SKU-AFF-103', namaItem: 'Tumbler Vacuum 500ml', qty: 100, rackCode: 'GM-STR-02', putawayVerified: true },
      ],
    },
  ];

  const putawayTasks = [
    {
      id: 'put-1001',
      putawayNo: 'STW-2026-001',
      noSo: 'SO-2026-001',
      status: 'COMPLETED',
      createdAt: dayOffsetIso(5, 13),
      completedAt: dayOffsetIso(5, 14),
      completedBy: 'admin',
      lines: [
        { id: 'pl-1', sku: 'SKU-AFF-101', namaItem: 'Serum Vitamin C 30ml', qty: 120, targetRack: 'GM-PL-01', scannedRack: 'GM-PL-01', verifiedAt: dayOffsetIso(5, 14) },
        { id: 'pl-2', sku: 'SKU-AFF-102', namaItem: 'Earbuds Wireless Pro', qty: 60, targetRack: 'GM-STR-01', scannedRack: 'GM-STR-01', verifiedAt: dayOffsetIso(5, 14) },
      ],
    },
    {
      id: 'put-1002',
      putawayNo: 'STW-2026-002',
      noSo: 'SO-2026-002',
      status: 'COMPLETED',
      createdAt: dayOffsetIso(2, 13),
      completedAt: dayOffsetIso(2, 14),
      completedBy: 'admin',
      lines: [
        { id: 'pl-3', sku: 'SKU-AFF-101', namaItem: 'Serum Vitamin C 30ml', qty: 80, targetRack: 'GM-PL-02', scannedRack: 'GM-PL-02', verifiedAt: dayOffsetIso(2, 14) },
        { id: 'pl-4', sku: 'SKU-AFF-103', namaItem: 'Tumbler Vacuum 500ml', qty: 100, targetRack: 'GM-STR-02', scannedRack: 'GM-STR-02', verifiedAt: dayOffsetIso(2, 14) },
      ],
    },
  ];

  // Notice: SKU-AFF-101 exists in TWO batches (GM-PL-01 from 5 days ago, GM-PL-02 from 2 days ago)
  // Ideal for demonstrating & testing FIFO picking across multiple racks!
  const stockBatches = [
    {
      id: 'bat-1001',
      noSo: 'SO-2026-001',
      putawayNo: 'STW-2026-001',
      sku: 'SKU-AFF-101',
      namaItem: 'Serum Vitamin C 30ml',
      rackCode: 'GM-PL-01',
      qtyInitial: 120,
      qtyRemaining: 70,
      qtyReserved: 0,
      inboundAt: dayOffsetIso(5, 14),
    },
    {
      id: 'bat-1002',
      noSo: 'SO-2026-001',
      putawayNo: 'STW-2026-001',
      sku: 'SKU-AFF-102',
      namaItem: 'Earbuds Wireless Pro',
      rackCode: 'GM-STR-01',
      qtyInitial: 60,
      qtyRemaining: 45,
      qtyReserved: 0,
      inboundAt: dayOffsetIso(5, 14),
    },
    {
      id: 'bat-1003',
      noSo: 'SO-2026-002',
      putawayNo: 'STW-2026-002',
      sku: 'SKU-AFF-101',
      namaItem: 'Serum Vitamin C 30ml',
      rackCode: 'GM-PL-02',
      qtyInitial: 80,
      qtyRemaining: 80,
      qtyReserved: 0,
      inboundAt: dayOffsetIso(2, 14),
    },
    {
      id: 'bat-1004',
      noSo: 'SO-2026-002',
      putawayNo: 'STW-2026-002',
      sku: 'SKU-AFF-103',
      namaItem: 'Tumbler Vacuum 500ml',
      rackCode: 'GM-STR-02',
      qtyInitial: 100,
      qtyRemaining: 80,
      qtyReserved: 0,
      inboundAt: dayOffsetIso(2, 14),
    },
  ];

  const outboundOrders = [
    {
      id: 'ord-1001',
      noOrder: 'ORD-2026-001',
      pickingNo: 'PK-2026-001',
      customer: 'Live Commerce Studio Jakarta',
      tanggalOrder: dayOffsetDate(3),
      status: 'OUTBOUND_APPROVED',
      createdBy: 'admin',
      createdAt: dayOffsetIso(3, 10),
      items: [
        { sku: 'SKU-AFF-101', namaItem: 'Serum Vitamin C 30ml', qty: 50 },
        { sku: 'SKU-AFF-102', namaItem: 'Earbuds Wireless Pro', qty: 15 },
      ],
      pickingLines: [
        {
          id: 'pkl-1',
          batchId: 'bat-1001',
          sku: 'SKU-AFF-101',
          namaItem: 'Serum Vitamin C 30ml',
          rackCode: 'GM-PL-01',
          qtyRequired: 50,
          qtyPicked: 50,
          scannedRack: 'GM-PL-01',
          inboundAt: dayOffsetIso(5, 14),
          pickedAt: dayOffsetIso(3, 11),
        },
        {
          id: 'pkl-2',
          batchId: 'bat-1002',
          sku: 'SKU-AFF-102',
          namaItem: 'Earbuds Wireless Pro',
          rackCode: 'GM-STR-01',
          qtyRequired: 15,
          qtyPicked: 15,
          scannedRack: 'GM-STR-01',
          inboundAt: dayOffsetIso(5, 14),
          pickedAt: dayOffsetIso(3, 11),
        },
      ],
      pickingCompletedAt: dayOffsetIso(3, 11),
      pickingCompletedBy: 'admin',
      outbound: {
        tanggalKeluar: dayOffsetDate(3),
        approvedAt: dayOffsetIso(3, 15),
        approvedBy: 'outbound',
        photoUrl: '',
        notes: 'Pengiriman batch promo live affiliate',
      },
    },
    {
      id: 'ord-1002',
      noOrder: 'ORD-2026-002',
      pickingNo: 'PK-2026-002',
      customer: 'Creator Affiliate Bandung',
      tanggalOrder: dayOffsetDate(1),
      status: 'OUTBOUND_APPROVED',
      createdBy: 'admin',
      createdAt: dayOffsetIso(1, 10),
      items: [{ sku: 'SKU-AFF-103', namaItem: 'Tumbler Vacuum 500ml', qty: 20 }],
      pickingLines: [
        {
          id: 'pkl-3',
          batchId: 'bat-1004',
          sku: 'SKU-AFF-103',
          namaItem: 'Tumbler Vacuum 500ml',
          rackCode: 'GM-STR-02',
          qtyRequired: 20,
          qtyPicked: 20,
          scannedRack: 'GM-STR-02',
          inboundAt: dayOffsetIso(2, 14),
          pickedAt: dayOffsetIso(1, 11),
        },
      ],
      pickingCompletedAt: dayOffsetIso(1, 11),
      pickingCompletedBy: 'admin',
      outbound: {
        tanggalKeluar: dayOffsetDate(1),
        approvedAt: dayOffsetIso(1, 14),
        approvedBy: 'outbound',
        photoUrl: '',
        notes: 'Packing aman bubble wrap',
      },
    },
  ];

  const auditLogs = [
    {
      id: 'log-1',
      actor: 'admin',
      role: 'PETUGAS_ADMIN',
      action: 'CREATE_SO',
      summary: 'Membuat SO-2026-003 untuk pickup Seller Hub Tangerang',
      createdAt: dayOffsetIso(0, 8),
    },
    {
      id: 'log-2',
      actor: 'outbound',
      role: 'PETUGAS_OUTBOUND',
      action: 'APPROVE_OUTBOUND',
      summary: 'Approve Outbound ORD-2026-002 (20 unit Tumbler Vacuum 500ml dari GM-STR-02)',
      createdAt: dayOffsetIso(1, 14),
    },
  ];

  return {
    version: 1,
    users,
    racks,
    salesOrders,
    inboundReceipts,
    putawayTasks,
    stockBatches,
    outboundOrders,
    auditLogs,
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
      headers: supabaseHeaders(cfg, { Accept: 'application/json' }),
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

  // Fallback ephemeral /tmp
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
  createInitialData,
  getStorageMode,
  getSupabaseConfig,
  loadState,
  saveState,
};
