import { appState, ROLE_META, WARDS_DATA } from '../../../state.js';
import { showToast } from '../../../ui/toast.js';
import { updateWardHud, renderSidebarWards } from '../../../ui/navigation.js';
import { getConnectionState, updateBedStatusDb, fetchWardBedsDetailDb } from '../../../supabaseClient.js';
import { openPatientDrawer, calculateAgeFromBirthDate, calculateLengthOfStay } from '../patientDetailDrawer.js';
import {
  COLUMN_DEFINITIONS,
  getWardTableSchema,
  getWardColumnDefinitions,
  calculateTableMinWidth
} from '../schemas/wardTableSchemas.js';
import { openPhonebookModal } from '../phonebookModal.js';
import { lookupPatientByNorm, formatPatientVerificationLine } from '../../../services/bdrsApi.js';
import { escapeHtml } from '../../../ui/sanitize.js';

/**
 * Mengambil daftar seluruh ruangan dari Master Ruangan
 */
export function getMasterRuanganList() {
  if (Array.isArray(WARDS_DATA) && WARDS_DATA.length > 0) {
    return WARDS_DATA.map(w => ({ id: w.id, name: w.name }));
  }
  return [];
}

/**
 * Daftar opsi unit asal / rujukan ("Dari") dari Master Ruangan & Unit RS Soewandhie
 */
export function getMasterAsalUnitList() {
  const masterWards = getMasterRuanganList();
  const unitList = [
    // Unit Gawat Darurat
    'IGD P1',
    'IGD P2',
    'IGD P3',
    'IGD Bedah Cito',
    'IGD Triage',
    'IGD Anak',
    'IGD Kebidanan',
    // Poliklinik Rawat Jalan
    'Poli Penyakit Dalam',
    'Poli Bedah',
    'Poli Jantung',
    'Poli Paru',
    'Poli Anak',
    'Poli Saraf',
    'Poli Kebidanan (Obgyn)',
    'Poli Mata',
    'Poli THT',
    'Poli Kulit & Kelamin',
    'Poli Urologi',
    'Poli Gigi & Mulut',
    'Poli Ortopedi',
    'Poli Jiwa',
    // Unit Penunjang & Khusus
    'Hemodialisa',
    'Cathlab',
    'Kamar Bedah (OK)',
    'VK Bersalin'
  ];

  // Tambahkan semua bangsal rawat inap dari Master Ruangan
  masterWards.forEach(w => {
    const formatted = `Ruang ${w.name}`;
    if (!unitList.includes(formatted)) {
      unitList.push(formatted);
    }
  });

  return unitList;
}

/**
 * Menghasilkan opsi HTML untuk select "Rencana PINRU" dari Master Ruangan
 */
export function renderPinruOptions(currentValue, currentWardId = '') {
  const standardOptions = [
    'Tidak / Tetap',
    'Rencana Pulang (PP)',
    'Rencana Bedah',
    'Rencana Cathlab',
    'Rencana ICU'
  ];

  const masterWards = getMasterRuanganList();
  const pinruWards = [];

  masterWards.forEach(w => {
    const label = `Pindah ${w.name}`;
    if (label !== 'Pindah ICU' && !standardOptions.includes(label)) {
      pinruWards.push({
        value: label,
        label: `Pindah Ruang ${w.name}`,
        wardId: w.id
      });
    }
  });

  let html = `
    <optgroup label="Status Pasien">
      <option value="Tidak / Tetap" ${currentValue === 'Tidak / Tetap' || !currentValue ? 'selected' : ''}>Tidak / Tetap</option>
      <option value="Rencana Pulang (PP)" ${currentValue === 'Rencana Pulang (PP)' ? 'selected' : ''}>Rencana Pulang (PP)</option>
    </optgroup>
    <optgroup label="Rencana Tindakan Medis">
      <option value="Rencana Bedah" ${currentValue === 'Rencana Bedah' ? 'selected' : ''}>Rencana Bedah</option>
      <option value="Rencana Cathlab" ${currentValue === 'Rencana Cathlab' ? 'selected' : ''}>Rencana Cathlab</option>
      <option value="Rencana ICU" ${currentValue === 'Rencana ICU' ? 'selected' : ''}>Rencana ICU</option>
    </optgroup>
    <optgroup label="Pindah Ruangan (Master Ruangan RS)">
  `;

  pinruWards.forEach(pw => {
    const isSelected = currentValue === pw.value;
    html += `<option value="${pw.value}" ${isSelected ? 'selected' : ''}>${pw.label}</option>`;
  });

  html += `</optgroup>`;

  // Jika nilai saat ini tidak ada di daftar opsi standar/master, tetap sertakan agar tidak hilang
  const allKnownValues = [
    ...standardOptions,
    ...pinruWards.map(p => p.value)
  ];
  if (currentValue && !allKnownValues.includes(currentValue)) {
    html += `<optgroup label="Lainnya"><option value="${currentValue}" selected>${currentValue}</option></optgroup>`;
  }

  return html;
}

let activeClassFilter = 'ALL';
let activeViewMode = 'table'; // 'table' | 'grid'
let mobileTableDisplay = 'cards'; // 'cards' | 'scroll'
let patientSearchQuery = '';
let sortColumn = 'no';
let sortDirection = 'asc';
const syncedWards = new Set();

function getSortIcon(colKey) {
  if (sortColumn === colKey) {
    return sortDirection === 'asc'
      ? `<svg class="w-3 h-3 text-blue-600 shrink-0 ml-1 inline-block" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 15l7-7 7 7"/></svg>`
      : `<svg class="w-3 h-3 text-blue-600 shrink-0 ml-1 inline-block" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7"/></svg>`;
  }
  return `<svg class="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100 group-hover:text-blue-600 shrink-0 ml-1 inline-block transition" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4"/></svg>`;
}

function getTodayDateStr() {
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = now.getFullYear();
  return `${d}/${m}/${y}`;
}

function getNowDateTimeStr() {
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = now.getFullYear();
  const h = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const s = String(now.getSeconds()).padStart(2, '0');
  return `${d}/${m}/${y} ${h}:${min}:${s}`;
}

// Opsi Skema Pembiayaan Standar RSUD Dr. M. Soewandhie Surabaya
export const PEMBIAYAAN_OPTIONS = [
  'Umum',
  'PBI',
  'NPBI 1',
  'NPBI 2',
  'NPBI 3',
  'JKK',
  'Asuransi Lain',
  'Piutang'
];

// Kumpulan data sampel awal pasien RSUD Dr. M. Soewandhie Surabaya
const PATIENT_SAMPLES = [
  { norm: '01-24-89', name: 'Ny. Siti Aminah', age: '58 Th', diag: 'Dyspepsia Syndrome + HT Gr. II', tglMrs: '25/11/2026', lama: '4 Hari', pembiayaan: 'PBI', dari: 'IGD P1', pinru: 'Tidak / Tetap', penerima: 'Ns. Siti Rahayu, S.Kep', admisi: 'Ahmad Fauzi', jam: '25/11/2026 08:30:00', asal: 'IGD Triage Bed K1' },
  { norm: '02-18-45', name: 'Tn. Bambang Sutrisno', age: '62 Th', diag: 'DM Tipe 2 + Ulkus Pedis Dextra', tglMrs: '24/11/2026', lama: '5 Hari', pembiayaan: 'NPBI 1', dari: 'Poli Bedah', pinru: 'Rencana Bedah', penerima: 'Ns. Budi Santoso', admisi: 'Rina Andriani', jam: '24/11/2026 10:15:00', asal: 'Poli Bedah Umum' },
  { norm: '01-92-33', name: 'Ny. Sri Wahyuni', age: '47 Th', diag: 'Pneumonia Komuniti + PPOK Eksaserbasi', tglMrs: '26/11/2026', lama: '3 Hari', pembiayaan: 'PBI', dari: 'IGD P2', pinru: 'Tidak / Tetap', penerima: 'Ns. Ratna Dewi', admisi: 'Hadi Kusuma', jam: '26/11/2026 13:45:00', asal: 'IGD Triage Bed K4' },
  { norm: '03-55-71', name: 'Tn. M. Sholeh', age: '54 Th', diag: 'Post Laparatomi Appendisitis Perforasi H-2', tglMrs: '26/11/2026', lama: '3 Hari', pembiayaan: 'NPBI 2', dari: 'IGD P1', pinru: 'Tidak / Tetap', penerima: 'Ns. Dian Anggraeni', admisi: 'Ahmad Fauzi', jam: '26/11/2026 19:20:00', asal: 'IGD Bedah Cito' },
  { norm: '02-88-14', name: 'Ny. Kartini', age: '71 Th', diag: 'CVA Infark Trombotik + Afasia Motorik', tglMrs: '25/11/2026', lama: '4 Hari', pembiayaan: 'PBI', dari: 'IGD P1', pinru: 'Rencana Teratai', penerima: 'Ns. Siti Rahayu', admisi: 'Dewi Sartika', jam: '25/11/2026 06:10:00', asal: 'IGD Triage Bed K2' },
  { norm: '04-12-67', name: 'Tn. Agus Prasetyo', age: '39 Th', diag: 'Gagal Jantung Kongestif (CHF NYHA III)', tglMrs: '27/11/2026', lama: '2 Hari', pembiayaan: 'NPBI 1', dari: 'Poli Jantung', pinru: 'Rencana Cathlab', penerima: 'Ns. Budi Santoso', admisi: 'Rina Andriani', jam: '27/11/2026 11:00:00', asal: 'Poli Spesialis Jantung' },
  { norm: '01-77-90', name: 'Ny. Indah Lestari', age: '33 Th', diag: 'Demam Berdarah Dengue (DBD Gr. II)', tglMrs: '27/11/2026', lama: '2 Hari', pembiayaan: 'PBI', dari: 'IGD P2', pinru: 'Tidak / Tetap', penerima: 'Ns. Ratna Dewi', admisi: 'Hadi Kusuma', jam: '27/11/2026 16:30:00', asal: 'IGD Triage Bed K7' },
  { norm: '03-44-25', name: 'Tn. Eko Wahyudi', age: '66 Th', diag: 'CKD Stage V on HD Reguler + Anemia', tglMrs: '25/11/2026', lama: '4 Hari', pembiayaan: 'PBI', dari: 'Hemodialisa', pinru: 'Tidak / Tetap', penerima: 'Ns. Dian Anggraeni', admisi: 'Ahmad Fauzi', jam: '25/11/2026 14:00:00', asal: 'Unit Hemodialisa' },
  { norm: '02-39-81', name: 'Ny. Endang Susilowati', age: '51 Th', diag: 'Gastritis Erosif Kronik + Melena', tglMrs: '26/11/2026', lama: '3 Hari', pembiayaan: 'Umum', dari: 'Poli Dalam', pinru: 'Rencana Pulang (PP)', penerima: 'Ns. Siti Rahayu', admisi: 'Dewi Sartika', jam: '26/11/2026 09:20:00', asal: 'Poli Penyakit Dalam' },
  { norm: '01-65-42', name: 'Tn. Achmad Rizal', age: '43 Th', diag: 'Fraktur Cruris Dextra Post Pasang Gips', tglMrs: '27/11/2026', lama: '2 Hari', pembiayaan: 'JKK', dari: 'IGD P2', pinru: 'Tidak / Tetap', penerima: 'Ns. Budi Santoso', admisi: 'Rina Andriani', jam: '27/11/2026 18:40:00', asal: 'IGD Triage Bed K9' },
  { norm: '04-80-19', name: 'Ny. Suparni', age: '64 Th', diag: 'Vertigo Perifer Akut + HT Emergensi', tglMrs: '28/11/2026', lama: '1 Hari', pembiayaan: 'NPBI 3', dari: 'IGD P1', pinru: 'Tidak / Tetap', penerima: 'Ns. Ratna Dewi', admisi: 'Hadi Kusuma', jam: '28/11/2026 05:30:00', asal: 'IGD Triage Bed K3' },
  { norm: '02-73-58', name: 'Tn. Joko Widodo', age: '59 Th', diag: 'BPH Retensi Urin Post Kateterisasi', tglMrs: '27/11/2026', lama: '2 Hari', pembiayaan: 'PBI', dari: 'Poli Urologi', pinru: 'Rencana Pulang (PP)', penerima: 'Ns. Dian Anggraeni', admisi: 'Ahmad Fauzi', jam: '27/11/2026 10:50:00', asal: 'Poli Spesialis Urologi' },
  { norm: '03-91-24', name: 'Ny. Mariani', age: '38 Th', diag: 'Kista Ovarium Terpuntir Post Laparoskopi', tglMrs: '26/11/2026', lama: '3 Hari', pembiayaan: 'Asuransi Lain', dari: 'Poli Kandungan', pinru: 'Tidak / Tetap', penerima: 'Ns. Siti Rahayu', admisi: 'Dewi Sartika', jam: '26/11/2026 12:15:00', asal: 'Poli Kandungan' },
  { norm: '01-84-63', name: 'Tn. Sugeng Riyadi', age: '52 Th', diag: 'Kolesistitis Akut Kalkulosa', tglMrs: '27/11/2026', lama: '2 Hari', pembiayaan: 'Piutang', dari: 'IGD P2', pinru: 'Rencana Operasi', penerima: 'Ns. Budi Santoso', admisi: 'Rina Andriani', jam: '27/11/2026 20:10:00', asal: 'IGD Triage Bed K8' },
  { norm: '04-26-95', name: 'Ny. Wulandari', age: '29 Th', diag: 'GEA Akut Dehidrasi Sedang', tglMrs: '28/11/2026', lama: '1 Hari', pembiayaan: 'Umum', dari: 'IGD P2', pinru: 'Tidak / Tetap', penerima: 'Ns. Ratna Dewi', admisi: 'Hadi Kusuma', jam: '28/11/2026 02:40:00', asal: 'IGD Triage Bed K5' },
  { norm: '02-50-37', name: 'Tn. Hendra Gunawan', age: '60 Th', diag: 'Hepatitis Akut + Ikterus Obstruktif', tglMrs: '25/11/2026', lama: '4 Hari', pembiayaan: 'PBI', dari: 'Poli Dalam', pinru: 'Tidak / Tetap', penerima: 'Ns. Dian Anggraeni', admisi: 'Ahmad Fauzi', jam: '25/11/2026 15:30:00', asal: 'Poli Penyakit Dalam' }
];

