/**
 * SIRS RSUD Dr. M. Soewandhie Surabaya
 * Kamus Kolom & Skema Format Tabel Bangsal / Ruangan
 *
 * Mengelola variasi format tabel, ekspor, dan form input pasien
 * antar 22 unit ruangan tanpa duplikasi kode renderer.
 */

// Kamus Definisi Semua Kolom yang Tersedia
export const COLUMN_DEFINITIONS = {
  no: {
    key: 'no',
    label: 'No',
    exportLabel: 'No',
    widthClass: 'w-12 min-w-[48px] max-w-[48px]',
    thClass: 'lg:sticky lg:left-0 lg:z-40 bg-slate-100 border-r border-slate-200 text-center',
    tdClass: 'lg:sticky lg:left-0 lg:z-20 bg-white group-hover:bg-blue-50 border-r border-slate-200/80 text-center font-bold text-slate-500',
    type: 'index',
    sortable: true,
    sortKey: 'no'
  },
  bedCode: {
    key: 'bedCode',
    label: 'No. Kamar',
    exportLabel: 'No. Kamar',
    widthClass: 'w-[130px] min-w-[130px] max-w-[130px]',
    thClass: 'lg:sticky lg:left-[48px] lg:z-40 bg-slate-100 border-r border-slate-200 lg:shadow-[4px_0_8px_-2px_rgba(0,0,0,0.08)] xl:shadow-none text-left',
    tdClass: 'lg:sticky lg:left-[48px] lg:z-20 bg-white group-hover:bg-blue-50 border-r border-slate-200/80 lg:shadow-[4px_0_8px_-2px_rgba(0,0,0,0.08)] xl:shadow-none',
    type: 'bedCode',
    sortable: true,
    sortKey: 'bedCode'
  },
  norm: {
    key: 'norm',
    label: 'No. RM',
    exportLabel: 'No. RM',
    widthClass: 'w-[120px] min-w-[120px] max-w-[120px]',
    thClass: 'xl:sticky xl:left-[178px] xl:z-40 bg-slate-100 border-r border-slate-200 text-center',
    tdClass: 'xl:sticky xl:left-[178px] xl:z-20 bg-white group-hover:bg-blue-50 border-r border-slate-200/80 text-center font-mono text-[11px] font-bold text-slate-700',
    type: 'norm',
    sortable: true,
    sortKey: 'norm'
  },
  name: {
    key: 'name',
    label: 'Nama Pasien',
    exportLabel: 'Nama Pasien',
    widthClass: 'w-[240px] min-w-[240px]',
    thClass: 'xl:sticky xl:left-[298px] xl:z-40 bg-slate-100 xl:border-r-2 xl:border-slate-300 border-r border-slate-200 xl:shadow-[4px_0_10px_-2px_rgba(0,0,0,0.12)]',
    tdClass: 'xl:sticky xl:left-[298px] xl:z-20 bg-white group-hover:bg-blue-50 xl:border-r-2 xl:border-slate-300 border-r border-slate-200/80 xl:shadow-[4px_0_10px_-2px_rgba(0,0,0,0.12)]',
    type: 'name',
    sortable: true,
    sortKey: 'name'
  },
  age: {
    key: 'age',
    label: 'Usia',
    exportLabel: 'Usia',
    widthClass: 'min-w-[75px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'readonly_text',
    sortable: true,
    sortKey: 'age',
    placeholder: '—'
  },
  jk: {
    key: 'jk',
    label: 'Jenis Kelamin',
    exportLabel: 'Jenis Kelamin',
    widthClass: 'min-w-[110px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'select_jk',
    sortable: true,
    sortKey: 'jk'
  },
  diag: {
    key: 'diag',
    label: 'Diagnosa Medis',
    exportLabel: 'Diagnosa Medis',
    widthClass: 'min-w-[260px]',
    thClass: 'text-left',
    tdClass: 'text-left',
    type: 'text',
    sortable: true,
    sortKey: 'diag',
    placeholder: 'Diagnosa medis...'
  },
  dpjp: {
    key: 'dpjp',
    label: 'DPJP',
    exportLabel: 'DPJP',
    widthClass: 'min-w-[180px]',
    thClass: 'text-left',
    tdClass: 'text-left',
    type: 'text',
    sortable: true,
    sortKey: 'dpjp',
    placeholder: 'Dokter DPJP...'
  },
  tglMrs: {
    key: 'tglMrs',
    label: 'Tgl MRS',
    exportLabel: 'Tgl MRS',
    widthClass: 'min-w-[110px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'date',
    sortable: true,
    sortKey: 'tglMrs',
    placeholder: 'DD/MM/YYYY'
  },
  lama: {
    key: 'lama',
    label: 'Lama MRS',
    exportLabel: 'Lama Rawat (Hari)',
    widthClass: 'min-w-[95px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'lama',
    sortable: true,
    sortKey: 'lama',
    placeholder: 'Auto'
  },
  pembiayaan: {
    key: 'pembiayaan',
    label: 'Pembiayaan',
    exportLabel: 'Pembiayaan',
    widthClass: 'min-w-[145px]',
    thClass: 'text-left',
    tdClass: 'text-left',
    type: 'select_pembiayaan',
    sortable: true,
    sortKey: 'pembiayaan'
  },
  dari: {
    key: 'dari',
    label: 'Dari',
    exportLabel: 'Dari (Asal Rujukan)',
    widthClass: 'min-w-[140px]',
    thClass: 'text-left',
    tdClass: 'text-left',
    type: 'select_ruangan',
    sortable: true,
    sortKey: 'dari',
    placeholder: 'Pilih / ketik asal unit...'
  },
  pinru: {
    key: 'pinru',
    label: 'Rencana PINRU',
    exportLabel: 'Rencana PINRU',
    widthClass: 'min-w-[190px]',
    thClass: 'text-left',
    tdClass: 'text-left',
    type: 'select_pinru',
    sortable: true,
    sortKey: 'pinru'
  },
  penerima: {
    key: 'penerima',
    label: 'Penerima Inden',
    exportLabel: 'Penerima Inden',
    widthClass: 'min-w-[170px]',
    thClass: 'text-left',
    tdClass: 'text-left',
    type: 'text',
    sortable: true,
    sortKey: 'penerima',
    placeholder: 'Nama penerima...'
  },
  admisi: {
    key: 'admisi',
    label: 'Petugas ADMISI',
    exportLabel: 'Petugas ADMISI',
    widthClass: 'min-w-[150px]',
    thClass: 'text-left',
    tdClass: 'text-left',
    type: 'text',
    sortable: true,
    sortKey: 'admisi',
    placeholder: 'Petugas admisi...'
  },
  jam: {
    key: 'jam',
    label: 'Tanggal dan Jam',
    exportLabel: 'Tanggal & Jam Masuk',
    widthClass: 'min-w-[175px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'text_center',
    sortable: true,
    sortKey: 'jam',
    placeholder: 'DD/MM/YYYY HH:mm:ss'
  },
  asal: {
    key: 'asal',
    label: 'Asal Inden',
    exportLabel: 'Asal Inden',
    widthClass: 'min-w-[160px]',
    thClass: 'text-left',
    tdClass: 'text-left',
    type: 'text',
    sortable: true,
    sortKey: 'asal',
    placeholder: 'Asal inden...'
  },
  keterangan: {
    key: 'keterangan',
    label: 'Keterangan',
    exportLabel: 'Keterangan',
    widthClass: 'min-w-[200px]',
    thClass: 'text-left',
    tdClass: 'text-left',
    type: 'text',
    sortable: true,
    sortKey: 'keterangan',
    placeholder: 'Catatan tambahan...'
  },

  // Kolom Khusus Unit Perawatan Intensif (ICU, ICCU, MICU, ISU, NICU)
  ventilator: {
    key: 'ventilator',
    label: 'Alat Bantu Nafas',
    exportLabel: 'Alat Bantu Nafas',
    widthClass: 'min-w-[160px]',
    thClass: 'text-left',
    tdClass: 'text-left',
    type: 'select_ventilator',
    sortable: true,
    sortKey: 'ventilator',
    options: ['Ventilator Invasif', 'CPAP / BiPAP', 'High Flow Nasal (HFNC)', 'Nasal Kanul', 'NRBM', 'Room Air']
  },
  gcs: {
    key: 'gcs',
    label: 'GCS',
    exportLabel: 'GCS (Kesadaran)',
    widthClass: 'min-w-[90px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'text_center',
    sortable: true,
    sortKey: 'gcs',
    placeholder: 'E4M6V5'
  },
  map: {
    key: 'map',
    label: 'MAP / Tensi',
    exportLabel: 'MAP / Tensi',
    widthClass: 'min-w-[110px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'text_center',
    sortable: true,
    sortKey: 'map',
    placeholder: 'MAP > 65'
  },
  vasopresor: {
    key: 'vasopresor',
    label: 'Inotropik / Vasopresor',
    exportLabel: 'Inotropik / Vasopresor',
    widthClass: 'min-w-[160px]',
    thClass: 'text-left',
    tdClass: 'text-left',
    type: 'text',
    sortable: true,
    sortKey: 'vasopresor',
    placeholder: 'Norepi / Dobu / Tidak ada'
  },

  // Kolom Khusus Kamar Bersalin (VK / Kebidanan)
  gpa: {
    key: 'gpa',
    label: 'G / P / A',
    exportLabel: 'G / P / A',
    widthClass: 'min-w-[110px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'text_center',
    sortable: true,
    sortKey: 'gpa',
    placeholder: 'G2 P1 A0'
  },
  gestasi: {
    key: 'gestasi',
    label: 'Usia Gestasi',
    exportLabel: 'Usia Gestasi (Minggu)',
    widthClass: 'min-w-[110px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'text_center',
    sortable: true,
    sortKey: 'gestasi',
    placeholder: '38-39 Mgg'
  },
  djj: {
    key: 'djj',
    label: 'DJJ (x/mnt)',
    exportLabel: 'DJJ (x/mnt)',
    widthClass: 'min-w-[100px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'text_center',
    sortable: true,
    sortKey: 'djj',
    placeholder: '142'
  },
  pembukaan: {
    key: 'pembukaan',
    label: 'Pembukaan (cm)',
    exportLabel: 'Pembukaan Serviks (cm)',
    widthClass: 'min-w-[120px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'text_center',
    sortable: true,
    sortKey: 'pembukaan',
    placeholder: 'Lengkap / 4 cm'
  },

  // Kolom Khusus Neonatus / Perinatologi
  bbl: {
    key: 'bbl',
    label: 'BBL (gram)',
    exportLabel: 'Berat Lahir (gram)',
    widthClass: 'min-w-[100px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'text_center',
    sortable: true,
    sortKey: 'bbl',
    placeholder: '2800 gr'
  },
  apgar: {
    key: 'apgar',
    label: 'APGAR 1\'/5\'',
    exportLabel: 'APGAR Score',
    widthClass: 'min-w-[100px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'text_center',
    sortable: true,
    sortKey: 'apgar',
    placeholder: '7/8'
  },
  inkubator: {
    key: 'inkubator',
    label: 'Inkubator / Terapi',
    exportLabel: 'Inkubator / Terapi',
    widthClass: 'min-w-[140px]',
    thClass: 'text-left',
    tdClass: 'text-left',
    type: 'text',
    sortable: true,
    sortKey: 'inkubator',
    placeholder: 'Inkubator / Fototerapi'
  },

  // Kolom Khusus Burn Unit & Isolasi
  tbsa: {
    key: 'tbsa',
    label: '% TBSA',
    exportLabel: '% TBSA (Luas Luka)',
    widthClass: 'min-w-[100px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'text_center',
    sortable: true,
    sortKey: 'tbsa',
    placeholder: '25%'
  },
  derajat: {
    key: 'derajat',
    label: 'Derajat Luka',
    exportLabel: 'Derajat Luka',
    widthClass: 'min-w-[120px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'text_center',
    sortable: true,
    sortKey: 'derajat',
    placeholder: 'Grade II B'
  },
  tipeIsolasi: {
    key: 'tipeIsolasi',
    label: 'Tipe Isolasi',
    exportLabel: 'Tipe Isolasi',
    widthClass: 'min-w-[140px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'select_custom',
    sortable: true,
    sortKey: 'tipeIsolasi',
    options: ['Airborne', 'Droplet', 'Kontak', 'Imunosupresi']
  },
  swab: {
    key: 'swab',
    label: 'Status Swab / TCM',
    exportLabel: 'Status Swab / TCM',
    widthClass: 'min-w-[140px]',
    thClass: 'text-center',
    tdClass: 'text-center',
    type: 'text_center',
    sortable: true,
    sortKey: 'swab',
    placeholder: 'Positif / Negatif'
  },

  // Kolom Status & Aksi (Sticky Right pada layar desktop lebar)
  status: {
    key: 'status',
    label: 'Status & Aksi',
    exportLabel: 'Status Bed',
    widthClass: 'min-w-[175px] w-[175px]',
    thClass: 'xl:sticky xl:right-0 xl:z-40 bg-slate-100 border-l border-slate-200 xl:shadow-[-4px_0_10px_-2px_rgba(0,0,0,0.06)] text-center',
    tdClass: 'xl:sticky xl:right-0 xl:z-30 bg-white group-hover:bg-blue-50 border-l border-slate-200 xl:shadow-[-4px_0_10px_-2px_rgba(0,0,0,0.06)] text-center',
    type: 'status_actions',
    sortable: true,
    sortKey: 'status'
  }
};

