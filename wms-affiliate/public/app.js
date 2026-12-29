(() => {
  'use strict';

  const STORAGE_TOKEN_KEY = 'wms_affiliate_token';
  const STORAGE_USER_KEY = 'wms_affiliate_user';

  const ROLE_LABELS = {
    SUPER_ADMIN: 'Super Admin',
    PETUGAS_PICKUP: 'Petugas Pickup',
    PETUGAS_ADMIN: 'Petugas Admin',
    PETUGAS_OUTBOUND: 'Petugas Outbound',
    POV_CUSTOMER: 'POV Customer',
  };

  const STATUS_META = {
    PENDING_PICKUP: { label: 'Menunggu Pickup', cls: 'badge-indigo' },
    ON_WAY_TO_PICKUP: { label: 'Menuju Lokasi Pickup', cls: 'badge-blue' },
    ARRIVED_AT_LOCATION: { label: 'Geotag Terekam (Validasi Checker)', cls: 'badge-cyan' },
    IN_TRANSIT_TO_WAREHOUSE: { label: 'Validasi Checker Warehouse', cls: 'badge-purple' },
    PICKUP_COMPLETED: { label: 'Pickup Selesai (Siap Input)', cls: 'badge-warning' },
    INBOUND_RECEIVED: { label: 'Proses Putaway', cls: 'badge-cyan' },
    INBOUND_COMPLETED: { label: 'Inbound Selesai (Stock Masuk)', cls: 'badge-success' },
    PENDING_PUTAWAY: { label: 'Menunggu Putaway', cls: 'badge-warning' },
    COMPLETED: { label: 'Selesai', cls: 'badge-success' },
    PENDING_PICKING: { label: 'Menunggu Picking', cls: 'badge-warning' },
    PICKING_COMPLETED: { label: 'Picking Selesai (Siap Outbound)', cls: 'badge-cyan' },
    OUTBOUND_APPROVED: { label: 'Outbound Approved', cls: 'badge-success' },
  };

  const MENU_CONFIG = [
    { id: 'dashboard', section: 'Monitoring', label: 'Dashboard', sub: 'Ringkasan stock, inbound & outbound harian', icon: 'chart' },
    { id: 'input-so', section: 'Inbound & Pickup', label: 'Input SO', sub: 'Buat Sales Order & cetak Surat Tugas Pickup', icon: 'file-plus' },
    { id: 'pickup', section: 'Inbound & Pickup', label: 'Proses Pickup', sub: 'Alur Pickup: Pickup -> Geotag -> Validasi Checker Warehouse + Bukti Foto', icon: 'truck' },
    { id: 'inbound', section: 'Inbound & Pickup', label: 'Input Barang ke Sistem', sub: 'Scan SO, anti-duplikasi & saran rak penyimpanan', icon: 'inbox' },
    { id: 'putaway', section: 'Inbound & Pickup', label: 'Menu Putaway', sub: 'Scan surat tugas & validasi barcode rak fisik', icon: 'layers' },
    { id: 'order', section: 'Outbound (FIFO)', label: 'Menu Order', sub: 'Buat order keluar & alokasi otomatis FIFO', icon: 'shopping-bag' },
    { id: 'picking', section: 'Outbound (FIFO)', label: 'Menu Picking', sub: 'Scan rak sesuai FIFO & input jumlah diambil', icon: 'scan' },
    { id: 'outbound', section: 'Outbound (FIFO)', label: 'Menu Outbound', sub: 'Verifikasi barang keluar, foto dokumentasi & approve', icon: 'check-circle' },
    { id: 'inventory', section: 'Monitoring', label: 'Stock & Master Rak', sub: 'Kartu stock FIFO per batch & kapasitas rak', icon: 'box' },
    { id: 'tracking-pickup', section: 'Tracking Customer', label: 'Cek Tracking Pickup', sub: 'Pantau status armada pickup & serah terima', icon: 'map-pin' },
    { id: 'tracking-outbound', section: 'Tracking Customer', label: 'Cek Tracking Outbound', sub: 'Pantau status order, picking & bukti keluar', icon: 'package-check' },
    { id: 'users', section: 'Administrasi', label: 'Manajemen User', sub: 'Kelola akun & role operasional WMS', icon: 'users' },
  ];

  const appState = {
    token: localStorage.getItem(STORAGE_TOKEN_KEY) || '',
    user: null,
    wms: null,
    storageMode: 'syncing',
    supabaseConfigured: false,
    activeMenu: '',
    // Per-view UI states
    dashFrom: offsetDate(-7),
    dashThru: offsetDate(0),
    soDraftItems: [{ sku: '', namaItem: '', qty: '' }],
    editingSoId: null,
    inboundTab: 'scan', // 'scan' | 'manual'
    scannedSoNo: '',
    inboundDraftAssignments: [],
    manualLines: [{ sku: '', namaItem: '', qty: '', rackCode: '' }],
    selectedPutawayId: '',
    orderDraftItems: [{ sku: '', namaItem: '', qty: '' }],
    selectedPickingId: '',
    selectedOutboundId: '',
    outboundPhotoUrl: '',
    outboundUploading: false,
    trackingPickupQuery: '',
    trackingOutboundQuery: '',
    pickupChecks: {}, // { [soId]: { noSo, sku, namaItem, qty } }
    handoverDraft: {}, // { [soId]: { noSo, sku, namaItem, qty, result, notes } }
  };

  function offsetDate(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }

  function todayStr() {
    return new Date().toISOString().slice(0, 10);
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtDateTime(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function fmtDate(dStr) {
    if (!dStr) return '-';
    const d = new Date(`${dStr.slice(0, 10)}T00:00:00`);
    if (Number.isNaN(d.getTime())) return dStr;
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function statusBadge(status) {
    const m = STATUS_META[status] || { label: status, cls: 'badge-gray' };
    return `<span class="badge ${m.cls}">${esc(m.label)}</span>`;
  }

  function iconSvg(name, size = 17) {
    const props = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"`;
    const map = {
      'chart': `<svg ${props}><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg>`,
      'file-plus': `<svg ${props}><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/><path d="M12 12v6"/></svg>`,
      'truck': `<svg ${props}><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>`,
      'inbox': `<svg ${props}><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>`,
      'layers': `<svg ${props}><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/></svg>`,
      'shopping-bag': `<svg ${props}><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`,
      'scan': `<svg ${props}><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>`,
      'check-circle': `<svg ${props}><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
      'box': `<svg ${props}><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>`,
      'map-pin': `<svg ${props}><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`,
      'package-check': `<svg ${props}><path d="m16 16 2 2 4-4"/><path d="M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l2-1.14"/><path d="m7.5 4.27 9 5.15"/><polyline points="3.29 7 12 12 20.71 7"/><line x1="12" y1="22" x2="12" y2="12"/></svg>`,
      'users': `<svg ${props}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
      'printer': `<svg ${props}><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="6" y="14"/></svg>`,
      'trash': `<svg ${props}><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>`,
      'edit': `<svg ${props}><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>`,
    };
    return map[name] || '';
  }

  function toast(message, type = 'info') {
    const root = document.getElementById('toast-root');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 4500);
  }

  async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (appState.token) {
      headers.Authorization = `Bearer ${appState.token}`;
    }
    if (options.body && typeof options.body === 'object') {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(options.body);
    }
    const controller = new AbortController();
    const timeoutMs = options.timeoutMs || 25000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(url, { cache: 'no-store', signal: controller.signal, ...options, headers });
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('Koneksi timeout saat menghubungi server. Silakan coba lagi.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && appState.token) {
        logout();
      }
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  async function runAction(action, payload) {
    const res = await api('/api/wms/action', {
      method: 'POST',
      body: { action, payload },
    });
    if (res.state) {
      appState.wms = res.state;
    }
    if (res.message) {
      toast(res.message, 'success');
    }
    render();
    return res;
  }

  async function bootstrap() {
    if (!appState.token) {
      showLogin();
      return;
    }
    try {
      const res = await api('/api/wms/bootstrap');
      appState.user = res.user;
      appState.wms = res.state;
      appState.storageMode = res.storageMode;
      appState.supabaseConfigured = Boolean(res.supabaseConfigured);
      localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(res.user));

      const allowedMenus = res.user.menus || [];
      if (!allowedMenus.includes(appState.activeMenu)) {
        appState.activeMenu = allowedMenus[0] || 'dashboard';
      }
      showApp();
      render();
    } catch (err) {
      toast(err.message, 'error');
      logout();
    }
  }

  function showLogin() {
    document.getElementById('login-screen').classList.remove('hidden');
    document.getElementById('app-shell').classList.add('hidden');
  }

  function showApp() {
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
  }

  function logout() {
    appState.token = '';
    appState.user = null;
    appState.wms = null;
    appState.activeMenu = '';
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    localStorage.removeItem(STORAGE_USER_KEY);
    showLogin();
  }

  // === COMPUTED WAREHOUSE HELPERS ===
  function getRackSummaries() {
    const racks = appState.wms?.racks || [];
    const batches = appState.wms?.stockBatches || [];
    const putaways = appState.wms?.putawayTasks || [];

    return racks.map((r) => {
      const used = batches
        .filter((b) => b.rackCode === r.code && b.qtyRemaining > 0)
        .reduce((s, b) => s + Number(b.qtyRemaining), 0);
      const pending = putaways
        .filter((p) => p.status !== 'COMPLETED')
        .reduce((s, p) => s + p.lines.filter((l) => l.targetRack === r.code).reduce((a, l) => a + Number(l.qty), 0), 0);
      const available = Math.max(0, Number(r.capacity) - used - pending);
      return { ...r, used, pending, available };
    });
  }

  function suggestRackForQty(qty, extraAllocations = {}) {
    const racks = getRackSummaries().filter((r) => r.active);
    const ranked = racks
      .map((r) => {
        const avail = r.available - (extraAllocations[r.code] || 0);
        return { ...r, availAfter: avail };
      })
      .filter((r) => r.availAfter >= Number(qty || 0))
      .sort((a, b) => b.availAfter - a.availAfter);
    return ranked[0]?.code || (racks[0]?.code || '');
  }

  function getSkuStockMap() {
    const map = {};
    for (const b of appState.wms?.stockBatches || []) {
      if (b.qtyRemaining <= 0) continue;
      if (!map[b.sku]) {
        map[b.sku] = { sku: b.sku, namaItem: b.namaItem, totalRemaining: 0, totalReserved: 0, available: 0, racks: new Set() };
      }
      map[b.sku].totalRemaining += Number(b.qtyRemaining);
      map[b.sku].totalReserved += Number(b.qtyReserved || 0);
      map[b.sku].available += Math.max(0, Number(b.qtyRemaining) - Number(b.qtyReserved || 0));
      map[b.sku].racks.add(b.rackCode);
    }
    return map;
  }

  function previewFifoAllocation(items) {
    const batches = (appState.wms?.stockBatches || [])
      .filter((b) => b.qtyRemaining - (b.qtyReserved || 0) > 0)
      .slice()
      .sort((a, b) => new Date(a.inboundAt) - new Date(b.inboundAt) || a.id.localeCompare(b.id));

    const tempUsed = {};
    const result = [];
    let hasError = false;

    for (const it of items) {
      const sku = String(it.sku || '').trim().toUpperCase();
      const qty = Number(it.qty);
      if (!sku || !qty || qty <= 0) continue;
      const eligible = batches.filter((b) => b.sku === sku);
      let rem = qty;
      for (const b of eligible) {
        if (rem <= 0) break;
        const avail = b.qtyRemaining - (b.qtyReserved || 0) - (tempUsed[b.id] || 0);
        if (avail <= 0) continue;
        const take = Math.min(avail, rem);
        tempUsed[b.id] = (tempUsed[b.id] || 0) + take;
        rem -= take;
        result.push({
          sku,
          namaItem: b.namaItem,
          rackCode: b.rackCode,
          take,
          inboundAt: b.inboundAt,
          noSo: b.noSo,
        });
      }
      if (rem > 0) {
        hasError = true;
        result.push({ sku, namaItem: it.namaItem || sku, rackCode: 'STOCK KURANG', take: rem, error: true });
      }
    }
    return { lines: result, hasError };
  }

  function getMenuBadges() {
    const wms = appState.wms;
    if (!wms) return {};
    return {
      pickup: wms.salesOrders.filter((s) => ['PENDING_PICKUP', 'ON_WAY_TO_PICKUP', 'ARRIVED_AT_LOCATION', 'IN_TRANSIT_TO_WAREHOUSE'].includes(s.status)).length,
      inbound: wms.salesOrders.filter((s) => s.status === 'PICKUP_COMPLETED').length,
      putaway: wms.putawayTasks.filter((p) => p.status !== 'COMPLETED').length,
      picking: wms.outboundOrders.filter((o) => o.status === 'PENDING_PICKING').length,
      outbound: wms.outboundOrders.filter((o) => o.status === 'PICKING_COMPLETED').length,
    };
  }

  // === SVG BARCODE GENERATOR (CODE 39 VISUAL FOR PRINT) ===
  function renderBarcodeSvg(code) {
    const str = String(code || 'WMS').toUpperCase();
    let x = 4;
    const bars = [];
    for (let i = 0; i < str.length; i++) {
      const charCode = str.charCodeAt(i);
      for (let b = 0; b < 5; b++) {
        const w = ((charCode >> b) & 1) ? 3 : 1.5;
        if (b % 2 === 0) {
          bars.push(`<rect x="${x}" y="2" width="${w}" height="38" fill="#0F172A"/>`);
        }
        x += w + 1.5;
      }
      x += 2;
    }
    return `<svg width="${Math.max(160, x + 4)}" height="44" viewBox="0 0 ${Math.max(160, x + 4)} 44" xmlns="http://www.w3.org/2000/svg">${bars.join('')}</svg>`;
  }

  function openPrintDocument(html) {
    const printRoot = document.getElementById('print-root');
    printRoot.innerHTML = html;
    setTimeout(() => window.print(), 120);
  }

  function printSuratTugasSO(so) {
    const rows = so.items
      .map(
        (it, i) => `
      <tr>
        <td style="text-align:center">${i + 1}</td>
        <td class="mono">${esc(it.sku)}</td>
        <td>${esc(it.namaItem)}</td>
        <td style="text-align:right" class="mono"><strong>${it.qty}</strong></td>
        <td style="text-align:center">[ &nbsp; ] Sesuai</td>
      </tr>`
      )
      .join('');

    const html = `
      <div class="print-doc">
        <div class="print-header">
          <div>
            <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;color:#4E47E5">AFFILIATE WAREHOUSE MANAGEMENT SYSTEM</div>
            <h2 style="margin:4px 0 2px;font-size:20px">SURAT TUGAS PICKUP BARANG (SO)</h2>
            <div style="font-size:12px;color:#475569">Dokumen resmi penjemputan armada &amp; serah terima checker gudang</div>
          </div>
          <div style="text-align:right">
            ${renderBarcodeSvg(so.noSo)}
            <div class="mono" style="font-size:12px;font-weight:700;margin-top:2px">${esc(so.suratTugasNo)}</div>
          </div>
        </div>
        <table style="width:100%;font-size:12.5px;margin-bottom:12px">
          <tr>
            <td style="width:140px"><strong>Nomor SO</strong></td>
            <td class="mono">: ${esc(so.noSo)}</td>
            <td style="width:140px"><strong>Tanggal Pickup</strong></td>
            <td>: ${fmtDate(so.tanggalPickup)}</td>
          </tr>
          <tr>
            <td><strong>Lokasi Pickup</strong></td>
            <td>: ${esc(so.lokasi)}</td>
            <td><strong>Dibuat Oleh</strong></td>
            <td>: ${esc(so.createdBy)} (${fmtDateTime(so.createdAt)})</td>
          </tr>
        </table>
        <table class="print-table">
          <thead>
            <tr>
              <th style="width:40px;text-align:center">No</th>
              <th style="width:150px">No SKU</th>
              <th>Nama Item</th>
              <th style="width:90px;text-align:right">Qty</th>
              <th style="width:120px;text-align:center">Cek Muat / Checker</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="print-sigs">
          <div><div>Petugas Admin</div><div class="sig-box">${esc(so.createdBy)}</div></div>
          <div><div>Petugas Armada Pickup</div><div class="sig-box">Nama &amp; Tanda Tangan</div></div>
          <div><div>Petugas Checker Gudang</div><div class="sig-box">Nama &amp; Cap Gudang</div></div>
        </div>
      </div>`;
    openPrintDocument(html);
  }

  function printSuratTugasPutaway(task) {
    const rows = task.lines
      .map(
        (l, i) => `
      <tr>
        <td style="text-align:center">${i + 1}</td>
        <td class="mono">${esc(l.sku)}</td>
        <td>${esc(l.namaItem)}</td>
        <td style="text-align:right" class="mono"><strong>${l.qty}</strong></td>
        <td class="mono"><strong>${esc(l.targetRack)}</strong></td>
        <td style="text-align:center">[ &nbsp; ] Verified</td>
      </tr>`
      )
      .join('');

    const html = `
      <div class="print-doc">
        <div class="print-header">
          <div>
            <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;color:#4E47E5">AFFILIATE WMS — INBOUND PUTAWAY</div>
            <h2 style="margin:4px 0 2px;font-size:20px">SURAT TUGAS PUTAWAY RAK</h2>
            <div style="font-size:12px;color:#475569">Wajib scan barcode rak tujuan pada sistem untuk konfirmasi stock masuk</div>
          </div>
          <div style="text-align:right">
            ${renderBarcodeSvg(task.putawayNo)}
            <div class="mono" style="font-size:12px;font-weight:700;margin-top:2px">${esc(task.putawayNo)}</div>
          </div>
        </div>
        <p style="font-size:12.5px"><strong>Nomor SO:</strong> <span class="mono">${esc(task.noSo)}</span> &nbsp;|&nbsp; <strong>Tanggal Terbit:</strong> ${fmtDateTime(task.createdAt)}</p>
        <table class="print-table">
          <thead>
            <tr><th style="width:40px">No</th><th>No SKU</th><th>Nama Item</th><th style="text-align:right">Qty</th><th>Target Rak</th><th style="text-align:center">Scan Rak</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
    openPrintDocument(html);
  }

  function printSuratTugasPicking(order) {
    const rows = order.pickingLines
      .map(
        (l, i) => `
      <tr>
        <td style="text-align:center">${i + 1}</td>
        <td class="mono"><strong>${esc(l.rackCode)}</strong></td>
        <td class="mono">${esc(l.sku)}</td>
        <td>${esc(l.namaItem)}</td>
        <td style="text-align:right" class="mono"><strong>${l.qtyRequired}</strong></td>
        <td class="mono">${fmtDate(l.inboundAt)}</td>
      </tr>`
      )
      .join('');

    const html = `
      <div class="print-doc">
        <div class="print-header">
          <div>
            <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;color:#4E47E5">AFFILIATE WMS — FIFO PICKING</div>
            <h2 style="margin:4px 0 2px;font-size:20px">SURAT TUGAS PICKING (FIFO)</h2>
            <div style="font-size:12px;color:#475569">Order: ${esc(order.noOrder)} — Customer: ${esc(order.customer)}</div>
          </div>
          <div style="text-align:right">
            ${renderBarcodeSvg(order.pickingNo)}
            <div class="mono" style="font-size:12px;font-weight:700;margin-top:2px">${esc(order.pickingNo)}</div>
          </div>
        </div>
        <table class="print-table">
          <thead>
            <tr><th style="width:40px">No</th><th>Rak Saran (FIFO)</th><th>No SKU</th><th>Nama Item</th><th style="text-align:right">Qty Ambil</th><th>Batch Masuk</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
    openPrintDocument(html);
  }

  function getKnownSkuCatalog() {
    const map = {};
    for (const it of appState.wms?.itemMaster || []) {
      if (it.sku && it.namaItem && !map[it.sku]) map[it.sku] = it.namaItem;
    }
    for (const b of appState.wms?.stockBatches || []) {
      if (b.sku && b.namaItem && !map[b.sku]) map[b.sku] = b.namaItem;
    }
    for (const s of appState.wms?.salesOrders || []) {
      for (const it of s.items || []) {
        if (it.sku && it.namaItem && !map[it.sku]) map[it.sku] = it.namaItem;
      }
    }
    return map;
  }

  function downloadExcelXls(filename, sheets) {
    const xmlEsc = (v) =>
      String(v == null ? '' : v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const sheetsXml = sheets
      .map((sh) => {
        const headerRow = `<Row>${sh.headers
          .map((h) => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${xmlEsc(h)}</Data></Cell>`)
          .join('')}</Row>`;
        const dataRows = sh.rows
          .map(
            (r) =>
              `<Row>${r
                .map((cell) => {
                  const isNum = typeof cell === 'number' && Number.isFinite(cell);
                  return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${xmlEsc(cell)}</Data></Cell>`;
                })
                .join('')}</Row>`
          )
          .join('');
        const safeName = xmlEsc(sh.name).slice(0, 31);
        return `<Worksheet ss:Name="${safeName}"><Table>${headerRow}${dataRows}</Table></Worksheet>`;
      })
      .join('');

    const workbook = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="hdr">
      <Font ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#2E2585" ss:Pattern="Solid"/>
    </Style>
  </Styles>
  ${sheetsXml}
</Workbook>`;

    const blob = new Blob([workbook], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // === MODALS ===
  function openModal(title, bodyHtml) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-card">
        <div class="modal-head">
          <h3>${esc(title)}</h3>
          <button type="button" class="icon-btn" id="modal-close-btn" aria-label="Tutup">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </div>
        <div id="modal-body">${bodyHtml}</div>
      </div>`;
    root.classList.remove('hidden');
    document.getElementById('modal-close-btn').onclick = closeModal;
    root.onclick = (e) => {
      if (e.target === root) closeModal();
    };
  }

  function closeModal() {
    const root = document.getElementById('modal-root');
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  // === MAIN RENDER ===
  function render() {
    if (!appState.user || !appState.wms) return;
    renderSidebar();
    renderTopbar();
    renderActiveView();
  }

  function renderSidebar() {
    const nav = document.getElementById('sidebar-nav');
    const allowed = appState.user.menus || [];
    const badges = getMenuBadges();

    const visibleItems = MENU_CONFIG.filter((m) => allowed.includes(m.id));
    let lastSection = '';
    let html = '';
    for (const m of visibleItems) {
      if (m.section !== lastSection) {
        html += `<div class="nav-section">${esc(m.section)}</div>`;
        lastSection = m.section;
      }
      const badgeCount = badges[m.id] || 0;
      const badgeHtml = badgeCount > 0 ? `<span class="nav-badge">${badgeCount}</span>` : '';
      html += `
        <button type="button" class="nav-item ${appState.activeMenu === m.id ? 'active' : ''}" data-menu="${m.id}">
          <span class="nav-item-left">${iconSvg(m.icon)}<span>${esc(m.label)}</span></span>
          ${badgeHtml}
        </button>`;
    }
    nav.innerHTML = html;

    nav.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.activeMenu = btn.dataset.menu;
        closeMobileSidebar();
        render();
      });
    });

    const initials = (appState.user.fullName || appState.user.username)
      .split(' ')
      .slice(0, 2)
      .map((s) => s[0] || '')
      .join('')
      .toUpperCase();
    document.getElementById('sidebar-avatar').textContent = initials || 'WM';
    document.getElementById('sidebar-fullname').textContent = appState.user.fullName || appState.user.username;
    document.getElementById('sidebar-role').textContent = ROLE_LABELS[appState.user.role] || appState.user.role;
  }

  function renderTopbar() {
    const meta = MENU_CONFIG.find((m) => m.id === appState.activeMenu) || { label: 'WMS', sub: '' };
    document.getElementById('page-title').textContent = meta.label;
    document.getElementById('page-subtitle').textContent = meta.sub;

    const pill = document.getElementById('storage-pill');
    const labels = {
      'supabase': 'Supabase DB + Storage',
      'local-json-disk': 'Local Disk DB',
      'ephemeral-tmp': 'Temporary Mode (Set Supabase Env)',
    };
    pill.textContent = labels[appState.storageMode] || appState.storageMode;
    pill.style.background = appState.storageMode === 'ephemeral-tmp' ? 'var(--danger-bg)' : '';
    pill.style.color = appState.storageMode === 'ephemeral-tmp' ? 'var(--danger)' : '';
    pill.style.borderColor = appState.storageMode === 'ephemeral-tmp' ? 'var(--danger-border)' : '';
  }

  function renderActiveView() {
    const root = document.getElementById('view-root');
    switch (appState.activeMenu) {
      case 'dashboard': renderDashboard(root); break;
      case 'input-so': renderInputSO(root); break;
      case 'pickup': renderPickup(root); break;
      case 'inbound': renderInbound(root); break;
      case 'putaway': renderPutaway(root); break;
      case 'order': renderOrder(root); break;
      case 'picking': renderPicking(root); break;
      case 'outbound': renderOutbound(root); break;
      case 'inventory': renderInventory(root); break;
      case 'tracking-pickup': renderTrackingPickup(root); break;
      case 'tracking-outbound': renderTrackingOutbound(root); break;
      case 'users': renderUsers(root); break;
      default: root.innerHTML = `<div class="card">Menu tidak tersedia.</div>`;
    }
    if (appState.storageMode === 'ephemeral-tmp') {
      const warn = document.createElement('div');
      warn.className = 'alert alert-danger';
      warn.style.marginBottom = '16px';
      warn.innerHTML = '<strong>PERHATIAN — Database Supabase Belum Terhubung di Vercel!</strong> Saat ini aplikasi berjalan di mode sementara (<code>/tmp</code>). Data SO/Pickup akan hilang saat di-refresh dan tidak sinkron antar akun. Segera isi <code>SUPABASE_URL</code> dan <code>SUPABASE_SERVICE_ROLE_KEY</code> di <strong>Vercel &rarr; Settings &rarr; Environment Variables</strong> lalu <strong>Redeploy</strong>.';
      root.prepend(warn);
    }
  }

  // === 1. DASHBOARD ===
  function renderDashboard(root) {
    const from = appState.dashFrom;
    const thru = appState.dashThru;
    const batches = appState.wms.stockBatches || [];
    const putaways = appState.wms.putawayTasks || [];
    const orders = appState.wms.outboundOrders || [];

    const totalStock = batches.reduce((s, b) => s + Number(b.qtyRemaining), 0);
    const activeSkus = new Set(batches.filter((b) => b.qtyRemaining > 0).map((b) => b.sku)).size;

    const inRange = (dStr) => {
      if (!dStr) return false;
      const d = dStr.slice(0, 10);
      return (!from || d >= from) && (!thru || d <= thru);
    };

    // Total Inbound in range (from completed Putaway!)
    const inboundInRange = putaways.filter((p) => p.status === 'COMPLETED' && inRange(p.completedAt));
    const totalInboundQty = inboundInRange.reduce((s, p) => s + p.lines.reduce((a, l) => a + Number(l.qty), 0), 0);

    // Total Outbound in range (from Approved Outbound!)
    const outboundInRange = orders.filter((o) => o.status === 'OUTBOUND_APPROVED' && inRange(o.outbound?.tanggalKeluar || o.outbound?.approvedAt));
    const totalOutboundQty = outboundInRange.reduce((s, o) => s + o.items.reduce((a, i) => a + Number(i.qty), 0), 0);

    const activeTasksCount =
      appState.wms.salesOrders.filter((s) => !['INBOUND_COMPLETED'].includes(s.status)).length +
      orders.filter((o) => o.status !== 'OUTBOUND_APPROVED').length;

    // Group stock by SKU (canonical) so typo variations never split bars
    const bySkuMap = {};
    for (const b of batches) {
      if (b.qtyRemaining <= 0) continue;
      if (!bySkuMap[b.sku]) {
        bySkuMap[b.sku] = { label: `${b.namaItem} (${b.sku})`, qty: 0 };
      }
      bySkuMap[b.sku].qty += Number(b.qtyRemaining);
    }
    const itemChartRows = Object.values(bySkuMap)
      .map((x) => [x.label, x.qty])
      .sort((a, b) => b[1] - a[1]);
    const maxItemQty = Math.max(1, ...itemChartRows.map((x) => x[1]));

    // Build daily date series between from & thru
    const dailyDates = buildDateRange(from, thru);
    const dailyIn = {};
    const dailyOut = {};
    dailyDates.forEach((d) => { dailyIn[d] = 0; dailyOut[d] = 0; });
    for (const p of inboundInRange) {
      const d = (p.completedAt || '').slice(0, 10);
      if (dailyIn[d] != null) {
        dailyIn[d] += p.lines.reduce((a, l) => a + Number(l.qty), 0);
      }
    }
    for (const o of outboundInRange) {
      const d = (o.outbound?.tanggalKeluar || o.outbound?.approvedAt || '').slice(0, 10);
      if (dailyOut[d] != null) {
        dailyOut[d] += o.items.reduce((a, i) => a + Number(i.qty), 0);
      }
    }

    const barColors = ['#4E47E5', '#5E86F5', '#38B6F6', '#7D4AF6', '#2E2585'];

    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Filter Periode Laporan</h2>
            <p class="card-sub">Filter grafik barang masuk &amp; keluar berdasarkan rentang tanggal</p>
          </div>
          <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap">
            <div class="field">
              <label for="dash-from">Date From</label>
              <input id="dash-from" type="date" value="${esc(from)}" />
            </div>
            <div class="field">
              <label for="dash-thru">Date Thru</label>
              <input id="dash-thru" type="date" value="${esc(thru)}" />
            </div>
            <button type="button" id="dash-apply" class="btn btn-primary">Terapkan</button>
            <button type="button" id="dash-7d" class="btn btn-outline">7 Hari</button>
            <button type="button" id="dash-30d" class="btn btn-outline">30 Hari</button>
            <button type="button" id="dash-export-xls" class="btn btn-success">Download Excel</button>
          </div>
        </div>
      </div>

      <div class="grid-4 mt-16">
        <div class="kpi-card">
          <div class="kpi-label">Total Barang Keseluruhan</div>
          <div class="kpi-value">${totalStock.toLocaleString('id-ID')}</div>
          <div class="kpi-foot">${activeSkus} SKU aktif tersimpan di rak</div>
        </div>
        <div class="kpi-card c-cyan">
          <div class="kpi-label">Total Barang Keluar</div>
          <div class="kpi-value">${totalOutboundQty.toLocaleString('id-ID')}</div>
          <div class="kpi-foot">${outboundInRange.length} transaksi outbound approved</div>
        </div>
        <div class="kpi-card c-blue">
          <div class="kpi-label">Total Barang Masuk</div>
          <div class="kpi-value">${totalInboundQty.toLocaleString('id-ID')}</div>
          <div class="kpi-foot">${inboundInRange.length} putaway selesai dalam periode</div>
        </div>
        <div class="kpi-card c-purple">
          <div class="kpi-label">Proses Berjalan</div>
          <div class="kpi-value">${activeTasksCount}</div>
          <div class="kpi-foot">SO / Putaway / Picking / Outbound aktif</div>
        </div>
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <h3 class="card-title">Grafik Total Barang Berdasarkan Nama Item</h3>
            <p class="card-sub">Akumulasi stock tersedia di gudang saat ini per nama barang</p>
          </div>
        </div>
        ${
          itemChartRows.length === 0
            ? '<p class="muted">Belum ada stock barang di gudang.</p>'
            : `<div class="bar-list">
                ${itemChartRows
                  .map(
                    ([name, qty], idx) => `
                  <div class="bar-row">
                    <div class="bar-label" title="${esc(name)}">${esc(name)}</div>
                    <div class="bar-track">
                      <div class="bar-fill" style="width:${Math.max(4, Math.round((qty / maxItemQty) * 100))}%;background:${barColors[idx % barColors.length]}"></div>
                    </div>
                    <div class="bar-val">${qty.toLocaleString('id-ID')}</div>
                  </div>`
                  )
                  .join('')}
              </div>`
        }
      </div>

      <div class="grid-2 mt-16">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Grafik Jumlah Barang Masuk Harian</h3>
              <p class="card-sub">Berdasarkan tanggal selesai Putaway (${fmtDate(from)} – ${fmtDate(thru)})</p>
            </div>
          </div>
          <div class="chart-box">${renderDailySvgChart(dailyDates, dailyIn, '#5E86F5', 'Masuk')}</div>
        </div>
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Grafik Jumlah Barang Keluar Harian</h3>
              <p class="card-sub">Berdasarkan tanggal keluar Outbound Approved (${fmtDate(from)} – ${fmtDate(thru)})</p>
            </div>
          </div>
          <div class="chart-box">${renderDailySvgChart(dailyDates, dailyOut, '#38B6F6', 'Keluar')}</div>
        </div>
      </div>
    `;

    document.getElementById('dash-apply').onclick = () => {
      appState.dashFrom = document.getElementById('dash-from').value;
      appState.dashThru = document.getElementById('dash-thru').value;
      render();
    };
    document.getElementById('dash-7d').onclick = () => {
      appState.dashFrom = offsetDate(-7);
      appState.dashThru = offsetDate(0);
      render();
    };
    document.getElementById('dash-30d').onclick = () => {
      appState.dashFrom = offsetDate(-30);
      appState.dashThru = offsetDate(0);
      render();
    };
    document.getElementById('dash-export-xls').onclick = () => {
      const skuMap = getSkuStockMap();
      downloadExcelXls(`WMS-Laporan-${from}-sd-${thru}.xls`, [
        {
          name: 'Stock Saat Ini',
          headers: ['No SKU', 'Nama Item', 'Total Stock', 'Reserved Picking', 'Tersedia Order', 'Lokasi Rak'],
          rows: Object.values(skuMap).map((s) => [s.sku, s.namaItem, s.totalRemaining, s.totalReserved, s.available, Array.from(s.racks).join(', ')]),
        },
        {
          name: 'Barang Masuk Periode',
          headers: ['Tanggal Putaway', 'No Putaway', 'No SO', 'No SKU', 'Nama Item', 'Qty', 'Rak'],
          rows: inboundInRange.flatMap((p) =>
            p.lines.map((l) => [(p.completedAt || '').slice(0, 10), p.putawayNo, p.noSo, l.sku, l.namaItem, Number(l.qty), l.targetRack])
          ),
        },
        {
          name: 'Barang Keluar Periode',
          headers: ['Tanggal Keluar', 'No Order', 'No Picking', 'Customer', 'No SKU', 'Nama Item', 'Qty', 'Dari Rak'],
          rows: outboundInRange.flatMap((o) =>
            o.pickingLines.map((l) => [o.outbound?.tanggalKeluar || '', o.noOrder, o.pickingNo, o.customer, l.sku, l.namaItem, Number(l.qtyPicked), l.rackCode])
          ),
        },
      ]);
      toast('File Excel laporan berhasil diunduh.', 'success');
    };
  }

  function buildDateRange(fromStr, thruStr) {
    const start = new Date(`${fromStr || offsetDate(-7)}T00:00:00`);
    const end = new Date(`${thruStr || offsetDate(0)}T00:00:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return [offsetDate(0)];
    const dates = [];
    const cur = new Date(start);
    let guard = 0;
    while (cur <= end && guard < 62) {
      dates.push(cur.toISOString().slice(0, 10));
      cur.setDate(cur.getDate() + 1);
      guard++;
    }
    return dates;
  }

  function renderDailySvgChart(dates, map, color, unitLabel) {
    const vals = dates.map((d) => map[d] || 0);
    const maxVal = Math.max(10, ...vals);
    const w = Math.max(460, dates.length * 46);
    const h = 210;
    const padL = 36;
    const padB = 34;
    const padT = 22;
    const plotH = h - padB - padT;
    const slotW = (w - padL - 16) / dates.length;
    const barW = Math.min(28, Math.max(10, slotW * 0.56));

    const gridLines = [0, 0.5, 1]
      .map((ratio) => {
        const y = Math.round(padT + plotH * (1 - ratio));
        const val = Math.round(maxVal * ratio);
        return `<line x1="${padL}" y1="${y}" x2="${w - 8}" y2="${y}" stroke="#E2E8F0" stroke-dasharray="3 3"/>
                <text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#64748B">${val}</text>`;
      })
      .join('');

    const bars = dates
      .map((d, i) => {
        const v = map[d] || 0;
        const bh = Math.round((v / maxVal) * plotH);
        const x = Math.round(padL + i * slotW + (slotW - barW) / 2);
        const y = padT + plotH - bh;
        const shortD = d.slice(5);
        return `
          <g>
            <title>${d}: ${v} unit ${unitLabel}</title>
            <rect x="${x}" y="${y}" width="${barW}" height="${Math.max(2, bh)}" rx="4" fill="${v > 0 ? color : '#E2E8F0'}"/>
            ${v > 0 ? `<text x="${x + barW / 2}" y="${y - 5}" text-anchor="middle" font-size="10" font-weight="600" fill="#0F172A">${v}</text>` : ''}
            <text x="${x + barW / 2}" y="${h - 10}" text-anchor="middle" font-size="10" fill="#64748B">${shortD}</text>
          </g>`;
      })
      .join('');

    return `<svg width="100%" viewBox="0 0 ${w} ${h}" style="min-width:${Math.min(w, 460)}px;display:block">${gridLines}${bars}</svg>`;
  }

  // === 2. INPUT SO ===
  function renderInputSO(root) {
    const isSuper = appState.user.role === 'SUPER_ADMIN';
    const editingSo = appState.editingSoId ? appState.wms.salesOrders.find((s) => s.id === appState.editingSoId) : null;
    const skuCatalog = getKnownSkuCatalog();
    const datalistHtml = `<datalist id="sku-catalog-list">${Object.entries(skuCatalog)
      .map(([sku, name]) => `<option value="${esc(sku)}">${esc(name)}</option>`)
      .join('')}</datalist>`;

    const rowsHtml = appState.soDraftItems
      .map(
        (it, idx) => `
      <tr>
        <td><input type="text" list="sku-catalog-list" class="so-sku mono" data-idx="${idx}" value="${esc(it.sku)}" placeholder="SKU-AFF-105" required /></td>
        <td><input type="text" class="so-name" data-idx="${idx}" value="${esc(it.namaItem)}" placeholder="Nama Barang" required /></td>
        <td style="width:120px"><input type="number" min="1" class="so-qty num" data-idx="${idx}" value="${esc(it.qty)}" placeholder="Qty" required /></td>
        <td style="width:60px;text-align:center">
          ${appState.soDraftItems.length > 1 ? `<button type="button" class="icon-btn so-rem-row" data-idx="${idx}" title="Hapus Baris">${iconSvg('trash', 15)}</button>` : '-'}
        </td>
      </tr>`
      )
      .join('');

    const soRows = appState.wms.salesOrders
      .map((so) => {
        const canAdminModify = so.status === 'PENDING_PICKUP';
        const canDelete = isSuper ? so.status !== 'INBOUND_COMPLETED' : canAdminModify;
        const canEdit = isSuper ? !['INBOUND_RECEIVED', 'INBOUND_COMPLETED'].includes(so.status) : canAdminModify;

        return `
        <tr>
          <td>
            <div class="mono" style="font-weight:700">${esc(so.noSo)}</div>
            <div class="mono muted" style="font-size:11.5px">${esc(so.suratTugasNo)}</div>
          </td>
          <td>
            <div>${esc(so.lokasi)}</div>
            <div class="muted" style="font-size:12px">Pickup: ${fmtDate(so.tanggalPickup)}</div>
          </td>
          <td>
            ${so.items.map((it) => `<div><span class="mono">${esc(it.sku)}</span> — ${esc(it.namaItem)} <strong>(${it.qty})</strong></div>`).join('')}
          </td>
          <td>${statusBadge(so.status)}</td>
          <td>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="btn btn-outline btn-sm btn-print-so" data-id="${so.id}">${iconSvg('printer', 14)} Print Surat Tugas</button>
              <button type="button" class="btn btn-outline btn-sm btn-edit-so" data-id="${so.id}" ${canEdit ? '' : 'disabled title="Sudah diambil Pickup (Khusus Super Admin)"'}>${iconSvg('edit', 14)} Edit</button>
              <button type="button" class="btn btn-danger btn-sm btn-del-so" data-id="${so.id}" ${canDelete ? '' : 'disabled title="Sudah diambil Pickup (Khusus Super Admin)"'}>${iconSvg('trash', 14)} Hapus</button>
            </div>
          </td>
        </tr>`;
      })
      .join('');

    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${editingSo ? `Edit SO: ${esc(editingSo.noSo)}` : 'Input Sales Order (SO) Baru'}</h2>
            <p class="card-sub">Mendukung multi-SKU dalam 1 SO. Setelah disimpan, surat tugas dapat dicetak dan langsung masuk ke Menu Petugas Pickup.</p>
          </div>
          ${editingSo ? `<button type="button" id="cancel-edit-so" class="btn btn-outline btn-sm">Batal Edit</button>` : ''}
        </div>
        <form id="so-form" class="form-stack">
          <div class="form-row">
            <div class="field">
              <label for="so-no">No SO</label>
              <input id="so-no" type="text" class="mono" value="${esc(editingSo ? editingSo.noSo : `SO-${todayStr().replace(/-/g, '')}-`)}" ${editingSo ? 'readonly' : ''} placeholder="SO-2026-004" required />
            </div>
            <div class="field">
              <label for="so-lokasi">Lokasi Pickup</label>
              <input id="so-lokasi" type="text" value="${esc(editingSo ? editingSo.lokasi : '')}" placeholder="Contoh: Hub Supplier Jakarta Timur" required />
            </div>
            <div class="field">
              <label for="so-tgl">Tanggal Pickup</label>
              <input id="so-tgl" type="date" value="${esc(editingSo ? editingSo.tanggalPickup : todayStr())}" required />
            </div>
          </div>

          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <strong style="font-size:13px">Daftar Item / SKU dalam SO</strong>
              <button type="button" id="so-add-row" class="btn btn-outline btn-sm">+ Tambah SKU</button>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>No SKU</th><th>Nama Item</th><th>Qty</th><th>Aksi</th></tr></thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </div>

          <div style="display:flex;gap:10px;justify-content:flex-end">
            <button type="submit" class="btn btn-primary">${editingSo ? 'Simpan Perubahan SO' : 'Simpan SO & Kirim ke Pickup'}</button>
          </div>
          ${datalistHtml}
        </form>
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <h3 class="card-title">Daftar Sales Order &amp; Surat Tugas Pickup</h3>
            <p class="card-sub">Admin hanya dapat menghapus/mengedit SO sebelum diambil Petugas Pickup. Super Admin dapat mengedit/menghapus meskipun sudah diproses Pickup.</p>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>No SO / Surat Tugas</th><th>Lokasi &amp; Jadwal</th><th>Detail SKU &amp; Qty</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>${soRows || '<tr><td colspan="5" class="muted">Belum ada data SO.</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    `;

    const syncSoDraftInputs = () => {
      root.querySelectorAll('.so-sku').forEach((el) => (appState.soDraftItems[el.dataset.idx].sku = el.value));
      root.querySelectorAll('.so-name').forEach((el) => (appState.soDraftItems[el.dataset.idx].namaItem = el.value));
      root.querySelectorAll('.so-qty').forEach((el) => (appState.soDraftItems[el.dataset.idx].qty = el.value));
    };

    root.querySelectorAll('.so-sku').forEach((el) => {
      el.addEventListener('change', () => {
        const skuUpper = el.value.trim().toUpperCase();
        if (skuCatalog[skuUpper]) {
          const nameInput = root.querySelector(`.so-name[data-idx="${el.dataset.idx}"]`);
          if (nameInput) nameInput.value = skuCatalog[skuUpper];
          appState.soDraftItems[el.dataset.idx].namaItem = skuCatalog[skuUpper];
        }
      });
    });

    document.getElementById('so-add-row').onclick = () => {
      syncSoDraftInputs();
      appState.soDraftItems.push({ sku: '', namaItem: '', qty: '' });
      render();
    };
    root.querySelectorAll('.so-rem-row').forEach((btn) => {
      btn.onclick = () => {
        syncSoDraftInputs();
        appState.soDraftItems.splice(Number(btn.dataset.idx), 1);
        render();
      };
    });
    if (document.getElementById('cancel-edit-so')) {
      document.getElementById('cancel-edit-so').onclick = () => {
        appState.editingSoId = null;
        appState.soDraftItems = [{ sku: '', namaItem: '', qty: '' }];
        render();
      };
    }

    document.getElementById('so-form').onsubmit = async (e) => {
      e.preventDefault();
      syncSoDraftInputs();
      try {
        if (editingSo) {
          await runAction('UPDATE_SO', {
            soId: editingSo.id,
            lokasi: document.getElementById('so-lokasi').value,
            tanggalPickup: document.getElementById('so-tgl').value,
            items: appState.soDraftItems,
          });
          appState.editingSoId = null;
        } else {
          await runAction('CREATE_SO', {
            noSo: document.getElementById('so-no').value,
            lokasi: document.getElementById('so-lokasi').value,
            tanggalPickup: document.getElementById('so-tgl').value,
            items: appState.soDraftItems,
          });
        }
        appState.soDraftItems = [{ sku: '', namaItem: '', qty: '' }];
        render();
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    root.querySelectorAll('.btn-print-so').forEach((btn) => {
      btn.onclick = () => {
        const so = appState.wms.salesOrders.find((s) => s.id === btn.dataset.id);
        if (so) printSuratTugasSO(so);
      };
    });
    root.querySelectorAll('.btn-edit-so').forEach((btn) => {
      btn.onclick = () => {
        const so = appState.wms.salesOrders.find((s) => s.id === btn.dataset.id);
        if (!so) return;
        appState.editingSoId = so.id;
        appState.soDraftItems = so.items.map((x) => ({ ...x }));
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      };
    });
    root.querySelectorAll('.btn-del-so').forEach((btn) => {
      btn.onclick = async () => {
        const so = appState.wms.salesOrders.find((s) => s.id === btn.dataset.id);
        if (!so) return;
        if (!confirm(`Hapus SO ${so.noSo}?`)) return;
        try {
          await runAction('DELETE_SO', { soId: so.id });
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });
  }

  // === 3. PROSES PICKUP ===
  function renderPickup(root) {
    const activeSos = appState.wms.salesOrders.filter((s) =>
      ['PENDING_PICKUP', 'ON_WAY_TO_PICKUP', 'ARRIVED_AT_LOCATION', 'IN_TRANSIT_TO_WAREHOUSE'].includes(s.status)
    );
    const completedSos = appState.wms.salesOrders.filter((s) =>
      ['PICKUP_COMPLETED', 'INBOUND_RECEIVED', 'INBOUND_COMPLETED'].includes(s.status)
    );

    const cardsHtml = activeSos
      .map((so) => {
        const ho = appState.handoverDraft[so.id] || {
          noSo: false,
          sku: false,
          namaItem: false,
          qty: false,
          result: 'SESUAI',
          notes: '',
          photoUrl: '',
          uploading: false,
        };

        let actionBody = '';
        if (so.status === 'PENDING_PICKUP') {
          actionBody = `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
              <div class="muted">Tahap 1/3: Tugas pickup baru siap dijalankan armada.</div>
              <button type="button" class="btn btn-primary btn-pickup-start" data-id="${so.id}">${iconSvg('truck', 16)} Pickup Sekarang</button>
            </div>`;
        } else if (so.status === 'ON_WAY_TO_PICKUP') {
          actionBody = `
            <div class="alert alert-info" style="margin-bottom:12px">Tahap 2/3: Armada dalam perjalanan menuju <strong>${esc(so.lokasi)}</strong>. Klik Sampai Lokasi untuk merekam titik GPS (Geotag) otomatis.</div>
            <button type="button" class="btn btn-cyan btn-pickup-arrive" data-id="${so.id}">${iconSvg('map-pin', 16)} Sampai Lokasi (Geotag Otomatis)</button>`;
        } else if (so.status === 'ARRIVED_AT_LOCATION' || so.status === 'IN_TRANSIT_TO_WAREHOUSE') {
          const geo = so.pickup?.geotag;
          actionBody = `
            ${geo ? `<div class="alert alert-success" style="margin-bottom:12px">Geotag Terekam: <strong class="mono">${geo.lat}, ${geo.lng}</strong> (Akurasi ±${geo.accuracy || '-'}m) — ${fmtDateTime(geo.capturedAt)}</div>` : ''}
            <div style="font-weight:700;font-size:13px;margin-bottom:8px">Tahap 3/3 — Validasi Checker di Warehouse (Wajib Centang + Bukti Foto):</div>
            <div class="check-grid" style="margin-bottom:14px">
              <label class="check-box ${ho.noSo ? 'checked' : ''}"><input type="checkbox" class="ho-chk" data-id="${so.id}" data-k="noSo" ${ho.noSo ? 'checked' : ''}/> NO SO (${esc(so.noSo)})</label>
              <label class="check-box ${ho.sku ? 'checked' : ''}"><input type="checkbox" class="ho-chk" data-id="${so.id}" data-k="sku" ${ho.sku ? 'checked' : ''}/> NO SKU (${so.items.length} SKU)</label>
              <label class="check-box ${ho.namaItem ? 'checked' : ''}"><input type="checkbox" class="ho-chk" data-id="${so.id}" data-k="namaItem" ${ho.namaItem ? 'checked' : ''}/> NAMA ITEM</label>
              <label class="check-box ${ho.qty ? 'checked' : ''}"><input type="checkbox" class="ho-chk" data-id="${so.id}" data-k="qty" ${ho.qty ? 'checked' : ''}/> QTY (${so.items.reduce((a, b) => a + b.qty, 0)} Unit)</label>
            </div>
            <div class="form-row" style="margin-bottom:12px">
              <div class="field">
                <label>Hasil Validasi Checker</label>
                <select class="ho-result" data-id="${so.id}">
                  <option value="SESUAI" ${ho.result === 'SESUAI' ? 'selected' : ''}>Sesuai</option>
                  <option value="TIDAK_SESUAI" ${ho.result === 'TIDAK_SESUAI' ? 'selected' : ''}>Tidak Sesuai</option>
                </select>
              </div>
              <div class="field">
                <label>Kolom Keterangan ${ho.result === 'TIDAK_SESUAI' ? '(Wajib diisi jika Tidak Sesuai)' : '(Opsional)'}</label>
                <input type="text" class="ho-notes" data-id="${so.id}" value="${esc(ho.notes)}" placeholder="Catatan selisih / kondisi barang..." />
              </div>
            </div>
            <div class="grid-2" style="margin-bottom:14px">
              <div class="field">
                <label>Bukti Foto Validasi Checker ${appState.supabaseConfigured ? '(Upload ke Supabase Storage)' : '(Local / Inline)'}</label>
                <input type="file" class="ho-photo-file" data-id="${so.id}" accept="image/*" capture="environment" />
              </div>
              <div>
                ${
                  ho.uploading
                    ? '<div class="alert alert-info">Mengunggah bukti foto...</div>'
                    : ho.photoUrl
                    ? `<img src="${esc(ho.photoUrl)}" alt="Bukti Foto Checker" class="photo-thumb" />`
                    : '<div style="border:1px dashed var(--border-strong);border-radius:8px;padding:18px;text-align:center;color:var(--ink-muted);font-size:12.5px">Belum ada bukti foto diunggah</div>'
                }
              </div>
            </div>
            <button type="button" class="btn btn-success btn-pickup-handover" data-id="${so.id}" ${ho.photoUrl && !ho.uploading ? '' : 'disabled'}>Konfirmasi Validasi Checker &amp; Selesai Pickup</button>`;
        }

        return `
        <div class="card">
          <div class="card-header">
            <div>
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                <h3 class="card-title mono">${esc(so.noSo)}</h3>
                ${statusBadge(so.status)}
                <span class="mono muted" style="font-size:12px">${esc(so.suratTugasNo)}</span>
              </div>
              <p class="card-sub">Lokasi: <strong>${esc(so.lokasi)}</strong> &bull; Jadwal: ${fmtDate(so.tanggalPickup)}</p>
            </div>
          </div>
          <div class="table-wrap" style="margin-bottom:14px">
            <table>
              <thead><tr><th>No SKU</th><th>Nama Item</th><th style="text-align:right">Qty</th></tr></thead>
              <tbody>
                ${so.items.map((it) => `<tr><td class="mono">${esc(it.sku)}</td><td>${esc(it.namaItem)}</td><td style="text-align:right" class="mono"><strong>${it.qty}</strong></td></tr>`).join('')}
              </tbody>
            </table>
          </div>
          ${actionBody}
        </div>`;
      })
      .join('');

    root.innerHTML = `
      ${cardsHtml || '<div class="card"><p class="muted">Tidak ada tugas pickup aktif saat ini.</p></div>'}

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <h3 class="card-title">Riwayat Pickup Selesai</h3>
            <p class="card-sub">Data geotagging dan hasil serah terima checker gudang</p>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>No SO</th><th>Lokasi</th><th>Geotag</th><th>Validasi Checker</th><th>Bukti Foto</th><th>Status</th></tr></thead>
            <tbody>
              ${completedSos
                .map(
                  (so) => `
                <tr>
                  <td class="mono"><strong>${esc(so.noSo)}</strong></td>
                  <td>${esc(so.lokasi)}</td>
                  <td class="mono" style="font-size:12px">${so.pickup?.geotag ? `${so.pickup.geotag.lat}, ${so.pickup.geotag.lng}` : '-'}</td>
                  <td>
                    ${so.pickup?.handoverResult === 'TIDAK_SESUAI'
                      ? `<span class="badge badge-danger">Tidak Sesuai</span><div style="font-size:12px;margin-top:3px">${esc(so.pickup.handoverNotes)}</div>`
                      : `<span class="badge badge-success">${esc(so.pickup?.handoverResult || 'Sesuai')}</span>`}
                  </td>
                  <td>${so.pickup?.handoverPhotoUrl ? `<button type="button" class="btn btn-outline btn-sm btn-view-pk-photo" data-url="${esc(so.pickup.handoverPhotoUrl)}" data-title="${esc(so.noSo)}">Lihat Foto</button>` : '<span class="muted">-</span>'}</td>
                  <td>${statusBadge(so.status)}</td>
                </tr>`
                )
                .join('') || '<tr><td colspan="6" class="muted">Belum ada riwayat pickup.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    root.querySelectorAll('.btn-pickup-start').forEach((b) => {
      b.onclick = () => runAction('PICKUP_START', { soId: b.dataset.id }).catch((e) => toast(e.message, 'error'));
    });

    root.querySelectorAll('.btn-pickup-arrive').forEach((b) => {
      b.onclick = () => {
        b.disabled = true;
        b.textContent = 'Mengambil Koordinat GPS...';
        if (!navigator.geolocation) {
          toast('Browser tidak mendukung Geolocation API.', 'error');
          b.disabled = false;
          render();
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            runAction('PICKUP_ARRIVE', {
              soId: b.dataset.id,
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
              source: 'GPS',
            }).catch((e) => {
              toast(e.message, 'error');
              render();
            });
          },
          (err) => {
            toast(`Gagal mengambil GPS (${err.message}). Pastikan izin lokasi aktif.`, 'error');
            // Offer manual fallback modal ONLY if GPS sensor denied/unavailable on desktop testing
            openModal(
              'Izin Lokasi / GPS Tidak Tersedia',
              `<p>Browser menolak atau tidak memiliki sensor GPS (${esc(err.message)}). Aktifkan izin lokasi browser lalu coba lagi, atau gunakan koordinat fallback sementara untuk uji coba lokal.</p>
               <div class="form-row">
                 <div class="field"><label>Latitude</label><input id="fb-lat" type="number" step="any" value="-6.208763" /></div>
                 <div class="field"><label>Longitude</label><input id="fb-lng" type="number" step="any" value="106.845599" /></div>
               </div>
               <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px">
                 <button type="button" class="btn btn-outline" id="fb-cancel">Tutup</button>
                 <button type="button" class="btn btn-primary" id="fb-submit">Rekam Titik Lokasi</button>
               </div>`
            );
            document.getElementById('fb-cancel').onclick = () => { closeModal(); render(); };
            document.getElementById('fb-submit').onclick = async () => {
              try {
                await runAction('PICKUP_ARRIVE', {
                  soId: b.dataset.id,
                  lat: Number(document.getElementById('fb-lat').value),
                  lng: Number(document.getElementById('fb-lng').value),
                  accuracy: 50,
                  source: 'MANUAL_FALLBACK',
                });
                closeModal();
              } catch (e2) {
                toast(e2.message, 'error');
              }
            };
          },
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
      };
    });

    root.querySelectorAll('.ho-chk').forEach((el) => {
      el.onchange = () => {
        const id = el.dataset.id;
        appState.handoverDraft[id] = appState.handoverDraft[id] || { noSo: false, sku: false, namaItem: false, qty: false, result: 'SESUAI', notes: '', photoUrl: '', uploading: false };
        appState.handoverDraft[id][el.dataset.k] = el.checked;
        render();
      };
    });
    root.querySelectorAll('.ho-result').forEach((el) => {
      el.onchange = () => {
        const id = el.dataset.id;
        appState.handoverDraft[id] = appState.handoverDraft[id] || { noSo: false, sku: false, namaItem: false, qty: false, result: 'SESUAI', notes: '', photoUrl: '', uploading: false };
        appState.handoverDraft[id].result = el.value;
        render();
      };
    });
    root.querySelectorAll('.ho-notes').forEach((el) => {
      el.oninput = () => {
        const id = el.dataset.id;
        appState.handoverDraft[id] = appState.handoverDraft[id] || { noSo: false, sku: false, namaItem: false, qty: false, result: 'SESUAI', notes: '', photoUrl: '', uploading: false };
        appState.handoverDraft[id].notes = el.value;
      };
    });
    root.querySelectorAll('.ho-photo-file').forEach((inp) => {
      inp.onchange = async () => {
        const file = inp.files?.[0];
        if (!file) return;
        const id = inp.dataset.id;
        appState.handoverDraft[id] = appState.handoverDraft[id] || { noSo: false, sku: false, namaItem: false, qty: false, result: 'SESUAI', notes: '', photoUrl: '', uploading: false };
        let compressedPromise;
        try {
          compressedPromise = compressImageToDataUrl(file);
        } catch (err) {
          toast(err.message || 'Gagal memproses file foto.', 'error');
          return;
        }
        appState.handoverDraft[id].uploading = true;
        render();
        try {
          const dataBase64 = await compressedPromise;
          const up = await api('/api/upload', {
            method: 'POST',
            timeoutMs: 25000,
            body: {
              filename: file.name.replace(/\.[^.]+$/, '.jpg'),
              contentType: 'image/jpeg',
              dataBase64,
              folder: 'pickup-photos',
            },
          });
          appState.handoverDraft[id].photoUrl = up.url;
          toast(`Bukti foto berhasil diunggah (${up.storage}).`, 'success');
        } catch (err) {
          toast(err.message || 'Gagal mengunggah foto.', 'error');
        } finally {
          appState.handoverDraft[id].uploading = false;
          render();
        }
      };
    });
    root.querySelectorAll('.btn-pickup-handover').forEach((b) => {
      b.onclick = () => {
        const ho = appState.handoverDraft[b.dataset.id] || {};
        runAction('PICKUP_HANDOVER', {
          soId: b.dataset.id,
          handoverChecks: { noSo: ho.noSo, sku: ho.sku, namaItem: ho.namaItem, qty: ho.qty },
          handoverResult: ho.result || 'SESUAI',
          handoverNotes: ho.notes || '',
          photoUrl: ho.photoUrl || '',
        }).catch((e) => toast(e.message, 'error'));
      };
    });
    root.querySelectorAll('.btn-view-pk-photo').forEach((b) => {
      b.onclick = () => openModal(`Bukti Foto Validasi Checker — ${b.dataset.title}`, `<img src="${esc(b.dataset.url)}" style="width:100%;border-radius:8px" />`);
    });
  }

  // === 4. INPUT BARANG KE SISTEM ===
  function renderInbound(root) {
    const isSuper = appState.user.role === 'SUPER_ADMIN';
    const readySos = appState.wms.salesOrders.filter((s) => s.status === 'PICKUP_COMPLETED');
    const racks = getRackSummaries().filter((r) => r.active);

    const scannedSoUpper = (appState.scannedSoNo || '').trim().toUpperCase();
    const alreadyReceived = scannedSoUpper ? appState.wms.inboundReceipts.find((r) => r.noSo.toUpperCase() === scannedSoUpper) : null;
    const matchedSo = scannedSoUpper ? appState.wms.salesOrders.find((s) => s.noSo.toUpperCase() === scannedSoUpper) : null;

    let scanBody = '';
    if (scannedSoUpper) {
      if (alreadyReceived) {
        scanBody = `
          <div class="alert alert-danger mt-16">
            <strong>DITOLAK (Pencegahan Double Input):</strong> Nomor SO <span class="mono">${esc(scannedSoUpper)}</span> sudah pernah diinput ke sistem pada ${fmtDateTime(alreadyReceived.receivedAt)} (Surat Tugas Putaway: <span class="mono">${esc(alreadyReceived.putawayNo)}</span>).
          </div>`;
      } else if (!matchedSo) {
        scanBody = `<div class="alert alert-warning mt-16">Nomor SO <span class="mono">${esc(scannedSoUpper)}</span> tidak ditemukan dalam daftar SO.</div>`;
      } else if (matchedSo.status !== 'PICKUP_COMPLETED') {
        scanBody = `<div class="alert alert-warning mt-16">SO <span class="mono">${esc(matchedSo.noSo)}</span> belum menyelesaikan proses Pickup &amp; Serah Terima Gudang (Status: ${esc(matchedSo.status)}).</div>`;
      } else {
        // Auto-suggest racks for all lines if draft empty or mismatched length
        if (appState.inboundDraftAssignments.length !== matchedSo.items.length || appState.inboundDraftAssignments[0]?.noSo !== matchedSo.noSo) {
          const extra = {};
          appState.inboundDraftAssignments = matchedSo.items.map((it) => {
            const suggested = suggestRackForQty(it.qty, extra);
            extra[suggested] = (extra[suggested] || 0) + Number(it.qty);
            return { noSo: matchedSo.noSo, sku: it.sku, namaItem: it.namaItem, qty: it.qty, rackCode: suggested };
          });
        }

        scanBody = `
          <div class="alert alert-info mt-16">
            <strong>SO Siap Diterima:</strong> <span class="mono">${esc(matchedSo.noSo)}</span> dari <strong>${esc(matchedSo.lokasi)}</strong>.
            ${matchedSo.pickup?.handoverResult === 'TIDAK_SESUAI' ? `<br/><strong>Catatan Checker Pickup:</strong> ${esc(matchedSo.pickup.handoverNotes)}` : ''}
            <br/><span style="font-size:12px">Catatan: Barang <strong>belum masuk stock</strong> sampai proses Putaway (scan rak fisik) selesai.</span>
          </div>
          <div class="table-wrap mt-16">
            <table>
              <thead><tr><th>No SKU</th><th>Nama Item</th><th style="text-align:right">Qty</th><th>Saran Rak Sistem &amp; Pilihan Storage</th></tr></thead>
              <tbody>
                ${appState.inboundDraftAssignments
                  .map(
                    (line, idx) => `
                  <tr>
                    <td class="mono">${esc(line.sku)}</td>
                    <td>${esc(line.namaItem)}</td>
                    <td style="text-align:right" class="mono"><strong>${line.qty}</strong></td>
                    <td>
                      <select class="inb-rack-sel" data-idx="${idx}">
                        ${racks
                          .map(
                            (r) => `<option value="${esc(r.code)}" ${r.code === line.rackCode ? 'selected' : ''} ${r.available < line.qty ? 'disabled' : ''}>
                              ${esc(r.code)} (${esc(r.zone)}) — Tersedia ${r.available} / ${r.capacity}
                            </option>`
                          )
                          .join('')}
                      </select>
                    </td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
          <div style="margin-top:14px;display:flex;justify-content:flex-end">
            <button type="button" id="submit-inbound-scan" class="btn btn-primary">Terbitkan Surat Tugas Putaway</button>
          </div>`;
      }
    }

    const skuCatalog = getKnownSkuCatalog();
    const manualDatalist = `<datalist id="man-sku-list">${Object.entries(skuCatalog)
      .map(([sku, name]) => `<option value="${esc(sku)}">${esc(name)}</option>`)
      .join('')}</datalist>`;

    const manualRows = appState.manualLines
      .map(
        (l, idx) => `
      <tr>
        <td><input type="text" list="man-sku-list" class="man-sku mono" data-idx="${idx}" value="${esc(l.sku)}" placeholder="6500141" required /></td>
        <td><input type="text" class="man-name" data-idx="${idx}" value="${esc(l.namaItem)}" placeholder="Nama Barang" required /></td>
        <td style="width:100px"><input type="number" min="1" class="man-qty num" data-idx="${idx}" value="${esc(l.qty)}" required /></td>
        <td>
          <select class="man-rack" data-idx="${idx}">
            ${racks.map((r) => `<option value="${esc(r.code)}" ${r.code === (l.rackCode || racks[0]?.code) ? 'selected' : ''}>${esc(r.code)} (Sisa ${r.available})</option>`).join('')}
          </select>
        </td>
        <td style="width:54px;text-align:center">
          ${appState.manualLines.length > 1 ? `<button type="button" class="icon-btn man-rem" data-idx="${idx}">${iconSvg('trash', 15)}</button>` : '-'}
        </td>
      </tr>`
      )
      .join('');

    root.innerHTML = `
      <div class="card">
        <div class="tabs">
          <button type="button" class="tab-btn ${appState.inboundTab === 'scan' ? 'active' : ''}" id="tab-inb-scan">Input dari Scan SO Pickup</button>
          ${isSuper ? `<button type="button" class="tab-btn ${appState.inboundTab === 'manual' ? 'active' : ''}" id="tab-inb-manual">Input Manual Tanpa Pickup (Super Admin)</button>` : ''}
        </div>

        ${
          appState.inboundTab === 'scan'
            ? `
          <div class="form-row">
            <div class="field">
              <label for="scan-so-input">Scan / Ketik Nomor SO (Tekan Enter)</label>
              <div style="display:flex;gap:8px">
                <input id="scan-so-input" type="text" class="scan-input" value="${esc(appState.scannedSoNo)}" placeholder="Scan barcode No SO..." autofocus />
                <button type="button" id="btn-scan-so" class="btn btn-primary">Cek SO</button>
              </div>
            </div>
            <div class="field">
              <label>Antrian SO Siap Input (${readySos.length})</label>
              <div style="display:flex;gap:6px;flex-wrap:wrap;padding-top:4px">
                ${readySos.map((s) => `<button type="button" class="btn btn-outline btn-sm quick-so-btn mono" data-so="${esc(s.noSo)}">${esc(s.noSo)}</button>`).join('') || '<span class="muted" style="font-size:12.5px">Tidak ada SO menunggu input sistem.</span>'}
              </div>
            </div>
          </div>
          ${scanBody}`
            : `
          <div class="alert alert-info" style="margin-bottom:14px">
            Mode Khusus Super Admin: Input penerimaan barang langsung tanpa melalui proses Pickup armada (tetap mencegah duplikasi No SO &amp; wajib Putaway).
          </div>
          <form id="manual-inbound-form" class="form-stack">
            <div class="form-row">
              <div class="field"><label>No SO / Referensi</label><input id="man-noso" type="text" class="mono" placeholder="SO-MANUAL-001" required /></div>
              <div class="field"><label>Lokasi / Sumber Barang</label><input id="man-lokasi" type="text" placeholder="Drop-off Langsung Gudang" required /></div>
            </div>
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
                <strong style="font-size:13px">Item &amp; Alokasi Rak</strong>
                <button type="button" id="man-add-row" class="btn btn-outline btn-sm">+ Tambah Baris</button>
              </div>
              <div class="table-wrap">
                <table>
                  <thead><tr><th>No SKU</th><th>Nama Item</th><th>Qty</th><th>Rak Saran / Tujuan</th><th>Aksi</th></tr></thead>
                  <tbody>${manualRows}</tbody>
                </table>
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end">
              <button type="submit" class="btn btn-primary">Simpan Input Manual &amp; Terbitkan Putaway</button>
            </div>
            ${manualDatalist}
          </form>`
        }
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <h3 class="card-title">Riwayat Input Penerimaan Sistem</h3>
            <p class="card-sub">Nomor SO yang tercantum di bawah otomatis ditolak jika diinput ulang</p>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>No SO</th><th>Surat Tugas Putaway</th><th>Sumber / Tipe</th><th>Item &amp; Rak</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>
              ${appState.wms.inboundReceipts
                .map(
                  (r) => `
                <tr>
                  <td class="mono"><strong>${esc(r.noSo)}</strong></td>
                  <td class="mono">${esc(r.putawayNo)}</td>
                  <td>${esc(r.lokasi)} ${r.manualEntry ? '<span class="badge badge-purple">Manual SuperAdmin</span>' : ''}</td>
                  <td>${r.lines.map((l) => `<div><span class="mono">${esc(l.sku)}</span> (${l.qty}) &rarr; <strong class="mono">${esc(l.rackCode)}</strong></div>`).join('')}</td>
                  <td>${statusBadge(r.status)}</td>
                  <td><button type="button" class="btn btn-outline btn-sm btn-print-putaway" data-putaway="${esc(r.putawayNo)}">${iconSvg('printer', 14)} Surat Putaway</button></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('tab-inb-scan').onclick = () => { appState.inboundTab = 'scan'; render(); };
    if (document.getElementById('tab-inb-manual')) {
      document.getElementById('tab-inb-manual').onclick = () => { appState.inboundTab = 'manual'; render(); };
    }

    if (appState.inboundTab === 'scan') {
      const inp = document.getElementById('scan-so-input');
      const triggerScan = () => {
        appState.scannedSoNo = inp.value.trim();
        render();
      };
      document.getElementById('btn-scan-so').onclick = triggerScan;
      inp.onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); triggerScan(); }
      };
      root.querySelectorAll('.quick-so-btn').forEach((b) => {
        b.onclick = () => { appState.scannedSoNo = b.dataset.so; render(); };
      });
      root.querySelectorAll('.inb-rack-sel').forEach((sel) => {
        sel.onchange = () => {
          appState.inboundDraftAssignments[Number(sel.dataset.idx)].rackCode = sel.value;
        };
      });
      if (document.getElementById('submit-inbound-scan')) {
        document.getElementById('submit-inbound-scan').onclick = async () => {
          try {
            await runAction('INBOUND_RECEIVE', {
              manualEntry: false,
              noSo: matchedSo.noSo,
              lines: appState.inboundDraftAssignments,
            });
            appState.scannedSoNo = '';
            appState.inboundDraftAssignments = [];
            render();
          } catch (err) {
            toast(err.message, 'error');
          }
        };
      }
    } else {
      const syncManual = () => {
        root.querySelectorAll('.man-sku').forEach((el) => (appState.manualLines[el.dataset.idx].sku = el.value));
        root.querySelectorAll('.man-name').forEach((el) => (appState.manualLines[el.dataset.idx].namaItem = el.value));
        root.querySelectorAll('.man-qty').forEach((el) => (appState.manualLines[el.dataset.idx].qty = el.value));
        root.querySelectorAll('.man-rack').forEach((el) => (appState.manualLines[el.dataset.idx].rackCode = el.value));
      };
      root.querySelectorAll('.man-sku').forEach((el) => {
        el.addEventListener('change', () => {
          const skuUpper = el.value.trim().toUpperCase();
          if (skuCatalog[skuUpper]) {
            const nameInput = root.querySelector(`.man-name[data-idx="${el.dataset.idx}"]`);
            if (nameInput) nameInput.value = skuCatalog[skuUpper];
            appState.manualLines[el.dataset.idx].namaItem = skuCatalog[skuUpper];
          }
        });
      });
      document.getElementById('man-add-row').onclick = () => {
        syncManual();
        appState.manualLines.push({ sku: '', namaItem: '', qty: '', rackCode: racks[0]?.code || '' });
        render();
      };
      root.querySelectorAll('.man-rem').forEach((b) => {
        b.onclick = () => { syncManual(); appState.manualLines.splice(Number(b.dataset.idx), 1); render(); };
      });
      document.getElementById('manual-inbound-form').onsubmit = async (e) => {
        e.preventDefault();
        syncManual();
        try {
          await runAction('INBOUND_RECEIVE', {
            manualEntry: true,
            noSo: document.getElementById('man-noso').value,
            lokasi: document.getElementById('man-lokasi').value,
            lines: appState.manualLines.map((l) => ({ ...l, rackCode: l.rackCode || racks[0]?.code })),
          });
          appState.manualLines = [{ sku: '', namaItem: '', qty: '', rackCode: '' }];
          render();
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    }

    root.querySelectorAll('.btn-print-putaway').forEach((b) => {
      b.onclick = () => {
        const pt = appState.wms.putawayTasks.find((p) => p.putawayNo === b.dataset.putaway);
        if (pt) printSuratTugasPutaway(pt);
      };
    });
  }

  // === 5. MENU PUTAWAY ===
  function renderPutaway(root) {
    const pending = appState.wms.putawayTasks.filter((p) => p.status !== 'COMPLETED');
    const selected = appState.wms.putawayTasks.find((p) => p.putawayNo === appState.selectedPutawayId || p.id === appState.selectedPutawayId) || pending[0] || null;
    if (selected) appState.selectedPutawayId = selected.putawayNo;

    const allVerified = selected ? selected.lines.every((l) => l.scannedRack === l.targetRack) : false;

    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Scan Surat Tugas Putaway</h2>
            <p class="card-sub">Wajib scan barcode rak tujuan sebenarnya. Barcode rak yang salah akan ditolak sistem.</p>
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="scan-putaway-no">Scan / Masukkan No Surat Tugas Putaway</label>
            <div style="display:flex;gap:8px">
              <input id="scan-putaway-no" type="text" class="scan-input" value="${esc(appState.selectedPutawayId)}" placeholder="STW-2026-..." />
              <button type="button" id="btn-find-putaway" class="btn btn-primary">Buka Tugas</button>
            </div>
          </div>
          <div class="field">
            <label>Antrian Putaway Aktif (${pending.length})</label>
            <div style="display:flex;gap:6px;flex-wrap:wrap;padding-top:4px">
              ${pending.map((p) => `<button type="button" class="btn btn-outline btn-sm quick-put-btn mono" data-no="${esc(p.putawayNo)}">${esc(p.putawayNo)} (${esc(p.noSo)})</button>`).join('') || '<span class="muted" style="font-size:12.5px">Semua tugas Putaway telah selesai.</span>'}
            </div>
          </div>
        </div>

        ${
          selected
            ? `
          <div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border)">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:10px">
              <div>
                <strong class="mono" style="font-size:15px">${esc(selected.putawayNo)}</strong> &bull; SO: <span class="mono">${esc(selected.noSo)}</span> ${statusBadge(selected.status)}
              </div>
              <button type="button" id="btn-print-active-put" class="btn btn-outline btn-sm">${iconSvg('printer', 14)} Print Surat Tugas</button>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>No SKU</th><th>Nama Item</th><th style="text-align:right">Qty</th><th>Rak Tujuan</th><th>Scan Barcode Rak Fisik</th></tr></thead>
                <tbody>
                  ${selected.lines
                    .map(
                      (l) => `
                    <tr>
                      <td class="mono">${esc(l.sku)}</td>
                      <td><strong>${esc(l.namaItem)}</strong></td>
                      <td style="text-align:right" class="mono"><strong>${l.qty}</strong></td>
                      <td class="mono"><span class="badge badge-indigo">${esc(l.targetRack)}</span></td>
                      <td>
                        ${
                          l.scannedRack === l.targetRack
                            ? `<span class="badge badge-success">Terverifikasi di ${esc(l.scannedRack)}</span>`
                            : `<div style="display:flex;gap:6px;max-width:290px">
                                <input type="text" class="scan-input put-rack-input" data-line="${l.id}" placeholder="Scan barcode rak..." />
                                <button type="button" class="btn btn-secondary btn-sm btn-verify-put-line" data-line="${l.id}">Scan</button>
                              </div>`
                        }
                      </td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
            ${
              selected.status !== 'COMPLETED'
                ? `<div style="margin-top:14px;display:flex;justify-content:flex-end">
                    <button type="button" id="btn-complete-putaway" class="btn btn-success" ${allVerified ? '' : 'disabled'}>Selesaikan Putaway &amp; Tambah Stock</button>
                  </div>`
                : ''
            }
          </div>`
            : ''
        }
      </div>
    `;

    const findPutaway = () => {
      appState.selectedPutawayId = document.getElementById('scan-putaway-no').value.trim().toUpperCase();
      render();
    };
    document.getElementById('btn-find-putaway').onclick = findPutaway;
    document.getElementById('scan-putaway-no').onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); findPutaway(); }
    };
    root.querySelectorAll('.quick-put-btn').forEach((b) => {
      b.onclick = () => { appState.selectedPutawayId = b.dataset.no; render(); };
    });
    if (document.getElementById('btn-print-active-put')) {
      document.getElementById('btn-print-active-put').onclick = () => printSuratTugasPutaway(selected);
    }

    const submitLineScan = async (lineId, value) => {
      try {
        await runAction('PUTAWAY_SCAN_LINE', { putawayId: selected.id, lineId, scannedRack: value });
      } catch (err) {
        toast(err.message, 'error');
      }
    };
    root.querySelectorAll('.btn-verify-put-line').forEach((b) => {
      b.onclick = () => {
        const inp = root.querySelector(`.put-rack-input[data-line="${b.dataset.line}"]`);
        submitLineScan(b.dataset.line, inp.value);
      };
    });
    root.querySelectorAll('.put-rack-input').forEach((inp) => {
      inp.onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submitLineScan(inp.dataset.line, inp.value); }
      };
    });

    if (document.getElementById('btn-complete-putaway')) {
      document.getElementById('btn-complete-putaway').onclick = () => {
        runAction('PUTAWAY_COMPLETE', { putawayId: selected.id }).catch((e) => toast(e.message, 'error'));
      };
    }
  }

  // === 6. MENU ORDER OUTBOUND (FIFO) ===
  function renderOrder(root) {
    const skuMap = getSkuStockMap();
    const skuOptions = Object.values(skuMap).filter((s) => s.available > 0);
    const fifoPreview = previewFifoAllocation(appState.orderDraftItems);

    const rowsHtml = appState.orderDraftItems
      .map(
        (it, idx) => `
      <tr>
        <td>
          <select class="ord-sku-sel" data-idx="${idx}" required>
            <option value="">-- Pilih SKU Tersedia --</option>
            ${skuOptions
              .map(
                (s) => `<option value="${esc(s.sku)}" ${s.sku === it.sku ? 'selected' : ''}>${esc(s.sku)} — ${esc(s.namaItem)} (Tersedia: ${s.available})</option>`
              )
              .join('')}
          </select>
        </td>
        <td><input type="text" class="ord-name" data-idx="${idx}" value="${esc(it.namaItem)}" readonly /></td>
        <td style="width:120px"><input type="number" min="1" class="ord-qty num" data-idx="${idx}" value="${esc(it.qty)}" placeholder="Qty" required /></td>
        <td style="width:60px;text-align:center">
          ${appState.orderDraftItems.length > 1 ? `<button type="button" class="icon-btn ord-rem" data-idx="${idx}">${iconSvg('trash', 15)}</button>` : '-'}
        </td>
      </tr>`
      )
      .join('');

    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Buat Order Outbound (Alokasi FIFO Otomatis)</h2>
            <p class="card-sub">Sistem mengambil batch barang yang paling lama masuk terlebih dahulu (First-In, First-Out) dan membuat Surat Tugas Picking.</p>
          </div>
        </div>
        <form id="order-form" class="form-stack">
          <div class="form-row">
            <div class="field"><label for="ord-no">No Order (Kosongkan untuk otomatis)</label><input id="ord-no" type="text" class="mono" placeholder="ORD-YYYYMMDD-..." /></div>
            <div class="field"><label for="ord-cust">Customer / Tujuan Pengiriman</label><input id="ord-cust" type="text" placeholder="Contoh: Creator Hub Surabaya" required /></div>
            <div class="field"><label for="ord-tgl">Tanggal Order</label><input id="ord-tgl" type="date" value="${todayStr()}" required /></div>
          </div>

          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <strong style="font-size:13px">Item Order</strong>
              <button type="button" id="ord-add-row" class="btn btn-outline btn-sm">+ Tambah SKU</button>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Pilih SKU</th><th>Nama Barang</th><th>Jumlah</th><th>Aksi</th></tr></thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </div>

          ${
            fifoPreview.lines.length > 0
              ? `
            <div class="alert ${fifoPreview.hasError ? 'alert-danger' : 'alert-info'}">
              <strong>Preview Saran Rak FIFO:</strong>
              <div style="margin-top:6px;display:flex;flex-direction:column;gap:4px">
                ${fifoPreview.lines
                  .map((l) =>
                    l.error
                      ? `<div>&bull; <span class="mono">${esc(l.sku)}</span>: <strong>Stock kurang ${l.take} unit!</strong></div>`
                      : `<div>&bull; <span class="mono">${esc(l.sku)}</span> &rarr; Ambil <strong>${l.take}</strong> unit dari <strong class="mono">${esc(l.rackCode)}</strong> (Masuk: ${fmtDateTime(l.inboundAt)}, SO: ${esc(l.noSo)})</div>`
                  )
                  .join('')}
              </div>
            </div>`
              : ''
          }

          <div style="display:flex;justify-content:flex-end">
            <button type="submit" class="btn btn-primary" ${fifoPreview.hasError ? 'disabled' : ''}>Buat Order &amp; Surat Tugas Picking</button>
          </div>
        </form>
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div><h3 class="card-title">Daftar Order &amp; Surat Tugas Picking</h3></div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>No Order / Picking</th><th>Customer</th><th>Alokasi Rak FIFO</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>
              ${appState.wms.outboundOrders
                .map(
                  (o) => `
                <tr>
                  <td><div class="mono"><strong>${esc(o.noOrder)}</strong></div><div class="mono muted" style="font-size:12px">${esc(o.pickingNo)}</div></td>
                  <td><div>${esc(o.customer)}</div><div class="muted" style="font-size:12px">${fmtDate(o.tanggalOrder)}</div></td>
                  <td>${o.pickingLines.map((p) => `<div><span class="mono">${esc(p.rackCode)}</span>: ${esc(p.sku)} (${p.qtyRequired})</div>`).join('')}</td>
                  <td>${statusBadge(o.status)}</td>
                  <td><button type="button" class="btn btn-outline btn-sm btn-print-pick" data-id="${o.id}">${iconSvg('printer', 14)} Print Picking</button></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    root.querySelectorAll('.ord-sku-sel').forEach((sel) => {
      sel.onchange = () => {
        const idx = Number(sel.dataset.idx);
        const s = skuMap[sel.value];
        appState.orderDraftItems[idx].sku = sel.value;
        appState.orderDraftItems[idx].namaItem = s ? s.namaItem : '';
        render();
      };
    });
    root.querySelectorAll('.ord-qty').forEach((inp) => {
      inp.oninput = () => {
        appState.orderDraftItems[Number(inp.dataset.idx)].qty = inp.value;
      };
      inp.onchange = () => render();
    });
    document.getElementById('ord-add-row').onclick = () => {
      appState.orderDraftItems.push({ sku: '', namaItem: '', qty: '' });
      render();
    };
    root.querySelectorAll('.ord-rem').forEach((b) => {
      b.onclick = () => { appState.orderDraftItems.splice(Number(b.dataset.idx), 1); render(); };
    });

    document.getElementById('order-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await runAction('ORDER_CREATE', {
          noOrder: document.getElementById('ord-no').value,
          customer: document.getElementById('ord-cust').value,
          tanggalOrder: document.getElementById('ord-tgl').value,
          items: appState.orderDraftItems,
        });
        appState.orderDraftItems = [{ sku: '', namaItem: '', qty: '' }];
        render();
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    root.querySelectorAll('.btn-print-pick').forEach((b) => {
      b.onclick = () => {
        const ord = appState.wms.outboundOrders.find((o) => o.id === b.dataset.id);
        if (ord) printSuratTugasPicking(ord);
      };
    });
  }

  // === 7. MENU PICKING ===
  function renderPicking(root) {
    const active = appState.wms.outboundOrders.filter((o) => o.status === 'PENDING_PICKING');
    const selected = active.find((o) => o.pickingNo === appState.selectedPickingId || o.id === appState.selectedPickingId) || active[0] || null;
    if (selected) appState.selectedPickingId = selected.pickingNo;

    const allDone = selected ? selected.pickingLines.every((l) => l.scannedRack === l.rackCode && Number(l.qtyPicked) === Number(l.qtyRequired)) : false;

    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Proses Pengambilan Barang (Picking FIFO)</h2>
            <p class="card-sub">Pilih No Surat Tugas Picking aktif. Wajib scan sesuai rak yang disarankan dan isi jumlah diambil di setiap lokasi.</p>
          </div>
        </div>

        <div class="field" style="margin-bottom:16px">
          <label>Surat Tugas Picking Aktif (${active.length})</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${active.map((o) => `<button type="button" class="btn ${selected?.id === o.id ? 'btn-primary' : 'btn-outline'} btn-sm pick-sel-btn mono" data-no="${esc(o.pickingNo)}">${esc(o.pickingNo)} (${esc(o.noOrder)})</button>`).join('') || '<span class="muted">Tidak ada tugas picking aktif.</span>'}
          </div>
        </div>

        ${
          selected
            ? `
          <div style="padding-top:14px;border-top:1px solid var(--border)">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:10px">
              <div><strong class="mono">${esc(selected.pickingNo)}</strong> &bull; Order: <span class="mono">${esc(selected.noOrder)}</span> &bull; Customer: <strong>${esc(selected.customer)}</strong></div>
              <button type="button" id="btn-print-cur-pick" class="btn btn-outline btn-sm">${iconSvg('printer', 14)} Print Picking</button>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Rak Disarankan (FIFO)</th><th>No SKU &amp; Nama Barang</th><th style="text-align:right">Qty Harus Diambil</th><th>Scan Rak &amp; Input Jumlah Diambil</th></tr></thead>
                <tbody>
                  ${selected.pickingLines
                    .map(
                      (l) => `
                    <tr>
                      <td>
                        <span class="badge badge-indigo mono" style="font-size:13px">${esc(l.rackCode)}</span>
                        <div class="muted" style="font-size:11px;margin-top:3px">Batch: ${fmtDate(l.inboundAt)}</div>
                      </td>
                      <td><div class="mono">${esc(l.sku)}</div><strong>${esc(l.namaItem)}</strong></td>
                      <td style="text-align:right" class="mono"><strong style="font-size:15px">${l.qtyRequired}</strong></td>
                      <td>
                        ${
                          l.scannedRack === l.rackCode && Number(l.qtyPicked) === Number(l.qtyRequired)
                            ? `<span class="badge badge-success">Diambil ${l.qtyPicked} dari ${esc(l.scannedRack)}</span>`
                            : `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                                <input type="text" class="scan-input pk-rack-inp" data-line="${l.id}" placeholder="Scan Rak (${esc(l.rackCode)})" style="width:165px" />
                                <input type="number" min="1" class="num pk-qty-inp" data-line="${l.id}" placeholder="Qty diambil" value="${l.qtyRequired}" style="width:105px" />
                                <button type="button" class="btn btn-secondary btn-sm btn-pk-confirm" data-line="${l.id}">Konfirmasi</button>
                              </div>`
                        }
                      </td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
            <div style="margin-top:14px;display:flex;justify-content:flex-end">
              <button type="button" id="btn-complete-picking" class="btn btn-success" ${allDone ? '' : 'disabled'}>Selesaikan Picking</button>
            </div>
          </div>`
            : ''
        }
      </div>
    `;

    root.querySelectorAll('.pick-sel-btn').forEach((b) => {
      b.onclick = () => { appState.selectedPickingId = b.dataset.no; render(); };
    });
    if (document.getElementById('btn-print-cur-pick')) {
      document.getElementById('btn-print-cur-pick').onclick = () => printSuratTugasPicking(selected);
    }
    root.querySelectorAll('.btn-pk-confirm').forEach((b) => {
      b.onclick = () => {
        const rack = root.querySelector(`.pk-rack-inp[data-line="${b.dataset.line}"]`).value;
        const qty = root.querySelector(`.pk-qty-inp[data-line="${b.dataset.line}"]`).value;
        runAction('PICKING_CONFIRM_LINE', { orderId: selected.id, lineId: b.dataset.line, scannedRack: rack, qtyPicked: Number(qty) }).catch((e) => toast(e.message, 'error'));
      };
    });
    if (document.getElementById('btn-complete-picking')) {
      document.getElementById('btn-complete-picking').onclick = () => {
        runAction('PICKING_COMPLETE', { orderId: selected.id }).catch((e) => toast(e.message, 'error'));
      };
    }
  }

  // === 8. MENU OUTBOUND ===
  function renderOutbound(root) {
    const ready = appState.wms.outboundOrders.filter((o) => o.status === 'PICKING_COMPLETED');
    const approved = appState.wms.outboundOrders.filter((o) => o.status === 'OUTBOUND_APPROVED');
    const selected = ready.find((o) => o.id === appState.selectedOutboundId) || ready[0] || null;
    if (selected && appState.selectedOutboundId !== selected.id) {
      appState.selectedOutboundId = selected.id;
      appState.outboundPhotoUrl = '';
    }

    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Pengecekan Outbound &amp; Dokumentasi</h2>
            <p class="card-sub">Pilih hasil Picking selesai, cek kembali nama barang, jumlah, tanggal keluar, lokasi penyimpanan, unggah foto dokumentasi, lalu Approve untuk memotong stock.</p>
          </div>
        </div>

        <div class="field" style="margin-bottom:16px">
          <label>Picking Selesai Menunggu Approve Outbound (${ready.length})</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${ready.map((o) => `<button type="button" class="btn ${selected?.id === o.id ? 'btn-primary' : 'btn-outline'} btn-sm out-sel-btn mono" data-id="${o.id}">${esc(o.pickingNo)} — ${esc(o.noOrder)}</button>`).join('') || '<span class="muted">Tidak ada picking yang menunggu pengecekan outbound.</span>'}
          </div>
        </div>

        ${
          selected
            ? `
          <div style="padding-top:14px;border-top:1px solid var(--border)">
            <div class="alert alert-info" style="margin-bottom:14px">
              <strong>Order:</strong> <span class="mono">${esc(selected.noOrder)}</span> &bull; <strong>Picking:</strong> <span class="mono">${esc(selected.pickingNo)}</span> &bull; <strong>Customer:</strong> ${esc(selected.customer)}
            </div>
            <div class="table-wrap" style="margin-bottom:16px">
              <table>
                <thead><tr><th>No SKU</th><th>Nama Barang</th><th style="text-align:right">Jumlah</th><th>Dari Lokasi Penyimpanan (Rak)</th></tr></thead>
                <tbody>
                  ${selected.pickingLines
                    .map(
                      (l) => `
                    <tr>
                      <td class="mono">${esc(l.sku)}</td>
                      <td><strong>${esc(l.namaItem)}</strong></td>
                      <td style="text-align:right" class="mono"><strong>${l.qtyPicked}</strong></td>
                      <td><span class="badge badge-indigo mono">${esc(l.rackCode)}</span></td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>

            <div class="grid-2">
              <div class="form-stack">
                <div class="field">
                  <label for="out-tgl">Tanggal Keluar</label>
                  <input id="out-tgl" type="date" value="${todayStr()}" required />
                </div>
                <div class="field">
                  <label for="out-notes">Catatan Pemeriksaan Outbound</label>
                  <input id="out-notes" type="text" placeholder="Kondisi kemasan, nomor resi / ekspedisi..." />
                </div>
                <div class="field">
                  <label for="out-photo-file">Foto Dokumentasi Barang Keluar ${appState.supabaseConfigured ? '(Upload ke Supabase Storage)' : '(Local / Inline)'}</label>
                  <input id="out-photo-file" type="file" accept="image/*" capture="environment" />
                </div>
              </div>
              <div>
                <div style="font-size:12.5px;font-weight:600;color:var(--ink-secondary);margin-bottom:6px">Preview Foto Dokumentasi</div>
                ${
                  appState.outboundUploading
                    ? '<div class="alert alert-info">Mengunggah foto dokumentasi...</div>'
                    : appState.outboundPhotoUrl
                    ? `<img src="${esc(appState.outboundPhotoUrl)}" alt="Dokumentasi Outbound" class="photo-thumb" />`
                    : '<div style="border:1px dashed var(--border-strong);border-radius:8px;padding:34px 16px;text-align:center;color:var(--ink-muted)">Belum ada foto dokumentasi diunggah</div>'
                }
              </div>
            </div>

            <div style="margin-top:16px;display:flex;justify-content:flex-end">
              <button type="button" id="btn-approve-outbound" class="btn btn-success" ${appState.outboundPhotoUrl && !appState.outboundUploading ? '' : 'disabled'}>Approve Outbound &amp; Potong Stock</button>
            </div>
          </div>`
            : ''
        }
      </div>

      <div class="card mt-16">
        <div class="card-header"><h3 class="card-title">Riwayat Outbound Approved</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>No Order / Picking</th><th>Customer</th><th>Tanggal Keluar</th><th>Barang &amp; Rak</th><th>Foto Dokumentasi</th></tr></thead>
            <tbody>
              ${approved
                .map(
                  (o) => `
                <tr>
                  <td><div class="mono"><strong>${esc(o.noOrder)}</strong></div><div class="mono muted">${esc(o.pickingNo)}</div></td>
                  <td>${esc(o.customer)}</td>
                  <td>${fmtDate(o.outbound?.tanggalKeluar)}</td>
                  <td>${o.pickingLines.map((l) => `<div>${esc(l.namaItem)} (${l.qtyPicked}) &bull; <span class="mono">${esc(l.rackCode)}</span></div>`).join('')}</td>
                  <td>${o.outbound?.photoUrl ? `<button type="button" class="btn btn-outline btn-sm btn-view-photo" data-url="${esc(o.outbound.photoUrl)}" data-title="${esc(o.noOrder)}">Lihat Foto</button>` : '<span class="muted">Seed sample</span>'}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    root.querySelectorAll('.out-sel-btn').forEach((b) => {
      b.onclick = () => {
        appState.selectedOutboundId = b.dataset.id;
        appState.outboundPhotoUrl = '';
        render();
      };
    });

    const fileInput = document.getElementById('out-photo-file');
    if (fileInput) {
      fileInput.onchange = async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        appState.outboundUploading = true;
        render();
        try {
          const dataBase64 = await compressImageToDataUrl(file);
          const up = await api('/api/upload', {
            method: 'POST',
            body: {
              filename: file.name.replace(/\.[^.]+$/, '.jpg'),
              contentType: 'image/jpeg',
              dataBase64,
              folder: 'outbound-photos',
            },
          });
          appState.outboundPhotoUrl = up.url;
          toast(`Foto dokumentasi berhasil diunggah (${up.storage}).`, 'success');
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          appState.outboundUploading = false;
          render();
        }
      };
    }

    if (document.getElementById('btn-approve-outbound')) {
      document.getElementById('btn-approve-outbound').onclick = async () => {
        try {
          await runAction('OUTBOUND_APPROVE', {
            orderId: selected.id,
            tanggalKeluar: document.getElementById('out-tgl').value,
            notes: document.getElementById('out-notes').value,
            photoUrl: appState.outboundPhotoUrl,
          });
          appState.outboundPhotoUrl = '';
          appState.selectedOutboundId = '';
          render();
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    }

    root.querySelectorAll('.btn-view-photo').forEach((b) => {
      b.onclick = () => openModal(`Dokumentasi Outbound — ${b.dataset.title}`, `<img src="${esc(b.dataset.url)}" style="width:100%;border-radius:8px" />`);
    });
  }

  function compressImageToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Proses membaca foto terlalu lama. Coba pilih ulang foto.')), 15000);
      const reader = new FileReader();
      reader.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Gagal membaca file gambar.'));
      };
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => {
          clearTimeout(timer);
          reject(new Error('Format gambar tidak didukung browser (gunakan JPG/PNG).'));
        };
        img.onload = () => {
          try {
            const maxDim = 1280;
            let { width, height } = img;
            if (width > maxDim || height > maxDim) {
              const ratio = Math.min(maxDim / width, maxDim / height);
              width = Math.round(width * ratio);
              height = Math.round(height * ratio);
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);
            clearTimeout(timer);
            resolve(canvas.toDataURL('image/jpeg', 0.8));
          } catch (e) {
            clearTimeout(timer);
            reject(new Error('Gagal mengompres gambar.'));
          }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // === 9. INVENTORY & MASTER RAK ===
  function openRackDetailModal(rackCode) {
    const rack = getRackSummaries().find((r) => r.code === rackCode);
    const batches = (appState.wms?.stockBatches || [])
      .filter((b) => b.rackCode === rackCode && b.qtyRemaining > 0)
      .sort((a, b) => new Date(a.inboundAt) - new Date(b.inboundAt));

    const grouped = {};
    for (const b of batches) {
      if (!grouped[b.sku]) {
        grouped[b.sku] = { sku: b.sku, namaItem: b.namaItem, qtyRemaining: 0, qtyReserved: 0 };
      }
      grouped[b.sku].qtyRemaining += Number(b.qtyRemaining);
      grouped[b.sku].qtyReserved += Number(b.qtyReserved || 0);
    }
    const itemsList = Object.values(grouped);

    const summaryHtml = itemsList.length
      ? `<div class="table-wrap" style="margin-bottom:16px">
          <table>
            <thead><tr><th>No SKU</th><th>Nama Barang</th><th style="text-align:right">Total Qty</th><th style="text-align:right">Reserved</th><th style="text-align:right">Tersedia</th></tr></thead>
            <tbody>
              ${itemsList
                .map(
                  (it) => `
                <tr>
                  <td class="mono"><strong>${esc(it.sku)}</strong></td>
                  <td>${esc(it.namaItem)}</td>
                  <td style="text-align:right" class="mono"><strong>${it.qtyRemaining}</strong></td>
                  <td style="text-align:right" class="mono">${it.qtyReserved}</td>
                  <td style="text-align:right" class="mono"><strong>${Math.max(0, it.qtyRemaining - it.qtyReserved)}</strong></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>`
      : '<div class="alert alert-info" style="margin-bottom:16px">Rak ini saat ini kosong (0 unit barang).</div>';

    const batchHtml = batches.length
      ? `<div style="font-weight:700;font-size:13px;margin-bottom:8px">Rincian Batch di ${esc(rackCode)} (Urutan FIFO)</div>
         <div class="table-wrap">
           <table>
             <thead><tr><th>Tgl Masuk</th><th>No SO / Putaway</th><th>SKU</th><th style="text-align:right">Sisa Qty</th></tr></thead>
             <tbody>
               ${batches
                 .map(
                   (b) => `
                 <tr>
                   <td>${fmtDateTime(b.inboundAt)}</td>
                   <td class="mono">${esc(b.noSo)} / ${esc(b.putawayNo)}</td>
                   <td class="mono">${esc(b.sku)}</td>
                   <td style="text-align:right" class="mono"><strong>${b.qtyRemaining}</strong></td>
                 </tr>`
                 )
                 .join('')}
             </tbody>
           </table>
         </div>`
      : '';

    openModal(
      `Isi Rak ${rackCode} (${rack ? rack.zone : ''})`,
      `<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">
         <span class="badge badge-indigo">Terisi: ${rack ? rack.used : 0} unit</span>
         <span class="badge badge-cyan">Pending Putaway: ${rack ? rack.pending : 0} unit</span>
         <span class="badge badge-success">Sisa Kapasitas: ${rack ? rack.available : 0} / ${rack ? rack.capacity : 0}</span>
       </div>
       ${summaryHtml}
       ${batchHtml}`
    );
  }

  function renderInventory(root) {
    const isSuper = appState.user.role === 'SUPER_ADMIN';
    const racks = getRackSummaries();
    const batches = (appState.wms.stockBatches || []).filter((b) => b.qtyRemaining > 0).sort((a, b) => new Date(a.inboundAt) - new Date(b.inboundAt));
    const skuCatalog = getKnownSkuCatalog();
    const catalogEntries = Object.entries(skuCatalog).sort((a, b) => a[0].localeCompare(b[0]));

    // Map items per rack for Transfer Rak dropdowns
    const rackItemsMap = {};
    for (const r of racks) rackItemsMap[r.code] = {};
    for (const b of batches) {
      const avail = Number(b.qtyRemaining) - Number(b.qtyReserved || 0);
      if (avail <= 0) continue;
      rackItemsMap[b.rackCode] = rackItemsMap[b.rackCode] || {};
      if (!rackItemsMap[b.rackCode][b.sku]) {
        rackItemsMap[b.rackCode][b.sku] = { sku: b.sku, namaItem: b.namaItem, available: 0 };
      }
      rackItemsMap[b.rackCode][b.sku].available += avail;
    }
    const racksWithStock = racks.filter((r) => Object.keys(rackItemsMap[r.code] || {}).length > 0);

    root.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><div><h3 class="card-title">Kapasitas &amp; Isi Rak Gudang</h3><p class="card-sub">Klik baris rak untuk melihat jenis barang &amp; qty di dalamnya</p></div></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Kode Rak</th><th>Zona</th><th style="text-align:right">Terisi</th><th style="text-align:right">Tersedia</th>${isSuper ? '<th style="text-align:center">Aksi</th>' : ''}</tr></thead>
              <tbody>
                ${racks
                  .map(
                    (r) => `
                  <tr class="rack-row" data-rack="${esc(r.code)}" title="Klik untuk melihat isi rak ${esc(r.code)}">
                    <td class="mono"><strong>${esc(r.code)}</strong></td>
                    <td>${esc(r.zone)}</td>
                    <td style="text-align:right" class="mono">${r.used} / ${r.capacity}</td>
                    <td style="text-align:right" class="mono"><strong>${r.available}</strong></td>
                    ${
                      isSuper
                        ? `<td style="text-align:center">
                            <button type="button" class="btn btn-danger btn-sm btn-del-rack" data-code="${esc(r.code)}" title="Hapus Rak ${esc(r.code)}">${iconSvg('trash', 13)}</button>
                          </td>`
                        : ''
                    }
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
        <div class="form-stack">
          ${
            isSuper
              ? `
            <div class="card">
              <div class="card-header"><div><h3 class="card-title">Transfer Rak (Khusus Super Admin)</h3><p class="card-sub">Pindahkan barang antar rak dengan tetap menjaga urutan FIFO</p></div></div>
              ${
                racksWithStock.length === 0
                  ? '<p class="muted" style="margin:0">Belum ada stock di rak untuk ditransfer.</p>'
                  : `<form id="rack-transfer-form" class="form-stack">
                      <div class="form-row">
                        <div class="field">
                          <label for="tr-from">Dari Rak Asal</label>
                          <select id="tr-from" required>
                            ${racksWithStock.map((r) => `<option value="${esc(r.code)}">${esc(r.code)} (Terisi ${r.used})</option>`).join('')}
                          </select>
                        </div>
                        <div class="field">
                          <label for="tr-to">Ke Rak Tujuan</label>
                          <select id="tr-to" required>
                            ${racks.map((r) => `<option value="${esc(r.code)}">${esc(r.code)} (Sisa ${r.available})</option>`).join('')}
                          </select>
                        </div>
                      </div>
                      <div class="form-row">
                        <div class="field">
                          <label for="tr-sku">Pilih Item (SKU) di Rak Asal</label>
                          <select id="tr-sku" required></select>
                        </div>
                        <div class="field">
                          <label for="tr-qty">Jumlah Transfer</label>
                          <input id="tr-qty" type="number" min="1" value="1" required />
                        </div>
                      </div>
                      <div class="field">
                        <label for="tr-notes">Catatan Transfer (Opsional)</label>
                        <input id="tr-notes" type="text" placeholder="Contoh: Penataan ulang zona pallet" />
                      </div>
                      <button type="submit" class="btn btn-purple">Proses Transfer Rak</button>
                    </form>`
              }
            </div>`
              : ''
          }
          <div class="card">
            <div class="card-header"><div><h3 class="card-title">Tambah SKU / Item Baru</h3></div></div>
            <form id="item-create-form" class="form-stack">
              <div class="form-row">
                <div class="field"><label>Item Code SKU</label><input id="new-sku-code" type="text" class="mono" placeholder="6506001" required /></div>
                <div class="field"><label>Nama Barang</label><input id="new-sku-name" type="text" placeholder="Nama produk resmi" required /></div>
              </div>
              <button type="submit" class="btn btn-primary">Simpan SKU ke Master</button>
            </form>
          </div>
          <div class="card">
            <div class="card-header"><div><h3 class="card-title">Tambah Rak Penyimpanan</h3></div></div>
            <form id="rack-form" class="form-stack">
              <div class="field"><label>Kode Barcode Rak</label><input id="rk-code" type="text" class="mono" placeholder="GM-PL-11" required /></div>
              <div class="field"><label>Zona / Kategori</label><input id="rk-zone" type="text" placeholder="Zona PL - Pallet" required /></div>
              <div class="field"><label>Kapasitas Maksimum (Unit)</label><input id="rk-cap" type="number" min="1" value="500" required /></div>
              <button type="submit" class="btn btn-outline">Tambah Rak</button>
            </form>
          </div>
          <div class="card">
            <div class="card-header"><div><h3 class="card-title">Perbaiki / Seragamkan Nama Item (Anti-Typo)</h3><p class="card-sub">Ubah nama resmi item berdasarkan SKU di seluruh riwayat &amp; stock</p></div></div>
            <form id="rename-sku-form" class="form-stack">
              <div class="field">
                <label>Pilih SKU</label>
                <select id="rn-sku" required>
                  ${catalogEntries.map(([s, n]) => `<option value="${esc(s)}">${esc(s)} — ${esc(n)}</option>`).join('')}
                </select>
              </div>
              <div class="field"><label>Nama Item Resmi Baru</label><input id="rn-name" type="text" placeholder="Nama item yang benar" required /></div>
              <button type="submit" class="btn btn-outline">Seragamkan Nama Item</button>
            </form>
          </div>
        </div>
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div>
            <h3 class="card-title">Master Item / SKU (${catalogEntries.length} SKU Terdaftar)</h3>
            <p class="card-sub">Otomatis muncul sebagai saran di Input SO &amp; Input Manual untuk mencegah salah ketik</p>
          </div>
          ${appState.user.role === 'SUPER_ADMIN' ? `<button type="button" id="btn-reset-test-data" class="btn btn-danger btn-sm">Hapus Semua Data Transaksi / Test</button>` : ''}
        </div>
        <div class="table-wrap" style="max-height:320px;overflow-y:auto">
          <table>
            <thead><tr><th style="width:60px">No</th><th style="width:160px">Item Code SKU</th><th>Nama Barang</th></tr></thead>
            <tbody>
              ${catalogEntries.map(([sku, name], i) => `<tr><td class="mono">${i + 1}</td><td class="mono"><strong>${esc(sku)}</strong></td><td>${esc(name)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Belum ada SKU.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card mt-16">
        <div class="card-header">
          <div><h3 class="card-title">Kartu Stock Batch (Urutan FIFO Terlama &rarr; Terbaru)</h3></div>
          <button type="button" id="btn-export-stock-xls" class="btn btn-success btn-sm">Download Excel Stock (.xls)</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Tgl Masuk (FIFO)</th><th>No SO / Putaway</th><th>Rak</th><th>No SKU</th><th>Nama Item</th><th style="text-align:right">Sisa Stock</th><th style="text-align:right">Reserved Picking</th></tr></thead>
            <tbody>
              ${batches.map((b) => `<tr><td>${fmtDateTime(b.inboundAt)}</td><td class="mono">${esc(b.noSo)} / ${esc(b.putawayNo)}</td><td class="mono"><strong>${esc(b.rackCode)}</strong></td><td class="mono">${esc(b.sku)}</td><td>${esc(b.namaItem)}</td><td style="text-align:right" class="mono"><strong>${b.qtyRemaining}</strong></td><td style="text-align:right" class="mono">${b.qtyReserved || 0}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Stock kosong.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('btn-export-stock-xls').onclick = () => {
      const skuMap = getSkuStockMap();
      downloadExcelXls(`WMS-Stock-${todayStr()}.xls`, [
        {
          name: 'Ringkasan Stock SKU',
          headers: ['No SKU', 'Nama Item', 'Total Stock', 'Reserved Picking', 'Tersedia Order', 'Rak Penyimpanan'],
          rows: Object.values(skuMap).map((s) => [s.sku, s.namaItem, s.totalRemaining, s.totalReserved, s.available, Array.from(s.racks).join(', ')]),
        },
        {
          name: 'Detail Batch FIFO',
          headers: ['Tgl Masuk FIFO', 'No SO', 'No Putaway', 'Rak', 'No SKU', 'Nama Item', 'Qty Awal', 'Sisa Stock', 'Reserved'],
          rows: batches.map((b) => [b.inboundAt.slice(0, 19).replace('T', ' '), b.noSo, b.putawayNo, b.rackCode, b.sku, b.namaItem, Number(b.qtyInitial), Number(b.qtyRemaining), Number(b.qtyReserved || 0)]),
        },
      ]);
      toast('Data stock Excel (.xls) berhasil diunduh.', 'success');
    };

    document.getElementById('item-create-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await runAction('ITEM_CREATE', {
          sku: document.getElementById('new-sku-code').value,
          namaItem: document.getElementById('new-sku-name').value,
        });
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    if (document.getElementById('btn-reset-test-data')) {
      document.getElementById('btn-reset-test-data').onclick = async () => {
        if (!confirm('Hapus seluruh data SO, Pickup, Putaway, Stock, dan Outbound? Master Rak & Master SKU tetap tersimpan.')) return;
        try {
          await runAction('RESET_TEST_DATA', {});
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    }

    document.getElementById('rename-sku-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await runAction('RENAME_SKU_ITEM', {
          sku: document.getElementById('rn-sku').value,
          namaItem: document.getElementById('rn-name').value,
        });
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    root.querySelectorAll('.rack-row').forEach((row) => {
      row.onclick = (e) => {
        if (e.target.closest('.btn-del-rack')) return;
        openRackDetailModal(row.dataset.rack);
      };
    });

    root.querySelectorAll('.btn-del-rack').forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const code = btn.dataset.code;
        if (!confirm(`Hapus rak penyimpanan ${code}? (Rak harus dalam keadaan kosong)`)) return;
        try {
          await runAction('RACK_DELETE', { code });
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });

    const trFrom = document.getElementById('tr-from');
    const trTo = document.getElementById('tr-to');
    const trSku = document.getElementById('tr-sku');
    const trQty = document.getElementById('tr-qty');
    if (trFrom && trSku && trQty && trTo) {
      const populateTransferSkus = () => {
        const fromCode = trFrom.value;
        const items = Object.values(rackItemsMap[fromCode] || {});
        trSku.innerHTML = items
          .map((it) => `<option value="${esc(it.sku)}" data-max="${it.available}">${esc(it.sku)} — ${esc(it.namaItem)} (Tersedia: ${it.available})</option>`)
          .join('');
        if (items[0]) {
          trQty.max = items[0].available;
          trQty.value = Math.min(Number(trQty.value) || 1, items[0].available);
        }
        if (trTo.value === fromCode) {
          const other = racks.find((r) => r.code !== fromCode);
          if (other) trTo.value = other.code;
        }
      };
      trFrom.onchange = populateTransferSkus;
      trSku.onchange = () => {
        const opt = trSku.selectedOptions[0];
        if (opt) {
          const maxVal = Number(opt.dataset.max || 1);
          trQty.max = maxVal;
          trQty.value = Math.min(Number(trQty.value) || 1, maxVal);
        }
      };
      populateTransferSkus();

      document.getElementById('rack-transfer-form').onsubmit = async (e) => {
        e.preventDefault();
        try {
          await runAction('RACK_TRANSFER', {
            fromRack: trFrom.value,
            toRack: trTo.value,
            sku: trSku.value,
            qty: Number(trQty.value),
            notes: document.getElementById('tr-notes').value,
          });
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    }

    document.getElementById('rack-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await runAction('RACK_CREATE', {
          code: document.getElementById('rk-code').value,
          zone: document.getElementById('rk-zone').value,
          capacity: Number(document.getElementById('rk-cap').value),
        });
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  }

  // === 10. TRACKING PICKUP & TRACKING OUTBOUND (CUSTOMER & SUPER ADMIN) ===
  function renderTrackingPickup(root) {
    const q = (appState.trackingPickupQuery || '').trim().toLowerCase();
    const list = appState.wms.salesOrders.filter(
      (s) => !q || s.noSo.toLowerCase().includes(q) || s.lokasi.toLowerCase().includes(q) || s.items.some((i) => i.sku.toLowerCase().includes(q) || i.namaItem.toLowerCase().includes(q))
    );

    const stepsOrder = ['PENDING_PICKUP', 'ON_WAY_TO_PICKUP', 'ARRIVED_AT_LOCATION', 'PICKUP_COMPLETED', 'INBOUND_RECEIVED', 'INBOUND_COMPLETED'];
    const labels = ['Input SO', 'Pickup', 'Geotag Lokasi', 'Validasi Checker + Foto', 'Input Sistem', 'Putaway Masuk Stock'];

    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div><h2 class="card-title">Cek Tracking Pickup &amp; Inbound</h2><p class="card-sub">Pantau posisi status armada pickup, koordinat geotag, dan progres masuk gudang</p></div>
          <input id="trk-pk-q" type="text" value="${esc(appState.trackingPickupQuery)}" placeholder="Cari No SO / Lokasi / SKU..." style="max-width:280px" />
        </div>
      </div>
      ${list
        .map((so) => {
          const curIdx = stepsOrder.indexOf(so.status);
          return `
          <div class="card mt-16">
            <div class="card-header">
              <div>
                <div style="display:flex;gap:10px;align-items:center"><strong class="mono" style="font-size:15px">${esc(so.noSo)}</strong> ${statusBadge(so.status)}</div>
                <div class="muted" style="font-size:12.5px;margin-top:3px">${esc(so.lokasi)} &bull; Jadwal Pickup: ${fmtDate(so.tanggalPickup)}</div>
              </div>
              ${so.pickup?.geotag ? `<span class="badge badge-cyan mono">GPS: ${so.pickup.geotag.lat}, ${so.pickup.geotag.lng}</span>` : ''}
            </div>
            <div class="timeline" style="margin-bottom:12px">
              ${labels.map((lb, idx) => `<div class="step-node ${idx < curIdx ? 'done' : idx === curIdx ? 'active' : ''}">${idx + 1}. ${lb}</div>`).join('')}
            </div>
            <div style="font-size:13px">
              ${so.items.map((it) => `<span class="badge badge-gray" style="margin-right:6px"><span class="mono">${esc(it.sku)}</span> ${esc(it.namaItem)} (${it.qty})</span>`).join('')}
            </div>
            ${so.pickup?.handoverNotes ? `<div class="alert alert-warning mt-16">Keterangan Serah Terima: ${esc(so.pickup.handoverNotes)}</div>` : ''}
          </div>`;
        })
        .join('') || '<div class="card mt-16"><p class="muted">Data tracking pickup tidak ditemukan.</p></div>'}
    `;

    document.getElementById('trk-pk-q').oninput = (e) => {
      appState.trackingPickupQuery = e.target.value;
      render();
      const el = document.getElementById('trk-pk-q');
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    };
  }

  function renderTrackingOutbound(root) {
    const q = (appState.trackingOutboundQuery || '').trim().toLowerCase();
    const list = appState.wms.outboundOrders.filter(
      (o) => !q || o.noOrder.toLowerCase().includes(q) || o.pickingNo.toLowerCase().includes(q) || o.customer.toLowerCase().includes(q)
    );
    const steps = ['PENDING_PICKING', 'PICKING_COMPLETED', 'OUTBOUND_APPROVED'];
    const labels = ['Order Dibuat (FIFO)', 'Picking Selesai', 'Outbound Approved & Terkirim'];

    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div><h2 class="card-title">Cek Tracking Outbound</h2><p class="card-sub">Pantau progres order keluar, lokasi rak pengambilan, dan bukti foto dokumentasi</p></div>
          <input id="trk-out-q" type="text" value="${esc(appState.trackingOutboundQuery)}" placeholder="Cari No Order / Picking / Customer..." style="max-width:290px" />
        </div>
      </div>
      ${list
        .map((o) => {
          const curIdx = steps.indexOf(o.status);
          return `
          <div class="card mt-16">
            <div class="card-header">
              <div>
                <div style="display:flex;gap:10px;align-items:center"><strong class="mono" style="font-size:15px">${esc(o.noOrder)}</strong> <span class="mono muted">${esc(o.pickingNo)}</span> ${statusBadge(o.status)}</div>
                <div class="muted" style="font-size:12.5px;margin-top:3px">Customer: <strong>${esc(o.customer)}</strong> &bull; Tanggal Order: ${fmtDate(o.tanggalOrder)} ${o.outbound?.tanggalKeluar ? `&bull; Tgl Keluar: ${fmtDate(o.outbound.tanggalKeluar)}` : ''}</div>
              </div>
              ${o.outbound?.photoUrl ? `<button type="button" class="btn btn-outline btn-sm trk-photo-btn" data-url="${esc(o.outbound.photoUrl)}" data-title="${esc(o.noOrder)}">Lihat Foto Dokumentasi</button>` : ''}
            </div>
            <div class="timeline" style="margin-bottom:12px">
              ${labels.map((lb, idx) => `<div class="step-node ${idx < curIdx ? 'done' : idx === curIdx ? 'active' : ''}">${idx + 1}. ${lb}</div>`).join('')}
            </div>
            <div>
              ${o.pickingLines.map((l) => `<span class="badge badge-gray" style="margin-right:6px"><span class="mono">${esc(l.rackCode)}</span>: ${esc(l.namaItem)} (${l.qtyRequired})</span>`).join('')}
            </div>
          </div>`;
        })
        .join('') || '<div class="card mt-16"><p class="muted">Data tracking outbound tidak ditemukan.</p></div>'}
    `;

    document.getElementById('trk-out-q').oninput = (e) => {
      appState.trackingOutboundQuery = e.target.value;
      render();
      const el = document.getElementById('trk-out-q');
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    };
    root.querySelectorAll('.trk-photo-btn').forEach((b) => {
      b.onclick = () => openModal(`Dokumentasi Outbound — ${b.dataset.title}`, `<img src="${esc(b.dataset.url)}" style="width:100%;border-radius:8px" />`);
    });
  }

  // === 11. MANAJEMEN USER (SUPER ADMIN) ===
  function renderUsers(root) {
    const users = appState.wms.users || [];
    root.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-header"><h3 class="card-title">Daftar Akun Pengguna</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Username</th><th>Nama Lengkap</th><th>Role</th></tr></thead>
              <tbody>
                ${users.map((u) => `<tr><td class="mono"><strong>${esc(u.username)}</strong></td><td>${esc(u.fullName)}</td><td><span class="badge badge-indigo">${esc(ROLE_LABELS[u.role] || u.role)}</span></td></tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
        <div class="card">
          <div class="card-header"><h3 class="card-title">Tambah Akun Baru</h3></div>
          <form id="user-form" class="form-stack">
            <div class="field"><label>Username</label><input id="nu-user" type="text" required /></div>
            <div class="field"><label>Nama Lengkap</label><input id="nu-name" type="text" required /></div>
            <div class="field"><label>Password (min 6 karakter)</label><input id="nu-pass" type="password" minlength="6" required /></div>
            <div class="field">
              <label>Role Akses</label>
              <select id="nu-role">
                <option value="PETUGAS_PICKUP">Petugas Pickup</option>
                <option value="PETUGAS_ADMIN">Petugas Admin</option>
                <option value="PETUGAS_OUTBOUND">Petugas Outbound</option>
                <option value="POV_CUSTOMER">POV Customer</option>
                <option value="SUPER_ADMIN">Super Admin</option>
              </select>
            </div>
            <button type="submit" class="btn btn-primary">Simpan User</button>
          </form>
        </div>
      </div>

      <div class="card mt-16">
        <div class="card-header"><h3 class="card-title">Audit Log Aktivitas Sistem</h3></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Waktu</th><th>User</th><th>Aksi</th><th>Ringkasan</th></tr></thead>
            <tbody>
              ${(appState.wms.auditLogs || []).slice(0, 25).map((l) => `<tr><td>${fmtDateTime(l.createdAt)}</td><td class="mono">${esc(l.actor)}</td><td><span class="badge badge-gray mono">${esc(l.action)}</span></td><td>${esc(l.summary)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('user-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await runAction('USER_CREATE', {
          username: document.getElementById('nu-user').value,
          fullName: document.getElementById('nu-name').value,
          password: document.getElementById('nu-pass').value,
          role: document.getElementById('nu-role').value,
        });
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  }

  // === SIDEBAR MOBILE TOGGLE & LOGIN EVENTS ===
  function closeMobileSidebar() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebar-backdrop').classList.add('hidden');
  }

  document.getElementById('mobile-menu-btn').onclick = () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebar-backdrop').classList.remove('hidden');
  };
  document.getElementById('sidebar-close').onclick = closeMobileSidebar;
  document.getElementById('sidebar-backdrop').onclick = closeMobileSidebar;
  document.getElementById('logout-btn').onclick = logout;
  document.getElementById('refresh-btn').onclick = bootstrap;

  document.getElementById('toggle-pwd-btn').onclick = () => {
    const pwd = document.getElementById('login-password');
    pwd.type = pwd.type === 'password' ? 'text' : 'password';
  };

  document.getElementById('login-form').onsubmit = async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('login-error');
    const submitBtn = document.getElementById('login-submit');
    errBox.classList.add('hidden');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Memproses...';

    try {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: {
          username: document.getElementById('login-username').value,
          password: document.getElementById('login-password').value,
        },
      });
      appState.token = res.token;
      appState.user = res.user;
      appState.activeMenu = (res.user.menus || [])[0] || 'dashboard';
      localStorage.setItem(STORAGE_TOKEN_KEY, res.token);
      localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(res.user));
      await bootstrap();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Masuk';
    }
  };

  bootstrap();
})();