const INDEN_SAMPLES = [
  { norm: '05-11-82', name: 'Tn. Hendra Wijaya', age: '48 Th', diag: 'Obs Penurunan Kesadaran susp Ensefalopati', pembiayaan: 'PBI', dari: 'IGD Triage P1', pinru: 'Inden Bangsal', penerima: 'Ns. Siti Rahayu', admisi: 'Ahmad Fauzi', jam: '28/11/2026 09:15:00', asal: 'IGD Triage Bed K2' },
  { norm: '05-23-40', name: 'Ny. Kusmawati', age: '53 Th', diag: 'Hematemesis Melena ec Sirosis Hepatis', pembiayaan: 'NPBI 2', dari: 'IGD Triage P1', pinru: 'Inden Bangsal', penerima: 'Ns. Budi Santoso', admisi: 'Rina Andriani', jam: '28/11/2026 10:20:00', asal: 'IGD Triage Bed K4' },
  { norm: '05-39-16', name: 'An. Alkhalifi', age: '12 Th', diag: 'Anemia Gravis susp Thalasemia', pembiayaan: 'NPBI 1', dari: 'IGD Triage P2', pinru: 'Inden Bangsal', penerima: 'Ns. Ratna Dewi', admisi: 'Hadi Kusuma', jam: '28/11/2026 11:05:00', asal: 'IGD Triage Bed K3' },
  { norm: '05-47-92', name: 'Tn. Rudi Hartono', age: '61 Th', diag: 'STEMI Inferior Post Trombolisis', pembiayaan: 'JKK', dari: 'IGD Triage P1', pinru: 'Inden Bangsal', penerima: 'Ns. Dian Anggraeni', admisi: 'Dewi Sartika', jam: '28/11/2026 12:00:00', asal: 'IGD Triage Bed K6' }
];

// Katalog Definisi Tempat Tidur Riil per Bangsal (RSUD Dr. M. Soewandhie)
export const WARD_SPECIFIC_BEDS = {
  DAHLIA: [
    // Kamar 601 - 608: KLS 1 DWS (16 Bed)
    { room: '601', bedCode: '601 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '601', bedCode: '601 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '602', bedCode: '602 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '602', bedCode: '602 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '603', bedCode: '603 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '603', bedCode: '603 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '604', bedCode: '604 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '604', bedCode: '604 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '605', bedCode: '605 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '605', bedCode: '605 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '606', bedCode: '606 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '606', bedCode: '606 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '607', bedCode: '607 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '607', bedCode: '607 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '608', bedCode: '608 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '608', bedCode: '608 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },

    // Kamar 609 - 611: KLS 1 ANAK (6 Bed)
    { room: '609', bedCode: '609 A', classType: 'KLS 1 ANAK', classLabel: 'KLS 1 Anak', bedClass: 'KL1_ANAK' },
    { room: '609', bedCode: '609 B', classType: 'KLS 1 ANAK', classLabel: 'KLS 1 Anak', bedClass: 'KL1_ANAK' },
    { room: '610', bedCode: '610 A', classType: 'KLS 1 ANAK', classLabel: 'KLS 1 Anak', bedClass: 'KL1_ANAK' },
    { room: '610', bedCode: '610 B', classType: 'KLS 1 ANAK', classLabel: 'KLS 1 Anak', bedClass: 'KL1_ANAK' },
    { room: '611', bedCode: '611 A', classType: 'KLS 1 ANAK', classLabel: 'KLS 1 Anak', bedClass: 'KL1_ANAK' },
    { room: '611', bedCode: '611 B', classType: 'KLS 1 ANAK', classLabel: 'KLS 1 Anak', bedClass: 'KL1_ANAK' },

    // Kamar 612 - 620: KLS 1 DWS (18 Bed)
    { room: '612', bedCode: '612 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '612', bedCode: '612 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '613', bedCode: '613 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '613', bedCode: '613 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '614', bedCode: '614 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '614', bedCode: '614 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '615', bedCode: '615 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '615', bedCode: '615 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '616', bedCode: '616 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '616', bedCode: '616 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '617', bedCode: '617 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '617', bedCode: '617 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '618', bedCode: '618 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '618', bedCode: '618 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '619', bedCode: '619 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '619', bedCode: '619 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '620', bedCode: '620 A', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },
    { room: '620', bedCode: '620 B', classType: 'KLS 1 DWS', classLabel: 'KLS 1 Dewasa', bedClass: 'KL1_DWS' },

    // Kamar 621 - 622: VVIP (2 Bed)
    { room: '621', bedCode: '621', classType: 'VVIP', classLabel: 'VVIP', bedClass: 'VVIP' },
    { room: '622', bedCode: '622', classType: 'VVIP', classLabel: 'VVIP', bedClass: 'VVIP' }
  ]
};

// In-Memory Reactive Store untuk data tempat tidur & pasien bangsal
const WARD_BED_RECORDS = {};

/**
 * Mengambil atau menginisialisasi rekam data tempat tidur per ruangan
 */
function getWardBedRecords(ward) {
  if (!WARD_BED_RECORDS[ward.id]) {
    WARD_BED_RECORDS[ward.id] = {};
    const specificBeds = WARD_SPECIFIC_BEDS[ward.id];

    if (specificBeds && specificBeds.length > 0) {
      ward.total = specificBeds.length;
      specificBeds.forEach((spec, idx) => {
        const no = idx + 1;
        const bedCode = spec.bedCode;
        const bedClass = spec.bedClass;
        const classLabel = spec.classLabel;

        let status = 'Tersedia';
        let p = {
          norm: '',
          name: '',
          age: '',
          tglLahir: '',
          jk: 'Laki-laki',
          diag: '',
          tglMrs: '',
          lama: '',
          pembiayaan: 'PBI',
          dari: '',
          pinru: 'Tidak / Tetap',
          penerima: '',
          admisi: '',
          jam: '00:00:00',
          asal: ''
        };

        const targetOccupied = ward.occupied || 28;
        const targetInden = ward.inden || 4;

        if (no <= targetOccupied) {
          const sample = PATIENT_SAMPLES[(no - 1) % PATIENT_SAMPLES.length];
          status = no % 7 === 0 ? 'Rencana PP' : 'Terisi';
          p = {
            norm: sample.norm,
            name: sample.name,
            age: sample.age,
            tglLahir: sample.tglLahir || '',
            jk: sample.jk || (sample.name.startsWith('Ny.') ? 'Perempuan' : 'Laki-laki'),
            diag: sample.diag,
            tglMrs: sample.tglMrs,
            lama: sample.lama,
            pembiayaan: sample.pembiayaan,
            dari: sample.dari,
            pinru: no % 7 === 0 ? 'Rencana Pulang (PP)' : sample.pinru,
            penerima: sample.penerima,
            admisi: sample.admisi,
            jam: sample.jam,
            asal: sample.asal
          };
        } else if (no <= targetOccupied + targetInden) {
          const indIdx = (no - targetOccupied - 1) % INDEN_SAMPLES.length;
          const ind = INDEN_SAMPLES[indIdx];
          status = 'Inden IGD';
          p = {
            norm: ind.norm,
            name: ind.name,
            age: ind.age,
            tglLahir: ind.tglLahir || '',
            jk: ind.jk || (ind.name.startsWith('Ny.') ? 'Perempuan' : 'Laki-laki'),
            diag: ind.diag,
            tglMrs: '28/11/2026',
            lama: 'Pro MRS',
            pembiayaan: ind.pembiayaan,
            dari: ind.dari,
            pinru: ind.pinru,
            penerima: ind.penerima,
            admisi: ind.admisi,
            jam: ind.jam,
            asal: ind.asal
          };
        }

        WARD_BED_RECORDS[ward.id][bedCode] = {
          no,
          bedCode,
          room: spec.room,
          classLabel,
          bedClass,
          status,
          ...p
        };
      });
    } else {
      for (let i = 1; i <= ward.total; i++) {
        const bedCode = `${ward.id}-${String(i).padStart(2, '0')}`;
        let bedClass = 'KL3';
        let classLabel = 'Kelas 3';
        if (i <= Math.max(1, Math.floor(ward.total * 0.1))) {
          bedClass = 'VIP';
          classLabel = 'VIP';
        } else if (i <= Math.floor(ward.total * 0.35)) {
          bedClass = 'KL1';
          classLabel = 'Kelas 1';
        } else if (i <= Math.floor(ward.total * 0.65)) {
          bedClass = 'KL2';
          classLabel = 'Kelas 2';
        }

        let status = 'Tersedia';
        let p = {
          norm: '',
          name: '',
          age: '',
          tglLahir: '',
          jk: 'Laki-laki',
          diag: '',
          tglMrs: '',
          lama: '',
          pembiayaan: 'PBI',
          dari: '',
          pinru: 'Tidak / Tetap',
          penerima: '',
          admisi: '',
          jam: '00:00:00',
          asal: ''
        };

        if (i <= ward.occupied) {
          const sample = PATIENT_SAMPLES[(i - 1) % PATIENT_SAMPLES.length];
          status = i % 7 === 0 ? 'Rencana PP' : 'Terisi';
          p = {
            norm: sample.norm,
            name: sample.name,
            age: sample.age,
            tglLahir: sample.tglLahir || '',
            jk: sample.jk || (sample.name.startsWith('Ny.') ? 'Perempuan' : 'Laki-laki'),
            diag: sample.diag,
            tglMrs: sample.tglMrs,
            lama: sample.lama,
            pembiayaan: sample.pembiayaan,
            dari: sample.dari,
            pinru: i % 7 === 0 ? 'Rencana Pulang (PP)' : sample.pinru,
            penerima: sample.penerima,
            admisi: sample.admisi,
            jam: sample.jam,
            asal: sample.asal
          };
        } else if (i <= ward.occupied + ward.inden) {
          const indIdx = (i - ward.occupied - 1) % INDEN_SAMPLES.length;
          const ind = INDEN_SAMPLES[indIdx];
          status = 'Inden IGD';
          p = {
            norm: ind.norm,
            name: ind.name,
            age: ind.age,
            tglLahir: ind.tglLahir || '',
            jk: ind.jk || (ind.name.startsWith('Ny.') ? 'Perempuan' : 'Laki-laki'),
            diag: ind.diag,
            tglMrs: '28/11/2026',
            lama: 'Pro MRS',
            pembiayaan: ind.pembiayaan,
            dari: ind.dari,
            pinru: ind.pinru,
            penerima: ind.penerima,
            admisi: ind.admisi,
            jam: ind.jam,
            asal: ind.asal
          };
        }

        WARD_BED_RECORDS[ward.id][bedCode] = {
          no: i,
          bedCode,
          classLabel,
          bedClass,
          status,
          ...p
        };
      }
    }
  }
  return WARD_BED_RECORDS[ward.id];
}

/**
 * Hitung ulang statistik keterisian bed bangsal
 */
function recalculateWardCounts(ward) {
  const beds = Object.values(WARD_BED_RECORDS[ward.id] || {});
  ward.total = beds.length;
  ward.occupied = beds.filter(b => b.status === 'Terisi' || b.status === 'Rencana PP').length;
  ward.inden = beds.filter(b => b.status === 'Inden IGD').length;
  ward.available = Math.max(0, ward.total - ward.occupied - ward.inden);
}

const ADD_PATIENT_MODAL_ID = 'ward-add-patient-modal';
let activeAddPatientWard = null;
let activeAddPatientOnSave = null;

function handleAddPatientModalKey(e) {
  if (e.key === 'Escape') {
    closeAddPatientModal();
  }
}

/**
 * Buka Modal Popup Formulir Input Pasien Baru berdasarkan kolom tabel
 */