// Skema Kolom Berdasarkan Kategori Ruangan
export const CATEGORY_TABLE_SCHEMAS = {
  // Bangsal Rawat Inap Standar (Format 16 Kolom Lengkap Dahlia)
  standard: [
    'no',
    'bedCode',
    'norm',
    'name',
    'age',
    'diag',
    'tglMrs',
    'lama',
    'pembiayaan',
    'dari',
    'pinru',
    'penerima',
    'admisi',
    'jam',
    'asal',
    'status'
  ],

  // Unit Perawatan Intensif (ICU, ICCU, MICU, ISU, NICU)
  intensive: [
    'no',
    'bedCode',
    'norm',
    'name',
    'age',
    'ventilator',
    'gcs',
    'map',
    'vasopresor',
    'dpjp',
    'diag',
    'tglMrs',
    'lama',
    'pembiayaan',
    'dari',
    'pinru',
    'status'
  ],

  // Ruang Kebidanan & Bersalin (VK)
  maternity: [
    'no',
    'bedCode',
    'norm',
    'name',
    'age',
    'gpa',
    'gestasi',
    'djj',
    'pembukaan',
    'dpjp',
    'diag',
    'tglMrs',
    'lama',
    'pembiayaan',
    'dari',
    'pinru',
    'status'
  ],

  // Ruang Isolasi / Burn Unit
  isolation: [
    'no',
    'bedCode',
    'norm',
    'name',
    'age',
    'tipeIsolasi',
    'swab',
    'tbsa',
    'derajat',
    'dpjp',
    'diag',
    'tglMrs',
    'lama',
    'pembiayaan',
    'dari',
    'status'
  ]
};

