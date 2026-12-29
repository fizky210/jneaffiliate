param(
  [int]$Port = 3090,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PublicDir = Join-Path $RootDir 'public'
$DataDir = Join-Path $RootDir 'data'
$UploadsDir = Join-Path $RootDir 'uploads'
$DbFile = Join-Path $DataDir 'wms-db.json'

if (!(Test-Path $DataDir)) { New-Item -ItemType Directory -Path $DataDir | Out-Null }
if (!(Test-Path $UploadsDir)) { New-Item -ItemType Directory -Path $UploadsDir | Out-Null }

$RoleMenus = @{
  'SUPER_ADMIN'      = @('dashboard','input-so','pickup','inbound','putaway','order','picking','outbound','inventory','tracking-pickup','tracking-outbound','users')
  'PETUGAS_PICKUP'   = @('pickup')
  'PETUGAS_ADMIN'    = @('input-so','inbound','putaway','order','picking')
  'PETUGAS_OUTBOUND' = @('outbound')
  'POV_CUSTOMER'     = @('dashboard','tracking-pickup','tracking-outbound')
}

function Get-Sha256Hex([string]$Text) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text)
  $hash = $sha.ComputeHash($bytes)
  return ([System.BitConverter]::ToString($hash) -replace '-', '').ToLower()
}

function Get-PasswordHash([string]$Password) {
  return Get-Sha256Hex ("wms-salt-2026:" + $Password)
}

function New-Token([hashtable]$UserObj) {
  $exp = [DateTimeOffset]::UtcNow.AddDays(7).ToUnixTimeMilliseconds()
  $payloadObj = @{
    id = $UserObj.id
    username = $UserObj.username
    fullName = $UserObj.fullName
    role = $UserObj.role
    menus = $RoleMenus[$UserObj.role]
    exp = $exp
  }
  $json = $payloadObj | ConvertTo-Json -Compress -Depth 10
  $b64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($json)).TrimEnd('=').Replace('+','-').Replace('/','_')
  $sig = Get-Sha256Hex ("local-wms-secret:" + $b64)
  return "$b64.$sig"
}

function Read-Token([string]$AuthHeader) {
  if ([string]::IsNullOrWhiteSpace($AuthHeader) -or !$AuthHeader.StartsWith('Bearer ')) { return $null }
  $token = $AuthHeader.Substring(7).Trim()
  $parts = $token.Split('.')
  if ($parts.Length -ne 2) { return $null }
  $expected = Get-Sha256Hex ("local-wms-secret:" + $parts[0])
  if ($parts[1] -ne $expected) { return $null }
  $b64 = $parts[0].Replace('-','+').Replace('_','/')
  switch ($b64.Length % 4) {
    2 { $b64 += '==' }
    3 { $b64 += '=' }
  }
  try {
    $json = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64))
    return ($json | ConvertFrom-Json)
  } catch {
    return $null
  }
}

function Get-DayIso([int]$DaysAgo, [int]$Hour = 9) {
  $d = (Get-Date).AddDays(-$DaysAgo).Date.AddHours($Hour).AddMinutes(15)
  return $d.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
}

function Get-DayDate([int]$DaysAgo) {
  return (Get-Date).AddDays(-$DaysAgo).ToString('yyyy-MM-dd')
}

function New-InitialState {
  $users = @(
    @{ id='usr-1'; username='superadmin'; passwordHash=(Get-PasswordHash 'SuperAdmin@2026'); fullName='Raka Pratama (Super Admin)'; role='SUPER_ADMIN'; active=$true; createdAt=(Get-DayIso 14) },
    @{ id='usr-2'; username='pickup'; passwordHash=(Get-PasswordHash 'Pickup@2026'); fullName='Budi Santoso (Armada Pickup)'; role='PETUGAS_PICKUP'; active=$true; createdAt=(Get-DayIso 14) },
    @{ id='usr-3'; username='admin'; passwordHash=(Get-PasswordHash 'Admin@2026'); fullName='Siti Rahma (Admin Gudang)'; role='PETUGAS_ADMIN'; active=$true; createdAt=(Get-DayIso 14) },
    @{ id='usr-4'; username='outbound'; passwordHash=(Get-PasswordHash 'Outbound@2026'); fullName='Dimas Wijaya (Checker Outbound)'; role='PETUGAS_OUTBOUND'; active=$true; createdAt=(Get-DayIso 14) },
    @{ id='usr-5'; username='customer'; passwordHash=(Get-PasswordHash 'Customer@2026'); fullName='PT Affiliate Nusantara (Customer)'; role='POV_CUSTOMER'; active=$true; createdAt=(Get-DayIso 14) }
  )
  $racks = @()
  for ($i = 1; $i -le 10; $i++) {
    $racks += @{ code=("GM-PL-" + $i.ToString('00')); zone='Zona PL - Pallet'; capacity=500; active=$true }
  }
  for ($i = 1; $i -le 10; $i++) {
    $racks += @{ code=("GM-STR-" + $i.ToString('00')); zone='Zona STR - Storage'; capacity=800; active=$true }
  }
  $itemMaster = @(
    @{ sku='6500141'; namaItem='Lifree Pad Penghemat Pants - 15 pads' },
    @{ sku='6500142'; namaItem='Lifree Pad Penghemat Perekat - 15 pads' },
    @{ sku='6503009'; namaItem='Mamypoko Skin Comfort Pants M 32' },
    @{ sku='6503029'; namaItem='Lifree Pad Perlak Antibacterial isi 7 Pcs' },
    @{ sku='6503311'; namaItem='Charm Pembalut Safe Night 29cm Wing 30 pads' },
    @{ sku='6503733'; namaItem='CHARM COOLING FRESH 23CM W 15C' },
    @{ sku='6503860'; namaItem='Lifree Popok Dewasa Perekat L 24 E-Box' },
    @{ sku='6503865'; namaItem='Deli-Joy Sendok Tuna Cklg Salmon 10gx4' },
    @{ sku='6503866'; namaItem='DELI JOY SENDOK TUNA CKLG SEAFOOD' },
    @{ sku='6504064'; namaItem='Deli-Joy Creamy Tuna Ayam (14gx4) ID' },
    @{ sku='6504225'; namaItem='DELI JOY POUCH TUNA & KATSUOBUSHI 61G' },
    @{ sku='6504627'; namaItem='Mamypoko Royal Soft Organic Cotton Pants S 32' },
    @{ sku='6504641'; namaItem='Mamypoko Royal Soft Organic Cotton Pants M 34 Girl' },
    @{ sku='6504646'; namaItem='Mamypoko Royal Soft Organic Cotton Pants L 28 Boy' },
    @{ sku='6504786'; namaItem='Deli-Joy Jelly Sup Ikan Kakap 14gx4' },
    @{ sku='6505260'; namaItem='LIFREE CELANA EXTRA L16 H' },
    @{ sku='6505272'; namaItem='Lifree Popok Dewasa Celana Extra L4' },
    @{ sku='6505304'; namaItem='CHARM SAFE NIGHT DAUN SIRIH 29CM W 17P' },
    @{ sku='6505373'; namaItem='Lifree Popok Dewasa Celana Ekstra Serap L 24 E-Box' },
    @{ sku='6505607'; namaItem='Deli-Joy Dry Ayam Tuna Teri 500g' },
    @{ sku='6505608'; namaItem='Deli-Joy Makanan Kucing Kering Adult Ayam Tuna Topping Teri & Salmon 500 Gr' },
    @{ sku='6505610'; namaItem='Deli Joy Dry Food 50 Gr' },
    @{ sku='6505640'; namaItem='Charm Safe Night 29cm Non-Gathers 18P' },
    @{ sku='6505762'; namaItem='Charm Cooling Fresh 23cm 15P' },
    @{ sku='6505970'; namaItem='Lifree Popok Perekat L7' },
    @{ sku='6505992'; namaItem='Popok Dewasa Lifree Perekat - L 15' }
  )
  return @{
    version=1; users=$users; racks=$racks; itemMaster=$itemMaster; salesOrders=@(); inboundReceipts=@()
    putawayTasks=@(); stockBatches=@(); outboundOrders=@(); auditLogs=@()
  }
}