export function openAddPatientModal(ward, preselectedBedCode = null, canEdit = true, onSave = null) {
  activeAddPatientWard = ward;
  activeAddPatientOnSave = onSave;

  let modal = document.getElementById(ADD_PATIENT_MODAL_ID);
  if (!modal) {
    modal = document.createElement('div');
    modal.id = ADD_PATIENT_MODAL_ID;
    document.body.appendChild(modal);
  }

  modal.className = 'fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs transition-opacity duration-200';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');

  const records = getWardBedRecords(ward);
  const bedList = Object.values(records);
  const todayDate = getTodayDateStr();
  const nowDateTime = getNowDateTimeStr();

  // Skema dinamis kolom ruangan aktif
  const activeColKeys = getWardTableSchema(ward.id, ward.category);
  const standardModalKeys = ['no', 'bedCode', 'norm', 'status', 'name', 'tglLahir', 'age', 'jk', 'diag', 'tglMrs', 'lama', 'pembiayaan', 'dari', 'pinru', 'penerima', 'admisi', 'jam', 'asal'];
  const extraColKeys = activeColKeys.filter(k => !standardModalKeys.includes(k));

  let extraFieldsHtml = '';
  if (extraColKeys.length > 0) {
    const fields = extraColKeys.map(k => {
      const col = COLUMN_DEFINITIONS[k];
      if (!col) return '';
      if (col.type === 'select_ventilator' || col.type === 'select_custom') {
        const opts = col.options || [];
        return `
          <div>
            <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              ${col.label}
            </label>
            <select id="modal-inp-${col.key}" data-modal-field="${col.key}" class="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition cursor-pointer outline-none">
              <option value="">— Pilih ${col.label} —</option>
              ${opts.map(o => `<option value="${o}">${o}</option>`).join('')}
            </select>
          </div>
        `;
      }
      return `
        <div>
          <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
            ${col.label}
          </label>
          <input type="text" id="modal-inp-${col.key}" data-modal-field="${col.key}" placeholder="${col.placeholder || col.label}..." class="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition outline-none" />
        </div>
      `;
    }).join('');

    extraFieldsHtml = `
      <div class="sm:col-span-2 lg:col-span-4 border-t border-slate-200/90 pt-3 mt-1">
        <div class="flex items-center gap-2 mb-2.5">
          <span class="w-2 h-2 rounded-full bg-blue-600"></span>
          <span class="text-[11px] font-bold text-slate-800 uppercase tracking-wider">Parameter Khusus Ruang ${ward.name}</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          ${fields}
        </div>
      </div>
    `;
  }

  // Susun daftar bed: urutkan bed Tersedia di posisi teratas sebagai rekomendasi
  const sortedBeds = [...bedList].sort((a, b) => {
    if (a.status === 'Tersedia' && b.status !== 'Tersedia') return -1;
    if (a.status !== 'Tersedia' && b.status === 'Tersedia') return 1;
    return a.no - b.no;
  });

  const selectedBed = preselectedBedCode || (sortedBeds.find(b => b.status === 'Tersedia')?.bedCode || sortedBeds[0]?.bedCode);

  const bedOptionsHtml = sortedBeds.map(b => {
    const isAvail = b.status === 'Tersedia';
    const tag = isAvail ? '🟢 [Tersedia / Siap Pakai]' : `🔴 [${b.status}] ${b.name || 'Terisi'}`;
    const isSelected = b.bedCode === selectedBed;
    return `<option value="${b.bedCode}" ${isSelected ? 'selected' : ''}>${b.bedCode} (${b.classLabel}) — ${tag}</option>`;
  }).join('');

  modal.innerHTML = `
    <!-- Dialog Box Utama -->
    <div class="pointer-events-auto flex flex-col w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl font-sans text-slate-800">
      
      <!-- 1. Header Gradient Gelap -->
      <div class="shrink-0 border-b px-4 py-3 border-white/10 bg-gradient-to-r from-[#1B2B44] to-[#2D4A6E] text-white flex items-center justify-between gap-3 shadow-[0_1px_0_rgba(255,255,255,0.08)_inset]">
        <div class="flex items-center gap-2 min-w-0">
          <span class="p-1.5 rounded-lg bg-blue-500/20 border border-blue-400/30 text-blue-200 shrink-0">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4"/></svg>
          </span>
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <h3 class="text-sm font-bold text-white tracking-tight">Form Input Pasien Admisi / Rawat Inap</h3>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white/15 text-slate-200 border border-white/10 hidden sm:inline-block">
                Ruangan: ${ward.name}
              </span>
            </div>
            <p class="text-[11px] text-slate-300 truncate">Input data rekam medis pasien sesuai kolom tabel untuk penempatan kamar</p>
          </div>
        </div>

        <button type="button" id="btn-close-patient-modal" class="shrink-0 rounded-lg border border-white/20 bg-white/10 p-1.5 text-slate-200 hover:border-white/35 hover:bg-white/20 hover:text-white transition cursor-pointer" title="Tutup Modal (Esc)">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
        </button>
      </div>

      <!-- 2. Formulir Scrollable -->
      <form id="form-modal-patient" class="flex flex-col min-h-0 flex-1 overflow-hidden">
        <div class="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-slate-50/70">
          <div class="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs space-y-4">
            
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <!-- 1. No. Kamar / Bed (Pilih Bed) -->
              <div class="sm:col-span-2">
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  1. No. Kamar / Tempat Tidur <span class="text-rose-500">*</span>
                </label>
                <select id="modal-inp-bed" class="w-full px-3 py-2 text-xs font-bold rounded-xl border border-blue-300 bg-blue-50/40 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-blue-900 transition cursor-pointer outline-none shadow-2xs">
                  ${bedOptionsHtml}
                </select>
              </div>

              <!-- 2. No. RM -->
              <div>
                <div class="flex items-center justify-between mb-1">
                  <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    2. No. RM <span class="text-rose-500">*</span>
                  </label>
                  <button type="button" id="btn-generate-rm" class="text-[10px] text-slate-500 hover:text-blue-700 font-bold hover:underline cursor-pointer" title="Buat No. RM acak">+ Auto RM</button>
                </div>
                <div class="flex items-center gap-1.5">
                  <input type="text" id="modal-inp-norm" placeholder="Contoh: 919759" class="min-w-0 flex-1 px-3 py-2 text-xs font-mono font-bold rounded-lg border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-blue-900 transition outline-none" />
                  <button type="button" id="btn-modal-lookup-bdrs" class="shrink-0 px-2.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold text-[11px] transition cursor-pointer flex items-center gap-1" title="Cari data pasien dari SIMRS/BDRS RSUD">
                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
                    <span>SIMRS</span>
                  </button>
                </div>
              </div>

              <!-- 15. Status Keterisian Bed -->
              <div>
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  15. Status Keterisian Bed
                </label>
                <select id="modal-inp-status" class="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition cursor-pointer outline-none">
                  <option value="Terisi">Terisi (Aktif Dirawat)</option>
                  <option value="Inden IGD">Inden IGD</option>
                  <option value="Rencana PP">Rencana Pulang (PP)</option>
                </select>
              </div>

              <!-- 3. Nama Lengkap Pasien -->
              <div class="sm:col-span-2">
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  3. Nama Lengkap Pasien <span class="text-rose-500">*</span>
                </label>
                <input type="text" id="modal-inp-name" placeholder="Nama lengkap sesuai identitas KTP/BPJS..." class="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-900 transition outline-none" />
              </div>

              <!-- Strip Verifikasi Identitas SIMRS/BDRS -->
              <div id="modal-bdrs-status" class="hidden sm:col-span-2 lg:col-span-4 rounded-lg border px-3 py-2 text-[11px] font-medium"></div>

              <!-- Tanggal Lahir (Bisa Paste, Otomatis Mengisi Usia) -->
              <div>
                <div class="flex items-center justify-between mb-1">
                  <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    Tanggal Lahir
                  </label>
                  <span class="text-[9px] text-blue-600 font-bold">(Bisa Paste)</span>
                </div>
                <input type="text" id="modal-inp-tgl-lahir" placeholder="DD/MM/YYYY" class="w-full px-3 py-2 text-xs font-mono font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition outline-none" />
              </div>

              <!-- 4. Usia / Umur (Readonly / Auto dari Tanggal Lahir) -->
              <div>
                <div class="flex items-center justify-between mb-1">
                  <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    4. Usia / Umur
                  </label>
                  <span class="text-[9px] text-emerald-600 font-bold">Auto</span>
                </div>
                <input type="text" id="modal-inp-age" readonly placeholder="Otomatis dari Tgl Lahir" class="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 bg-slate-100 text-slate-600 cursor-not-allowed outline-none select-none" />
              </div>

              <!-- Jenis Kelamin -->
              <div>
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Jenis Kelamin
                </label>
                <select id="modal-inp-jk" class="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition cursor-pointer outline-none">
                  <option value="Laki-laki">Laki-laki (L)</option>
                  <option value="Perempuan">Perempuan (P)</option>
                </select>
              </div>

              <!-- 5. Diagnosa Medis -->
              <div class="sm:col-span-2 lg:col-span-3">
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  5. Diagnosa Medis <span class="text-rose-500">*</span>
                </label>
                <input type="text" id="modal-inp-diag" placeholder="Contoh: Dyspepsia Syndrome + HT Gr. II" class="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition outline-none" />
              </div>

              <!-- 6. Tanggal MRS -->
              <div>
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  6. Tanggal MRS
                </label>
                <input type="text" id="modal-inp-tgl-mrs" value="${todayDate}" placeholder="DD/MM/YYYY" class="w-full px-3 py-2 text-xs font-mono font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition outline-none" />
              </div>

              <!-- 7. Lama MRS -->
              <div>
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  7. Lama MRS
                </label>
                <input type="text" id="modal-inp-lama" value="1 Hari" placeholder="Contoh: 1 Hari" class="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition outline-none" />
              </div>

              <!-- 8. Pembiayaan -->
              <div>
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  8. Pembiayaan
                </label>
                <select id="modal-inp-pembiayaan" class="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition cursor-pointer outline-none">
                  <option value="Umum">Umum</option>
                  <option value="PBI" selected>PBI</option>
                  <option value="NPBI 1">NPBI 1</option>
                  <option value="NPBI 2">NPBI 2</option>
                  <option value="NPBI 3">NPBI 3</option>
                  <option value="JKK">JKK</option>
                  <option value="Asuransi Lain">Asuransi Lain</option>
                  <option value="Piutang">Piutang</option>
                </select>
              </div>

              <!-- 9. Dari (Unit Asal Autofill dari Master Ruangan) -->
              <div>
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  9. Dari (Unit Asal)
                </label>
                <input type="text" id="modal-inp-dari" list="modal-master-ruangan-dari-options" value="IGD P1" placeholder="Pilih / ketik asal unit..." class="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition outline-none" autocomplete="off" />
                <datalist id="modal-master-ruangan-dari-options">
                  ${getMasterAsalUnitList().map(u => `<option value="${u}"></option>`).join('')}
                </datalist>
              </div>

              <!-- 10. Rencana PINRU (Autofill dari Master Ruangan) -->
              <div>
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  10. Rencana PINRU
                </label>
                <select id="modal-inp-pinru" class="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition cursor-pointer outline-none">
                  ${renderPinruOptions('Tidak / Tetap', ward.id)}
                </select>
              </div>

              <!-- 11. Penerima Inden -->
              <div>
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  11. Penerima Inden
                </label>
                <input type="text" id="modal-inp-penerima" placeholder="Nama perawat penerima..." class="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition outline-none" />
              </div>

              <!-- 12. Petugas ADMISI -->
              <div>
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  12. Petugas ADMISI
                </label>
                <input type="text" id="modal-inp-admisi" placeholder="Nama petugas admisi..." class="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition outline-none" />
              </div>

              <!-- 13. Tanggal dan Jam 0:0:0 -->
              <div>
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  13. Tanggal &amp; Jam Admisi
                </label>
                <input type="text" id="modal-inp-jam" value="${nowDateTime}" placeholder="DD/MM/YYYY HH:mm:ss" class="w-full px-3 py-2 text-xs font-mono font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition outline-none" />
              </div>

              <!-- 14. Asal Inden -->
              <div class="sm:col-span-2 lg:col-span-4">
                <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                  14. Asal Inden Spesifik
                </label>
                <input type="text" id="modal-inp-asal" placeholder="Contoh: IGD Triage Bed K1 / Poli Spesialis Rawat Jalan" class="w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 text-slate-800 transition outline-none" />
              </div>

              ${extraFieldsHtml}
            </div>

          </div>
        </div>

        <!-- 3. Footer Action Buttons -->
        <div class="shrink-0 px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <span class="text-[11px] text-slate-500 font-medium">
            Data tersimpan otomatis &amp; tersinkron langsung ke baris tabel bed.
          </span>
          <div class="flex items-center gap-2">
            <button type="button" id="btn-modal-reset" class="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition cursor-pointer">
              Reset Form
            </button>
            <button type="button" id="btn-modal-cancel" class="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-bold text-xs transition cursor-pointer">
              Batal
            </button>
            <button type="submit" class="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs transition shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>
              Simpan Pasien ke Bed
            </button>
          </div>
        </div>
      </form>
    </div>
  `;

  bindAddPatientModalEvents(modal, ward, selectedBed);
  window.addEventListener('keydown', handleAddPatientModalKey);
}

export function closeAddPatientModal() {
  const modal = document.getElementById(ADD_PATIENT_MODAL_ID);
  if (modal) {
    modal.className = 'hidden';
    modal.innerHTML = '';
  }
  window.removeEventListener('keydown', handleAddPatientModalKey);
  activeAddPatientWard = null;
  activeAddPatientOnSave = null;
}

/**
 * Hubungkan event listeners untuk Modal Popup Input Pasien
 */