// Override Skema Kolom Khusus per Unit ID Spesifik (Jika suatu ruangan memiliki format unik)
export const WARD_TABLE_SCHEMAS = {
  // Bangsal Standar Dahlia (Sesuai Format Awal User)
  DAHLIA: CATEGORY_TABLE_SCHEMAS.standard,

  // Contoh Override Ruang Bersalin VK
  VK: CATEGORY_TABLE_SCHEMAS.maternity,

  // Contoh Override Neonatus
  NEONATUS: [
    'no',
    'bedCode',
    'norm',
    'name',
    'age',
    'jk',
    'bbl',
    'apgar',
    'inkubator',
    'dpjp',
    'diag',
    'tglMrs',
    'lama',
    'pembiayaan',
    'dari',
    'status'
  ],

  // Contoh Override Burn Unit
  BURN: [
    'no',
    'bedCode',
    'norm',
    'name',
    'age',
    'tbsa',
    'derajat',
    'dpjp',
    'diag',
    'tglMrs',
    'lama',
    'pembiayaan',
    'dari',
    'status'
  ],

  // Fallback Umum
  DEFAULT: CATEGORY_TABLE_SCHEMAS.standard
};

/**
 * Mengambil daftar kunci kolom untuk suatu ruangan
 * @param {string} wardId - ID ruangan (misal: 'DAHLIA', 'ICU', 'VK')
 * @param {string} category - Kategori ruangan ('standard', 'intensive', 'maternity', 'isolation')
 * @returns {string[]} Array kunci kolom (contoh: ['no', 'bedCode', 'norm', ...])
 */
