# Panduan Alur Lengkap: Lokal -> GitHub -> Supabase -> Vercel

Aplikasi **Affiliate WMS** sudah dikonfigurasi untuk berjalan secara lokal di Windows maupun dideploy ke **Vercel** dengan database **Supabase PostgreSQL** dan penyimpanan foto **Supabase Storage**.

---

## 1. Akun Login Default (5 Role)

| Role | Username | Password | Hak Akses Menu |
| :--- | :--- | :--- | :--- |
| **Super Admin** | `superadmin` | `SuperAdmin@2026` | Semua menu (12 menu), Edit/Hapus SO meski sudah pickup, Input Manual Tanpa Pickup, Master Rak & Manajemen User |
| **Petugas Pickup** | `pickup` | `Pickup@2026` | Hanya menu **Proses Pickup** |
| **Petugas Admin** | `admin` | `Admin@2026` | **Input SO**, **Input Barang ke Sistem**, **Putaway**, **Order**, **Picking** (Hapus/Edit SO hanya sebelum diambil Pickup) |
| **Petugas Outbound** | `outbound` | `Outbound@2026` | Hanya **Menu Outbound** |
| **POV Customer** | `customer` | `Customer@2026` | **Dashboard**, **Cek Tracking Pickup**, **Cek Tracking Outbound** |

> Segera ubah atau tambah akun baru melalui menu **Manajemen User** (login sebagai `superadmin`) setelah sistem live.

---

## 2. Jalankan & Uji Lokal di Windows

1. Buka folder `C:\Users\krwbp\.gemini\antigravity\scratch\wms-affiliate`.
2. Klik ganda **`Start-WMS.bat`** (tidak memerlukan instalasi Node.js maupun database tambahan).
3. Browser akan terbuka ke `http://127.0.0.1:3090/` (jika port `3090` terpakai, otomatis berpindah ke port berikutnya).
4. Data tersimpan otomatis di `data/wms-db.json` dan foto dokumentasi di `uploads/`.

---

## 3. Upload ke GitHub (`https://github.com/fizky210/wmsaffiliateJNE`)

Gunakan **GitHub Desktop** (Add Existing Repository -> pilih folder `wms-affiliate` -> Publish/Push) atau via Git CLI:

```bash
git init
git add .
git commit -m "feat: Affiliate WMS with Supabase & Vercel"
git branch -M main
git remote add origin https://github.com/fizky210/wmsaffiliateJNE.git
git push -u origin main
```

---

## 4. Setup Supabase (Database PostgreSQL & Storage Foto)

1. Masuk ke [Supabase Dashboard](https://supabase.com/dashboard) -> klik **New project**.
2. Isi nama project (misalnya `wms-affiliate-jne`), atur Database Password, pilih region terdekat (**Singapore / ap-southeast-1**), lalu tunggu hingga project aktif.
3. Buka menu **SQL Editor** -> **New query**, salin seluruh isi file `schema.sql`, lalu klik **Run**:
   - Membuat tabel `public.wms_state` (`JSONB`) dengan RLS aktif (aman, hanya diakses dari server Vercel).
   - Membuat bucket Storage `wms-outbound-photos` untuk menyimpan foto dokumentasi outbound.
4. Buka **Project Settings** (ikon gerigi) -> **API**, lalu catat dua nilai berikut:
   - **Project URL** -> untuk `SUPABASE_URL` (contoh: `https://abcdefghijkl.supabase.co`)
   - **service_role** (secret key) -> untuk `SUPABASE_SERVICE_ROLE_KEY`

> **Penting:** Jangan pernah menaruh `service_role` key di frontend. Key ini hanya dipasang di **Environment Variables Vercel** dan hanya dibaca oleh Serverless Function `/api/*`.

---

## 5. Deploy Page & API ke Vercel

1. Login ke [Vercel](https://vercel.com/) menggunakan akun GitHub Anda.
2. Klik **Add New... -> Project**, lalu **Import** repository `fizky210/wmsaffiliateJNE`.
3. Pengaturan Build di Vercel:
   - **Framework Preset**: `Other` (otomatis membaca `vercel.json`)
   - **Output Directory**: `public`
   - **Build Command**: *(kosongkan)*
4. Buka bagian **Environment Variables**, tambahkan variabel berikut:
   - `SUPABASE_URL` = *(Project URL dari Supabase)*
   - `SUPABASE_SERVICE_ROLE_KEY` = *(service_role secret key dari Supabase)*
   - `SUPABASE_STORAGE_BUCKET` = `wms-outbound-photos`
   - `AUTH_SECRET` = *(teks acak panjang minimal 32 karakter)*
5. Klik **Deploy**.
6. Setelah selesai, buka `https://<nama-project>.vercel.app/api/health` dan pastikan hasilnya menampilkan:
   - `"storageMode": "supabase"`
   - `"supabaseConfigured": true`