function bindAddPatientModalEvents(modal, ward, initialBedCode) {
  const form = modal.querySelector('#form-modal-patient');
  if (!form) return;

  const populateBedData = (bedCode) => {
    const records = getWardBedRecords(ward);
    const r = records[bedCode];
    if (r && r.status !== 'Tersedia' && r.name) {
      form.querySelector('#modal-inp-norm').value = r.norm || '';
      form.querySelector('#modal-inp-name').value = r.name || '';
      form.querySelector('#modal-inp-tgl-lahir').value = r.tglLahir || '';
      form.querySelector('#modal-inp-age').value = r.age || '';
      form.querySelector('#modal-inp-jk').value = r.jk || 'Laki-laki';
      form.querySelector('#modal-inp-diag').value = r.diag || '';
      form.querySelector('#modal-inp-tgl-mrs').value = r.tglMrs || getTodayDateStr();
      form.querySelector('#modal-inp-lama').value = r.lama || '1 Hari';
      form.querySelector('#modal-inp-pembiayaan').value = r.pembiayaan || 'PBI';
      form.querySelector('#modal-inp-dari').value = r.dari || 'IGD P1';
      form.querySelector('#modal-inp-pinru').value = r.pinru || 'Tidak / Tetap';
      form.querySelector('#modal-inp-penerima').value = r.penerima || '';
      form.querySelector('#modal-inp-admisi').value = r.admisi || '';
      form.querySelector('#modal-inp-jam').value = r.jam || getNowDateTimeStr();
      form.querySelector('#modal-inp-asal').value = r.asal || '';
      form.querySelector('#modal-inp-status').value = r.status || 'Terisi';

      // Isi kolom parameter khusus ruangan jika ada
      form.querySelectorAll('[data-modal-field]').forEach(el => {
        const k = el.dataset.modalField;
        el.value = (r && r[k]) || '';
      });
    } else {
      form.querySelector('#modal-inp-norm').value = '';
      form.querySelector('#modal-inp-name').value = '';
      form.querySelector('#modal-inp-tgl-lahir').value = '';
      form.querySelector('#modal-inp-age').value = '';
      form.querySelector('#modal-inp-jk').value = 'Laki-laki';
      form.querySelector('#modal-inp-diag').value = '';
      form.querySelector('#modal-inp-status').value = 'Terisi';

      // Kosongkan kolom parameter khusus ruangan jika ada
      form.querySelectorAll('[data-modal-field]').forEach(el => {
        el.value = '';
      });
    }
  };

  // Inisialisasi awal bed terpilih
  if (initialBedCode) {
    populateBedData(initialBedCode);
  }

  // Auto-hitung Usia saat Tanggal Lahir diketik atau di-paste
  const tglLahirInp = form.querySelector('#modal-inp-tgl-lahir');
  const ageInp = form.querySelector('#modal-inp-age');

  const syncAgeFromTglLahir = (rawVal) => {
    const parsed = calculateAgeFromBirthDate(rawVal);
    if (parsed) {
      if (ageInp) ageInp.value = parsed.ageText;
    }
  };

  tglLahirInp?.addEventListener('input', (e) => {
    syncAgeFromTglLahir(e.target.value);
  });

  tglLahirInp?.addEventListener('paste', () => {
    setTimeout(() => {
      if (tglLahirInp) {
        const parsed = calculateAgeFromBirthDate(tglLahirInp.value);
        if (parsed) {
          tglLahirInp.value = parsed.display;
          if (ageInp) ageInp.value = parsed.ageText;
          showToast(`Usia otomatis terisi: ${parsed.ageText}`, 'info');
        }
      }
    }, 10);
  });

  // Tombol Tutup & Batal
  modal.querySelector('#btn-close-patient-modal')?.addEventListener('click', closeAddPatientModal);
  modal.querySelector('#btn-modal-cancel')?.addEventListener('click', closeAddPatientModal);

  // Klik backdrop luar untuk menutup
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeAddPatientModal();
    }
  });

  // Tombol Auto Generate No. RM
  modal.querySelector('#btn-generate-rm')?.addEventListener('click', () => {
    const generated = `02-${Math.floor(10 + Math.random() * 89)}-${Math.floor(10 + Math.random() * 89)}`;
    const normInp = form.querySelector('#modal-inp-norm');
    if (normInp) normInp.value = generated;
    showToast(`No. RM dibuat otomatis: ${generated}`, 'info');
  });

  // Lookup Data Pasien dari SIMRS/BDRS berdasarkan No. RM
  let fetchedBdrsMeta = null;
  const bdrsStatusEl = form.querySelector('#modal-bdrs-status');
  const bdrsLookupBtn = form.querySelector('#btn-modal-lookup-bdrs');
  const modalNormInput = form.querySelector('#modal-inp-norm');

  const setModalBdrsStatus = (type, message) => {
    if (!bdrsStatusEl) return;
    if (!message) {
      bdrsStatusEl.className = 'hidden sm:col-span-2 lg:col-span-4 rounded-lg border px-3 py-2 text-[11px] font-medium';
      bdrsStatusEl.textContent = '';
      return;
    }
    const styles = {
      loading: 'bg-blue-50 border-blue-200 text-blue-800',
      success: 'bg-emerald-50 border-emerald-200 text-emerald-900',
      warn: 'bg-amber-50 border-amber-200 text-amber-900',
      error: 'bg-rose-50 border-rose-200 text-rose-900'
    };
    bdrsStatusEl.className = `sm:col-span-2 lg:col-span-4 rounded-lg border px-3 py-2 text-[11px] font-medium ${styles[type] || styles.loading}`;
    bdrsStatusEl.innerHTML = message;
  };

  const runModalBdrsLookup = async () => {
    const rawNorm = modalNormInput?.value.trim() || '';
    if (!rawNorm) {
      showToast('Ketik No. RM terlebih dahulu untuk mencari di SIMRS.', 'warn');
      modalNormInput?.focus();
      return;
    }

    if (bdrsLookupBtn) {
      bdrsLookupBtn.disabled = true;
      bdrsLookupBtn.textContent = '...';
    }
    setModalBdrsStatus('loading', 'Mencari data pasien pada server SIMRS/BDRS RSUD...');

    try {
      const res = await lookupPatientByNorm(rawNorm, { includeHistory: true });
      if (res.found && res.data) {
        const p = res.data;
        fetchedBdrsMeta = p;
        if (modalNormInput) modalNormInput.value = p.norm || rawNorm;
        const nameEl = form.querySelector('#modal-inp-name');
        if (nameEl && p.name) nameEl.value = p.name;
        if (tglLahirInp && p.tglLahir) {
          tglLahirInp.value = p.tglLahir;
          syncAgeFromTglLahir(p.tglLahir);
        }
        if (ageInp && p.age) ageInp.value = p.age;
        const jkEl = form.querySelector('#modal-inp-jk');
        if (jkEl && p.jk) jkEl.value = p.jk;

        const pembEl = form.querySelector('#modal-inp-pembiayaan');
        if (pembEl && p.pembiayaan) {
          const optExists = Array.from(pembEl.options).some(o => o.value === p.pembiayaan);
          if (optExists) pembEl.value = p.pembiayaan;
        }
        const mrsEl = form.querySelector('#modal-inp-tgl-mrs');
        const lamaEl = form.querySelector('#modal-inp-lama');
        if (mrsEl && p.tglMrs) {
          mrsEl.value = p.tglMrs;
          const calcLama = calculateLengthOfStay(p.tglMrs, form.querySelector('#modal-inp-status')?.value || 'Terisi', '');
          if (lamaEl && calcLama) lamaEl.value = calcLama;
        }
        const jamEl = form.querySelector('#modal-inp-jam');
        if (jamEl && p.jamMrs) jamEl.value = p.jamMrs;

        const summary = formatPatientVerificationLine(p);
        setModalBdrsStatus(
          'success',
          `<strong>SIMRS Terverifikasi:</strong> ${escapeHtml(p.name)}${summary ? ` &bull; ${escapeHtml(summary)}` : ''}`
        );
        showToast(`Data pasien ${p.name} ditarik lengkap dari SIMRS.`, 'success');
      } else {
        fetchedBdrsMeta = null;
        setModalBdrsStatus(res.offline ? 'error' : 'warn', escapeHtml(res.message || 'Data pasien tidak ditemukan.'));
        showToast(res.message || 'Data pasien tidak ditemukan di SIMRS.', res.offline ? 'error' : 'warn');
      }
    } finally {
      if (bdrsLookupBtn) {
        bdrsLookupBtn.disabled = false;
        bdrsLookupBtn.innerHTML = `<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg><span>SIMRS</span>`;
      }
    }
  };

  bdrsLookupBtn?.addEventListener('click', runModalBdrsLookup);
  modalNormInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runModalBdrsLookup();
    }
  });

  // Tombol Reset Form
  modal.querySelector('#btn-modal-reset')?.addEventListener('click', () => {
    form.reset();
    fetchedBdrsMeta = null;
    setModalBdrsStatus('', '');
    form.querySelector('#modal-inp-tgl-mrs').value = getTodayDateStr();
    form.querySelector('#modal-inp-lama').value = '1 Hari';
    form.querySelector('#modal-inp-dari').value = 'IGD P1';
    form.querySelector('#modal-inp-jam').value = getNowDateTimeStr();
    form.querySelectorAll('[data-modal-field]').forEach(el => {
      el.value = '';
    });
  });

  // Event saat pilihan nomor bed diubah
  const bedSelect = form.querySelector('#modal-inp-bed');
  bedSelect?.addEventListener('change', () => {
    populateBedData(bedSelect.value);
  });

  // Submit Formulir Modal
  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const bedCode = form.querySelector('#modal-inp-bed')?.value;
    const name = form.querySelector('#modal-inp-name')?.value.trim();
    let norm = form.querySelector('#modal-inp-norm')?.value.trim();
    const diag = form.querySelector('#modal-inp-diag')?.value.trim();

    if (!bedCode) {
      showToast('Silakan pilih nomor kamar / tempat tidur.', 'warn');
      return;
    }
    if (!name) {
      showToast('Silakan isi nama lengkap pasien.', 'warn');
      form.querySelector('#modal-inp-name')?.focus();
      return;
    }

    if (!norm) {
      norm = `02-${Math.floor(10 + Math.random() * 89)}-${Math.floor(10 + Math.random() * 89)}`;
    }

    const records = getWardBedRecords(ward);
    const r = records[bedCode];
    if (!r) {
      showToast('Nomor bed tidak ditemukan.', 'error');
      return;
    }

    r.norm = norm;
    r.name = name;
    r.tglLahir = form.querySelector('#modal-inp-tgl-lahir')?.value.trim() || '';
    r.age = form.querySelector('#modal-inp-age')?.value.trim() || '—';
    r.jk = form.querySelector('#modal-inp-jk')?.value || 'Laki-laki';
    if (fetchedBdrsMeta && (!fetchedBdrsMeta.norm || fetchedBdrsMeta.norm === norm.replace(/\D/g, ''))) {
      if (fetchedBdrsMeta.nik) r.nik = fetchedBdrsMeta.nik;
      if (fetchedBdrsMeta.noTelp) r.noTelp = fetchedBdrsMeta.noTelp;
      if (fetchedBdrsMeta.golDarah) r.golDarah = fetchedBdrsMeta.golDarah;
      if (fetchedBdrsMeta.alamatLengkap) r.alamat = fetchedBdrsMeta.alamatLengkap;
      if (fetchedBdrsMeta.kota) r.kota = fetchedBdrsMeta.kota;
      if (fetchedBdrsMeta.dpjp) r.dpjp = fetchedBdrsMeta.dpjp;
      if (fetchedBdrsMeta.history) r._simrsHistory = fetchedBdrsMeta.history;
    }
    r.diag = diag || 'Observasi Medis Lanjutan';
    r.tglMrs = form.querySelector('#modal-inp-tgl-mrs')?.value.trim() || getTodayDateStr();
    r.lama = form.querySelector('#modal-inp-lama')?.value.trim() || '1 Hari';
    r.pembiayaan = form.querySelector('#modal-inp-pembiayaan')?.value || 'PBI';
    r.dari = form.querySelector('#modal-inp-dari')?.value.trim() || 'IGD P1';
    r.pinru = form.querySelector('#modal-inp-pinru')?.value || 'Tidak / Tetap';
    r.penerima = form.querySelector('#modal-inp-penerima')?.value.trim() || '';
    r.admisi = form.querySelector('#modal-inp-admisi')?.value.trim() || '';
    r.jam = form.querySelector('#modal-inp-jam')?.value.trim() || getNowDateTimeStr();
    r.asal = form.querySelector('#modal-inp-asal')?.value.trim() || '';
    r.status = form.querySelector('#modal-inp-status')?.value || 'Terisi';

    // Simpan semua parameter dinamis ruangan aktif
    form.querySelectorAll('[data-modal-field]').forEach(el => {
      const k = el.dataset.modalField;
      r[k] = el.value.trim();
    });

    recalculateWardCounts(ward);

    const conn = getConnectionState();
    if (conn.isConnected) {
      const { _simrsHistory, ...persistableRecord } = r;
      await updateBedStatusDb(r.bedCode, 'occupied', appState.currentNip, appState.currentRole, {
        ...persistableRecord,
        bed_code: r.bedCode,
        ward: ward.id,
        ward_name: ward.name,
        patient_name: r.name,
        diagnosis: r.diag,
        norm: r.norm,
        class_type: r.bedClass
      });
    }

    showToast(`Data pasien ${name} berhasil disimpan ke kamar ${bedCode}.`, 'success');

    if (typeof activeAddPatientOnSave === 'function') {
      activeAddPatientOnSave(r);
    }

    closeAddPatientModal();
  });
}

/**
 * Hitung jumlah tempat tidur per kelas dan per status
 */
function getWardBedCounts(ward) {
  const records = getWardBedRecords(ward);
  const bedList = Object.values(records || {});

  const byClass = { ALL: bedList.length };
  const classes = [];

  bedList.forEach(b => {
    const cKey = b.bedClass || 'OTHER';
    if (byClass[cKey] === undefined) {
      byClass[cKey] = 0;
      classes.push({
        key: cKey,
        label: b.classLabel || b.bedClass || 'Lainnya'
      });
    }
    byClass[cKey]++;
  });

  return {
    all: bedList.length,
    byClass,
    classes,
    tersedia: bedList.filter(b => b.status === 'Tersedia').length,
    terisi: bedList.filter(b => b.status === 'Terisi').length,
    inden: bedList.filter(b => b.status === 'Inden IGD').length,
    rencanapp: bedList.filter(b => b.status === 'Rencana PP').length
  };
}

/**
 * Update angka counter pada bilah kontrol secara reaktif
 */
function updateControlBarCounters(ward, bar = null) {
  const controlBarEl = bar || document.getElementById('ward-control-bar');
  if (!controlBarEl) return;
  const counts = getWardBedCounts(ward);

  const elAll = controlBarEl.querySelector('[data-filter="ALL"] .filter-count');
  if (elAll) elAll.textContent = counts.all;

  counts.classes.forEach(c => {
    const el = controlBarEl.querySelector(`[data-filter="${c.key}"] .filter-count`);
    if (el) el.textContent = counts.byClass[c.key] || 0;
  });

  const elTersedia = controlBarEl.querySelector('#count-status-tersedia');
  const elTerisi = controlBarEl.querySelector('#count-status-terisi');
  const elInden = controlBarEl.querySelector('#count-status-inden');
  const elRencanaPP = controlBarEl.querySelector('#count-status-rencanapp');

  if (elTersedia) elTersedia.textContent = counts.tersedia;
  if (elTerisi) elTerisi.textContent = counts.terisi;
  if (elInden) elInden.textContent = counts.inden;
  if (elRencanaPP) elRencanaPP.textContent = counts.rencanapp;
}

/**
 * Renderer Bangsal Rawat Inap Reguler (Dahlia, Mawar, Melati, Teratai, Seruni, dll)
 * Format Tabel dengan Kolom "Nama Pasien" Floating (Freeze Pane), Dropdown Status Bed,
 * Icon Hapus Pasien, dan Dukungan Edit Inline di Seluruh Kolom.
 */