export function getWardTableSchema(wardId, category = 'standard') {
  if (wardId && WARD_TABLE_SCHEMAS[wardId]) {
    return WARD_TABLE_SCHEMAS[wardId];
  }
  if (category && CATEGORY_TABLE_SCHEMAS[category]) {
    return CATEGORY_TABLE_SCHEMAS[category];
  }
  return WARD_TABLE_SCHEMAS.DEFAULT;
}

/**
 * Mengambil daftar objek definisi kolom lengkap untuk ruangan
 * @param {string} wardId
 * @param {string} category
 * @returns {Array<object>}
 */
export function getWardColumnDefinitions(wardId, category = 'standard') {
  const keys = getWardTableSchema(wardId, category);
  return keys.map(k => COLUMN_DEFINITIONS[k]).filter(Boolean);
}

/**
 * Menghitung estimasi min-width tabel berdasarkan total lebar kolom aktif
 * @param {string[]} columnKeys
 * @returns {number} Pixel width
 */
export function calculateTableMinWidth(columnKeys) {
  let totalWidth = 0;
  columnKeys.forEach(key => {
    const col = COLUMN_DEFINITIONS[key];
    if (!col) return;
    const match = col.widthClass.match(/min-w-\[(\d+)px\]/);
    if (match) {
      totalWidth += parseInt(match[1], 10);
    } else if (col.widthClass.includes('w-12')) {
      totalWidth += 48;
    } else {
      totalWidth += 140; // Default fallback width
    }
  });
  return Math.max(1400, totalWidth);
}