function Load-Db {
  if (!(Test-Path $DbFile)) {
    $init = New-InitialState
    $init | ConvertTo-Json -Depth 20 | Set-Content -Path $DbFile -Encoding UTF8
  }
  $raw = Get-Content -Path $DbFile -Raw -Encoding UTF8
  return ($raw | ConvertFrom-Json)
}

function Save-Db($State) {
  $State.version = [int]$State.version + 1
  $State | ConvertTo-Json -Depth 20 | Set-Content -Path $DbFile -Encoding UTF8
}

function Get-Uid([string]$Prefix) {
  return "$Prefix-" + ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds().ToString()) + "-" + (Get-Random -Minimum 100 -Maximum 999)
}

function Add-AuditLog($State, $User, [string]$Action, [string]$Summary) {
  $entry = [PSCustomObject]@{
    id = Get-Uid 'log'
    actor = $User.username
    role = $User.role
    action = $Action
    summary = $Summary
    createdAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
  }
  $list = New-Object System.Collections.ArrayList
  [void]$list.Add($entry)
  if ($State.auditLogs) {
    foreach ($x in $State.auditLogs) {
      if ($list.Count -lt 250) { [void]$list.Add($x) }
    }
  }
  $State.auditLogs = @($list.ToArray())
}

function Get-SanitizedState($State, $User) {
  $safeUsers = @()
  if ($User.role -eq 'SUPER_ADMIN') {
    foreach ($u in $State.users) {
      $safeUsers += [PSCustomObject]@{ id=$u.id; username=$u.username; fullName=$u.fullName; role=$u.role; active=$u.active; createdAt=$u.createdAt }
    }
  }
  return @{
    racks = @($State.racks)
    itemMaster = $(if ($State.itemMaster) { @($State.itemMaster) } else { @() })
    salesOrders = @($State.salesOrders)
    inboundReceipts = @($State.inboundReceipts)
    putawayTasks = @($State.putawayTasks)
    stockBatches = @($State.stockBatches)
    outboundOrders = @($State.outboundOrders)
    auditLogs = @($State.auditLogs)
    users = @($safeUsers)
  }
}

function Throw-Http([int]$Status, [string]$Msg) {
  $ex = New-Object System.Exception $Msg
  $ex.Data['Status'] = $Status
  throw $ex
}

function Next-Seq($List, [string]$Prop, [string]$Prefix) {
  $datePart = (Get-Date).ToString('yyyyMMdd')
  $max = 0
  $re = "^$Prefix-$datePart-(\d+)$"
  foreach ($item in $List) {
    $val = [string]$item.$Prop
    if ($val -match $re) {
      $n = [int]$Matches[1]
      if ($n -gt $max) { $max = $n }
    }
  }
  return "$Prefix-$datePart-" + ($max + 1).ToString('000')
}