export function renderStandardWard(ward, container, canEdit, meta) {
  container.className = 'space-y-4';
  container.innerHTML = '';

  // Inisialisasi rekam data tempat tidur
  getWardBedRecords(ward);

  // Sinkronisasi data remote dari Supabase (jika ada data tersimpan di DB)
  if (!syncedWards.has(ward.id)) {
    syncedWards.add(ward.id);
    fetchWardBedsDetailDb(ward.id).then(dbBeds => {
      if (dbBeds && dbBeds.length > 0) {
        const records = WARD_BED_RECORDS[ward.id];
        let changed = false;
        dbBeds.forEach(dbBed => {
          const bedCode = dbBed.bed_number;
          if (records && records[bedCode]) {
            changed = true;
            records[bedCode].status = dbBed.status === 'available' ? 'Tersedia' : (dbBed.status === 'occupied' ? 'Terisi' : (dbBed.status === 'reserved' ? 'Inden IGD' : 'Rencana PP'));
            if (dbBed.patient_mrn) records[bedCode].norm = dbBed.patient_mrn;
            if (dbBed.patient_name) records[bedCode].name = dbBed.patient_name;
            if (dbBed.diagnosis) records[bedCode].diag = dbBed.diagnosis;
            if (dbBed.dpjp) records[bedCode].dpjp = dbBed.dpjp;
            if (dbBed.patient_details) {
              Object.assign(records[bedCode], dbBed.patient_details);
            }
            if (dbBed.class_type) {
              const ct = String(dbBed.class_type).trim();
              if (ct === 'KLS 1 DWS' || ct.toUpperCase().includes('DWS') || ct.toLowerCase().includes('dewasa')) {
                records[bedCode].bedClass = 'KL1_DWS';
                records[bedCode].classLabel = 'KLS 1 Dewasa';
              } else if (ct === 'KLS 1 ANAK' || ct.toUpperCase().includes('ANAK')) {
                records[bedCode].bedClass = 'KL1_ANAK';
                records[bedCode].classLabel = 'KLS 1 Anak';
              } else if (ct === 'VVIP' || ct.toUpperCase().includes('VVIP')) {
                records[bedCode].bedClass = 'VVIP';
                records[bedCode].classLabel = 'VVIP';
              } else if (ct === 'VIP' || ct.toUpperCase().includes('VIP')) {
                records[bedCode].bedClass = 'VIP';
                records[bedCode].classLabel = 'VIP';
              } else if (ct === 'KL1' || ct.includes('1')) {
                records[bedCode].bedClass = 'KL1';
                records[bedCode].classLabel = 'Kelas 1';
              } else if (ct === 'KL2' || ct.includes('2')) {
                records[bedCode].bedClass = 'KL2';
                records[bedCode].classLabel = 'Kelas 2';
              } else if (ct === 'KL3' || ct.includes('3')) {
                records[bedCode].bedClass = 'KL3';
                records[bedCode].classLabel = 'Kelas 3';
              }
            }
          }
        });
        if (changed) {
          recalculateWardCounts(ward);
          renderFilteredBody(ward, container, canEdit, meta);
          updateWardHud(ward.id);
          renderSidebarWards();
        }
      }
    }).catch(() => { });
  }

  const counts = getWardBedCounts(ward);

  // Normalisasi filter kelas jika tidak ada di bangsal aktif
  if (activeClassFilter !== 'ALL' && !counts.classes.some(c => c.key === activeClassFilter)) {
    activeClassFilter = 'ALL';
  }

  // 1. Bilah Kontrol: Filter Kelas, Tombol Modal Input Pasien (Kiri), Pencarian Pasien, Ringkasan Status & Toggle View
  const controlBar = document.createElement('div');
  controlBar.id = 'ward-control-bar';
  controlBar.className = 'bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 shadow-2xs space-y-3';
  controlBar.innerHTML = `
    <div class="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
      <div id="filter-class-container" class="flex items-center gap-1.5 flex-wrap">
        <span class="text-xs font-bold text-slate-500 mr-0.5 w-full sm:w-auto">Filter Kelas:</span>
        <button type="button" data-filter="ALL" class="btn-class-filter px-2.5 sm:px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-bold transition cursor-pointer ${activeClassFilter === 'ALL' ? 'bg-blue-700 text-white shadow-2xs' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'}">Semua : <span class="filter-count font-extrabold">${counts.all}</span></button>
        ${counts.classes.map(c => `
          <button type="button" data-filter="${escapeHtml(c.key)}" class="btn-class-filter px-2.5 sm:px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-bold transition cursor-pointer ${activeClassFilter === c.key ? 'bg-blue-700 text-white shadow-2xs' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'}">${escapeHtml(c.label)} : <span class="filter-count font-extrabold">${counts.byClass[c.key] || 0}</span></button>
        `).join('')}
      </div>

      <div class="flex items-center gap-2 w-full sm:w-auto">
        <div class="p-1 rounded-xl bg-slate-100 border border-slate-200 flex items-center gap-1 text-xs font-bold w-full sm:w-auto">
          <button type="button" id="btn-view-table" class="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 rounded-lg transition cursor-pointer ${activeViewMode === 'table' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}">
            Tabel Pasien
          </button>
          <button type="button" id="btn-view-grid" class="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 rounded-lg transition cursor-pointer ${activeViewMode === 'grid' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}">
            Grid Bed
          </button>
        </div>
      </div>
    </div>

    <div class="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3 pt-2.5 border-t border-slate-100">
      <div class="flex items-center gap-2 flex-1 min-w-0 w-full sm:min-w-[280px] sm:max-w-lg">
        <div class="relative flex-1 min-w-0">
          <svg class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
          <input type="text" id="ward-patient-search" value="${escapeHtml(patientSearchQuery)}" placeholder="Cari pasien, diagnosa, kamar..." class="w-full pl-9 pr-3 py-2 sm:py-1.5 rounded-xl border border-slate-200 text-sm sm:text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 font-medium" />
        </div>

        <button type="button" id="btn-ward-phonebook" class="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100/90 active:bg-sky-200 text-sky-800 font-bold text-xs cursor-pointer transition shadow-2xs select-none shrink-0" title="Buka Daftar Telepon &amp; Ekstensi Unit RS">
          <svg class="w-3.5 h-3.5 text-sky-600 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"/></svg>
          <span>Daftar Telp</span>
        </button>
      </div>

      <div class="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:flex sm:items-center sm:gap-3 text-xs font-semibold text-slate-500 sm:flex-wrap">
        <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0"></span> Tersedia : <span id="count-status-tersedia" class="font-bold text-slate-700">${counts.tersedia}</span></span>
        <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0"></span> Terisi : <span id="count-status-terisi" class="font-bold text-slate-700">${counts.terisi}</span></span>
        <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0"></span> Inden IGD : <span id="count-status-inden" class="font-bold text-slate-700">${counts.inden}</span></span>
        <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-sky-500 shrink-0"></span> Rencana PP : <span id="count-status-rencanapp" class="font-bold text-slate-700">${counts.rencanapp}</span></span>
      </div>
    </div>
  `;
  container.appendChild(controlBar);

  // Event handler filter kelas
  controlBar.querySelectorAll('.btn-class-filter').forEach(btn => {
    btn.addEventListener('click', () => {
      activeClassFilter = btn.dataset.filter;
      renderStandardWard(ward, container, canEdit, meta);
    });
  });

  // Event handler view toggle
  controlBar.querySelector('#btn-view-table')?.addEventListener('click', () => {
    activeViewMode = 'table';
    renderStandardWard(ward, container, canEdit, meta);
  });
  controlBar.querySelector('#btn-view-grid')?.addEventListener('click', () => {
    activeViewMode = 'grid';
    renderStandardWard(ward, container, canEdit, meta);
  });

  // Event handler pencarian
  const searchInput = controlBar.querySelector('#ward-patient-search');
  searchInput?.addEventListener('input', (e) => {
    patientSearchQuery = e.target.value.toLowerCase().trim();
    renderFilteredBody(ward, container, canEdit, meta);
  });

  // Event handler buka buku telepon
  controlBar.querySelector('#btn-ward-phonebook')?.addEventListener('click', () => {
    openPhonebookModal(canEdit);
  });


  // Kontainer utama konten
  const mainContentWrapper = document.createElement('div');
  mainContentWrapper.id = 'ward-content-display';
  container.appendChild(mainContentWrapper);

  renderFilteredBody(ward, container, canEdit, meta);
}

/**
 * Filter data dan panggil renderer tabel atau grid
 */
function renderFilteredBody(ward, container, canEdit, meta) {
  updateControlBarCounters(ward);

  const wrapper = document.getElementById('ward-content-display');
  if (!wrapper) return;
  wrapper.innerHTML = '';

  const records = getWardBedRecords(ward);
  const bedList = Object.values(records || {});
  const rows = [];

  for (const r of bedList) {
    if (!r) continue;

    if (activeClassFilter !== 'ALL' && activeClassFilter !== r.bedClass) {
      continue;
    }

    if (patientSearchQuery) {
      const match = (r.norm || '').toLowerCase().includes(patientSearchQuery) ||
        (r.name || '').toLowerCase().includes(patientSearchQuery) ||
        (r.diag || '').toLowerCase().includes(patientSearchQuery) ||
        (r.bedCode || '').toLowerCase().includes(patientSearchQuery) ||
        (r.pembiayaan || '').toLowerCase().includes(patientSearchQuery) ||
        (r.asal || '').toLowerCase().includes(patientSearchQuery);
      if (!match) continue;
    }

    rows.push(r);
  }

  // Pengurutan (Sorting) data tabel berdasarkan kolom dan arah yang aktif
  if (sortColumn) {
    rows.sort((a, b) => {
      let valA = a[sortColumn] ?? '';
      let valB = b[sortColumn] ?? '';

      if (sortColumn === 'no') {
        const numA = Number(valA) || 0;
        const numB = Number(valB) || 0;
        return sortDirection === 'asc' ? numA - numB : numB - numA;
      }

      if (sortColumn === 'age') {
        const numA = parseInt(valA) || 0;
        const numB = parseInt(valB) || 0;
        return sortDirection === 'asc' ? numA - numB : numB - numA;
      }

      if (sortColumn === 'tglMrs') {
        const parseDate = (dStr) => {
          if (!dStr) return 0;
          const parts = String(dStr).split('/');
          if (parts.length === 3) {
            return new Date(`${parts[2]}-${parts[1]}-${parts[0]}`).getTime() || 0;
          }
          return 0;
        };
        const timeA = parseDate(valA);
        const timeB = parseDate(valB);
        return sortDirection === 'asc' ? timeA - timeB : timeB - timeA;
      }

      if (sortColumn === 'lama') {
        const numA = parseInt(valA) || 0;
        const numB = parseInt(valB) || 0;
        if (numA !== numB) {
          return sortDirection === 'asc' ? numA - numB : numB - numA;
        }
      }

      const strA = String(valA).toLowerCase();
      const strB = String(valB).toLowerCase();
      const comp = strA.localeCompare(strB, 'id', { numeric: true });
      return sortDirection === 'asc' ? comp : -comp;
    });
  }

  if (rows.length === 0) {
    wrapper.className = 'w-full py-12 text-center text-slate-400 text-xs font-semibold bg-white rounded-2xl border border-slate-200 shadow-2xs';
    wrapper.innerHTML = `
      <div class="space-y-1">
        <p class="font-bold text-slate-600 text-sm">Tidak Ada Data Ditemukan</p>
        <p>Silakan sesuaikan filter kelas atau kata kunci pencarian Anda.</p>
      </div>
    `;
    return;
  }

  if (activeViewMode === 'table') {
    renderTableView(rows, wrapper, ward, container, canEdit, meta);
  } else {
    renderGridView(rows, wrapper, ward, container, canEdit, meta);
  }
}

/**
 * Export data tempat tidur bangsal ke format CSV (kompatibel penuh dengan Microsoft Excel)
 * Dinamis mengikuti skema kolom ruangan aktif.
 */
