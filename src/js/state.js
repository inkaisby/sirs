import { INITIAL_WARDS_DATA, INITIAL_IGD_QUEUE } from '../data/wardsSeed.js';

// Salin data master lokal untuk fallback offline & performa render cepat
export const WARDS_DATA = [...INITIAL_WARDS_DATA];
export const IGD_QUEUE = [...INITIAL_IGD_QUEUE];

export const ROLE_META = {
  admin_yanmed: { label: 'Admin Yanmed', user: 'Pelayanan Medik (Akses Penuh)', allowedWard: 'ALL' },
  admin: { label: 'Admin Yanmed', user: 'Pelayanan Medik (Akses Penuh)', allowedWard: 'ALL' },
  cathlab: { label: 'Petugas Cathlab', user: 'Instalasi Kateterisasi Jantung (Cathlab)', allowedWard: 'CATHLAB' },
  igd_admission: { label: 'Petugas IGD', user: 'Instalasi Gawat Darurat & Admisi', allowedWard: 'IGD' },
  nurse_dahlia: { label: 'Perawat DAHLIA', user: 'Ruang Rawat Inap DAHLIA', allowedWard: 'DAHLIA' },
  dahlia: { label: 'Perawat DAHLIA', user: 'Ruang Rawat Inap DAHLIA', allowedWard: 'DAHLIA' },
  nurse_teratai: { label: 'Perawat TERATAI', user: 'Ruang Rawat Inap TERATAI', allowedWard: 'TERATAI' },
  teratai: { label: 'Perawat TERATAI', user: 'Ruang Rawat Inap TERATAI', allowedWard: 'TERATAI' },
  nurse_icu: { label: 'Perawat ICU', user: 'Instalasi Perawatan Intensif (ICU)', allowedWard: 'ICU' },
  icu: { label: 'Perawat ICU', user: 'Instalasi Perawatan Intensif (ICU)', allowedWard: 'ICU' },
  perawat: { label: 'Perawat Jaga', user: 'Petugas Keperawatan', allowedWard: 'ALL' },
  dokter: { label: 'Dokter Spesialis', user: 'Dokter Penanggung Jawab Pasien (DPJP)', allowedWard: 'ALL' },
  depo_farmasi: { label: 'Depo Farmasi', user: 'Depo Farmasi & Logistik Medik', allowedWard: 'FARMASI' },
  distributor: { label: 'Distributor Rekanan', user: 'Distributor Rekanan Medis', allowedWard: 'NONE' },
  staff: { label: 'Staf Medis', user: 'Staf Operasional', allowedWard: 'ALL' },
  new_account: { label: 'Akun Baru', user: 'Petugas Baru (Wajib Pilih Ruangan)', allowedWard: 'NONE' },
  public_display: { label: 'Display Publik', user: 'Layar Informasi Web RS (Read-Only)', allowedWard: 'NONE' }
};

export function getRoleMeta(roleKey) {
  if (roleKey && ROLE_META[roleKey]) {
    return ROLE_META[roleKey];
  }
  const cleanKey = (roleKey || '').trim().toLowerCase();
  if (ROLE_META[cleanKey]) {
    return ROLE_META[cleanKey];
  }
  if (cleanKey.startsWith('nurse_')) {
    const rawWard = cleanKey.replace('nurse_', '').toUpperCase();
    return {
      label: `Perawat ${rawWard}`,
      user: `Ruang Rawat Inap ${rawWard}`,
      allowedWard: rawWard
    };
  }
  const matchedWard = INITIAL_WARDS_DATA.find(w => w.id.toLowerCase() === cleanKey || w.name.toLowerCase() === cleanKey);
  if (matchedWard) {
    return {
      label: `Perawat ${matchedWard.name}`,
      user: `Ruang Rawat Inap ${matchedWard.name}`,
      allowedWard: matchedWard.id
    };
  }
  const formattedLabel = cleanKey ? (cleanKey.charAt(0).toUpperCase() + cleanKey.slice(1)) : 'Petugas';
  return {
    label: formattedLabel,
    user: `Petugas ${formattedLabel}`,
    allowedWard: 'ALL'
  };
}

export const appState = {
  currentRole: 'admin_yanmed',
  currentTab: 'dashboard',
  currentNip: '199204152020121004',
  isSidebarCollapsed: false,
  isNewAccountLockdown: false
};
