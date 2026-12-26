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
  $salesOrders = @(
    @{
      id='so-1001'; noSo='SO-2026-001'; suratTugasNo='STP-SO-2026-001'
      lokasi='Hub Affiliate Jakarta Barat - Gudang Supplier A'; tanggalPickup=(Get-DayDate 5)
      items=@(@{ sku='SKU-AFF-101'; namaItem='Serum Vitamin C 30ml'; qty=120 }, @{ sku='SKU-AFF-102'; namaItem='Earbuds Wireless Pro'; qty=60 })
      status='INBOUND_COMPLETED'; createdBy='admin'; createdAt=(Get-DayIso 5 8)
      pickup=@{
        startedBy='pickup'; startedAt=(Get-DayIso 5 9); arrivedAt=(Get-DayIso 5 10)
        geotag=@{ lat=-6.175392; lng=106.827153; accuracy=14; capturedAt=(Get-DayIso 5 10) }
        loadingChecks=@{ noSo=$true; sku=$true; namaItem=$true; qty=$true }
        loadingCompletedAt=(Get-DayIso 5 11); handoverResult='SESUAI'; handoverNotes=''; handoverAt=(Get-DayIso 5 12)
      }
    },
    @{
      id='so-1002'; noSo='SO-2026-002'; suratTugasNo='STP-SO-2026-002'
      lokasi='Hub Affiliate Bekasi - Distributor Utama'; tanggalPickup=(Get-DayDate 2)
      items=@(@{ sku='SKU-AFF-101'; namaItem='Serum Vitamin C 30ml'; qty=80 }, @{ sku='SKU-AFF-103'; namaItem='Tumbler Vacuum 500ml'; qty=100 })
      status='INBOUND_COMPLETED'; createdBy='admin'; createdAt=(Get-DayIso 2 8)
      pickup=@{
        startedBy='pickup'; startedAt=(Get-DayIso 2 9); arrivedAt=(Get-DayIso 2 10)
        geotag=@{ lat=-6.23827; lng=106.975573; accuracy=18; capturedAt=(Get-DayIso 2 10) }
        loadingChecks=@{ noSo=$true; sku=$true; namaItem=$true; qty=$true }
        loadingCompletedAt=(Get-DayIso 2 11); handoverResult='SESUAI'; handoverNotes=''; handoverAt=(Get-DayIso 2 12)
      }
    },
    @{
      id='so-1003'; noSo='SO-2026-003'; suratTugasNo='STP-SO-2026-003'
      lokasi='Seller Hub Tangerang - Blok C3'; tanggalPickup=(Get-DayDate 0)
      items=@(@{ sku='SKU-AFF-102'; namaItem='Earbuds Wireless Pro'; qty=40 }, @{ sku='SKU-AFF-104'; namaItem='Tripod Ringlight Studio'; qty=35 })
      status='PENDING_PICKUP'; createdBy='admin'; createdAt=(Get-DayIso 0 8); pickup=$null
    }
  )
  $inboundReceipts = @(
    @{
      id='inb-1001'; noSo='SO-2026-001'; putawayNo='STW-2026-001'; manualEntry=$false
      lokasi='Hub Affiliate Jakarta Barat - Gudang Supplier A'; receivedBy='admin'; receivedAt=(Get-DayIso 5 13); status='COMPLETED'
      lines=@(@{ sku='SKU-AFF-101'; namaItem='Serum Vitamin C 30ml'; qty=120; rackCode='GM-PL-01'; putawayVerified=$true }, @{ sku='SKU-AFF-102'; namaItem='Earbuds Wireless Pro'; qty=60; rackCode='GM-STR-01'; putawayVerified=$true })
    },
    @{
      id='inb-1002'; noSo='SO-2026-002'; putawayNo='STW-2026-002'; manualEntry=$false
      lokasi='Hub Affiliate Bekasi - Distributor Utama'; receivedBy='admin'; receivedAt=(Get-DayIso 2 13); status='COMPLETED'
      lines=@(@{ sku='SKU-AFF-101'; namaItem='Serum Vitamin C 30ml'; qty=80; rackCode='GM-PL-02'; putawayVerified=$true }, @{ sku='SKU-AFF-103'; namaItem='Tumbler Vacuum 500ml'; qty=100; rackCode='GM-STR-02'; putawayVerified=$true })
    }
  )
  $putawayTasks = @(
    @{
      id='put-1001'; putawayNo='STW-2026-001'; noSo='SO-2026-001'; status='COMPLETED'; createdAt=(Get-DayIso 5 13); completedAt=(Get-DayIso 5 14); completedBy='admin'
      lines=@(@{ id='pl-1'; sku='SKU-AFF-101'; namaItem='Serum Vitamin C 30ml'; qty=120; targetRack='GM-PL-01'; scannedRack='GM-PL-01'; verifiedAt=(Get-DayIso 5 14) }, @{ id='pl-2'; sku='SKU-AFF-102'; namaItem='Earbuds Wireless Pro'; qty=60; targetRack='GM-STR-01'; scannedRack='GM-STR-01'; verifiedAt=(Get-DayIso 5 14) })
    },
    @{
      id='put-1002'; putawayNo='STW-2026-002'; noSo='SO-2026-002'; status='COMPLETED'; createdAt=(Get-DayIso 2 13); completedAt=(Get-DayIso 2 14); completedBy='admin'
      lines=@(@{ id='pl-3'; sku='SKU-AFF-101'; namaItem='Serum Vitamin C 30ml'; qty=80; targetRack='GM-PL-02'; scannedRack='GM-PL-02'; verifiedAt=(Get-DayIso 2 14) }, @{ id='pl-4'; sku='SKU-AFF-103'; namaItem='Tumbler Vacuum 500ml'; qty=100; targetRack='GM-STR-02'; scannedRack='GM-STR-02'; verifiedAt=(Get-DayIso 2 14) })
    }
  )
  $stockBatches = @(
    @{ id='bat-1001'; noSo='SO-2026-001'; putawayNo='STW-2026-001'; sku='SKU-AFF-101'; namaItem='Serum Vitamin C 30ml'; rackCode='GM-PL-01'; qtyInitial=120; qtyRemaining=70; qtyReserved=0; inboundAt=(Get-DayIso 5 14) },
    @{ id='bat-1002'; noSo='SO-2026-001'; putawayNo='STW-2026-001'; sku='SKU-AFF-102'; namaItem='Earbuds Wireless Pro'; rackCode='GM-STR-01'; qtyInitial=60; qtyRemaining=45; qtyReserved=0; inboundAt=(Get-DayIso 5 14) },
    @{ id='bat-1003'; noSo='SO-2026-002'; putawayNo='STW-2026-002'; sku='SKU-AFF-101'; namaItem='Serum Vitamin C 30ml'; rackCode='GM-PL-02'; qtyInitial=80; qtyRemaining=80; qtyReserved=0; inboundAt=(Get-DayIso 2 14) },
    @{ id='bat-1004'; noSo='SO-2026-002'; putawayNo='STW-2026-002'; sku='SKU-AFF-103'; namaItem='Tumbler Vacuum 500ml'; rackCode='GM-STR-02'; qtyInitial=100; qtyRemaining=80; qtyReserved=0; inboundAt=(Get-DayIso 2 14) }
  )
  $outboundOrders = @(
    @{
      id='ord-1001'; noOrder='ORD-2026-001'; pickingNo='PK-2026-001'; customer='Live Commerce Studio Jakarta'; tanggalOrder=(Get-DayDate 3); status='OUTBOUND_APPROVED'; createdBy='admin'; createdAt=(Get-DayIso 3 10)
      items=@(@{ sku='SKU-AFF-101'; namaItem='Serum Vitamin C 30ml'; qty=50 }, @{ sku='SKU-AFF-102'; namaItem='Earbuds Wireless Pro'; qty=15 })
      pickingLines=@(
        @{ id='pkl-1'; batchId='bat-1001'; sku='SKU-AFF-101'; namaItem='Serum Vitamin C 30ml'; rackCode='GM-PL-01'; qtyRequired=50; qtyPicked=50; scannedRack='GM-PL-01'; inboundAt=(Get-DayIso 5 14); pickedAt=(Get-DayIso 3 11) },
        @{ id='pkl-2'; batchId='bat-1002'; sku='SKU-AFF-102'; namaItem='Earbuds Wireless Pro'; rackCode='GM-STR-01'; qtyRequired=15; qtyPicked=15; scannedRack='GM-STR-01'; inboundAt=(Get-DayIso 5 14); pickedAt=(Get-DayIso 3 11) }
      )
      pickingCompletedAt=(Get-DayIso 3 11); pickingCompletedBy='admin'
      outbound=@{ tanggalKeluar=(Get-DayDate 3); approvedAt=(Get-DayIso 3 15); approvedBy='outbound'; photoUrl=''; notes='Pengiriman batch promo live affiliate' }
    },
    @{
      id='ord-1002'; noOrder='ORD-2026-002'; pickingNo='PK-2026-002'; customer='Creator Affiliate Bandung'; tanggalOrder=(Get-DayDate 1); status='OUTBOUND_APPROVED'; createdBy='admin'; createdAt=(Get-DayIso 1 10)
      items=@(@{ sku='SKU-AFF-103'; namaItem='Tumbler Vacuum 500ml'; qty=20 })
      pickingLines=@(
        @{ id='pkl-3'; batchId='bat-1004'; sku='SKU-AFF-103'; namaItem='Tumbler Vacuum 500ml'; rackCode='GM-STR-02'; qtyRequired=20; qtyPicked=20; scannedRack='GM-STR-02'; inboundAt=(Get-DayIso 2 14); pickedAt=(Get-DayIso 1 11) }
      )
      pickingCompletedAt=(Get-DayIso 1 11); pickingCompletedBy='admin'
      outbound=@{ tanggalKeluar=(Get-DayDate 1); approvedAt=(Get-DayIso 1 14); approvedBy='outbound'; photoUrl=''; notes='Packing aman bubble wrap' }
    }
  )
  $auditLogs = @(
    @{ id='log-1'; actor='admin'; role='PETUGAS_ADMIN'; action='CREATE_SO'; summary='Membuat SO-2026-003 untuk pickup Seller Hub Tangerang'; createdAt=(Get-DayIso 0 8) },
    @{ id='log-2'; actor='outbound'; role='PETUGAS_OUTBOUND'; action='APPROVE_OUTBOUND'; summary='Approve Outbound ORD-2026-002 (20 unit Tumbler Vacuum 500ml dari GM-STR-02)'; createdAt=(Get-DayIso 1 14) }
  )
  return @{
    version=1; users=$users; racks=$racks; salesOrders=$salesOrders; inboundReceipts=$inboundReceipts
    putawayTasks=$putawayTasks; stockBatches=$stockBatches; outboundOrders=$outboundOrders; auditLogs=$auditLogs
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
      $items = @()
      foreach ($it in $Payload.items) {
        $sku = ([string]$it.sku).Trim().ToUpper()
        $nama = ([string]$it.namaItem).Trim()
        $qty = [double]$it.qty
        if (!$sku -or !$nama -or $qty -le 0) { Throw-Http 400 'Semua item harus memiliki SKU, Nama Item, dan Qty > 0.' }
        $items += [PSCustomObject]@{ sku=$sku; namaItem=$nama; qty=$qty }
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

    'PICKUP_FINISH_LOADING' {
      if (@('SUPER_ADMIN','PETUGAS_PICKUP') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $so = $State.salesOrders | Where-Object { $_.id -eq $Payload.soId } | Select-Object -First 1
      if (!$so -or $so.status -ne 'ARRIVED_AT_LOCATION') { Throw-Http 400 'Harus klik Sampai Lokasi terlebih dahulu.' }
      $c = $Payload.checks
      if (!$c -or !$c.noSo -or !$c.sku -or !$c.namaItem -or !$c.qty) {
        Throw-Http 400 'Wajib mencentang semua verifikasi muat: No SO, No SKU, Nama Item, dan Qty.'
      }
      $so.status = 'IN_TRANSIT_TO_WAREHOUSE'
      $so.pickup.loadingChecks = [PSCustomObject]@{ noSo=$true; sku=$true; namaItem=$true; qty=$true }
      $so.pickup.loadingCompletedAt = $now
      Add-AuditLog $State $User 'PICKUP_LOADING' "Selesai muat SO $($so.noSo), berangkat menuju gudang."
      return @{ message="Selesai muat! Status $($so.noSo): Berangkat Menuju Gudang."; data=$so }
    }

    'PICKUP_HANDOVER' {
      if (@('SUPER_ADMIN','PETUGAS_PICKUP') -notcontains $User.role) { Throw-Http 403 'Akses ditolak.' }
      $so = $State.salesOrders | Where-Object { $_.id -eq $Payload.soId } | Select-Object -First 1
      if (!$so -or $so.status -ne 'IN_TRANSIT_TO_WAREHOUSE') { Throw-Http 400 'Armada harus berstatus Berangkat Menuju Gudang.' }
      $hc = $Payload.handoverChecks
      if (!$hc -or !$hc.noSo -or !$hc.sku -or !$hc.namaItem -or !$hc.qty) {
        Throw-Http 400 'Wajib mencocokkan No SO, No SKU, Nama Item, dan Qty saat serah terima.'
      }
      $res = [string]$Payload.handoverResult
      $notes = ([string]$Payload.handoverNotes).Trim()
      if (@('SESUAI','TIDAK_SESUAI') -notcontains $res) { Throw-Http 400 'Pilih hasil serah terima: Sesuai atau Tidak Sesuai.' }
      if ($res -eq 'TIDAK_SESUAI' -and !$notes) { Throw-Http 400 'Kolom Keterangan wajib diisi jika Tidak Sesuai.' }
      $so.status = 'PICKUP_COMPLETED'
      $so.pickup | Add-Member -NotePropertyName 'handoverChecks' -NotePropertyValue ([PSCustomObject]@{ noSo=$true; sku=$true; namaItem=$true; qty=$true }) -Force
      $so.pickup.handoverResult = $res
      $so.pickup.handoverNotes = $notes
      $so.pickup.handoverAt = $now
      Add-AuditLog $State $User 'PICKUP_HANDOVER' "Serah terima gudang SO $($so.noSo) selesai ($res)."
      return @{ message="Proses Pickup $($so.noSo) selesai! Barang siap diinput ke sistem."; data=$so }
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

    'RENAME_SKU_ITEM' {
      if ($User.role -ne 'SUPER_ADMIN') { Throw-Http 403 'Hanya Super Admin.' }
      $sku = ([string]$Payload.sku).Trim().ToUpper()
      $newName = (([string]$Payload.namaItem).Trim() -replace '\s+', ' ')
      if (!$sku -or !$newName) { Throw-Http 400 'SKU dan Nama Item baru wajib diisi.' }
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