function exportWardBedsToCsv(ward, rows) {
  if (!rows || rows.length === 0) {
    showToast('Tidak ada data tempat tidur untuk diekspor.', 'warn');
    return;
  }

  const activeColKeys = getWardTableSchema(ward.id, ward.category);
  const headers = activeColKeys.map(key => {
    const col = COLUMN_DEFINITIONS[key];
    return col?.exportLabel || col?.label || key;
  });

  const csvRows = [headers.join(',')];

  rows.forEach((r, idx) => {
    const rowVals = activeColKeys.map(key => {
      const col = COLUMN_DEFINITIONS[key];
      if (key === 'no') return idx + 1;
      if (key === 'bedCode') return `"${(r.bedCode || '').replace(/"/g, '""')}"`;
      if (key === 'norm') return `"\t${(r.norm || '').replace(/"/g, '""')}"`;
      if (key === 'status') return `"${(r.status || 'Tersedia').replace(/"/g, '""')}"`;
      const val = r[key] !== undefined && r[key] !== null ? String(r[key]) : '';
      return `"${val.replace(/"/g, '""')}"`;
    });
    csvRows.push(rowVals.join(','));
  });

  // Gunakan BOM (\uFEFF) untuk dukungan encoding UTF-8 Excel
  const blob = new Blob(['\uFEFF' + csvRows.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const timeStr = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  const filename = `Sensus_Bed_${ward.name.replace(/\s+/g, '_')}_${dateStr}_${timeStr}.csv`;

  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  showToast(`Sensus tempat tidur Ruang ${ward.name} berhasil diekspor ke Excel (${filename}).`, 'success');
}

/**
 * Cetak Lembar Sensus Harian Tempat Tidur & Pasien Rawat Inap (PDF / Print Dialog)
 * Dinamis mengikuti skema kolom ruangan aktif.
 */
function printWardBedsTable(ward, rows) {
  if (!rows || rows.length === 0) {
    showToast('Tidak ada data tempat tidur untuk dicetak.', 'warn');
    return;
  }

  const now = new Date();
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const months = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];
  const formattedDate = `${days[now.getDay()]}, ${now.getDate()} ${months[now.getMonth()]} ${now.getFullYear()}`;
  const formattedTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} WIB`;

  const totalBeds = rows.length;
  const terisiCount = rows.filter(r => r.status === 'Terisi').length;
  const tersediaCount = rows.filter(r => r.status === 'Tersedia').length;
  const indenCount = rows.filter(r => r.status === 'Inden IGD').length;
  const ppCount = rows.filter(r => r.status === 'Rencana PP').length;
  const okupansi = totalBeds > 0 ? Math.round((terisiCount / totalBeds) * 100) : 0;

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    showToast('Gagal membuka jendela cetak. Pastikan pop-up diizinkan oleh peramban.', 'warn');
    return;
  }

  const activeColKeys = getWardTableSchema(ward.id, ward.category);

  const theadColsHtml = activeColKeys.map(key => {
    const col = COLUMN_DEFINITIONS[key];
    const isCenter = col?.thClass?.includes('text-center');
    const widthStyle = col?.widthClass?.includes('w-12') ? 'width: 25px;' : '';
    return `<th style="${widthStyle} text-align: ${isCenter ? 'center' : 'left'};">${col?.exportLabel || col?.label || key}</th>`;
  }).join('');

  const tableRowsHtml = rows.map((r, idx) => {
    const isTerisi = r.status === 'Terisi';
    const statusBg = isTerisi ? '#ffe4e6' : (r.status === 'Tersedia' ? '#ecfdf5' : '#fef3c7');
    const statusColor = isTerisi ? '#9f1239' : (r.status === 'Tersedia' ? '#065f46' : '#92400e');

    const cellsHtml = activeColKeys.map(key => {
      const col = COLUMN_DEFINITIONS[key];
      const isCenter = col?.tdClass?.includes('text-center');
      const alignStyle = isCenter ? 'text-align: center;' : 'text-align: left;';

      if (key === 'no') {
        return `<td style="padding: 5px 6px; text-align: center; font-size: 10px;">${idx + 1}</td>`;
      }
      if (key === 'bedCode') {
        return `<td style="padding: 5px 6px; font-weight: bold; font-size: 10px;">${r.bedCode || '-'}</td>`;
      }
      if (key === 'norm') {
        return `<td style="padding: 5px 6px; font-family: monospace; font-weight: bold; font-size: 10px; text-align: center;">${r.norm || '-'}</td>`;
      }
      if (key === 'status') {
        return `
          <td style="padding: 5px 6px; text-align: center; font-size: 9px;">
            <span style="background: ${statusBg}; color: ${statusColor}; padding: 2px 5px; border-radius: 4px; font-weight: bold; display: inline-block;">
              ${r.status || 'Tersedia'}
            </span>
          </td>`;
      }
      const val = r[key] !== undefined && r[key] !== null ? r[key] : '-';
      return `<td style="padding: 5px 6px; font-size: 10px; ${alignStyle}">${val || '-'}</td>`;
    }).join('');

    return `<tr style="border-bottom: 1px solid #cbd5e1;">${cellsHtml}</tr>`;
  }).join('');

  printWindow.document.write(`
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <title>Sensus Bed - Ruang ${ward.name} - ${formattedDate}</title>
      <style>
        @page {
          size: A4 landscape;
          margin: 12mm 10mm;
        }
        body {
          font-family: Arial, sans-serif;
          margin: 0;
          padding: 0;
          color: #0f172a;
          background: #fff;
          font-size: 11px;
        }
        .header-kop {
          text-align: center;
          border-bottom: 2px solid #000;
          padding-bottom: 6px;
          margin-bottom: 12px;
        }
        .header-kop h2 {
          margin: 0;
          font-size: 15px;
          font-weight: bold;
          text-transform: uppercase;
        }
        .header-kop h3 {
          margin: 2px 0;
          font-size: 13px;
          font-weight: 600;
          color: #1e293b;
        }
        .header-kop p {
          margin: 0;
          font-size: 9px;
          color: #475569;
        }
        .meta-box {
          display: flex;
          justify-content: space-between;
          margin-bottom: 10px;
          font-size: 10px;
          background: #f8fafc;
          padding: 6px 10px;
          border: 1px solid #e2e8f0;
          border-radius: 4px;
        }
        .meta-box span {
          margin-right: 15px;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 20px;
        }
        th {
          background-color: #f1f5f9;
          color: #1e293b;
          font-size: 9.5px;
          font-weight: bold;
          padding: 6px 5px;
          border-top: 1px solid #000;
          border-bottom: 1.5px solid #000;
          text-align: left;
          text-transform: uppercase;
        }
        .ttd-container {
          margin-top: 20px;
          display: flex;
          justify-content: flex-end;
          page-break-inside: avoid;
        }
        .ttd-box {
          text-align: center;
          width: 250px;
          font-size: 10.5px;
        }
        .ttd-space {
          height: 60px;
        }
      </style>
    </head>
    <body>
      <div class="header-kop">
        <h2>PEMERINTAH KOTA SURABAYA • RSUD Dr. M. SOEWANDHIE</h2>
        <h3>LEMBAR SENSUS &amp; REKAPITULASI TEMPAT TIDUR RAWAT INAP</h3>
        <p>Jl. Tambak Rejo No.45-47, Simokerto, Surabaya, Jawa Timur 60142 • Telp: (031) 3717141</p>
      </div>

      <div class="meta-box">
        <div>
          <span><strong>Ruangan / Bangsal:</strong> ${ward.name}</span>
          <span><strong>Waktu Cetak:</strong> ${formattedDate} - ${formattedTime}</span>
        </div>
        <div>
          <span><strong>Total Bed:</strong> ${totalBeds}</span>
          <span><strong>Terisi:</strong> ${terisiCount}</span>
          <span><strong>Kosong:</strong> ${tersediaCount}</span>
          <span><strong>Inden:</strong> ${indenCount}</span>
          <span><strong>Rencana PP:</strong> ${ppCount}</span>
          <span><strong>BOR / Okupansi:</strong> ${okupansi}%</span>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            ${theadColsHtml}
          </tr>
        </thead>
        <tbody>
          ${tableRowsHtml}
        </tbody>
      </table>

      <div class="ttd-container">
        <div class="ttd-box">
          <p style="margin: 0;">Surabaya, ${formattedDate}</p>
          <p style="margin: 4px 0 0 0; font-weight: bold;">Perawat Penanggung Jawab Shift</p>
          <div class="ttd-space"></div>
          <p style="margin: 0; font-weight: bold; text-decoration: underline;">( &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; )</p>
          <p style="margin: 2px 0 0 0; font-size: 9px; color: #475569;">NIP. ........................................</p>
        </div>
      </div>

      <script>
        window.onload = function() {
          window.print();
        };
      <\/script>
    </body>
    </html>
  `);

  printWindow.document.close();
}

/**
 * Render satu sel (TD) tabel secara dinamis berdasarkan definisi kolom
 */
function renderCellHtml(colKey, r, rowNo, ward, canEdit, isPublic, statusSelectClass, inputBaseClass) {
  const col = COLUMN_DEFINITIONS[colKey] || {
    key: colKey,
    type: 'text',
    widthClass: 'min-w-[120px]',
    tdClass: 'text-left',
    placeholder: ''
  };

  const isOccupied = r.status === 'Terisi';
  const isInden = r.status === 'Inden IGD';
  const isRencanaPp = r.status === 'Rencana PP';
  const isAvailable = r.status === 'Tersedia';

  const displayName = isPublic ? 'Pasien Anonim (***)' : (r.name || '');
  const displayDiag = isPublic ? 'Diagnosa Terlindungi (Privasi)' : (r.diag || '');

  switch (col.type) {
    case 'index':
      return `
        <td class="py-2.5 px-2 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          ${rowNo}
        </td>`;

    case 'bedCode':
      return `
        <td class="py-2.5 px-3 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          <span class="font-extrabold text-slate-900 block leading-tight whitespace-nowrap">${r.bedCode || '-'}</span>
          <span class="text-[10px] text-slate-400 font-bold uppercase block whitespace-nowrap">${r.classLabel || r.bedClass || '-'}</span>
        </td>`;

    case 'norm':
      return `
        <td class="py-2 px-2 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          ${isPublic ? '***-***' : (
            r.norm
              ? `<button type="button" class="btn-open-patient-drawer px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 hover:text-blue-900 border border-blue-200/80 hover:border-blue-300 transition font-mono font-bold tracking-tight shadow-2xs inline-flex items-center justify-center gap-1.5 cursor-pointer mx-auto group/rm whitespace-nowrap" title="Klik untuk Buka Detail &amp; Edit Pasien">
                   <span class="whitespace-nowrap tracking-normal">${r.norm}</span>
                   <svg class="w-3 h-3 opacity-50 group-hover/rm:opacity-100 transition text-blue-600 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
                 </button>`
              : `<button type="button" class="btn-open-add-patient-modal-row px-2.5 py-0.5 rounded text-slate-400 hover:text-blue-700 hover:bg-blue-50 border border-dashed border-slate-200 hover:border-blue-300 transition cursor-pointer text-[10px] font-bold whitespace-nowrap" title="Input Data Pasien ke Bed Ini">+ RM</button>`
          )}
        </td>`;

    case 'name':
      return `
        <td class="py-2.5 px-3 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          <div class="flex items-center gap-2 min-w-[210px] whitespace-nowrap">
            <span class="w-2.5 h-2.5 rounded-full ${isOccupied ? 'bg-rose-500' : isInden ? 'bg-amber-500' : isRencanaPp ? 'bg-sky-500' : 'bg-emerald-500'} shrink-0"></span>
            <input type="text" data-field="name" value="${displayName}" ${!canEdit ? 'readonly' : ''} placeholder="— Tempat Tidur Kosong —" class="${inputBaseClass} font-bold ${isAvailable ? 'text-slate-400 italic font-normal' : 'text-slate-900'} whitespace-nowrap" />
          </div>
        </td>`;

    case 'readonly_text':
      return `
        <td class="py-2.5 px-1.5 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          <input type="text" data-field="${col.key}" value="${r[col.key] || ''}" readonly placeholder="${col.placeholder || '—'}" class="${inputBaseClass} text-center cursor-default bg-slate-50/70 text-slate-600 font-semibold select-none" title="Otomatis dari Tanggal Lahir" />
        </td>`;

    case 'lama':
      return `
        <td class="py-2.5 px-1.5 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          <input type="text" data-field="lama" value="${r.lama || ''}" readonly disabled placeholder="Auto" class="${inputBaseClass} text-center text-[11px] bg-slate-100 text-slate-600 cursor-not-allowed select-none font-bold" />
        </td>`;

    case 'date':
      return `
        <td class="py-2.5 px-1.5 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          <input type="text" data-field="${col.key}" value="${r[col.key] || ''}" ${!canEdit ? 'readonly' : ''} placeholder="${col.placeholder || 'DD/MM/YYYY'}" class="${inputBaseClass} text-center font-mono text-[11px]" />
        </td>`;

    case 'select_pembiayaan':
      return `
        <td class="py-2.5 px-2 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          ${canEdit ? `
            <select data-field="pembiayaan" class="w-full bg-transparent hover:bg-slate-50 focus:bg-white border border-transparent hover:border-slate-300 focus:border-blue-600 rounded-md px-1.5 py-1 text-xs font-bold text-slate-800 transition cursor-pointer whitespace-nowrap">
              <option value="Umum" ${r.pembiayaan === 'Umum' ? 'selected' : ''}>Umum</option>
              <option value="PBI" ${(r.pembiayaan === 'PBI' || r.pembiayaan === 'BPJS PBI' || r.pembiayaan === 'Jamkesda Sby') ? 'selected' : ''}>PBI</option>
              <option value="NPBI 1" ${(r.pembiayaan === 'NPBI 1' || r.pembiayaan === 'BPJS Non PBI') ? 'selected' : ''}>NPBI 1</option>
              <option value="NPBI 2" ${r.pembiayaan === 'NPBI 2' ? 'selected' : ''}>NPBI 2</option>
              <option value="NPBI 3" ${r.pembiayaan === 'NPBI 3' ? 'selected' : ''}>NPBI 3</option>
              <option value="JKK" ${r.pembiayaan === 'JKK' ? 'selected' : ''}>JKK</option>
              <option value="Asuransi Lain" ${r.pembiayaan === 'Asuransi Lain' ? 'selected' : ''}>Asuransi Lain</option>
              <option value="Piutang" ${r.pembiayaan === 'Piutang' ? 'selected' : ''}>Piutang</option>
              ${r.pembiayaan && !['Umum', 'PBI', 'NPBI 1', 'NPBI 2', 'NPBI 3', 'JKK', 'Asuransi Lain', 'Piutang', 'BPJS PBI', 'BPJS Non PBI', 'Jamkesda Sby'].includes(r.pembiayaan) ? `<option value="${r.pembiayaan}" selected>${r.pembiayaan}</option>` : ''}
            </select>
          ` : `<span class="px-1.5 py-0.5 text-xs font-semibold text-slate-700 whitespace-nowrap">${r.pembiayaan || '—'}</span>`}
        </td>`;

    case 'select_ruangan':
      return `
        <td class="py-2.5 px-2 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          <input type="text" list="master-ruangan-dari-options" data-field="${col.key}" value="${r[col.key] || ''}" ${!canEdit ? 'readonly' : ''} placeholder="${col.placeholder || 'Pilih / ketik asal unit...'}" class="${inputBaseClass}" autocomplete="off" />
        </td>`;

    case 'select_pinru':
      return `
        <td class="py-2.5 px-2 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          ${canEdit ? `
            <select data-field="pinru" class="w-full bg-transparent hover:bg-slate-50 focus:bg-white border border-transparent hover:border-slate-300 focus:border-blue-600 rounded-md px-1.5 py-1 text-xs font-bold text-slate-800 transition cursor-pointer whitespace-nowrap">
              ${renderPinruOptions(r.pinru, ward.id)}
            </select>
          ` : `<span class="px-1.5 py-0.5 text-xs font-semibold text-slate-700 whitespace-nowrap">${r.pinru || '—'}</span>`}
        </td>`;

    case 'select_jk':
      return `
        <td class="py-2.5 px-2 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          ${canEdit ? `
            <select data-field="jk" class="w-full bg-transparent hover:bg-slate-50 focus:bg-white border border-transparent hover:border-slate-300 focus:border-blue-600 rounded-md px-1.5 py-1 text-xs font-semibold text-slate-800 transition cursor-pointer whitespace-nowrap text-center">
              <option value="Laki-laki" ${r.jk === 'Laki-laki' ? 'selected' : ''}>Laki-laki</option>
              <option value="Perempuan" ${r.jk === 'Perempuan' ? 'selected' : ''}>Perempuan</option>
            </select>
          ` : `<span class="px-1.5 py-0.5 text-xs font-semibold text-slate-700 whitespace-nowrap">${r.jk || '—'}</span>`}
        </td>`;

    case 'select_ventilator':
    case 'select_custom':
      const opts = col.options || [];
      return `
        <td class="py-2.5 px-2 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          ${canEdit ? `
            <select data-field="${col.key}" class="w-full bg-transparent hover:bg-slate-50 focus:bg-white border border-transparent hover:border-slate-300 focus:border-blue-600 rounded-md px-1.5 py-1 text-xs font-semibold text-slate-800 transition cursor-pointer whitespace-nowrap">
              <option value="">— Pilih ${col.label} —</option>
              ${opts.map(o => `<option value="${o}" ${r[col.key] === o ? 'selected' : ''}>${o}</option>`).join('')}
              ${r[col.key] && !opts.includes(r[col.key]) ? `<option value="${r[col.key]}" selected>${r[col.key]}</option>` : ''}
            </select>
          ` : `<span class="px-1.5 py-0.5 text-xs font-semibold text-slate-700 whitespace-nowrap">${r[col.key] || '—'}</span>`}
        </td>`;

    case 'text_center':
      return `
        <td class="py-2.5 px-2 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          <input type="text" data-field="${col.key}" value="${r[col.key] || ''}" ${!canEdit ? 'readonly' : ''} placeholder="${col.placeholder || '—'}" class="${inputBaseClass} text-center font-mono text-[11px]" />
        </td>`;

    case 'status_actions':
      return `
        <td class="py-2.5 px-3 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          ${canEdit ? `
            <div class="flex items-center justify-center gap-1.5 whitespace-nowrap">
              ${isAvailable ? `
                <!-- Status Tersedia: Tombol memanggil Form Input Pasien (#btn-open-add-patient-modal) -->
                <button type="button" class="btn-open-add-patient-modal btn-open-add-patient-modal-row px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition flex items-center justify-center gap-1.5 shadow-2xs hover:shadow-xs cursor-pointer" data-bed="${r.bedCode}" title="Input Pasien Baru (Admisi / Rawat Inap)">
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4"/></svg>
                  <span>Input Pasien Baru</span>
                </button>
              ` : `
                <!-- Dropdown Status Bed Interaktif -->
                <select class="field-status-select px-2 py-1 rounded-lg text-[11px] font-bold border transition shadow-2xs focus:outline-none focus:ring-2 cursor-pointer ${statusSelectClass} whitespace-nowrap">
                  <option value="Terisi" ${r.status === 'Terisi' ? 'selected' : ''}>Terisi</option>
                  <option value="Inden IGD" ${r.status === 'Inden IGD' ? 'selected' : ''}>Inden IGD</option>
                  <option value="Rencana PP" ${r.status === 'Rencana PP' ? 'selected' : ''}>Rencana PP</option>
                  <option value="Tersedia" ${r.status === 'Tersedia' ? 'selected' : ''}>Tersedia</option>
                </select>

                <!-- Icon Hapus Pasien / Kosongkan Bed -->
                <button type="button" class="btn-clear-patient p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition shrink-0" title="Kosongkan Bed &amp; Hapus Data Pasien">
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                </button>
              `}
            </div>
          ` : `
            <span class="px-2.5 py-1 rounded-full text-[10px] font-bold ${statusSelectClass} whitespace-nowrap inline-block">
              ${r.status}
            </span>
          `}
        </td>`;

    case 'text':
    default:
      const val = col.key === 'diag' ? displayDiag : (r[col.key] || '');
      return `
        <td class="py-2.5 px-2 ${col.widthClass} ${col.tdClass} whitespace-nowrap">
          <input type="text" data-field="${col.key}" value="${val}" ${!canEdit ? 'readonly' : ''} placeholder="${col.placeholder || ''}" class="${inputBaseClass}" />
        </td>`;
  }
}