function Invoke-WmsAction($State, $User, [string]$Action, $Payload) {
  $now = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
  $today = (Get-Date).ToString('yyyy-MM-dd')

  switch ($Action) {
    'CREATE_SO' {
      if (@('SUPER_ADMIN','PETUGAS_ADMIN') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $noSo = ([string]$Payload.noSo).Trim().ToUpper()
      $lokasi = ([string]$Payload.lokasi).Trim()
      $tanggalPickup = ([string]$Payload.tanggalPickup).Trim()
      if (!$noSo -or !$lokasi -or !$tanggalPickup -or !$Payload.items -or $Payload.items.Count -eq 0) {
        Throw-Http 400 'Nomor SO, Lokasi, Tanggal Pickup, dan minimal 1 item wajib diisi.'
      }
      foreach ($s in $State.salesOrders) {
        if ($s.noSo.ToUpper() -eq $noSo) { Throw-Http 400 "Nomor SO $noSo sudah terdaftar." }
      }
      foreach ($r in $State.inboundReceipts) {
        if ($r.noSo.ToUpper() -eq $noSo) { Throw-Http 400 "Nomor SO $noSo sudah pernah masuk penerimaan sistem." }
      }
      $canonicalMap = @{}
      if ($State.itemMaster) { foreach ($im in $State.itemMaster) { if ($im.sku -and $im.namaItem) { $canonicalMap[$im.sku] = $im.namaItem } } }
      $items = @()
      foreach ($it in $Payload.items) {
        $sku = ([string]$it.sku).Trim().ToUpper()
        $rawNama = (([string]$it.namaItem).Trim() -replace '\s+', ' ')
        $nama = $(if ($canonicalMap.ContainsKey($sku)) { $canonicalMap[$sku] } else { $rawNama })
        $qty = [double]$it.qty
        if (!$sku -or !$nama -or $qty -le 0) { Throw-Http 400 'Semua item harus memiliki SKU, Nama Item, dan Qty > 0.' }
        $items += [PSCustomObject]@{ sku=$sku; namaItem=$nama; qty=$qty }
        if (!$canonicalMap.ContainsKey($sku)) {
          $canonicalMap[$sku] = $nama
          if (!$State.itemMaster) { $State | Add-Member -NotePropertyName 'itemMaster' -NotePropertyValue @() -Force }
          $State.itemMaster = @($State.itemMaster) + @([PSCustomObject]@{ sku=$sku; namaItem=$nama })
        }
      }
      $so = [PSCustomObject]@{
        id = Get-Uid 'so'
        noSo = $noSo
        suratTugasNo = "STP-$noSo"
        lokasi = $lokasi
        tanggalPickup = $tanggalPickup
        items = @($items)
        status = 'PENDING_PICKUP'
        createdBy = $User.username
        createdAt = $now
        pickup = $null
      }
      $State.salesOrders = @($so) + @($State.salesOrders)
      Add-AuditLog $State $User 'CREATE_SO' "Membuat SO $noSo ($($items.Count) SKU) di $lokasi"
      return @{ message="SO $noSo berhasil dibuat dan diteruskan ke Petugas Pickup."; data=$so }
    }

    'UPDATE_SO' {
      if (@('SUPER_ADMIN','PETUGAS_ADMIN') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $so = $State.salesOrders | Where-Object { $_.id -eq $Payload.soId -or $_.noSo -eq $Payload.noSo } | Select-Object -First 1
      if (!$so) { Throw-Http 400 'SO tidak ditemukan.' }
      if ($User.role -eq 'PETUGAS_ADMIN' -and $so.status -ne 'PENDING_PICKUP') {
        Throw-Http 403 'SO sudah diproses Petugas Pickup. Hanya Super Admin yang dapat mengedit.'
      }
      if (@('INBOUND_RECEIVED','INBOUND_COMPLETED') -contains $so.status) {
        Throw-Http 400 'SO yang sudah masuk Inbound/Putaway tidak dapat diedit.'
      }
      $so.lokasi = ([string]$Payload.lokasi).Trim()
      $so.tanggalPickup = ([string]$Payload.tanggalPickup).Trim()
      if ($Payload.items -and $Payload.items.Count -gt 0) {
        $items = @()
        foreach ($it in $Payload.items) {
          $items += [PSCustomObject]@{ sku=([string]$it.sku).Trim().ToUpper(); namaItem=([string]$it.namaItem).Trim(); qty=[double]$it.qty }
        }
        $so.items = @($items)
      }
      Add-AuditLog $State $User 'UPDATE_SO' "Mengubah data SO $($so.noSo)"
      return @{ message="SO $($so.noSo) berhasil diperbarui."; data=$so }
    }

    'DELETE_SO' {
      if (@('SUPER_ADMIN','PETUGAS_ADMIN') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $so = $State.salesOrders | Where-Object { $_.id -eq $Payload.soId -or $_.noSo -eq $Payload.noSo } | Select-Object -First 1
      if (!$so) { Throw-Http 400 'SO tidak ditemukan.' }
      if ($User.role -eq 'PETUGAS_ADMIN' -and $so.status -ne 'PENDING_PICKUP') {
        Throw-Http 403 'Tugas sudah diambil Petugas Pickup. Petugas Admin tidak dapat menghapus SO ini (Hubungi Super Admin).'
      }
      if ($so.status -eq 'INBOUND_COMPLETED') {
        Throw-Http 400 'SO yang sudah selesai Putaway dan masuk stock tidak dapat dihapus.'
      }
      if ($so.status -eq 'INBOUND_RECEIVED') {
        $State.inboundReceipts = @($State.inboundReceipts | Where-Object { $_.noSo -ne $so.noSo })
        $State.putawayTasks = @($State.putawayTasks | Where-Object { $_.noSo -ne $so.noSo })
      }
      $State.salesOrders = @($State.salesOrders | Where-Object { $_.id -ne $so.id })
      Add-AuditLog $State $User 'DELETE_SO' "Menghapus SO $($so.noSo)"
      return @{ message="SO $($so.noSo) berhasil dihapus."; data=$null }
    }

    'PICKUP_START' {
      if (@('SUPER_ADMIN','PETUGAS_PICKUP') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $so = $State.salesOrders | Where-Object { $_.id -eq $Payload.soId } | Select-Object -First 1
      if (!$so) { Throw-Http 400 'Tugas SO tidak ditemukan.' }
      if ($so.status -ne 'PENDING_PICKUP') { Throw-Http 400 'Tugas ini sudah diambil atau sedang berjalan.' }
      $so.status = 'ON_WAY_TO_PICKUP'
      $so.pickup = [PSCustomObject]@{
        startedBy = $User.username; startedAt = $now; arrivedAt = $null; geotag = $null
        loadingChecks = [PSCustomObject]@{ noSo=$false; sku=$false; namaItem=$false; qty=$false }
        loadingCompletedAt = $null; handoverResult = $null; handoverNotes = ''; handoverAt = $null
      }
      Add-AuditLog $State $User 'PICKUP_START' "Armada memulai pickup SO $($so.noSo)"
      return @{ message="Pickup $($so.noSo) dimulai. Menuju lokasi pickup."; data=$so }
    }

    'PICKUP_ARRIVE' {
      if (@('SUPER_ADMIN','PETUGAS_PICKUP') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $so = $State.salesOrders | Where-Object { $_.id -eq $Payload.soId } | Select-Object -First 1
      if (!$so -or $so.status -ne 'ON_WAY_TO_PICKUP') { Throw-Http 400 'Status pickup harus sedang menuju lokasi.' }
      $lat = [double]$Payload.lat
      $lng = [double]$Payload.lng
      $acc = $null
      if ($null -ne $Payload.accuracy) { $acc = [math]::Round([double]$Payload.accuracy) }
      $so.status = 'ARRIVED_AT_LOCATION'
      $so.pickup.arrivedAt = $now
      $so.pickup.geotag = [PSCustomObject]@{
        lat = [math]::Round($lat, 6); lng = [math]::Round($lng, 6); accuracy = $acc; capturedAt = $now; source = $(if ($Payload.source) { $Payload.source } else { 'GPS' })
      }
      Add-AuditLog $State $User 'PICKUP_ARRIVE' "Sampai lokasi SO $($so.noSo) ($($so.pickup.geotag.lat), $($so.pickup.geotag.lng))"
      return @{ message="Lokasi tiba & geotagging berhasil direkam untuk $($so.noSo)."; data=$so }
    }

    'PICKUP_HANDOVER' {
      if (@('SUPER_ADMIN','PETUGAS_PICKUP') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $so = $State.salesOrders | Where-Object { $_.id -eq $Payload.soId } | Select-Object -First 1
      if (!$so -or @('ARRIVED_AT_LOCATION','IN_TRANSIT_TO_WAREHOUSE') -notcontains $so.status) {
        Throw-Http 400 'Harus merekam Geotag lokasi terlebih dahulu sebelum validasi Checker.'
      }
      $hc = $Payload.handoverChecks
      if (!$hc -or !$hc.noSo -or !$hc.sku -or !$hc.namaItem -or !$hc.qty) {
        Throw-Http 400 'Wajib mencocokkan No SO, No SKU, Nama Item, dan Qty saat validasi Checker di warehouse.'
      }
      $res = [string]$Payload.handoverResult
      $notes = ([string]$Payload.handoverNotes).Trim()
      $photoUrl = ([string]$Payload.photoUrl).Trim()
      if (@('SESUAI','TIDAK_SESUAI') -notcontains $res) { Throw-Http 400 'Pilih hasil validasi Checker: Sesuai atau Tidak Sesuai.' }
      if ($res -eq 'TIDAK_SESUAI' -and !$notes) { Throw-Http 400 'Kolom Keterangan wajib diisi jika Tidak Sesuai.' }
      if (!$photoUrl) { Throw-Http 400 'Bukti foto validasi Checker di warehouse wajib diunggah.' }
      $so.status = 'PICKUP_COMPLETED'
      $so.pickup | Add-Member -NotePropertyName 'handoverChecks' -NotePropertyValue ([PSCustomObject]@{ noSo=$true; sku=$true; namaItem=$true; qty=$true }) -Force
      $so.pickup.handoverResult = $res
      $so.pickup.handoverNotes = $notes
      $so.pickup | Add-Member -NotePropertyName 'handoverPhotoUrl' -NotePropertyValue $photoUrl -Force
      $so.pickup.handoverAt = $now
      Add-AuditLog $State $User 'PICKUP_HANDOVER' "Validasi Checker warehouse SO $($so.noSo) selesai ($res) + bukti foto."
      return @{ message="Validasi Checker $($so.noSo) selesai! Barang siap diinput ke sistem."; data=$so }
    }

    'INBOUND_RECEIVE' {
      if (@('SUPER_ADMIN','PETUGAS_ADMIN') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $manual = [bool]$Payload.manualEntry
      if ($manual -and $User.role -ne 'SUPER_ADMIN') { Throw-Http 403 'Input Manual Tanpa Pickup hanya tersedia untuk Super Admin.' }
      $noSo = ([string]$Payload.noSo).Trim().ToUpper()
      if (!$noSo) { Throw-Http 400 'Nomor SO wajib di-scan / diisi.' }
      foreach ($r in $State.inboundReceipts) {
        if ($r.noSo.ToUpper() -eq $noSo) { Throw-Http 400 "DITOLAK: Nomor SO $noSo sudah pernah diinput ke sistem! Pencegahan double input." }
      }
      $so = $null
      $lokasi = ([string]$Payload.lokasi).Trim()
      if (!$manual) {
        $so = $State.salesOrders | Where-Object { $_.noSo.ToUpper() -eq $noSo } | Select-Object -First 1
        if (!$so) { Throw-Http 400 "Nomor SO $noSo tidak ditemukan." }
        if ($so.status -ne 'PICKUP_COMPLETED') { Throw-Http 400 "SO $noSo belum selesai Pickup & Serah Terima." }
        $lokasi = $so.lokasi
      } else {
        foreach ($s in $State.salesOrders) {
          if ($s.noSo.ToUpper() -eq $noSo) { Throw-Http 400 "DITOLAK: Nomor SO $noSo sudah terdaftar di SO reguler." }
        }
        if (!$lokasi) { Throw-Http 400 'Lokasi / Sumber barang wajib diisi.' }
      }

      # Capacity calculation
      $usage = @{}
      foreach ($rk in $State.racks) { $usage[$rk.code] = 0 }
      foreach ($b in $State.stockBatches) { if ($b.qtyRemaining -gt 0 -and $usage.ContainsKey($b.rackCode)) { $usage[$b.rackCode] += [double]$b.qtyRemaining } }
      foreach ($pt in $State.putawayTasks) {
        if ($pt.status -ne 'COMPLETED') {
          foreach ($pl in $pt.lines) { if ($usage.ContainsKey($pl.targetRack)) { $usage[$pl.targetRack] += [double]$pl.qty } }
        }
      }

      $receiptLines = @()
      $putLines = @()
      $idx = 0
      foreach ($l in $Payload.lines) {
        $sku = ([string]$l.sku).Trim().ToUpper()
        $nama = ([string]$l.namaItem).Trim()
        $qty = [double]$l.qty
        $rackCode = ([string]$l.rackCode).Trim().ToUpper()
        $rk = $State.racks | Where-Object { $_.code -eq $rackCode -and $_.active } | Select-Object -First 1
        if (!$rk) { Throw-Http 400 "Rak $rackCode tidak ditemukan." }
        $usage[$rackCode] += $qty
        if ($usage[$rackCode] -gt $rk.capacity) { Throw-Http 400 "Kapasitas rak $rackCode tidak mencukupi." }
        $receiptLines += [PSCustomObject]@{ sku=$sku; namaItem=$nama; qty=$qty; rackCode=$rackCode; putawayVerified=$false }
        $putLines += [PSCustomObject]@{ id=(Get-Uid "pl$idx"); sku=$sku; namaItem=$nama; qty=$qty; targetRack=$rackCode; scannedRack=$null; verifiedAt=$null }
        $idx++
      }
      if ($receiptLines.Count -eq 0) { Throw-Http 400 'Minimal 1 item wajib diisi.' }

      $putawayNo = Next-Seq $State.putawayTasks 'putawayNo' 'STW'
      $receipt = [PSCustomObject]@{
        id=(Get-Uid 'inb'); noSo=$noSo; putawayNo=$putawayNo; manualEntry=$manual; lokasi=$lokasi
        receivedBy=$User.username; receivedAt=$now; status='PENDING_PUTAWAY'; lines=@($receiptLines)
      }
      $putTask = [PSCustomObject]@{
        id=(Get-Uid 'put'); putawayNo=$putawayNo; noSo=$noSo; manualEntry=$manual; status='PENDING_PUTAWAY'
        createdAt=$now; completedAt=$null; completedBy=$null; lines=@($putLines)
      }
      $State.inboundReceipts = @($receipt) + @($State.inboundReceipts)
      $State.putawayTasks = @($putTask) + @($State.putawayTasks)
      if ($so) { $so.status = 'INBOUND_RECEIVED' }
      Add-AuditLog $State $User $(if ($manual) { 'INBOUND_MANUAL' } else { 'INBOUND_RECEIVE' }) "Input sistem SO $noSo -> Putaway $putawayNo"
      return @{ message="Input SO $noSo berhasil! Surat Tugas Putaway $putawayNo diterbitkan. Stock bertambah setelah Putaway selesai."; data=@{ receipt=$receipt; putawayTask=$putTask } }
    }

    'PUTAWAY_SCAN_LINE' {
      if (@('SUPER_ADMIN','PETUGAS_ADMIN') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $task = $State.putawayTasks | Where-Object { $_.id -eq $Payload.putawayId -or $_.putawayNo -eq $Payload.putawayNo } | Select-Object -First 1
      if (!$task -or $task.status -eq 'COMPLETED') { Throw-Http 400 'Tugas Putaway tidak ditemukan atau sudah selesai.' }
      $line = $task.lines | Where-Object { $_.id -eq $Payload.lineId } | Select-Object -First 1
      if (!$line) { Throw-Http 400 'Baris Putaway tidak ditemukan.' }
      $scanned = ([string]$Payload.scannedRack).Trim().ToUpper()
      if ($scanned -ne $line.targetRack.ToUpper()) {
        Throw-Http 400 "SCAN DITOLAK: Barcode rak `"$scanned`" salah! Item $($line.namaItem) harus ke rak `"$($line.targetRack)`"."
      }
      $line.scannedRack = $scanned
      $line.verifiedAt = $now
      return @{ message="Rak $scanned terverifikasi cocok untuk $($line.namaItem)."; data=$task }
    }

    'PUTAWAY_COMPLETE' {
      if (@('SUPER_ADMIN','PETUGAS_ADMIN') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $task = $State.putawayTasks | Where-Object { $_.id -eq $Payload.putawayId -or $_.putawayNo -eq $Payload.putawayNo } | Select-Object -First 1
      if (!$task -or $task.status -eq 'COMPLETED') { Throw-Http 400 'Tugas Putaway tidak valid.' }
      foreach ($l in $task.lines) {
        if (!$l.scannedRack -or $l.scannedRack -ne $l.targetRack) {
          Throw-Http 400 'Semua item wajib di-scan barcode raknya dengan benar sebelum menyelesaikan Putaway.'
        }
      }
      $task.status = 'COMPLETED'
      $task.completedAt = $now
      $task.completedBy = $User.username
      $rec = $State.inboundReceipts | Where-Object { $_.putawayNo -eq $task.putawayNo } | Select-Object -First 1
      if ($rec) { $rec.status = 'COMPLETED'; foreach ($rl in $rec.lines) { $rl.putawayVerified = $true } }
      $so = $State.salesOrders | Where-Object { $_.noSo -eq $task.noSo } | Select-Object -First 1
      if ($so) { $so.status = 'INBOUND_COMPLETED' }
      $newBatches = @()
      foreach ($l in $task.lines) {
        $newBatches += [PSCustomObject]@{
          id=(Get-Uid 'bat'); noSo=$task.noSo; putawayNo=$task.putawayNo; sku=$l.sku; namaItem=$l.namaItem
          rackCode=$l.targetRack; qtyInitial=[double]$l.qty; qtyRemaining=[double]$l.qty; qtyReserved=0; inboundAt=$now
        }
      }
      $State.stockBatches = @($State.stockBatches) + @($newBatches)
      Add-AuditLog $State $User 'PUTAWAY_COMPLETE' "Putaway $($task.putawayNo) ($($task.noSo)) selesai & stock bertambah."
      return @{ message="Putaway $($task.putawayNo) selesai! Stock barang otomatis bertambah ke sistem."; data=$task }
    }

    'ORDER_CREATE' {
      if (@('SUPER_ADMIN','PETUGAS_ADMIN') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $customer = ([string]$Payload.customer).Trim()
      $tanggalOrder = $(if ($Payload.tanggalOrder) { ([string]$Payload.tanggalOrder).Trim() } else { $today })
      $noOrder = ([string]$Payload.noOrder).Trim().ToUpper()
      if (!$noOrder) { $noOrder = Next-Seq $State.outboundOrders 'noOrder' 'ORD' }
      if (!$customer -or !$Payload.items -or $Payload.items.Count -eq 0) { Throw-Http 400 'Customer dan minimal 1 SKU order wajib diisi.' }
      foreach ($o in $State.outboundOrders) { if ($o.noOrder.ToUpper() -eq $noOrder) { Throw-Http 400 "Nomor Order $noOrder sudah ada." } }

      $tempRes = @{}
      $pickingLines = @()
      $items = @()
      foreach ($it in $Payload.items) {
        $sku = ([string]$it.sku).Trim().ToUpper()
        $nama = ([string]$it.namaItem).Trim()
        $qty = [double]$it.qty
        if (!$sku -or !$nama -or $qty -le 0) { Throw-Http 400 'Item order tidak valid.' }
        $items += [PSCustomObject]@{ sku=$sku; namaItem=$nama; qty=$qty }

        $batches = @($State.stockBatches | Where-Object {
          $extra = $(if ($tempRes.ContainsKey($_.id)) { $tempRes[$_.id] } else { 0 })
          $_.sku -eq $sku -and ($_.qtyRemaining - $_.qtyReserved - $extra) -gt 0
        } | Sort-Object inboundAt, id)

        $availTotal = 0
        foreach ($b in $batches) {
          $extra = $(if ($tempRes.ContainsKey($b.id)) { $tempRes[$b.id] } else { 0 })
          $availTotal += ($b.qtyRemaining - $b.qtyReserved - $extra)
        }
        if ($availTotal -lt $qty) { Throw-Http 400 "Stock SKU $sku ($nama) tidak mencukupi! Tersedia: $availTotal, Diminta: $qty." }

        $rem = $qty
        foreach ($b in $batches) {
          if ($rem -le 0) { break }
          $extra = $(if ($tempRes.ContainsKey($b.id)) { $tempRes[$b.id] } else { 0 })
          $avail = $b.qtyRemaining - $b.qtyReserved - $extra
          $take = [math]::Min($avail, $rem)
          $tempRes[$b.id] = $extra + $take
          $rem -= $take
          $pickingLines += [PSCustomObject]@{
            id=(Get-Uid 'pkl'); batchId=$b.id; sku=$sku; namaItem=$b.namaItem; rackCode=$b.rackCode
            qtyRequired=$take; qtyPicked=0; scannedRack=$null; inboundAt=$b.inboundAt; noSoSource=$b.noSo; pickedAt=$null
          }
        }
      }
      foreach ($bid in $tempRes.Keys) {
        $b = $State.stockBatches | Where-Object { $_.id -eq $bid } | Select-Object -First 1
        if ($b) { $b.qtyReserved = [double]$b.qtyReserved + $tempRes[$bid] }
      }
      $pickingNo = Next-Seq $State.outboundOrders 'pickingNo' 'PK'
      $order = [PSCustomObject]@{
        id=(Get-Uid 'ord'); noOrder=$noOrder; pickingNo=$pickingNo; customer=$customer; tanggalOrder=$tanggalOrder
        status='PENDING_PICKING'; createdBy=$User.username; createdAt=$now; items=@($items); pickingLines=@($pickingLines)
        pickingCompletedAt=$null; pickingCompletedBy=$null; outbound=$null
      }
      $State.outboundOrders = @($order) + @($State.outboundOrders)
      Add-AuditLog $State $User 'ORDER_CREATE' "Order Outbound $noOrder -> Surat Tugas Picking $pickingNo (FIFO $($pickingLines.Count) lokasi)"
      return @{ message="Order $noOrder & Surat Tugas Picking $pickingNo dibuat sesuai urutan FIFO."; data=$order }
    }

    'PICKING_CONFIRM_LINE' {
      if (@('SUPER_ADMIN','PETUGAS_ADMIN') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $order = $State.outboundOrders | Where-Object { $_.id -eq $Payload.orderId -or $_.pickingNo -eq $Payload.pickingNo } | Select-Object -First 1
      if (!$order -or $order.status -ne 'PENDING_PICKING') { Throw-Http 400 'Surat Tugas Picking tidak aktif.' }
      $line = $order.pickingLines | Where-Object { $_.id -eq $Payload.lineId } | Select-Object -First 1
      if (!$line) { Throw-Http 400 'Baris picking tidak ditemukan.' }
      $scanned = ([string]$Payload.scannedRack).Trim().ToUpper()
      $qtyPicked = [double]$Payload.qtyPicked
      if ($scanned -ne $line.rackCode.ToUpper()) { Throw-Http 400 "SCAN RAK SALAH: Lokasi FIFO adalah `"$($line.rackCode)`", bukan `"$scanned`"." }
      if ($qtyPicked -ne [double]$line.qtyRequired) { Throw-Http 400 "Jumlah diambil harus tepat $($line.qtyRequired) unit." }
      $line.scannedRack = $scanned
      $line.qtyPicked = $qtyPicked
      $line.pickedAt = $now
      return @{ message="Picking di rak $scanned ($qtyPicked unit) terverifikasi."; data=$order }
    }

    'PICKING_COMPLETE' {
      if (@('SUPER_ADMIN','PETUGAS_ADMIN') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $order = $State.outboundOrders | Where-Object { $_.id -eq $Payload.orderId -or $_.pickingNo -eq $Payload.pickingNo } | Select-Object -First 1
      if (!$order -or $order.status -ne 'PENDING_PICKING') { Throw-Http 400 'Picking sudah selesai atau tidak ditemukan.' }
      foreach ($l in $order.pickingLines) {
        if (!$l.scannedRack -or [double]$l.qtyPicked -ne [double]$l.qtyRequired) {
          Throw-Http 400 'Semua lokasi rak picking wajib di-scan dan diisi jumlah ambilnya.'
        }
      }
      $order.status = 'PICKING_COMPLETED'
      $order.pickingCompletedAt = $now
      $order.pickingCompletedBy = $User.username
      Add-AuditLog $State $User 'PICKING_COMPLETE' "Picking $($order.pickingNo) ($($order.noOrder)) selesai, siap cek Outbound."
      return @{ message="Picking $($order.pickingNo) selesai! Diteruskan ke Menu Outbound."; data=$order }
    }

    'OUTBOUND_APPROVE' {
      if (@('SUPER_ADMIN','PETUGAS_OUTBOUND') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $order = $State.outboundOrders | Where-Object { $_.id -eq $Payload.orderId } | Select-Object -First 1
      if (!$order -or $order.status -ne 'PICKING_COMPLETED') { Throw-Http 400 'Order belum menyelesaikan Picking.' }
      $tgl = ([string]$Payload.tanggalKeluar).Trim()
      $photo = ([string]$Payload.photoUrl).Trim()
      $notes = ([string]$Payload.notes).Trim()
      if (!$tgl -or !$photo) { Throw-Http 400 'Tanggal keluar dan Foto Dokumentasi wajib diisi sebelum Approve.' }

      foreach ($l in $order.pickingLines) {
        $b = $State.stockBatches | Where-Object { $_.id -eq $l.batchId } | Select-Object -First 1
        if (!$b -or [double]$b.qtyRemaining -lt [double]$l.qtyPicked) { Throw-Http 400 'Stock batch tidak mencukupi.' }
        $b.qtyRemaining = [double]$b.qtyRemaining - [double]$l.qtyPicked
        $b.qtyReserved = [math]::Max(0, [double]$b.qtyReserved - [double]$l.qtyPicked)
      }
      $order.status = 'OUTBOUND_APPROVED'
      $order.outbound = [PSCustomObject]@{ tanggalKeluar=$tgl; photoUrl=$photo; notes=$notes; approvedAt=$now; approvedBy=$User.username }
      Add-AuditLog $State $User 'OUTBOUND_APPROVE' "Approve Outbound $($order.noOrder), stock otomatis terpotong."
      return @{ message="Outbound $($order.noOrder) disetujui! Stock gudang otomatis terpotong."; data=$order }
    }

    'RACK_CREATE' {
      if ($User.role -ne 'SUPER_ADMIN') { Throw-Http 403 'Hanya Super Admin.' }
      $code = ([string]$Payload.code).Trim().ToUpper()
      $zone = ([string]$Payload.zone).Trim()
      $cap = [double]$Payload.capacity
      if (!$code -or !$zone -or $cap -le 0) { Throw-Http 400 'Kode Rak, Zona, dan Kapasitas wajib diisi.' }
      foreach ($rk in $State.racks) { if ($rk.code -eq $code) { Throw-Http 400 "Rak $code sudah ada." } }
      $rack = [PSCustomObject]@{ code=$code; zone=$zone; capacity=$cap; active=$true }
      $State.racks = @($State.racks) + @($rack)
      Add-AuditLog $State $User 'RACK_CREATE' "Menambah rak $code (Kapasitas $cap)"
      return @{ message="Rak $code berhasil ditambahkan."; data=$rack }
    }

    'RACK_DELETE' {
      if ($User.role -ne 'SUPER_ADMIN') { Throw-Http 403 'Hanya Super Admin.' }
      $code = ([string]$Payload.code).Trim().ToUpper()
      $found = $State.racks | Where-Object { $_.code -eq $code } | Select-Object -First 1
      if (!$found) { Throw-Http 400 "Rak $code tidak ditemukan." }

      $remStock = 0
      foreach ($b in $State.stockBatches) {
        if ($b.rackCode -eq $code -and [double]$b.qtyRemaining -gt 0) { $remStock += [double]$b.qtyRemaining }
      }
      if ($remStock -gt 0) {
        Throw-Http 400 "DITOLAK: Rak $code masih menyimpan $remStock unit barang. Lakukan Transfer Rak terlebih dahulu."
      }
      foreach ($p in $State.putawayTasks) {
        if ($p.status -ne 'COMPLETED') {
          foreach ($l in $p.lines) { if ($l.targetRack -eq $code) { Throw-Http 400 "DITOLAK: Rak $code masih ada di tugas Putaway aktif." } }
        }
      }
      foreach ($o in $State.outboundOrders) {
        if ($o.status -eq 'PENDING_PICKING') {
          foreach ($l in $o.pickingLines) { if ($l.rackCode -eq $code) { Throw-Http 400 "DITOLAK: Rak $code sedang dipakai di tugas Picking aktif." } }
        }
      }
      $State.racks = @($State.racks | Where-Object { $_.code -ne $code })
      Add-AuditLog $State $User 'RACK_DELETE' "Menghapus rak $code"
      return @{ message="Rak $code berhasil dihapus."; data=$null }
    }

    'RACK_TRANSFER' {
      if ($User.role -ne 'SUPER_ADMIN') { Throw-Http 403 'Hanya Super Admin.' }
      $fromRack = ([string]$Payload.fromRack).Trim().ToUpper()
      $toRack = ([string]$Payload.toRack).Trim().ToUpper()
      $sku = ([string]$Payload.sku).Trim().ToUpper()
      $qty = [double]$Payload.qty
      $notes = ([string]$Payload.notes).Trim()

      if (!$fromRack -or !$toRack -or !$sku -or $qty -le 0) {
        Throw-Http 400 'Rak asal, rak tujuan, SKU, dan jumlah (> 0) wajib diisi.'
      }
      if ($fromRack -eq $toRack) { Throw-Http 400 'Rak asal dan rak tujuan tidak boleh sama.' }

      $srcObj = $State.racks | Where-Object { $_.code -eq $fromRack -and $_.active } | Select-Object -First 1
      $dstObj = $State.racks | Where-Object { $_.code -eq $toRack -and $_.active } | Select-Object -First 1
      if (!$srcObj) { Throw-Http 400 "Rak asal $fromRack tidak ditemukan." }
      if (!$dstObj) { Throw-Http 400 "Rak tujuan $toRack tidak ditemukan." }

      $dstUsed = 0
      foreach ($b in $State.stockBatches) { if ($b.rackCode -eq $toRack -and [double]$b.qtyRemaining -gt 0) { $dstUsed += [double]$b.qtyRemaining } }
      foreach ($p in $State.putawayTasks) {
        if ($p.status -ne 'COMPLETED') {
          foreach ($l in $p.lines) { if ($l.targetRack -eq $toRack) { $dstUsed += [double]$l.qty } }
        }
      }
      if (($dstUsed + $qty) -gt [double]$dstObj.capacity) {
        $sisaCap = [double]$dstObj.capacity - $dstUsed
        Throw-Http 400 "Kapasitas rak tujuan $toRack tidak mencukupi (Sisa: $sisaCap)."
      }

      $eligible = @($State.stockBatches | Where-Object {
        $_.rackCode -eq $fromRack -and $_.sku -eq $sku -and ([double]$_.qtyRemaining - [double]$_.qtyReserved) -gt 0
      } | Sort-Object inboundAt, id)

      $availTotal = 0
      foreach ($b in $eligible) { $availTotal += ([double]$b.qtyRemaining - [double]$b.qtyReserved) }
      if ($availTotal -lt $qty) {
        Throw-Http 400 "Stock SKU $sku tersedia di $fromRack hanya $availTotal unit."
      }

      $rem = $qty
      $itemName = $sku
      $newBatches = @()
      foreach ($b in $eligible) {
        if ($rem -le 0) { break }
        $avail = [double]$b.qtyRemaining - [double]$b.qtyReserved
        $take = [math]::Min($avail, $rem)
        $b.qtyRemaining = [double]$b.qtyRemaining - $take
        $rem -= $take
        if ($b.namaItem) { $itemName = $b.namaItem }
        $newBatches += [PSCustomObject]@{
          id=(Get-Uid 'bat'); noSo=$b.noSo; putawayNo=$b.putawayNo; sku=$b.sku; namaItem=$b.namaItem
          rackCode=$toRack; qtyInitial=$take; qtyRemaining=$take; qtyReserved=0; inboundAt=$b.inboundAt
          transferredFrom=$fromRack; transferredAt=$now
        }
      }
      $State.stockBatches = @($State.stockBatches) + @($newBatches)
      Add-AuditLog $State $User 'RACK_TRANSFER' "Transfer $qty unit $sku ($itemName) dari $fromRack ke $toRack"
      return @{ message="Berhasil transfer $qty unit $itemName ($sku) dari $fromRack ke $toRack."; data=$null }
    }

    'RENAME_SKU_ITEM' {
      if ($User.role -ne 'SUPER_ADMIN') { Throw-Http 403 'Hanya Super Admin.' }
      $sku = ([string]$Payload.sku).Trim().ToUpper()
      $newName = (([string]$Payload.namaItem).Trim() -replace '\s+', ' ')
      if (!$sku -or !$newName) { Throw-Http 400 'SKU dan Nama Item baru wajib diisi.' }
      if ($State.itemMaster) {
        $m = $State.itemMaster | Where-Object { $_.sku -eq $sku } | Select-Object -First 1
        if ($m) { $m.namaItem = $newName } else { $State.itemMaster = @($State.itemMaster) + @([PSCustomObject]@{ sku=$sku; namaItem=$newName }) }
      }
      foreach ($b in $State.stockBatches) { if ($b.sku -eq $sku) { $b.namaItem = $newName } }
      foreach ($s in $State.salesOrders) { foreach ($it in $s.items) { if ($it.sku -eq $sku) { $it.namaItem = $newName } } }
      foreach ($r in $State.inboundReceipts) { foreach ($l in $r.lines) { if ($l.sku -eq $sku) { $l.namaItem = $newName } } }
      foreach ($p in $State.putawayTasks) { foreach ($l in $p.lines) { if ($l.sku -eq $sku) { $l.namaItem = $newName } } }
      foreach ($o in $State.outboundOrders) {
        foreach ($it in $o.items) { if ($it.sku -eq $sku) { $it.namaItem = $newName } }
        foreach ($l in $o.pickingLines) { if ($l.sku -eq $sku) { $l.namaItem = $newName } }
      }
      Add-AuditLog $State $User 'RENAME_SKU_ITEM' "Standarisasi nama item $sku -> $newName"
      return @{ message="Nama item untuk SKU $sku berhasil diseragamkan menjadi $newName."; data=$null }
    }

    'ITEM_CREATE' {
      if (@('SUPER_ADMIN','PETUGAS_ADMIN') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $sku = ([string]$Payload.sku).Trim().ToUpper()
      $nama = (([string]$Payload.namaItem).Trim() -replace '\s+', ' ')
      if (!$sku -or !$nama) { Throw-Http 400 'Kode SKU dan Nama Barang wajib diisi.' }
      if (!$State.itemMaster) { $State | Add-Member -NotePropertyName 'itemMaster' -NotePropertyValue @() -Force }
      foreach ($x in $State.itemMaster) { if ($x.sku -eq $sku) { Throw-Http 400 "SKU $sku sudah terdaftar di Master Item." } }
      $item = [PSCustomObject]@{ sku=$sku; namaItem=$nama }
      $State.itemMaster = @($State.itemMaster) + @($item)
      Add-AuditLog $State $User 'ITEM_CREATE' "Menambah SKU baru $sku - $nama"
      return @{ message="SKU $sku berhasil ditambahkan ke Master Item."; data=$item }
    }

    'RESET_TEST_DATA' {
      if ($User.role -ne 'SUPER_ADMIN') { Throw-Http 403 'Hanya Super Admin.' }
      $State.salesOrders = @()
      $State.inboundReceipts = @()
      $State.putawayTasks = @()
      $State.stockBatches = @()
      $State.outboundOrders = @()
      $State.auditLogs = @()
      Add-AuditLog $State $User 'RESET_TEST_DATA' 'Menghapus seluruh data transaksi/test sebelumnya'
      return @{ message='Seluruh data transaksi/test berhasil dibersihkan.'; data=$null }
    }

    'USER_CREATE' {
      if ($User.role -ne 'SUPER_ADMIN') { Throw-Http 403 'Hanya Super Admin.' }
      $uname = ([string]$Payload.username).Trim().ToLower()
      $pwd = [string]$Payload.password
      $fname = ([string]$Payload.fullName).Trim()
      $role = ([string]$Payload.role).Trim()
      if (!$uname -or $pwd.Length -lt 6 -or !$fname -or !$RoleMenus.ContainsKey($role)) {
        Throw-Http 400 'Data user tidak valid (password minimal 6 karakter).'
      }
      foreach ($u in $State.users) { if ($u.username -eq $uname) { Throw-Http 400 "Username $uname sudah ada." } }
      $nu = [PSCustomObject]@{ id=(Get-Uid 'usr'); username=$uname; passwordHash=(Get-PasswordHash $pwd); fullName=$fname; role=$role; active=$true; createdAt=$now }
      $State.users = @($State.users) + @($nu)
      Add-AuditLog $State $User 'USER_CREATE' "Menambah user $uname ($role)"
      return @{ message="User $uname berhasil dibuat."; data=@{ id=$nu.id; username=$uname; fullName=$fname; role=$role; active=$true } }
    }

    default { Throw-Http 400 "Aksi tidak dikenal: $Action" }
  }
}

function Send-HttpResponse($Stream, [int]$Status, [string]$ContentType, [byte[]]$Bytes) {
  $statusText = switch ($Status) {
    200 { 'OK' }
    400 { 'Bad Request' }
    401 { 'Unauthorized' }
    403 { 'Forbidden' }
    404 { 'Not Found' }
    default { 'Internal Server Error' }
  }
  $hdr = "HTTP/1.1 $Status $statusText`r`nContent-Type: $ContentType`r`nContent-Length: $($Bytes.Length)`r`nCache-Control: no-store`r`nConnection: close`r`n`r`n"
  $hdrBytes = [System.Text.Encoding]::ASCII.GetBytes($hdr)
  $Stream.Write($hdrBytes, 0, $hdrBytes.Length)
  if ($Bytes.Length -gt 0) {
    $Stream.Write($Bytes, 0, $Bytes.Length)
  }
  $Stream.Flush()
}

function Send-Json($Stream, [int]$Status, $Obj) {
  $json = $Obj | ConvertTo-Json -Depth 20
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  Send-HttpResponse $Stream $Status 'application/json; charset=utf-8' $bytes
}

function Read-HttpRequest($Stream) {
  $buf = New-Object byte[] 65536
  $ms = New-Object System.IO.MemoryStream
  $headerEnd = -1
  $contentLength = 0
  while ($true) {
    $read = $Stream.Read($buf, 0, $buf.Length)
    if ($read -le 0) { break }
    $ms.Write($buf, 0, $read)
    $arr = $ms.ToArray()
    if ($headerEnd -lt 0) {
      $text = [System.Text.Encoding]::ASCII.GetString($arr)
      $idx = $text.IndexOf("`r`n`r`n")
      if ($idx -ge 0) {
        $headerEnd = $idx + 4
        if ($text.Substring(0, $idx) -match "(?im)^Content-Length:\s*(\d+)") {
          $contentLength = [int]$Matches[1]
        }
      }
    }
    if ($headerEnd -ge 0 -and $arr.Length -ge ($headerEnd + $contentLength)) {
      break
    }
  }
  $all = $ms.ToArray()
  if ($headerEnd -lt 0) { return $null }
  $hdrText = [System.Text.Encoding]::ASCII.GetString($all, 0, $headerEnd)
  $lines = $hdrText -split "`r`n"
  $reqLine = $lines[0].Split(' ')
  $method = $reqLine[0]
  $rawUrl = $reqLine[1]
  $headers = @{}
  for ($i = 1; $i -lt $lines.Length; $i++) {
    $colon = $lines[$i].IndexOf(':')
    if ($colon -gt 0) {
      $headers[$lines[$i].Substring(0, $colon).Trim().ToLower()] = $lines[$i].Substring($colon + 1).Trim()
    }
  }
  $bodyStr = ''
  if ($contentLength -gt 0 -and $all.Length -ge ($headerEnd + $contentLength)) {
    $bodyStr = [System.Text.Encoding]::UTF8.GetString($all, $headerEnd, $contentLength)
  }
  $qIdx = $rawUrl.IndexOf('?')
  $pathOnly = $(if ($qIdx -ge 0) { $rawUrl.Substring(0, $qIdx) } else { $rawUrl })
  $queryStr = $(if ($qIdx -ge 0) { $rawUrl.Substring($qIdx + 1) } else { '' })
  $query = @{}
  if ($queryStr) {
    foreach ($pair in $queryStr.Split('&')) {
      $kv = $pair.Split('=', 2)
      if ($kv.Length -eq 2) {
        $query[[Uri]::UnescapeDataString($kv[0])] = [Uri]::UnescapeDataString($kv[1])
      }
    }
  }
  return @{ Method = $method; Path = $pathOnly; Headers = $headers; Query = $query; Body = $bodyStr }
}

$MimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
}

$listener = $null
$boundPort = $Port
for ($p = $Port; $p -le ($Port + 20); $p++) {
  $tryListener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $p)
  try {
    $tryListener.Start()
    $listener = $tryListener
    $boundPort = $p
    break
  } catch {
    try { $tryListener.Stop() } catch {}
  }
}
if (!$listener) {
  throw "Tidak ada port tersedia di rentang $Port - $($Port + 20)."
}
$prefix = "http://127.0.0.1:$boundPort/"

Write-Host "WMS Affiliate Local Server running at $prefix" -ForegroundColor Cyan
if ($boundPort -ne $Port) {
  Write-Host "(Port $Port sedang dipakai, otomatis berpindah ke port $boundPort)" -ForegroundColor Yellow
}
if (!$NoBrowser) {
  Start-Process $prefix
}

try {
  while ($true) {
    $client = $listener.AcceptTcpClient()
    $stream = $client.GetStream()
    try {
      $req = Read-HttpRequest $stream
      if (!$req) { continue }
      $path = $req.Path
      $method = $req.Method

      if ($path -eq '/api/health') {
        Send-Json $stream 200 @{ ok=$true; runtime='local-powershell'; storageMode='local-json-disk'; r2Configured=$false; timestamp=(Get-Date).ToUniversalTime().ToString('o') }
        continue
      }

      if ($path -eq '/api/auth/login' -and $method -eq 'POST') {
        $body = $(if ($req.Body) { $req.Body | ConvertFrom-Json } else { @{} })
        $uname = ([string]$body.username).Trim().ToLower()
        $pwd = [string]$body.password
        $state = Load-Db
        $user = $state.users | Where-Object { $_.username.ToLower() -eq $uname -and $_.active -ne $false } | Select-Object -First 1
        if (!$user -or $user.passwordHash -ne (Get-PasswordHash $pwd)) {
          Send-Json $stream 401 @{ error = 'Username atau password salah.' }
          continue
        }
        $sessionUser = @{
          id = $user.id; username = $user.username; fullName = $user.fullName
          role = $user.role; menus = $RoleMenus[$user.role]
        }
        $token = New-Token $sessionUser
        Send-Json $stream 200 @{ token = $token; user = $sessionUser }
        continue
      }

      if ($path -eq '/api/wms/bootstrap' -and $method -eq 'GET') {
        $user = Read-Token $req.Headers['authorization']
        if (!$user) { Send-Json $stream 401 @{ error = 'Sesi tidak valid.' }; continue }
        $state = Load-Db
        Send-Json $stream 200 @{
          user = @{ id=$user.id; username=$user.username; fullName=$user.fullName; role=$user.role; menus=$RoleMenus[$user.role] }
          storageMode = 'local-json-disk'
          r2Configured = $false
          state = (Get-SanitizedState $state $user)
        }
        continue
      }

      if ($path -eq '/api/wms/action' -and $method -eq 'POST') {
        $user = Read-Token $req.Headers['authorization']
        if (!$user) { Send-Json $stream 401 @{ error = 'Sesi tidak valid.' }; continue }
        $body = $(if ($req.Body) { $req.Body | ConvertFrom-Json } else { @{} })
        $state = Load-Db
        $result = Invoke-WmsAction $state $user ([string]$body.action) $body.payload
        Save-Db $state
        Send-Json $stream 200 @{
          ok = $true
          message = $result.message
          data = $result.data
          state = (Get-SanitizedState $state $user)
        }
        continue
      }

      if ($path -eq '/api/upload' -and $method -eq 'POST') {
        $user = Read-Token $req.Headers['authorization']
        if (!$user) { Send-Json $stream 401 @{ error = 'Unauthorized' }; continue }
        $body = $(if ($req.Body) { $req.Body | ConvertFrom-Json } else { @{} })
        $b64 = ([string]$body.dataBase64) -replace '^data:[^;]+;base64,', ''
        if (!$b64) { Send-Json $stream 400 @{ error = 'Data gambar kosong.' }; continue }
        $bytes = [Convert]::FromBase64String($b64)
        $safe = (([string]$body.filename) -replace '[^a-zA-Z0-9._-]', '_')
        if (!$safe) { $safe = 'outbound-doc.jpg' }
        $fileName = ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds().ToString()) + "-" + $safe
        $outPath = Join-Path $UploadsDir $fileName
        [System.IO.File]::WriteAllBytes($outPath, $bytes)
        Send-Json $stream 200 @{ ok=$true; storage='local-uploads'; url="/api/file?key=$fileName" }
        continue
      }

      if ($path -eq '/api/file' -and $method -eq 'GET') {
        $key = ([string]$req.Query['key']) -replace '[^a-zA-Z0-9._-]', ''
        $target = Join-Path $UploadsDir $key
        if (!(Test-Path $target)) { Send-HttpResponse $stream 404 'text/plain' ([byte[]]@()); continue }
        $ext = [System.IO.Path]::GetExtension($target).ToLower()
        $ct = $(if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { 'application/octet-stream' })
        $bytes = [System.IO.File]::ReadAllBytes($target)
        Send-HttpResponse $stream 200 $ct $bytes
        continue
      }

      # Static files
      $rel = $path.TrimStart('/')
      if ([string]::IsNullOrWhiteSpace($rel)) { $rel = 'index.html' }
      $filePath = Join-Path $PublicDir $rel
      if (!(Test-Path $filePath) -or (Get-Item $filePath).PSIsContainer) {
        $filePath = Join-Path $PublicDir 'index.html'
      }
      $ext = [System.IO.Path]::GetExtension($filePath).ToLower()
      $ct = $(if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { 'application/octet-stream' })
      $bytes = [System.IO.File]::ReadAllBytes($filePath)
      Send-HttpResponse $stream 200 $ct $bytes
    } catch {
      $status = 500
      if ($_.Exception.Data['Status']) { $status = [int]$_.Exception.Data['Status'] }
      try { Send-Json $stream $status @{ error = $_.Exception.Message } } catch {}
    } finally {
      $client.Close()
    }
  }
} finally {
  $listener.Stop()
}
