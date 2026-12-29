const { hashPassword } = require('./auth');

function uid(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function addLog(state, user, action, summary) {
  state.auditLogs = state.auditLogs || [];
  state.auditLogs.unshift({
    id: uid('log'),
    actor: user.username,
    role: user.role,
    action,
    summary,
    createdAt: nowIso(),
  });
  if (state.auditLogs.length > 250) {
    state.auditLogs = state.auditLogs.slice(0, 250);
  }
}

function requireRole(user, allowedRoles, message = 'Akses ditolak untuk role Anda.') {
  if (!user || !allowedRoles.includes(user.role)) {
    const err = new Error(message);
    err.status = 403;
    throw err;
  }
}

function badRequest(msg) {
  const err = new Error(msg);
  err.status = 400;
  throw err;
}

function getRackUsageMap(state) {
  const usage = {};
  for (const r of state.racks) {
    usage[r.code] = { used: 0, pendingPutaway: 0, capacity: r.capacity };
  }
  for (const b of state.stockBatches) {
    if (b.qtyRemaining > 0 && usage[b.rackCode]) {
      usage[b.rackCode].used += b.qtyRemaining;
    }
  }
  for (const pt of state.putawayTasks) {
    if (pt.status !== 'COMPLETED') {
      for (const l of pt.lines) {
        if (usage[l.targetRack]) {
          usage[l.targetRack].pendingPutaway += Number(l.qty) || 0;
        }
      }
    }
  }
  return usage;
}

function nextSequence(list, prefix) {
  const datePart = todayStr().replace(/-/g, '');
  let max = 0;
  const re = new RegExp(`^${prefix}-${datePart}-(\\d+)$`);
  for (const item of list) {
    const val = item.putawayNo || item.pickingNo || item.noOrder || item.noSo || '';
    const m = String(val).match(re);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}-${datePart}-${String(max + 1).padStart(3, '0')}`;
}

function getCanonicalSkuMap(state) {
  const map = {};
  for (const it of state.itemMaster || []) {
    if (it.sku && it.namaItem && !map[it.sku]) map[it.sku] = it.namaItem;
  }
  for (const b of state.stockBatches || []) {
    if (b.sku && b.namaItem && !map[b.sku]) map[b.sku] = b.namaItem;
  }
  for (const s of state.salesOrders || []) {
    for (const it of s.items || []) {
      if (it.sku && it.namaItem && !map[it.sku]) map[it.sku] = it.namaItem;
    }
  }
  return map;
}

function registerSkuIfMissing(state, sku, namaItem) {
  state.itemMaster = state.itemMaster || [];
  if (!state.itemMaster.some((x) => x.sku === sku)) {
    state.itemMaster.push({ sku, namaItem });
  }
}

function executeAction(state, user, action, payload = {}) {
  const canonicalSkuMap = getCanonicalSkuMap(state);
  switch (action) {
    case 'CREATE_SO': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_ADMIN']);
      const noSo = String(payload.noSo || '').trim().toUpperCase();
      const lokasi = String(payload.lokasi || '').trim();
      const tanggalPickup = String(payload.tanggalPickup || '').trim();
      const rawItems = Array.isArray(payload.items) ? payload.items : [];

      if (!noSo) badRequest('Nomor SO wajib diisi.');
      if (!lokasi) badRequest('Lokasi pickup wajib diisi.');
      if (!tanggalPickup) badRequest('Tanggal pickup wajib diisi.');
      if (rawItems.length === 0) badRequest('Minimal harus ada 1 item SKU.');

      const items = rawItems.map((it, idx) => {
        const sku = String(it.sku || '').trim().toUpperCase();
        const rawNama = String(it.namaItem || '').trim().replace(/\s+/g, ' ');
        const namaItem = canonicalSkuMap[sku] || rawNama;
        const qty = Number(it.qty);
        if (!sku || !namaItem || !Number.isFinite(qty) || qty <= 0) {
          badRequest(`Baris item #${idx + 1} tidak valid (SKU, Nama Item, dan Qty > 0 wajib diisi).`);
        }
        return { sku, namaItem, qty };
      });

      if (state.salesOrders.some((s) => s.noSo.toUpperCase() === noSo)) {
        badRequest(`Nomor SO ${noSo} sudah terdaftar. Gunakan nomor SO lain.`);
      }
      if (state.inboundReceipts.some((r) => r.noSo.toUpperCase() === noSo)) {
        badRequest(`Nomor SO ${noSo} sudah pernah masuk penerimaan sistem.`);
      }

      const so = {
        id: uid('so'),
        noSo,
        suratTugasNo: `STP-${noSo}`,
        lokasi,
        tanggalPickup,
        items,
        status: 'PENDING_PICKUP',
        createdBy: user.username,
        createdAt: nowIso(),
        pickup: null,
      };
      items.forEach((it) => registerSkuIfMissing(state, it.sku, it.namaItem));
      state.salesOrders.unshift(so);
      addLog(state, user, 'CREATE_SO', `Membuat SO ${noSo} (${items.length} SKU) di ${lokasi}`);
      return { message: `SO ${noSo} berhasil dibuat dan diteruskan ke Petugas Pickup.`, data: so };
    }

    case 'UPDATE_SO': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_ADMIN']);
      const so = state.salesOrders.find((s) => s.id === payload.soId || s.noSo === payload.noSo);
      if (!so) badRequest('SO tidak ditemukan.');

      if (user.role === 'PETUGAS_ADMIN' && so.status !== 'PENDING_PICKUP') {
        requireRole(user, ['SUPER_ADMIN'], 'SO sudah diproses Petugas Pickup. Hanya Super Admin yang dapat mengedit.');
      }
      if (['INBOUND_RECEIVED', 'INBOUND_COMPLETED'].includes(so.status)) {
        badRequest('SO yang sudah masuk tahap Inbound/Putaway tidak dapat diedit.');
      }

      const lokasi = String(payload.lokasi || so.lokasi).trim();
      const tanggalPickup = String(payload.tanggalPickup || so.tanggalPickup).trim();
      const rawItems = Array.isArray(payload.items) && payload.items.length > 0 ? payload.items : so.items;
      const items = rawItems.map((it, idx) => {
        const sku = String(it.sku || '').trim().toUpperCase();
        const namaItem = String(it.namaItem || '').trim();
        const qty = Number(it.qty);
        if (!sku || !namaItem || !Number.isFinite(qty) || qty <= 0) {
          badRequest(`Baris item #${idx + 1} tidak valid.`);
        }
        return { sku, namaItem, qty };
      });

      so.lokasi = lokasi;
      so.tanggalPickup = tanggalPickup;
      so.items = items;
      so.updatedBy = user.username;
      so.updatedAt = nowIso();
      addLog(state, user, 'UPDATE_SO', `Mengubah data SO ${so.noSo}`);
      return { message: `SO ${so.noSo} berhasil diperbarui.`, data: so };
    }

    case 'DELETE_SO': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_ADMIN']);
      const idx = state.salesOrders.findIndex((s) => s.id === payload.soId || s.noSo === payload.noSo);
      if (idx === -1) badRequest('SO tidak ditemukan.');
      const so = state.salesOrders[idx];

      if (user.role === 'PETUGAS_ADMIN' && so.status !== 'PENDING_PICKUP') {
        requireRole(
          user,
          ['SUPER_ADMIN'],
          'Tugas sudah diambil Petugas Pickup. Petugas Admin tidak dapat menghapus SO ini (Hubungi Super Admin).'
        );
      }

      if (so.status === 'INBOUND_COMPLETED') {
        badRequest('SO yang sudah selesai Putaway dan masuk stock tidak dapat dihapus.');
      }

      if (so.status === 'INBOUND_RECEIVED') {
        // Super Admin cleanup of uncompleted inbound/putaway
        state.inboundReceipts = state.inboundReceipts.filter((r) => r.noSo !== so.noSo);
        state.putawayTasks = state.putawayTasks.filter((p) => p.noSo !== so.noSo);
      }

      state.salesOrders.splice(idx, 1);
      addLog(state, user, 'DELETE_SO', `Menghapus SO ${so.noSo} (status terakhir: ${so.status})`);
      return { message: `SO ${so.noSo} berhasil dihapus.` };
    }

    case 'PICKUP_START': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_PICKUP']);
      const so = state.salesOrders.find((s) => s.id === payload.soId);
      if (!so) badRequest('Tugas SO tidak ditemukan.');
      if (so.status !== 'PENDING_PICKUP') badRequest('Tugas ini sudah diambil atau sedang berjalan.');

      so.status = 'ON_WAY_TO_PICKUP';
      so.pickup = {
        startedBy: user.username,
        startedAt: nowIso(),
        arrivedAt: null,
        geotag: null,
        loadingChecks: { noSo: false, sku: false, namaItem: false, qty: false },
        loadingCompletedAt: null,
        handoverResult: null,
        handoverNotes: '',
        handoverAt: null,
      };
      addLog(state, user, 'PICKUP_START', `Armada memulai pickup SO ${so.noSo}`);
      return { message: `Pickup ${so.noSo} dimulai. Menuju lokasi pickup.`, data: so };
    }

    case 'PICKUP_ARRIVE': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_PICKUP']);
      const so = state.salesOrders.find((s) => s.id === payload.soId);
      if (!so) badRequest('Tugas SO tidak ditemukan.');
      if (so.status !== 'ON_WAY_TO_PICKUP') badRequest('Status pickup harus sedang menuju lokasi.');

      const lat = Number(payload.lat);
      const lng = Number(payload.lng);
      const accuracy = payload.accuracy != null ? Number(payload.accuracy) : null;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        badRequest('Koordinat geotagging GPS wajib terekam saat klik Sampai Lokasi.');
      }

      so.status = 'ARRIVED_AT_LOCATION';
      so.pickup.arrivedAt = nowIso();
      so.pickup.geotag = {
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        accuracy: accuracy != null && Number.isFinite(accuracy) ? Math.round(accuracy) : null,
        capturedAt: nowIso(),
        source: payload.source || 'GPS',
      };
      addLog(state, user, 'PICKUP_ARRIVE', `Sampai di lokasi SO ${so.noSo} (${so.pickup.geotag.lat}, ${so.pickup.geotag.lng})`);
      return { message: `Lokasi tiba & geotagging berhasil direkam untuk ${so.noSo}.`, data: so };
    }

    case 'PICKUP_HANDOVER': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_PICKUP']);
      const so = state.salesOrders.find((s) => s.id === payload.soId);
      if (!so) badRequest('Tugas SO tidak ditemukan.');
      if (!['ARRIVED_AT_LOCATION', 'IN_TRANSIT_TO_WAREHOUSE'].includes(so.status)) {
        badRequest('Harus merekam Geotag lokasi terlebih dahulu sebelum validasi Checker.');
      }

      const checks = payload.handoverChecks || {};
      if (!checks.noSo || !checks.sku || !checks.namaItem || !checks.qty) {
        badRequest('Wajib mencocokkan No SO, No SKU, Nama Item, dan Qty saat validasi Checker di warehouse.');
      }

      const result = payload.handoverResult;
      if (!['SESUAI', 'TIDAK_SESUAI'].includes(result)) {
        badRequest('Pilih hasil validasi Checker: Sesuai atau Tidak Sesuai.');
      }
      const notes = String(payload.handoverNotes || '').trim();
      if (result === 'TIDAK_SESUAI' && !notes) {
        badRequest('Kolom Keterangan wajib diisi jika hasil validasi Tidak Sesuai.');
      }

      const photoUrl = String(payload.photoUrl || '').trim();
      if (!photoUrl) {
        badRequest('Bukti foto validasi Checker di warehouse wajib diunggah.');
      }

      so.status = 'PICKUP_COMPLETED';
      so.pickup.handoverChecks = { noSo: true, sku: true, namaItem: true, qty: true };
      so.pickup.handoverResult = result;
      so.pickup.handoverNotes = notes;
      so.pickup.handoverPhotoUrl = photoUrl;
      so.pickup.handoverAt = nowIso();
      addLog(state, user, 'PICKUP_HANDOVER', `Validasi Checker warehouse SO ${so.noSo} selesai (${result}) + bukti foto.`);
      return { message: `Validasi Checker ${so.noSo} selesai! Barang siap diinput ke sistem.`, data: so };
    }

    case 'INBOUND_RECEIVE': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_ADMIN']);
      const manualEntry = Boolean(payload.manualEntry);
      if (manualEntry) {
        requireRole(user, ['SUPER_ADMIN'], 'Input Manual Tanpa Pickup hanya tersedia untuk Super Admin.');
      }

      const noSo = String(payload.noSo || '').trim().toUpperCase();
      if (!noSo) badRequest('Nomor SO wajib di-scan / diisi.');

      // Duplicate prevention
      if (state.inboundReceipts.some((r) => r.noSo.toUpperCase() === noSo)) {
        badRequest(`DITOLAK: Nomor SO ${noSo} sudah pernah diinput ke sistem! Pencegahan double input.`);
      }

      let so = null;
      let lokasi = String(payload.lokasi || '').trim();
      let linesInput = Array.isArray(payload.lines) ? payload.lines : [];

      if (!manualEntry) {
        so = state.salesOrders.find((s) => s.noSo.toUpperCase() === noSo);
        if (!so) badRequest(`Nomor SO ${noSo} tidak ditemukan di daftar SO.`);
        if (so.status !== 'PICKUP_COMPLETED') {
          badRequest(`SO ${noSo} belum menyelesaikan proses Pickup & Serah Terima Checker (Status: ${so.status}).`);
        }
        lokasi = so.lokasi;
        if (linesInput.length !== so.items.length) {
          badRequest('Jumlah baris alokasi rak harus sesuai dengan item SO.');
        }
      } else {
        if (state.salesOrders.some((s) => s.noSo.toUpperCase() === noSo)) {
          badRequest(`DITOLAK: Nomor SO ${noSo} sudah ada di daftar SO reguler.`);
        }
        if (!lokasi) badRequest('Lokasi / Sumber barang wajib diisi untuk input manual.');
        if (linesInput.length === 0) badRequest('Minimal 1 item SKU wajib diisi.');
      }

      const usage = getRackUsageMap(state);
      const rackAdditions = {};
      const normalizedLines = linesInput.map((l, idx) => {
        const sku = String(l.sku || '').trim().toUpperCase();
        const rawNama = String(l.namaItem || '').trim().replace(/\s+/g, ' ');
        const namaItem = canonicalSkuMap[sku] || rawNama;
        const qty = Number(l.qty);
        const rackCode = String(l.rackCode || '').trim().toUpperCase();
        if (!sku || !namaItem || !Number.isFinite(qty) || qty <= 0 || !rackCode) {
          badRequest(`Baris #${idx + 1} tidak lengkap (SKU, Nama Item, Qty, dan Rak Tujuan wajib diisi).`);
        }
        if (!manualEntry) {
          const soItem = so.items[idx];
          if (soItem.sku !== sku || soItem.qty !== qty) {
            badRequest(`Data item #${idx + 1} tidak cocok dengan SO ${noSo}.`);
          }
        }
        const rack = state.racks.find((r) => r.code === rackCode && r.active);
        if (!rack) badRequest(`Rak ${rackCode} tidak ditemukan atau tidak aktif.`);
        rackAdditions[rackCode] = (rackAdditions[rackCode] || 0) + qty;
        const projectedUsed = usage[rackCode].used + usage[rackCode].pendingPutaway + rackAdditions[rackCode];
        if (projectedUsed > rack.capacity) {
          badRequest(`Kapasitas rak ${rackCode} tidak mencukupi (Sisa: ${rack.capacity - usage[rackCode].used - usage[rackCode].pendingPutaway}).`);
        }
        return { sku, namaItem, qty, rackCode };
      });

      const putawayNo = nextSequence(state.putawayTasks, 'STW');
      const receipt = {
        id: uid('inb'),
        noSo,
        putawayNo,
        manualEntry,
        lokasi,
        receivedBy: user.username,
        receivedAt: nowIso(),
        status: 'PENDING_PUTAWAY',
        lines: normalizedLines.map((l) => ({ ...l, putawayVerified: false })),
      };
      const putawayTask = {
        id: uid('put'),
        putawayNo,
        noSo,
        manualEntry,
        status: 'PENDING_PUTAWAY',
        createdAt: nowIso(),
        completedAt: null,
        completedBy: null,
        lines: normalizedLines.map((l, idx) => ({
          id: uid(`pl${idx}`),
          sku: l.sku,
          namaItem: l.namaItem,
          qty: l.qty,
          targetRack: l.rackCode,
          scannedRack: null,
          verifiedAt: null,
        })),
      };

      state.inboundReceipts.unshift(receipt);
      state.putawayTasks.unshift(putawayTask);
      normalizedLines.forEach((l) => registerSkuIfMissing(state, l.sku, l.namaItem));
      if (so) {
        so.status = 'INBOUND_RECEIVED';
      }

      addLog(
        state,
        user,
        manualEntry ? 'INBOUND_MANUAL' : 'INBOUND_RECEIVE',
        `Input sistem SO ${noSo} -> Surat Tugas Putaway ${putawayNo} (Stock belum masuk sampai Putaway selesai)`
      );
      return {
        message: `Input SO ${noSo} berhasil! Surat Tugas Putaway ${putawayNo} diterbitkan. Stock akan bertambah setelah Putaway selesai.`,
        data: { receipt, putawayTask },
      };
    }

    case 'PUTAWAY_SCAN_LINE': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_ADMIN']);
      const task = state.putawayTasks.find((p) => p.id === payload.putawayId || p.putawayNo === payload.putawayNo);
      if (!task) badRequest('Surat Tugas Putaway tidak ditemukan.');
      if (task.status === 'COMPLETED') badRequest('Tugas Putaway ini sudah selesai.');

      const line = task.lines.find((l) => l.id === payload.lineId);
      if (!line) badRequest('Baris item Putaway tidak ditemukan.');

      const scannedRack = String(payload.scannedRack || '').trim().toUpperCase();
      if (!scannedRack) badRequest('Scan barcode rak terlebih dahulu.');
      if (scannedRack !== line.targetRack.toUpperCase()) {
        badRequest(`SCAN DITOLAK: Barcode rak "${scannedRack}" salah! Item ${line.namaItem} harus ditempatkan di rak "${line.targetRack}".`);
      }

      line.scannedRack = scannedRack;
      line.verifiedAt = nowIso();
      return { message: `Rak ${scannedRack} terverifikasi cocok untuk ${line.namaItem}.`, data: task };
    }

    case 'PUTAWAY_COMPLETE': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_ADMIN']);
      const task = state.putawayTasks.find((p) => p.id === payload.putawayId || p.putawayNo === payload.putawayNo);
      if (!task) badRequest('Surat Tugas Putaway tidak ditemukan.');
      if (task.status === 'COMPLETED') badRequest('Tugas Putaway ini sudah selesai sebelumnya.');

      const unverified = task.lines.filter((l) => !l.scannedRack || l.scannedRack !== l.targetRack);
      if (unverified.length > 0) {
        badRequest(`Masih ada ${unverified.length} item yang belum di-scan barcode raknya dengan benar.`);
      }

      const completedAt = nowIso();
      task.status = 'COMPLETED';
      task.completedAt = completedAt;
      task.completedBy = user.username;

      const receipt = state.inboundReceipts.find((r) => r.putawayNo === task.putawayNo);
      if (receipt) {
        receipt.status = 'COMPLETED';
        receipt.lines.forEach((rl) => (rl.putawayVerified = true));
      }
      const so = state.salesOrders.find((s) => s.noSo === task.noSo);
      if (so) {
        so.status = 'INBOUND_COMPLETED';
      }

      // Now increase stock by creating FIFO batches
      for (const l of task.lines) {
        state.stockBatches.push({
          id: uid('bat'),
          noSo: task.noSo,
          putawayNo: task.putawayNo,
          sku: l.sku,
          namaItem: l.namaItem,
          rackCode: l.targetRack,
          qtyInitial: l.qty,
          qtyRemaining: l.qty,
          qtyReserved: 0,
          inboundAt: completedAt,
        });
      }

      addLog(state, user, 'PUTAWAY_COMPLETE', `Putaway ${task.putawayNo} (${task.noSo}) selesai & stock bertambah.`);
      return { message: `Putaway ${task.putawayNo} selesai! Stock barang otomatis bertambah ke sistem.`, data: task };
    }

    case 'ORDER_CREATE': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_ADMIN']);
      const customer = String(payload.customer || '').trim();
      const tanggalOrder = String(payload.tanggalOrder || todayStr()).trim();
      const rawItems = Array.isArray(payload.items) ? payload.items : [];
      const customOrderNo = String(payload.noOrder || '').trim().toUpperCase();

      if (!customer) badRequest('Nama Customer / Tujuan wajib diisi.');
      if (rawItems.length === 0) badRequest('Minimal 1 SKU order harus diisi.');

      const noOrder = customOrderNo || nextSequence(state.outboundOrders, 'ORD');
      if (state.outboundOrders.some((o) => o.noOrder.toUpperCase() === noOrder)) {
        badRequest(`Nomor Order ${noOrder} sudah ada.`);
      }

      // Aggregate requested qty per SKU to validate stock cleanly
      const items = rawItems.map((it, idx) => {
        const sku = String(it.sku || '').trim().toUpperCase();
        const namaItem = String(it.namaItem || '').trim();
        const qty = Number(it.qty);
        if (!sku || !namaItem || !Number.isFinite(qty) || qty <= 0) {
          badRequest(`Item order #${idx + 1} tidak valid.`);
        }
        return { sku, namaItem, qty };
      });

      // FIFO Allocation (oldest inboundAt first!)
      const tempReserved = {};
      const pickingLines = [];

      for (const item of items) {
        const eligibleBatches = state.stockBatches
          .filter((b) => b.sku === item.sku && b.qtyRemaining - (b.qtyReserved + (tempReserved[b.id] || 0)) > 0)
          .sort((a, b) => new Date(a.inboundAt) - new Date(b.inboundAt) || a.id.localeCompare(b.id));

        const totalAvailable = eligibleBatches.reduce(
          (acc, b) => acc + (b.qtyRemaining - b.qtyReserved - (tempReserved[b.id] || 0)),
          0
        );
        if (totalAvailable < item.qty) {
          badRequest(`Stock SKU ${item.sku} (${item.namaItem}) tidak mencukupi! Tersedia: ${totalAvailable}, Diminta: ${item.qty}.`);
        }

        let remainingToPick = item.qty;
        for (const batch of eligibleBatches) {
          if (remainingToPick <= 0) break;
          const avail = batch.qtyRemaining - batch.qtyReserved - (tempReserved[batch.id] || 0);
          const take = Math.min(avail, remainingToPick);
          tempReserved[batch.id] = (tempReserved[batch.id] || 0) + take;
          remainingToPick -= take;

          pickingLines.push({
            id: uid('pkl'),
            batchId: batch.id,
            sku: item.sku,
            namaItem: batch.namaItem || item.namaItem,
            rackCode: batch.rackCode,
            qtyRequired: take,
            qtyPicked: 0,
            scannedRack: null,
            inboundAt: batch.inboundAt,
            noSoSource: batch.noSo,
            pickedAt: null,
          });
        }
      }

      // Commit reservations
      for (const [batchId, addRes] of Object.entries(tempReserved)) {
        const batch = state.stockBatches.find((b) => b.id === batchId);
        if (batch) batch.qtyReserved += addRes;
      }

      const pickingNo = nextSequence(state.outboundOrders, 'PK');
      const order = {
        id: uid('ord'),
        noOrder,
        pickingNo,
        customer,
        tanggalOrder,
        status: 'PENDING_PICKING',
        createdBy: user.username,
        createdAt: nowIso(),
        items,
        pickingLines,
        pickingCompletedAt: null,
        pickingCompletedBy: null,
        outbound: null,
      };

      state.outboundOrders.unshift(order);
      addLog(state, user, 'ORDER_CREATE', `Order Outbound ${noOrder} -> Surat Tugas Picking ${pickingNo} (FIFO ${pickingLines.length} lokasi)`);
      return { message: `Order ${noOrder} & Surat Tugas Picking ${pickingNo} dibuat sesuai urutan FIFO.`, data: order };
    }

    case 'PICKING_CONFIRM_LINE': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_ADMIN']);
      const order = state.outboundOrders.find((o) => o.id === payload.orderId || o.pickingNo === payload.pickingNo);
      if (!order) badRequest('Surat Tugas Picking tidak ditemukan.');
      if (order.status !== 'PENDING_PICKING') badRequest('Tugas picking ini sudah selesai atau belum aktif.');

      const line = order.pickingLines.find((l) => l.id === payload.lineId);
      if (!line) badRequest('Baris picking tidak ditemukan.');

      const scannedRack = String(payload.scannedRack || '').trim().toUpperCase();
      const qtyPicked = Number(payload.qtyPicked);

      if (!scannedRack) badRequest('Scan barcode rak terlebih dahulu.');
      if (scannedRack !== line.rackCode.toUpperCase()) {
        badRequest(`SCAN RAK SALAH: Lokasi yang disarankan FIFO adalah "${line.rackCode}", bukan "${scannedRack}".`);
      }
      if (!Number.isFinite(qtyPicked) || qtyPicked !== line.qtyRequired) {
        badRequest(`Jumlah diambil harus tepat ${line.qtyRequired} unit sesuai instruksi picking.`);
      }

      line.scannedRack = scannedRack;
      line.qtyPicked = qtyPicked;
      line.pickedAt = nowIso();
      return { message: `Picking di rak ${scannedRack} (${qtyPicked} unit) terverifikasi.`, data: order };
    }

    case 'PICKING_COMPLETE': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_ADMIN']);
      const order = state.outboundOrders.find((o) => o.id === payload.orderId || o.pickingNo === payload.pickingNo);
      if (!order) badRequest('Surat Tugas Picking tidak ditemukan.');
      if (order.status !== 'PENDING_PICKING') badRequest('Picking sudah diselesaikan.');

      const incomplete = order.pickingLines.filter((l) => !l.scannedRack || l.qtyPicked !== l.qtyRequired);
      if (incomplete.length > 0) {
        badRequest(`Masih ada ${incomplete.length} lokasi rak yang belum di-scan dan diisi jumlah ambilnya.`);
      }

      order.status = 'PICKING_COMPLETED';
      order.pickingCompletedAt = nowIso();
      order.pickingCompletedBy = user.username;
      addLog(state, user, 'PICKING_COMPLETE', `Picking ${order.pickingNo} (${order.noOrder}) selesai, siap cek Outbound.`);
      return { message: `Picking ${order.pickingNo} selesai! Diteruskan ke Menu Outbound.`, data: order };
    }

    case 'OUTBOUND_APPROVE': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_OUTBOUND']);
      const order = state.outboundOrders.find((o) => o.id === payload.orderId);
      if (!order) badRequest('Order Outbound tidak ditemukan.');
      if (order.status !== 'PICKING_COMPLETED') {
        badRequest('Order belum menyelesaikan tahap Picking.');
      }

      const tanggalKeluar = String(payload.tanggalKeluar || todayStr()).trim();
      const photoUrl = String(payload.photoUrl || '').trim();
      const notes = String(payload.notes || '').trim();

      if (!tanggalKeluar) badRequest('Tanggal keluar wajib diisi.');
      if (!photoUrl) badRequest('Foto dokumentasi barang keluar wajib diunggah sebelum Approve.');

      // Deduct stock now!
      for (const line of order.pickingLines) {
        const batch = state.stockBatches.find((b) => b.id === line.batchId);
        if (!batch) badRequest(`Batch stock ${line.batchId} tidak ditemukan.`);
        if (batch.qtyRemaining < line.qtyPicked) {
          badRequest(`Stock batch ${batch.id} di ${batch.rackCode} tidak mencukupi untuk pemotongan.`);
        }
        batch.qtyRemaining -= line.qtyPicked;
        batch.qtyReserved = Math.max(0, batch.qtyReserved - line.qtyPicked);
      }

      order.status = 'OUTBOUND_APPROVED';
      order.outbound = {
        tanggalKeluar,
        photoUrl,
        notes,
        approvedAt: nowIso(),
        approvedBy: user.username,
      };

      addLog(state, user, 'OUTBOUND_APPROVE', `Approve Outbound ${order.noOrder} (${order.pickingNo}), stock otomatis terpotong.`);
      return { message: `Outbound ${order.noOrder} disetujui! Stock gudang otomatis terpotong.`, data: order };
    }

    case 'RACK_CREATE': {
      requireRole(user, ['SUPER_ADMIN']);
      const code = String(payload.code || '').trim().toUpperCase();
      const zone = String(payload.zone || '').trim();
      const capacity = Number(payload.capacity);
      if (!code || !zone || !Number.isFinite(capacity) || capacity <= 0) {
        badRequest('Kode Rak, Zona, dan Kapasitas > 0 wajib diisi.');
      }
      if (state.racks.some((r) => r.code === code)) {
        badRequest(`Kode Rak ${code} sudah ada.`);
      }
      const rack = { code, zone, capacity, active: true };
      state.racks.push(rack);
      addLog(state, user, 'RACK_CREATE', `Menambah rak penyimpanan ${code} (Kapasitas ${capacity})`);
      return { message: `Rak ${code} berhasil ditambahkan.`, data: rack };
    }

    case 'RACK_DELETE': {
      requireRole(user, ['SUPER_ADMIN']);
      const code = String(payload.code || '').trim().toUpperCase();
      const idx = state.racks.findIndex((r) => r.code === code);
      if (idx === -1) badRequest(`Rak ${code} tidak ditemukan.`);

      const remainingInRack = (state.stockBatches || [])
        .filter((b) => b.rackCode === code && b.qtyRemaining > 0)
        .reduce((sum, b) => sum + Number(b.qtyRemaining), 0);
      if (remainingInRack > 0) {
        badRequest(`DITOLAK: Rak ${code} masih menyimpan ${remainingInRack} unit barang. Pindahkan (Transfer Rak) terlebih dahulu.`);
      }

      const pendingPutaway = (state.putawayTasks || []).some(
        (p) => p.status !== 'COMPLETED' && (p.lines || []).some((l) => l.targetRack === code)
      );
      if (pendingPutaway) {
        badRequest(`DITOLAK: Rak ${code} masih memiliki tugas Putaway yang belum selesai.`);
      }

      const pendingPicking = (state.outboundOrders || []).some(
        (o) => o.status === 'PENDING_PICKING' && (o.pickingLines || []).some((l) => l.rackCode === code)
      );
      if (pendingPicking) {
        badRequest(`DITOLAK: Rak ${code} sedang digunakan dalam tugas Picking aktif.`);
      }

      state.racks.splice(idx, 1);
      addLog(state, user, 'RACK_DELETE', `Menghapus rak penyimpanan ${code}`);
      return { message: `Rak ${code} berhasil dihapus.` };
    }

    case 'RACK_TRANSFER': {
      requireRole(user, ['SUPER_ADMIN']);
      const fromRack = String(payload.fromRack || '').trim().toUpperCase();
      const toRack = String(payload.toRack || '').trim().toUpperCase();
      const sku = String(payload.sku || '').trim().toUpperCase();
      const qty = Number(payload.qty);
      const notes = String(payload.notes || '').trim();

      if (!fromRack || !toRack || !sku || !Number.isFinite(qty) || qty <= 0) {
        badRequest('Rak asal, rak tujuan, SKU, dan jumlah (> 0) wajib diisi.');
      }
      if (fromRack === toRack) {
        badRequest('Rak asal dan rak tujuan tidak boleh sama.');
      }

      const srcRackObj = state.racks.find((r) => r.code === fromRack && r.active);
      const dstRackObj = state.racks.find((r) => r.code === toRack && r.active);
      if (!srcRackObj) badRequest(`Rak asal ${fromRack} tidak ditemukan atau tidak aktif.`);
      if (!dstRackObj) badRequest(`Rak tujuan ${toRack} tidak ditemukan atau tidak aktif.`);

      const usage = getRackUsageMap(state);
      const dstUsed = usage[toRack].used + usage[toRack].pendingPutaway;
      if (dstUsed + qty > dstRackObj.capacity) {
        badRequest(`Kapasitas rak tujuan ${toRack} tidak mencukupi (Sisa: ${dstRackObj.capacity - dstUsed}).`);
      }

      const eligibleBatches = (state.stockBatches || [])
        .filter((b) => b.rackCode === fromRack && b.sku === sku && (b.qtyRemaining - (b.qtyReserved || 0)) > 0)
        .sort((a, b) => new Date(a.inboundAt) - new Date(b.inboundAt) || a.id.localeCompare(b.id));

      const totalAvailable = eligibleBatches.reduce((sum, b) => sum + (b.qtyRemaining - (b.qtyReserved || 0)), 0);
      if (totalAvailable < qty) {
        badRequest(`Stock SKU ${sku} tersedia di ${fromRack} hanya ${totalAvailable} unit (tidak cukup untuk transfer ${qty} unit).`);
      }

      let remainingToMove = qty;
      const movedAt = nowIso();
      let itemName = sku;
      for (const batch of eligibleBatches) {
        if (remainingToMove <= 0) break;
        const avail = batch.qtyRemaining - (batch.qtyReserved || 0);
        const take = Math.min(avail, remainingToMove);
        batch.qtyRemaining -= take;
        remainingToMove -= take;
        itemName = batch.namaItem || itemName;

        state.stockBatches.push({
          id: uid('bat'),
          noSo: batch.noSo,
          putawayNo: batch.putawayNo,
          sku: batch.sku,
          namaItem: batch.namaItem,
          rackCode: toRack,
          qtyInitial: take,
          qtyRemaining: take,
          qtyReserved: 0,
          inboundAt: batch.inboundAt,
          transferredFrom: fromRack,
          transferredAt: movedAt,
        });
      }

      addLog(
        state,
        user,
        'RACK_TRANSFER',
        `Transfer ${qty} unit ${sku} (${itemName}) dari ${fromRack} ke ${toRack}${notes ? ` (${notes})` : ''}`
      );
      return { message: `Berhasil transfer ${qty} unit ${itemName} (${sku}) dari ${fromRack} ke ${toRack}.` };
    }

    case 'RENAME_SKU_ITEM': {
      requireRole(user, ['SUPER_ADMIN']);
      const sku = String(payload.sku || '').trim().toUpperCase();
      const newName = String(payload.namaItem || '').trim().replace(/\s+/g, ' ');
      if (!sku || !newName) badRequest('SKU dan Nama Item baru wajib diisi.');

      state.itemMaster = state.itemMaster || [];
      const masterItem = state.itemMaster.find((x) => x.sku === sku);
      if (masterItem) {
        masterItem.namaItem = newName;
      } else {
        state.itemMaster.push({ sku, namaItem: newName });
      }

      let updated = 0;
      for (const b of state.stockBatches) {
        if (b.sku === sku) { b.namaItem = newName; updated++; }
      }
      for (const s of state.salesOrders) {
        for (const it of s.items) { if (it.sku === sku) it.namaItem = newName; }
      }
      for (const r of state.inboundReceipts) {
        for (const l of r.lines) { if (l.sku === sku) l.namaItem = newName; }
      }
      for (const p of state.putawayTasks) {
        for (const l of p.lines) { if (l.sku === sku) l.namaItem = newName; }
      }
      for (const o of state.outboundOrders) {
        for (const it of o.items) { if (it.sku === sku) it.namaItem = newName; }
        for (const l of o.pickingLines) { if (l.sku === sku) l.namaItem = newName; }
      }
      addLog(state, user, 'RENAME_SKU_ITEM', `Standarisasi nama item ${sku} -> "${newName}" (${updated} batch)`);
      return { message: `Nama item untuk SKU ${sku} berhasil diseragamkan menjadi "${newName}".` };
    }

    case 'ITEM_CREATE': {
      requireRole(user, ['SUPER_ADMIN', 'PETUGAS_ADMIN']);
      const sku = String(payload.sku || '').trim().toUpperCase();
      const namaItem = String(payload.namaItem || '').trim().replace(/\s+/g, ' ');
      if (!sku || !namaItem) badRequest('Kode SKU dan Nama Barang wajib diisi.');
      state.itemMaster = state.itemMaster || [];
      if (state.itemMaster.some((x) => x.sku === sku)) {
        badRequest(`SKU ${sku} sudah terdaftar di Master Item.`);
      }
      const item = { sku, namaItem };
      state.itemMaster.push(item);
      addLog(state, user, 'ITEM_CREATE', `Menambah SKU baru ${sku} — ${namaItem}`);
      return { message: `SKU ${sku} berhasil ditambahkan ke Master Item.`, data: item };
    }

    case 'RESET_TEST_DATA': {
      requireRole(user, ['SUPER_ADMIN']);
      state.salesOrders = [];
      state.inboundReceipts = [];
      state.putawayTasks = [];
      state.stockBatches = [];
      state.outboundOrders = [];
      state.auditLogs = [];
      addLog(state, user, 'RESET_TEST_DATA', 'Menghapus seluruh data transaksi/test sebelumnya');
      return { message: 'Seluruh data transaksi/test berhasil dibersihkan. Master Rak & Master SKU tetap tersimpan.' };
    }

    case 'USER_CREATE': {
      requireRole(user, ['SUPER_ADMIN']);
      const username = String(payload.username || '').trim().toLowerCase();
      const password = String(payload.password || '');
      const fullName = String(payload.fullName || '').trim();
      const role = String(payload.role || '').trim();
      if (!username || password.length < 6 || !fullName) {
        badRequest('Username, Nama Lengkap, dan Password (min 6 karakter) wajib diisi.');
      }
      if (!['SUPER_ADMIN', 'PETUGAS_PICKUP', 'PETUGAS_ADMIN', 'PETUGAS_OUTBOUND', 'POV_CUSTOMER'].includes(role)) {
        badRequest('Role tidak valid.');
      }
      if (state.users.some((u) => u.username === username)) {
        badRequest(`Username ${username} sudah digunakan.`);
      }
      const newUser = {
        id: uid('usr'),
        username,
        passwordHash: hashPassword(password),
        fullName,
        role,
        active: true,
        createdAt: nowIso(),
      };
      state.users.push(newUser);
      addLog(state, user, 'USER_CREATE', `Menambah user ${username} (${role})`);
      return {
        message: `User ${username} berhasil dibuat.`,
        data: { id: newUser.id, username, fullName, role, active: true },
      };
    }

    default:
      badRequest(`Aksi tidak dikenal: ${action}`);
  }
}

function sanitizeStateForClient(state, user) {
  const safeUsers =
    user.role === 'SUPER_ADMIN'
      ? state.users.map(({ passwordHash, ...rest }) => rest)
      : [];

  return {
    racks: state.racks,
    itemMaster: state.itemMaster || [],
    salesOrders: state.salesOrders,
    inboundReceipts: state.inboundReceipts,
    putawayTasks: state.putawayTasks,
    stockBatches: state.stockBatches,
    outboundOrders: state.outboundOrders,
    auditLogs: state.auditLogs || [],
    users: safeUsers,
  };
}

module.exports = {
  executeAction,
  sanitizeStateForClient,
};