function getStatusSelectClass(status) {
  if (status === 'Terisi') {
    return 'bg-rose-50 text-rose-800 border-rose-300 focus:ring-rose-500/20';
  }
  if (status === 'Inden IGD') {
    return 'bg-amber-50 text-amber-800 border-amber-300 focus:ring-amber-500/20';
  }
  if (status === 'Rencana PP') {
    return 'bg-sky-50 text-sky-800 border-sky-300 focus:ring-sky-500/20';
  }
  return 'bg-emerald-50 text-emerald-800 border-emerald-300 focus:ring-emerald-500/20';
}

function getStatusDotClass(status) {
  if (status === 'Terisi') return 'bg-rose-500';
  if (status === 'Inden IGD') return 'bg-amber-500';
  if (status === 'Rencana PP') return 'bg-sky-500';
  return 'bg-emerald-500';
}

async function handleBedStatusChange(r, newStatus, ward, container, canEdit, meta) {
  r.status = newStatus;

  if (newStatus === 'Tersedia' && r.name) {
    r.norm = '';
    r.name = '';
    r.diag = '';
    r.age = '';
    r.tglLahir = '';
    r.lama = '';
  }

  recalculateWardCounts(ward);

  const conn = getConnectionState();
  if (conn.isConnected) {
    showToast(`Menyimpan perubahan status ${r.bedCode} ke Supabase...`);
    await updateBedStatusDb(r.bedCode, newStatus === 'Tersedia' ? 'available' : 'occupied', appState.currentNip, appState.currentRole, {
      bed_code: r.bedCode,
      ward: ward.id,
      status: newStatus,
      class_type: r.bedClass
    });
  }
  showToast(`Status Bed ${r.bedCode} diubah menjadi: ${newStatus}`, 'success');

  renderFilteredBody(ward, container, canEdit, meta);
  updateWardHud(ward.id);
  renderSidebarWards();
}

async function handleClearBedPatient(r, ward, container, canEdit, meta) {
  r.norm = '';
  r.name = '';
  r.age = '';
  r.tglLahir = '';
  r.jk = 'Laki-laki';
  r.diag = '';
  r.tglMrs = '';
  r.lama = '';
  r.pembiayaan = 'PBI';
  r.dari = '';
  r.pinru = 'Tidak / Tetap';
  r.penerima = '';
  r.admisi = '';
  r.jam = '00:00:00';
  r.asal = '';
  r.status = 'Tersedia';

  recalculateWardCounts(ward);

  const conn = getConnectionState();
  if (conn.isConnected) {
    await updateBedStatusDb(r.bedCode, 'available', appState.currentNip, appState.currentRole, {
      bed_code: r.bedCode,
      ward: ward.id,
      action: 'CLEAR_PATIENT'
    });
  }

  showToast(`Data pasien pada bed ${r.bedCode} berhasil dihapus & bed kini Tersedia.`, 'success');

  renderFilteredBody(ward, container, canEdit, meta);
  updateWardHud(ward.id);
  renderSidebarWards();
}

function renderMobilePatientCardHtml(r, rowNo, activeColKeys, canEdit, isPublic) {
  const isAvailable = r.status === 'Tersedia';
  const statusSelectClass = getStatusSelectClass(r.status);
  const dotClass = getStatusDotClass(r.status);

  const displayName = isPublic ? 'Pasien Anonim (***)' : (r.name || '');
  const displayDiag = isPublic ? 'Diagnosa Terlindungi (Privasi)' : (r.diag || '');
  const hasPinru = r.pinru && r.pinru !== 'Tidak / Tetap';

  const coreKeys = new Set(['no', 'bedCode', 'norm', 'name', 'age', 'diag', 'tglMrs', 'lama', 'pembiayaan', 'dari', 'pinru', 'penerima', 'admisi', 'jam', 'asal', 'status']);
  const extraBadgesHtml = activeColKeys
    .filter(k => !coreKeys.has(k) && r[k])
    .map(k => {
      const col = COLUMN_DEFINITIONS[k];
      return `
        <div class="min-w-0">
          <span class="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">${escapeHtml(col?.label || k)}</span>
          <span class="block text-xs font-semibold text-slate-800 truncate">${escapeHtml(r[k])}</span>
        </div>`;
    })
    .join('');

  return `
    <div class="flex items-start justify-between gap-2">
      <div class="flex items-center gap-2 min-w-0">
        <span class="inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-md bg-slate-100 text-[11px] font-bold text-slate-500 tabular-nums shrink-0">${rowNo}</span>
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-sm font-extrabold text-slate-900 leading-tight">${escapeHtml(r.bedCode || '-')}</span>
            <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">${escapeHtml(r.classLabel || r.bedClass || '-')}</span>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        ${canEdit ? (
          isAvailable ? `
            <button type="button" class="btn-open-add-patient-modal btn-open-add-patient-modal-row inline-flex items-center justify-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-bold transition shadow-2xs cursor-pointer" data-bed="${escapeHtml(r.bedCode)}" title="Input Pasien Baru">
              <svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4"/></svg>
              <span>Input Pasien</span>
            </button>
          ` : `
            <select class="field-status-select min-h-[36px] max-w-[128px] px-2 py-1 rounded-lg text-xs font-bold border transition shadow-2xs focus:outline-none focus:ring-2 cursor-pointer ${statusSelectClass}" aria-label="Status Bed ${escapeHtml(r.bedCode)}">
              <option value="Terisi" ${r.status === 'Terisi' ? 'selected' : ''}>Terisi</option>
              <option value="Inden IGD" ${r.status === 'Inden IGD' ? 'selected' : ''}>Inden IGD</option>
              <option value="Rencana PP" ${r.status === 'Rencana PP' ? 'selected' : ''}>Rencana PP</option>
              <option value="Tersedia" ${r.status === 'Tersedia' ? 'selected' : ''}>Tersedia</option>
            </select>
            <button type="button" class="btn-clear-patient inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-400 hover:text-rose-600 active:bg-rose-50 border border-slate-200 bg-white transition shrink-0 cursor-pointer" title="Kosongkan Bed &amp; Hapus Data Pasien" aria-label="Kosongkan Bed ${escapeHtml(r.bedCode)}">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          `
        ) : `
          <span class="px-2.5 py-1 rounded-md text-[11px] font-bold border ${statusSelectClass} inline-block">
            ${escapeHtml(r.status)}
          </span>
        `}
      </div>
    </div>

    ${isAvailable && !displayName ? `
      <div class="mt-2 flex items-center gap-2 text-xs text-slate-500">
        <span class="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
        <span>Tempat tidur kosong &bull; Siap penempatan</span>
      </div>
    ` : `
      <div class="mt-2.5 space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-start gap-2 min-w-0 flex-1">
            <span class="w-2.5 h-2.5 rounded-full ${dotClass} shrink-0 mt-1.5"></span>
            <div class="min-w-0 flex-1">
              <div class="text-sm font-bold text-slate-900 leading-snug break-words">${escapeHtml(displayName || '— Tanpa Nama —')}</div>
              ${r.age ? `<span class="text-[11px] font-semibold text-slate-500">${escapeHtml(r.age)}${r.jk ? ` &bull; ${escapeHtml(r.jk)}` : ''}</span>` : ''}
            </div>
          </div>

          ${!isPublic ? (
            r.norm ? `
              <button type="button" class="btn-open-patient-drawer shrink-0 min-h-[34px] px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 active:bg-blue-200 text-blue-700 border border-blue-200/90 font-mono text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer" title="Buka Detail &amp; Edit Pasien">
                <span>${escapeHtml(r.norm)}</span>
                <svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
              </button>
            ` : (canEdit ? `
              <button type="button" class="btn-open-add-patient-modal-row shrink-0 min-h-[34px] px-2.5 py-1 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 border border-dashed border-slate-300 text-xs font-bold transition cursor-pointer" data-bed="${escapeHtml(r.bedCode)}">+ RM</button>
            ` : '')
          ) : ''}
        </div>

        ${displayDiag ? `
          <div class="rounded-lg bg-slate-50 border border-slate-200/70 px-2.5 py-1.5">
            <span class="block text-[10px] font-bold uppercase tracking-wide text-slate-400">Diagnosa Medis</span>
            <p class="text-xs font-semibold text-slate-800 leading-snug break-words">${escapeHtml(displayDiag)}</p>
          </div>
        ` : ''}

        <div class="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-1 text-[11px]">
          <div class="min-w-0">
            <span class="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Tgl MRS / Lama</span>
            <span class="block font-semibold text-slate-700 truncate">${escapeHtml(r.tglMrs || '—')}${r.lama ? ` (${escapeHtml(r.lama)})` : ''}</span>
          </div>
          <div class="min-w-0">
            <span class="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Pembiayaan</span>
            <span class="block font-bold text-slate-800 truncate">${escapeHtml(r.pembiayaan || '—')}</span>
          </div>
          <div class="min-w-0">
            <span class="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Asal / Dari</span>
            <span class="block font-semibold text-slate-700 truncate">${escapeHtml(r.dari || r.asal || '—')}</span>
          </div>
          <div class="min-w-0">
            <span class="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Rencana PINRU</span>
            <span class="block font-bold truncate ${hasPinru ? 'text-blue-700' : 'text-slate-600'}">${escapeHtml(r.pinru || 'Tidak / Tetap')}</span>
          </div>
          ${extraBadgesHtml}
        </div>

        ${!isPublic ? `
          <div class="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2">
            <span class="text-[10px] text-slate-400 font-medium truncate">${r.penerima ? `Penerima: ${escapeHtml(r.penerima)}` : (r.admisi ? `Admisi: ${escapeHtml(r.admisi)}` : 'Ketuk untuk lihat detail lengkap')}</span>
            <button type="button" class="btn-open-patient-drawer inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-lg bg-slate-100 hover:bg-blue-50 active:bg-blue-100 text-slate-700 hover:text-blue-700 text-xs font-bold transition shrink-0 cursor-pointer">
              <span>${canEdit ? 'Detail &amp; Edit' : 'Lihat Detail'}</span>
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>
            </button>
          </div>
        ` : ''}
      </div>
    `}
  `;
}

/**
 * Render Tabel Pasien dengan Edit Inline di Semua Kolom, Dropdown Status,
 * dan Icon Hapus Pasien (Dinamis berbasis Skema Kolom Ruangan)
 */
function renderTableView(rows, wrapper, ward, container, canEdit, meta) {
  const isPublic = appState.currentRole === 'public_display';

  // Ambil skema kolom aktif dan hitung lebar minimum tabel
  const activeColKeys = getWardTableSchema(ward.id, ward.category);
  const minTableWidth = calculateTableMinWidth(activeColKeys);

  const tableCard = document.createElement('div');
  tableCard.className = 'bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden';

  // Render Header Kolom (THEAD) secara dinamis
  const theadColsHtml = activeColKeys.map(colKey => {
    const col = COLUMN_DEFINITIONS[colKey] || {
      key: colKey,
      label: colKey,
      widthClass: 'min-w-[120px]',
      thClass: 'text-left',
      sortable: true,
      sortKey: colKey
    };
    const isCenter = col.thClass?.includes('text-center');
    const sortKey = col.sortKey || col.key;
    const sortIconHtml = col.sortable ? getSortIcon(sortKey) : '';

    return `
      <th data-sort="${sortKey}" class="py-3 px-3 text-slate-700 text-[11px] font-black uppercase tracking-wider hover:bg-slate-200/90 cursor-pointer select-none group transition whitespace-nowrap ${col.widthClass} ${col.thClass}" title="Urutkan ${col.label}">
        <span class="inline-flex items-center ${isCenter ? 'justify-center' : 'justify-between'} gap-1 w-full whitespace-nowrap">
          <span>${col.label}</span>
          ${sortIconHtml}
        </span>
      </th>
    `;
  }).join('');

  const showMobileCards = mobileTableDisplay === 'cards';

  tableCard.innerHTML = `
    <!-- Header Aksi Ekspor & Info Bed -->
    <div class="px-3 sm:px-4 py-2.5 bg-slate-50 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2.5 text-xs">
      <div class="flex items-center gap-2 flex-wrap">
        <button type="button" id="btn-export-print" class="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold transition shadow-2xs text-[11px] cursor-pointer" title="Cetak Lembar Sensus Harian Tempat Tidur (PDF / Printer)">
          <svg class="w-3.5 h-3.5 text-slate-600" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4H7v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/></svg>
          <span>Cetak</span>
          <span class="hidden sm:inline">(Print)</span>
        </button>

        <button type="button" id="btn-export-excel" class="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100/90 text-emerald-800 font-bold transition shadow-2xs text-[11px] cursor-pointer" title="Unduh Data Tempat Tidur ke Format Excel (.csv kompatibel)">
          <svg class="w-3.5 h-3.5 text-emerald-700" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
          <span>Export Excel</span>
        </button>
      </div>

      <div class="flex items-center gap-2">
        <span class="text-[11px] font-semibold text-slate-500"><span class="hidden sm:inline">Menampilkan </span><strong class="text-slate-800 font-bold">${rows.length}</strong> Tempat Tidur</span>
      </div>
    </div>

    <!-- Bilah Kontrol Khusus Ponsel (Sortir & Mode Ringkas / Tabel Geser) -->
    <div class="md:hidden px-3 py-2 bg-white border-b border-slate-200/80 flex items-center justify-between gap-2">
      <div class="flex items-center gap-1.5 min-w-0 flex-1">
        <select id="mobile-table-sort" class="min-w-0 flex-1 max-w-[165px] min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 cursor-pointer" aria-label="Urutkan daftar bed">
          <option value="no" ${sortColumn === 'no' ? 'selected' : ''}>Urut: No. Urut</option>
          <option value="bedCode" ${sortColumn === 'bedCode' ? 'selected' : ''}>Urut: No. Kamar</option>
          <option value="name" ${sortColumn === 'name' ? 'selected' : ''}>Urut: Nama Pasien</option>
          <option value="status" ${sortColumn === 'status' ? 'selected' : ''}>Urut: Status Bed</option>
          <option value="lama" ${sortColumn === 'lama' ? 'selected' : ''}>Urut: Lama MRS</option>
        </select>
        <button type="button" id="btn-mobile-sort-dir" class="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-slate-50 active:bg-slate-100 text-slate-700 shrink-0 cursor-pointer" title="Ubah arah urutan (${sortDirection === 'asc' ? 'Naik' : 'Turun'})" aria-label="Ubah arah urutan">
          ${sortDirection === 'asc'
            ? `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 4h13M3 8h9m-9 4h6m4 0l4-4m0 0l4 4m-4-4v12"/></svg>`
            : `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 4h13M3 8h9m-9 4h9m5-4v12m0 0l-4-4m4 4l4-4"/></svg>`
          }
        </button>
      </div>

      <div class="p-0.5 rounded-lg bg-slate-100 border border-slate-200 flex items-center gap-0.5 shrink-0 text-[11px] font-bold">
        <button type="button" id="btn-mobile-mode-cards" class="px-2.5 py-1.5 rounded-md transition cursor-pointer ${showMobileCards ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'}">
          Ringkas
        </button>
        <button type="button" id="btn-mobile-mode-scroll" class="px-2.5 py-1.5 rounded-md transition cursor-pointer ${!showMobileCards ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'}">
          Tabel
        </button>
      </div>
    </div>

    <!-- Tampilan Daftar Pasien Khusus Ponsel (< 768px) -->
    <div id="ward-mobile-patient-list" class="${showMobileCards ? 'md:hidden' : 'hidden'} divide-y divide-slate-200/80 bg-white"></div>

    <!-- Petunjuk Geser Horizontal Saat Mode Tabel Geser Aktif di Ponsel -->
    ${!showMobileCards ? `
      <div class="md:hidden px-3 py-1.5 bg-blue-50/80 border-b border-blue-100 text-[11px] font-semibold text-blue-800 flex items-center justify-between gap-2">
        <span>Geser tabel ke kanan untuk melihat seluruh kolom</span>
        <svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3"/></svg>
      </div>
    ` : ''}

    <!-- Container Table Scrollable Horizontal & Vertical -->
    <div id="ward-desktop-table-scroll" class="${showMobileCards ? 'hidden md:block' : 'block'} overflow-x-auto md:max-h-[660px] md:overflow-y-auto relative" style="-webkit-overflow-scrolling: touch;">
      <table class="w-full text-left border-collapse text-xs" style="min-width: ${minTableWidth}px;">
        <thead class="sticky top-0 z-30 bg-slate-100 text-slate-700 text-[11px] font-black uppercase tracking-wider border-b border-slate-200 shadow-2xs whitespace-nowrap">
          <tr>
            ${theadColsHtml}
          </tr>
        </thead>
        <tbody id="ward-patient-table-tbody" class="divide-y divide-slate-100 font-medium"></tbody>
      </table>
    </div>

    <!-- Datalist Autofill Unit Asal dari Master Ruangan -->
    <datalist id="master-ruangan-dari-options">
      ${getMasterAsalUnitList().map(u => `<option value="${u}"></option>`).join('')}
    </datalist>
  `;

  wrapper.appendChild(tableCard);

  // Pasang event listener tombol Ekspor (PRINT & EXCEL)
  tableCard.querySelector('#btn-export-print')?.addEventListener('click', () => {
    printWardBedsTable(ward, rows);
  });
  tableCard.querySelector('#btn-export-excel')?.addEventListener('click', () => {
    exportWardBedsToCsv(ward, rows);
  });

  // Event listener kontrol khusus ponsel (Sortir & Toggle Ringkas / Tabel Geser)
  tableCard.querySelector('#mobile-table-sort')?.addEventListener('change', (e) => {
    sortColumn = e.target.value;
    sortDirection = 'asc';
    renderFilteredBody(ward, container, canEdit, meta);
  });
  tableCard.querySelector('#btn-mobile-sort-dir')?.addEventListener('click', () => {
    sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
    renderFilteredBody(ward, container, canEdit, meta);
  });
  tableCard.querySelector('#btn-mobile-mode-cards')?.addEventListener('click', () => {
    if (mobileTableDisplay !== 'cards') {
      mobileTableDisplay = 'cards';
      renderFilteredBody(ward, container, canEdit, meta);
    }
  });
  tableCard.querySelector('#btn-mobile-mode-scroll')?.addEventListener('click', () => {
    if (mobileTableDisplay !== 'scroll') {
      mobileTableDisplay = 'scroll';
      renderFilteredBody(ward, container, canEdit, meta);
    }
  });

  // Pasang event listener pengurutan kolom header tabel
  tableCard.querySelectorAll('thead th[data-sort]').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.dataset.sort;
      if (!col) return;
      if (sortColumn === col) {
        sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
      } else {
        sortColumn = col;
        sortDirection = 'asc';
      }
      renderFilteredBody(ward, container, canEdit, meta);
    });
  });

  const mobileListEl = tableCard.querySelector('#ward-mobile-patient-list');
  const tbody = tableCard.querySelector('#ward-patient-table-tbody');

  rows.forEach((r, idx) => {
    const rowNo = idx + 1;
    const isAvailable = r.status === 'Tersedia';
    const statusSelectClass = getStatusSelectClass(r.status);

    // 1. Render item daftar khusus ponsel
    if (mobileListEl && showMobileCards) {
      const card = document.createElement('article');
      card.className = `p-3.5 transition ${isAvailable ? 'bg-slate-50/40' : 'bg-white'}`;
      card.innerHTML = renderMobilePatientCardHtml(r, rowNo, activeColKeys, canEdit, isPublic);

      if (canEdit) {
        card.querySelector('.field-status-select')?.addEventListener('change', (e) => {
          handleBedStatusChange(r, e.target.value, ward, container, canEdit, meta);
        });
        card.querySelector('.btn-clear-patient')?.addEventListener('click', () => {
          handleClearBedPatient(r, ward, container, canEdit, meta);
        });
      }

      card.querySelectorAll('.btn-open-patient-drawer').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          openPatientDrawer(ward, r, canEdit, () => {
            recalculateWardCounts(ward);
            renderFilteredBody(ward, container, canEdit, meta);
            updateWardHud(ward.id);
            renderSidebarWards();
          });
        });
      });

      card.querySelectorAll('.btn-open-add-patient-modal-row, .btn-open-add-patient-modal').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          openAddPatientModal(ward, r.bedCode, canEdit, () => {
            recalculateWardCounts(ward);
            renderFilteredBody(ward, container, canEdit, meta);
            updateWardHud(ward.id);
            renderSidebarWards();
          });
        });
      });

      mobileListEl.appendChild(card);
    }

    // 2. Render baris tabel penuh (Desktop & Mode Tabel Geser)
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-blue-50/50 group transition duration-75';

    const inputBaseClass = canEdit
      ? 'w-full bg-transparent hover:bg-slate-50 focus:bg-white border border-transparent hover:border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 rounded-md px-1.5 py-1 text-xs transition font-semibold text-slate-800 whitespace-nowrap'
      : 'w-full bg-transparent border-0 px-1.5 py-1 text-xs text-slate-800 cursor-default whitespace-nowrap';

    tr.innerHTML = activeColKeys.map(colKey => {
      return renderCellHtml(colKey, r, rowNo, ward, canEdit, isPublic, statusSelectClass, inputBaseClass);
    }).join('');

    if (canEdit) {
      tr.querySelectorAll('input[data-field], select[data-field]').forEach(input => {
        input.addEventListener('change', async (e) => {
          const field = e.target.dataset.field;
          const val = e.target.value.trim();
          r[field] = val;

          if (field === 'name' && val && r.status === 'Tersedia') {
            r.status = 'Terisi';
            if (!r.norm) {
              r.norm = `02-${Math.floor(10 + Math.random() * 89)}-${Math.floor(10 + Math.random() * 89)}`;
            }
            recalculateWardCounts(ward);
            renderFilteredBody(ward, container, canEdit, meta);
            updateWardHud(ward.id);
            renderSidebarWards();
          }

          if (field === 'tglMrs') {
            const newLama = calculateLengthOfStay(val, r.status, r.lama);
            if (newLama) {
              r.lama = newLama;
              const lamaEl = tr.querySelector('input[data-field="lama"]');
              if (lamaEl) lamaEl.value = newLama;
            }
          }

          showToast(`Data ${r.bedCode} diperbarui (${field}).`, 'info');

          const conn = getConnectionState();
          if (conn.isConnected) {
            await updateBedStatusDb(r.bedCode, r.status === 'Tersedia' ? 'available' : 'occupied', appState.currentNip, appState.currentRole, {
              bed_code: r.bedCode,
              ward: ward.id,
              patient_name: r.name,
              diagnosis: r.diag,
              class_type: r.bedClass
            });
          }
        });
      });

      const statusSelect = tr.querySelector('.field-status-select');
      statusSelect?.addEventListener('change', (e) => {
        handleBedStatusChange(r, e.target.value, ward, container, canEdit, meta);
      });

      const clearBtn = tr.querySelector('.btn-clear-patient');
      clearBtn?.addEventListener('click', () => {
        handleClearBedPatient(r, ward, container, canEdit, meta);
      });
    }

    tr.querySelector('.btn-open-patient-drawer')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openPatientDrawer(ward, r, canEdit, () => {
        recalculateWardCounts(ward);
        renderFilteredBody(ward, container, canEdit, meta);
        updateWardHud(ward.id);
        renderSidebarWards();
      });
    });

    tr.querySelectorAll('.btn-open-add-patient-modal-row, .btn-open-add-patient-modal, #btn-open-add-patient-modal').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openAddPatientModal(ward, r.bedCode, canEdit, () => {
          recalculateWardCounts(ward);
          renderFilteredBody(ward, container, canEdit, meta);
          updateWardHud(ward.id);
          renderSidebarWards();
        });
      });
    });

    tbody.appendChild(tr);
  });
}

/**
 * Render Tampilan Grid Card (Opsional jika pengguna beralih mode)
 */
function renderGridView(rows, wrapper, ward, container, canEdit, meta) {
  const grid = document.createElement('div');
  grid.className = 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-3';
  wrapper.appendChild(grid);

  rows.forEach(r => {
    let statusStyle = 'bg-emerald-50 border-emerald-200/90 text-emerald-800';
    let dotColor = 'bg-emerald-500';

    if (r.status === 'Terisi') {
      statusStyle = 'bg-rose-50 border-rose-200/90 text-rose-800';
      dotColor = 'bg-rose-500';
    } else if (r.status === 'Rencana PP') {
      statusStyle = 'bg-sky-50 border-sky-200 text-sky-800';
      dotColor = 'bg-sky-500';
    } else if (r.status === 'Inden IGD') {
      statusStyle = 'bg-amber-50 border-amber-200/90 text-amber-800';
      dotColor = 'bg-amber-500';
    }

    const card = document.createElement('div');
    card.className = `p-3 rounded-2xl border text-left transition relative flex flex-col justify-between min-h-[110px] ${statusStyle} ${canEdit ? 'hover:shadow-md' : 'opacity-85'}`;

    card.innerHTML = `
      <div class="flex items-start justify-between w-full">
        <div>
          <span class="text-xs font-black tracking-tight block">${r.bedCode}</span>
          <span class="text-[10px] font-bold text-slate-500 uppercase tracking-wider">${r.classLabel}</span>
        </div>
        <span class="w-2.5 h-2.5 rounded-full ${dotColor} shrink-0 mt-0.5"></span>
      </div>
      <div class="my-1 truncate">
        <span class="text-[11px] font-bold block truncate">${r.name || '— Bed Kosong —'}</span>
        <span class="text-[10px] text-slate-500 truncate block">${r.diag || 'Tersedia Siap Pakai'}</span>
      </div>
      <div class="pt-1.5 border-t border-black/5 flex items-center justify-between gap-1">
        <span class="text-[10px] font-extrabold truncate">${r.status}</span>
        ${canEdit ? `
          ${r.status === 'Tersedia' ? `
            <button type="button" class="btn-grid-add px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition flex items-center gap-1 cursor-pointer" title="Input Pasien ke Bed Ini">
              <svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 4v16m8-8H4"/></svg>
              <span>+ Pasien</span>
            </button>
          ` : `
            <button type="button" class="btn-grid-clear p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-100 transition shrink-0" title="Hapus Pasien">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
            </button>
          `}
        ` : ''}
      </div>
    `;

    if (canEdit) {
      card.querySelector('.btn-grid-add')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openAddPatientModal(ward, r.bedCode, canEdit, () => {
          recalculateWardCounts(ward);
          renderFilteredBody(ward, container, canEdit, meta);
          updateWardHud(ward.id);
          renderSidebarWards();
        });
      });

      card.querySelector('.btn-grid-clear')?.addEventListener('click', async (e) => {
        e.stopPropagation();
        r.norm = '';
        r.name = '';
        r.diag = '';
        r.status = 'Tersedia';
        recalculateWardCounts(ward);
        showToast(`Bed ${r.bedCode} dikosongkan.`, 'success');
        renderFilteredBody(ward, container, canEdit, meta);
        updateWardHud(ward.id);
        renderSidebarWards();
      });
    }

    grid.appendChild(card);
  });
}
