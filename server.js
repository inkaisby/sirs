/**
 * SIIRS Local Server & Hybrid SIMRS + BDRS API Gateway
 * RSUD Dr. M. Soewandhie Surabaya
 *
 * Fitur:
 * - Static web server SIIRS di port 3300
 * - Konektor terautentikasi ke SIMRS (History Pasien: Data Utama + RI/RJ/IGD/Penunjang/Rujukan)
 * - Konektor fallback ke API BDRS (10.250.10.107)
 * - Header CORS & Private Network Access untuk localhost, LAN RS, dan https://siirs.vercel.app
 */

const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const ROOT_DIR = __dirname;

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(ROOT_DIR, '.env'));
loadEnvFile(path.join(ROOT_DIR, '.env.local'));

const PORT = Number(process.env.PORT || 3300);
const HOST = process.env.HOST || '0.0.0.0';
const BDRS_UPSTREAM_BASE = (process.env.BDRS_API_BASE || 'http://10.250.10.107/apibdrs/apibdrs').replace(/\/+$/, '');
const SIMRS_BASE_URL = (process.env.SIMRS_BASE_URL || 'http://10.255.200.252/SIMRS').replace(/\/+$/, '');
const SIMRS_USERNAME = process.env.SIMRS_USERNAME || '';
const SIMRS_PASSWORD = process.env.SIMRS_PASSWORD || '';
const GATEWAY_API_TOKEN = String(process.env.GATEWAY_API_TOKEN || '').trim();
const EXTRA_ALLOWED_ORIGINS = new Set(
  String(process.env.GATEWAY_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);
const UPSTREAM_TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS || 10000);
const CACHE_TTL_MS = Number(process.env.BDRS_CACHE_TTL_MS || 5 * 60 * 1000);
const SIMRS_SESSION_TTL_MS = 25 * 60 * 1000;
const MAX_BATCH_SIZE = 20;
const SIMRS_MAX_HEADER_SIZE = 262144;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8'
};

const BLOCKED_PREFIXES = ['/node_modules/', '/.git/', '/.playwright-cli/'];
const BLOCKED_FILES = new Set([
  '/server.js',
  '/build-bundle.js',
  '/package.json',
  '/package-lock.json',
  '/.env',
  '/.env.local',
  '/.env.example'
]);

const bdrsCache = new Map();
const simrsPatientCache = new Map();
const simrsHistoryCache = new Map();
const simrsVisitDetailCache = new Map();
const simrsOpsCache = new Map();
const OPS_CACHE_TTL_MS = 45 * 1000;

const simrsSession = {
  cookies: [],
  expiresAt: 0,
  loginPromise: null
};

function isGatewayAuthEnabled() {
  return GATEWAY_API_TOKEN.length > 0;
}

function safeTokenEquals(provided, expected) {
  const a = Buffer.from(String(provided || ''), 'utf8');
  const b = Buffer.from(String(expected || ''), 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractGatewayToken(req) {
  const authHeader = String(req.headers.authorization || '').trim();
  if (/^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, '').trim();
  }
  const customHeader = String(req.headers['x-gateway-token'] || '').trim();
  if (customHeader) return customHeader;
  return '';
}

function isAllowedOrigin(origin) {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (EXTRA_ALLOWED_ORIGINS.has(u.origin)) return true;
    if (u.origin === 'https://siirs.vercel.app') return true;
    if (u.hostname.endsWith('.vercel.app') && u.hostname.startsWith('siirs')) return true;
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
    if (u.hostname.startsWith('10.') || u.hostname.startsWith('192.168.')) return true;
    return false;
  } catch {
    return false;
  }
}

function applyCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else if (!origin) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, X-Requested-With, Authorization, X-Gateway-Token');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Max-Age', '600');
}

function enforceGatewayAuth(req, res) {
  if (!isGatewayAuthEnabled()) return true;
  const provided = extractGatewayToken(req);
  if (safeTokenEquals(provided, GATEWAY_API_TOKEN)) return true;

  sendJson(req, res, 401, {
    ok: false,
    code: 401,
    auth_required: true,
    message: provided
      ? 'Token autentikasi Gateway SIMRS tidak valid. Periksa Pengaturan Gateway di SIIRS.'
      : 'Gateway SIMRS dilindungi token. Masukkan Token Autentikasi di Pengaturan Gateway SIIRS.'
  });
  return false;
}

function sendJson(req, res, statusCode, payload) {
  applyCorsHeaders(req, res);
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function sanitizeNorm(raw) {
  return String(raw || '').replace(/\D/g, '').trim();
}

function parseGender(val) {
  const v = String(val || '').trim().toUpperCase();
  if (v === 'L' || v === 'M' || v === '1' || v.startsWith('LAKI')) return 'Laki-laki';
  if (v === 'P' || v === 'F' || v === '2' || v.startsWith('PEREM')) return 'Perempuan';
  return '';
}

function mapPembiayaanToSiirs(rawText) {
  const s = String(rawText || '').trim().toUpperCase();
  if (!s) return '';
  if (s.includes('UMUM') || s.includes('PRIBADI')) return 'Umum';
  if (s.includes('JKK') || s.includes('JASA RAHARJA') || s.includes('BPJS TK') || s.includes('KETENAGAKERJAAN')) return 'JKK';
  if (s.includes('NON PBI') || s.includes('NPBI') || s.includes('MANDIRI') || s.includes('PPU')) {
    if (s.includes('3') || s.includes('III')) return 'NPBI 3';
    if (s.includes('2') || s.includes('II')) return 'NPBI 2';
    return 'NPBI 1';
  }
  if (s.includes('PBI') || s.includes('JAMKESDA') || s.includes('KIS') || s.includes('JKN') || s.includes('BPJS')) return 'PBI';
  if (s.includes('PIUTANG')) return 'Piutang';
  if (s.includes('ASURANSI') || s.includes('ADMEDIKA') || s.includes('INHEALTH')) return 'Asuransi Lain';
  return '';
}

function parseDateTimeToSiirs(rawDateTime) {
  const s = String(rawDateTime || '').trim();
  if (!s) return { dateDisplay: '', dateTimeDisplay: '', iso: '' };
  const match = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[\sT](\d{2}:\d{2}(?::\d{2})?))?/);
  if (!match) return { dateDisplay: s, dateTimeDisplay: s, iso: s };
  const [, y, m, d, time] = match;
  const dateDisplay = `${d}/${m}/${y}`;
  const timePart = time ? (time.length === 5 ? `${time}:00` : time) : '00:00:00';
  return {
    dateDisplay,
    dateTimeDisplay: `${dateDisplay} ${timePart}`,
    iso: s
  };
}

function parseBirthInfo(tglLhr) {
  const raw = String(tglLhr || '').trim();
  if (!raw) return { iso: '', display: '', ageYears: null, ageText: '' };

  let y = 0, m = 0, d = 0;
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    y = Number(raw.slice(0, 4));
    m = Number(raw.slice(5, 7));
    d = Number(raw.slice(8, 10));
  } else if (/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.test(raw)) {
    const match = raw.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    d = Number(match[1]);
    m = Number(match[2]);
    y = Number(match[3]);
  }

  if (!y || !m || !d) return { iso: raw, display: raw, ageYears: null, ageText: '' };

  const birth = new Date(y, m - 1, d);
  if (Number.isNaN(birth.getTime())) return { iso: raw, display: raw, ageYears: null, ageText: '' };

  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
    age--;
  }
  const validAge = age >= 0 && age <= 130 ? age : null;
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const display = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;

  return {
    iso,
    display,
    ageYears: validAge,
    ageText: validAge !== null ? `${validAge} Th` : ''
  };
}

function cleanStr(val) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\s+/g, ' ').trim();
}

function parseExtJsJson(rawText) {
  let clean = String(rawText || '').trim();
  if (!clean) return { total: 0, results: [] };
  if (clean.startsWith('(') && clean.endsWith(')')) {
    clean = clean.slice(1, -1).trim();
  }
  if (/^\{\s*failure\s*:\s*true\s*\}$/i.test(clean)) {
    return { total: 0, results: [], failure: true };
  }
  try {
    return JSON.parse(clean);
  } catch {
    // Beberapa endpoint CodeIgniter/ExtJS mengembalikan key tanpa tanda kutip, mis. {total:0,results:[]}
    const quoted = clean.replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*:)/g, '$1"$2"$3');
    return JSON.parse(quoted);
  }
}

function mergeCookies(existing, incoming) {
  const map = new Map();
  for (const c of [...existing, ...incoming]) {
    const idx = c.indexOf('=');
    if (idx > 0) map.set(c.slice(0, idx), c.slice(idx + 1));
  }
  return Array.from(map.entries()).map(([k, v]) => `${k}=${v}`);
}

function httpRequest(targetUrl, { method = 'GET', headers = {}, body = null, timeoutMs = UPSTREAM_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;
    const startedAt = Date.now();
    const reqHeaders = {
      'User-Agent': 'SIIRS-Gateway/2.1',
      ...headers
    };
    if (body !== null && body !== undefined) {
      reqHeaders['Content-Length'] = Buffer.byteLength(body);
    }

    const req = client.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method,
        headers: reqHeaders,
        maxHeaderSize: SIMRS_MAX_HEADER_SIZE
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const setCookies = (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]);
          resolve({
            statusCode: res.statusCode || 500,
            latencyMs: Date.now() - startedAt,
            setCookies,
            body: Buffer.concat(chunks).toString('utf8')
          });
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Timeout menghubungi ${parsed.hostname} (${timeoutMs} ms)`));
    });
    req.on('error', reject);
    if (body !== null && body !== undefined) req.write(body);
    req.end();
  });
}

// ============================================================================
// 1. SIMRS AUTHENTICATED CONNECTOR (10.255.200.252/SIMRS)
// ============================================================================

function isSimrsConfigured() {
  return Boolean(SIMRS_BASE_URL && SIMRS_USERNAME && SIMRS_PASSWORD);
}

async function loginSimrs(force = false) {
  if (!isSimrsConfigured()) {
    throw new Error('Kredensial SIMRS belum dikonfigurasi di file .env (SIMRS_USERNAME / SIMRS_PASSWORD).');
  }

  const now = Date.now();
  if (!force && simrsSession.cookies.length > 0 && simrsSession.expiresAt > now) {
    return simrsSession.cookies;
  }

  if (simrsSession.loginPromise) {
    return simrsSession.loginPromise;
  }

  simrsSession.loginPromise = (async () => {
    try {
      let cookies = [];
      const init = await httpRequest(`${SIMRS_BASE_URL}/`, { method: 'GET', timeoutMs: 7000 });
      cookies = mergeCookies(cookies, init.setCookies);

      const form = `username=${encodeURIComponent(SIMRS_USERNAME)}&password=${encodeURIComponent(SIMRS_PASSWORD)}`;
      const loginRes = await httpRequest(`${SIMRS_BASE_URL}/index.php?c=c_login&m=verify`, {
        method: 'POST',
        headers: {
          Cookie: cookies.join('; '),
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: form,
        timeoutMs: 8000
      });

      cookies = mergeCookies(cookies, loginRes.setCookies);
      const okLogin = /success\s*:\s*true/i.test(loginRes.body) || /"success"\s*:\s*true/i.test(loginRes.body);
      if (!okLogin) {
        throw new Error('Login SIMRS ditolak. Periksa SIMRS_USERNAME dan SIMRS_PASSWORD pada .env.');
      }

      simrsSession.cookies = cookies;
      simrsSession.expiresAt = Date.now() + SIMRS_SESSION_TTL_MS;
      return cookies;
    } finally {
      simrsSession.loginPromise = null;
    }
  })();

  return simrsSession.loginPromise;
}

async function simrsPostJson(endpointPath, paramsObj = {}, retryAuth = true) {
  const cookies = await loginSimrs(false);
  const body = Object.entries(paramsObj)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v === undefined || v === null ? '' : String(v))}`)
    .join('&');

  const url = `${SIMRS_BASE_URL}/${endpointPath.replace(/^\/+/, '')}`;
  const res = await httpRequest(url, {
    method: 'POST',
    headers: {
      Cookie: cookies.join('; '),
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Requested-With': 'XMLHttpRequest'
    },
    body,
    timeoutMs: UPSTREAM_TIMEOUT_MS
  });

  if (res.setCookies.length > 0) {
    simrsSession.cookies = mergeCookies(simrsSession.cookies, res.setCookies);
  }

  // Jika SIMRS me-redirect/mengembalikan HTML halaman login, re-login 1x
  if (retryAuth && (res.body.includes('c_login') || res.body.includes('<!DOCTYPE html'))) {
    await loginSimrs(true);
    return simrsPostJson(endpointPath, paramsObj, false);
  }

  const parsed = parseExtJsJson(res.body);
  return { parsed, latencyMs: res.latencyMs };
}

function deduplicateByKey(rows, keyName) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = row && row[keyName] !== undefined && row[keyName] !== null ? String(row[keyName]) : null;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(row);
  }
  return out;
}

function normalizeSimrsHistoryBundle(rawHistory) {
  const riRows = (rawHistory.ri || []).map((row) => {
    const masuk = parseDateTimeToSiirs(row.kamarpasien_masuk);
    const keluar = parseDateTimeToSiirs(row.kamarpasien_keluar);
    return {
      pendaftaran_id: cleanStr(row.pendaftaran_id),
      pendaftaran_no: cleanStr(row.pendaftaran_no),
      kamarpasien_id: cleanStr(row.kamarpasien_id),
      tgl_masuk: masuk.dateDisplay,
      jam_masuk: masuk.dateTimeDisplay,
      tgl_masuk_iso: cleanStr(row.kamarpasien_masuk),
      tgl_keluar: keluar.dateDisplay,
      tgl_keluar_iso: cleanStr(row.kamarpasien_keluar),
      masih_dirawat: !cleanStr(row.kamarpasien_keluar),
      ruang: cleanStr(row.ruang_nama),
      kamar: cleanStr(row.kamar_no),
      bed: cleanStr(row.bed_no),
      kelas: cleanStr(row.kelas_nama),
      dpjp: cleanStr(row.dokter_nama),
      cara_bayar: cleanStr(row.m_bayar_id_nama),
      pembiayaan_siirs: mapPembiayaanToSiirs(row.m_bayar_id_nama)
    };
  });

  const rjRows = (rawHistory.rj || []).map((row) => {
    const mrs = parseDateTimeToSiirs(row.pendaftaran_mrs);
    return {
      pendaftaran_id: cleanStr(row.pendaftaran_id),
      pendaftaran_no: cleanStr(row.pendaftaran_no),
      tgl_kunjungan: mrs.dateDisplay,
      tgl_kunjungan_iso: cleanStr(row.pendaftaran_mrs),
      poli: cleanStr(row.unit_nama),
      dokter: cleanStr(row.dokter_nama),
      cara_bayar: cleanStr(row.m_bayar_id_nama),
      status_konsul: cleanStr(row.pendaftaran_status_konsul)
    };
  });

  // SIMRS get_history_igd mengembalikan duplikasi baris JOIN, deduplikasi via pendaftaran_id
  const igdRows = deduplicateByKey(rawHistory.igd || [], 'pendaftaran_id').map((row) => {
    const mrs = parseDateTimeToSiirs(row.pendaftaran_mrs);
    const krs = parseDateTimeToSiirs(row.pendaftaran_krs);
    return {
      pendaftaran_id: cleanStr(row.pendaftaran_id),
      pendaftaran_no: cleanStr(row.pendaftaran_no),
      tgl_mrs: mrs.dateDisplay,
      jam_mrs: mrs.dateTimeDisplay,
      tgl_mrs_iso: cleanStr(row.pendaftaran_mrs),
      tgl_krs: krs.dateDisplay,
      tgl_krs_iso: cleanStr(row.pendaftaran_krs),
      triage: cleanStr(row.pendaftaran_darurat),
      kondisi_mrs: cleanStr(row.kondisi_mrs),
      kondisi_krs: cleanStr(row.kondisi_krs),
      cara_bayar: cleanStr(row.bayar_nama || row.m_bayar_id_nama)
    };
  });

  const pmRows = (rawHistory.pm || []).map((row) => {
    const mrs = parseDateTimeToSiirs(row.pendaftaran_mrs);
    return {
      pmedispasien_id: cleanStr(row.pmedispasien_id),
      pendaftaran_id: cleanStr(row.pendaftaran_id || row.t_pendaftaran_id),
      pendaftaran_no: cleanStr(row.pendaftaran_no),
      tgl_periksa: mrs.dateDisplay,
      tgl_periksa_iso: cleanStr(row.pendaftaran_mrs),
      jenis: cleanStr(row.penunjangmedis_jenis),
      nama_pemeriksaan: cleanStr(row.penunjangmedis_nama),
      dokter: cleanStr(row.dokter_nama),
      hasil: cleanStr(row.pmedispasien_hasil || row.hasil1 || row.hasil2),
      keterangan: cleanStr(row.pmedispasien_keterangan)
    };
  });

  const rujukanRows = (rawHistory.rujukan || []).map((row) => ({
    rujukan_id: cleanStr(row.rujukanpasien_id),
    tanggal: cleanStr(row.rujukanpasien_tanggal),
    nomor: cleanStr(row.rujukanpasien_nomor || row.rujukanpasien_no),
    asal: cleanStr(row.rujukanpasien_asal || row.ppk_nama),
    tujuan: cleanStr(row.rujukanpasien_tujuan || row.unit_nama),
    diagnosa: cleanStr(row.rujukanpasien_diagnosa || row.icd_nama),
    keterangan: cleanStr(row.rujukanpasien_keterangan)
  }));

  return {
    rawat_inap: riRows,
    rawat_jalan: rjRows,
    igd: igdRows,
    penunjang_medis: pmRows,
    rujukan: rujukanRows,
    summary: {
      total_ri: Number(rawHistory.totals?.ri ?? riRows.length),
      total_rj: Number(rawHistory.totals?.rj ?? rjRows.length),
      total_igd: igdRows.length,
      total_pm: Number(rawHistory.totals?.pm ?? pmRows.length),
      total_rujukan: Number(rawHistory.totals?.rujukan ?? rujukanRows.length),
      active_ri: riRows.find((x) => x.masih_dirawat) || riRows[0] || null,
      latest_igd: igdRows[0] || null,
      latest_rj: rjRows[0] || null
    }
  };
}

function normalizeSimrsPatient(rawRow, history = null) {
  if (!rawRow || typeof rawRow !== 'object') return null;

  const norm = sanitizeNorm(rawRow.pasien_norm || '');
  const nama = cleanStr(rawRow.pasien_nama);
  const birth = parseBirthInfo(rawRow.pasien_tanggallahir);
  const jk = parseGender(rawRow.pasien_kelamin);

  const addrParts = [
    cleanStr(rawRow.pasien_alamat),
    cleanStr(rawRow.m_kelurahan_id_nama),
    cleanStr(rawRow.m_kecamatan_id_nama),
    cleanStr(rawRow.m_kota_id_nama),
    cleanStr(rawRow.m_propinsi_id_nama)
  ].filter(Boolean);
  const alamatLengkap = addrParts.join(', ');
  const noTelp = cleanStr(rawRow.pasien_nohp || rawRow.pasien_notelp);
  const rawBayar = cleanStr(rawRow.m_bayar_id_nama || rawRow.m_jenispasien_id_nama);
  const activeRi = history?.summary?.active_ri || null;
  const latestIgd = history?.summary?.latest_igd || null;
  const dpjp = cleanStr(activeRi?.dpjp || rawRow.prdokter_dokternama || history?.summary?.latest_rj?.dokter);

  return {
    id_simrs: cleanStr(rawRow.pasien_id),
    norm,
    nik: cleanStr(rawRow.pasien_nik),
    nama,
    name: nama,
    sebutan: cleanStr(rawRow.pasien_sebut),
    jenkel: cleanStr(rawRow.pasien_kelamin),
    jk,
    tgl_lhr: birth.iso,
    tglLahir: birth.display,
    usia_tahun: birth.ageYears,
    age: birth.ageText,
    usia_detail: cleanStr(rawRow.pasien_usia),
    no_telp: cleanStr(rawRow.pasien_notelp),
    no_hp: cleanStr(rawRow.pasien_nohp),
    noTelp,
    gol_darah: cleanStr(rawRow.pasien_goldarah),
    golDarah: cleanStr(rawRow.pasien_goldarah),
    bb: cleanStr(rawRow.pasien_bb),
    tb: cleanStr(rawRow.pasien_tb),
    alamat: cleanStr(rawRow.pasien_alamat),
    kelurahan: cleanStr(rawRow.m_kelurahan_id_nama),
    kecamatan: cleanStr(rawRow.m_kecamatan_id_nama),
    kota: cleanStr(rawRow.m_kota_id_nama),
    propinsi: cleanStr(rawRow.m_propinsi_id_nama),
    alamat_lengkap: alamatLengkap || cleanStr(rawRow.pasien_alamat),
    jenis_pasien: cleanStr(rawRow.m_jenispasien_id_nama),
    cara_bayar: rawBayar,
    pembiayaan: mapPembiayaanToSiirs(activeRi?.cara_bayar || rawBayar),
    dpjp,
    tglMrs: activeRi?.tgl_masuk || latestIgd?.tgl_mrs || '',
    jamMrs: activeRi?.jam_masuk || latestIgd?.jam_mrs || '',
    ruang_terakhir: activeRi?.ruang || (latestIgd ? 'IGD' : ''),
    bed_terakhir: activeRi ? [activeRi.kamar, activeRi.bed].filter(Boolean).join(' ') : '',
    kelas_terakhir: activeRi?.kelas || '',
    triage_igd_terakhir: latestIgd?.triage || '',
    aktif: cleanStr(rawRow.pasien_aktif),
    norm_aktif: cleanStr(rawRow.pasien_norm_aktif),
    tempat_menaruh: cleanStr(rawRow.prdokter_tempat),
    keterangan: cleanStr(rawRow.pasien_keterangan),
    tempat_lahir: cleanStr(rawRow.m_kota_id_tempatlahir_nama || rawRow.pasien_tempatlahir),
    negara: cleanStr(rawRow.m_negara_id_nama),
    status_kawin: cleanStr(rawRow.m_status_id_nama),
    source: 'SIMRS_HISTORY',
    ...(history ? { history } : {})
  };
}

async function searchPatientsFromSimrs(rawQuery, { limit = 20 } = {}) {
  const query = cleanStr(rawQuery);
  if (!query) {
    return {
      ok: false,
      code: 400,
      query: '',
      total: 0,
      count: 0,
      results: [],
      message: 'Masukkan No. RM atau nama pasien untuk mencari.'
    };
  }

  const startedAt = Date.now();
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
  let simrsError = null;

  if (isSimrsConfigured()) {
    try {
      const listRes = await simrsPostJson('index.php/rekammedis/c_t_historypasien/get_action', {
        task: 'LIST',
        query,
        start: 0,
        limit: safeLimit
      });

      const rawRows = Array.isArray(listRes.parsed.results) ? listRes.parsed.results : [];
      const results = rawRows.map((row) => ({
        ...normalizeSimrsPatient(row, null),
        raw: row
      }));

      return {
        ok: true,
        code: 200,
        source: 'SIMRS_HISTORY',
        query,
        total: Number(listRes.parsed.total ?? results.length),
        count: results.length,
        latencyMs: Date.now() - startedAt,
        results
      };
    } catch (err) {
      simrsError = err.message;
    }
  }

  const numericNorm = sanitizeNorm(query);
  if (numericNorm && numericNorm === query.replace(/\s+/g, '')) {
    const bdrsRes = await fetchPatientFromBdrs(numericNorm, { bypassCache: false });
    const results = bdrsRes.found && bdrsRes.data ? [{ ...bdrsRes.data, raw: bdrsRes.raw }] : [];
    return {
      ok: true,
      code: 200,
      source: 'BDRS_SIMRS',
      fallback_reason: simrsError,
      query,
      total: results.length,
      count: results.length,
      latencyMs: Date.now() - startedAt,
      results
    };
  }

  throw new Error(simrsError || 'Server SIMRS tidak dapat dihubungi untuk pencarian pasien.');
}

async function fetchSimrsHistoryByPatient(pasienId, pasienNorm, { bypassCache = false, limit = 20 } = {}) {
  const cacheKey = `${pasienId}:${pasienNorm}:${limit}`;
  const now = Date.now();
  if (!bypassCache && simrsHistoryCache.has(cacheKey)) {
    const entry = simrsHistoryCache.get(cacheKey);
    if (entry.expiresAt > now) return { ...entry.data, cached: true };
    simrsHistoryCache.delete(cacheKey);
  }

  const safePost = (ep, params) =>
    simrsPostJson(ep, params).catch(() => ({ parsed: { total: 0, results: [] } }));

  const [rjRes, riRes, igdRes, pmRes, rujRes] = await Promise.all([
    safePost('index.php/rekammedis/c_t_historypasien/get_history_rj', {
      m_pasien_id: pasienId,
      m_pasien_norm: pasienNorm,
      start: 0,
      limit
    }),
    safePost('index.php/rekammedis/c_t_historypasien/get_history_ri', {
      m_pasien_id: pasienId,
      m_pasien_norm: pasienNorm,
      start: 0,
      limit
    }),
    safePost('index.php/rekammedis/c_t_historypasien/get_history_igd', {
      m_pasien_id: pasienId,
      m_pasien_norm: pasienNorm,
      start: 0,
      limit: Math.max(limit * 3, 60)
    }),
    safePost('index.php/rekammedis/c_t_historypasien/get_history_pm', {
      m_pasien_id: pasienId,
      m_pasien_norm: pasienNorm,
      start: 0,
      limit
    }),
    safePost('index.php/rekammedis/c_t_historypasien/get_action', {
      task: 'LIST_RUJUKAN',
      pasien_norm: pasienNorm,
      start: 0,
      limit
    })
  ]);

  const normalized = normalizeSimrsHistoryBundle({
    ri: riRes.parsed.results || [],
    rj: rjRes.parsed.results || [],
    igd: igdRes.parsed.results || [],
    pm: pmRes.parsed.results || [],
    rujukan: rujRes.parsed.results || [],
    totals: {
      ri: riRes.parsed.total,
      rj: rjRes.parsed.total,
      igd: igdRes.parsed.total,
      pm: pmRes.parsed.total,
      rujukan: rujRes.parsed.total
    }
  });

  simrsHistoryCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, data: normalized });
  return { ...normalized, cached: false };
}

async function fetchSimrsVisitDetail(pendaftaranId, { visitType = 'ri', kamarpasienId = '', bypassCache = false, limit = 100 } = {}) {
  const cleanPendaftaranId = cleanStr(pendaftaranId);
  const cleanKamarId = cleanStr(kamarpasienId);
  const type = ['ri', 'igd', 'rj', 'pm'].includes(String(visitType).toLowerCase())
    ? String(visitType).toLowerCase()
    : 'ri';

  if (!cleanPendaftaranId) {
    return {
      ok: false,
      code: 400,
      message: 'Parameter pendaftaran_id wajib diisi.',
      detail: null
    };
  }

  const cacheKey = `${type}:${cleanPendaftaranId}:${cleanKamarId}:${limit}`;
  const now = Date.now();
  if (!bypassCache && simrsVisitDetailCache.has(cacheKey)) {
    const entry = simrsVisitDetailCache.get(cacheKey);
    if (entry.expiresAt > now) {
      return { ...entry.result, cached: true };
    }
    simrsVisitDetailCache.delete(cacheKey);
  }

  const startedAt = Date.now();
  const baseParams = {
    pendaftaran_id: cleanPendaftaranId,
    start: 0,
    limit
  };
  if (type === 'ri' && cleanKamarId) {
    baseParams.kamarpasien_id = cleanKamarId;
  }

  const fetchTask = (task, extra = {}) =>
    simrsPostJson('index.php/rekammedis/c_t_historypasien/get_action', {
      ...baseParams,
      ...extra,
      task
    }).catch(() => ({ parsed: { total: 0, results: [] } }));

  const empty = Promise.resolve({ parsed: { total: 0, results: [] } });
  const isPmOnly = type === 'pm';

  const [
    diagRes,
    icd9Res,
    tindRes,
    penunjangRes,
    terapiRes,
    soapRes,
    caperRes,
    lapOpRes,
    konsulRes,
    kamarRes,
    hasilPmRes
  ] = await Promise.all([
    isPmOnly ? empty : fetchTask('LIST_DETAIL_DIAGNOSA'),
    isPmOnly ? empty : fetchTask('LIST_DETAIL_ICD9'),
    isPmOnly ? empty : fetchTask('LIST_DETAIL_TINDAKAN'),
    fetchTask('LIST_DETAIL_PENUNJANG', { limit: Math.max(limit, 150) }),
    isPmOnly ? empty : fetchTask('LIST_DETAIL_TERAPI'),
    isPmOnly ? empty : fetchTask('LIST_DETAIL_SOAP'),
    type === 'ri' ? fetchTask('LIST_DETAIL_CAPER') : empty,
    type === 'ri' ? fetchTask('LIST_DETAIL_LAPOPERASI', { kamarpasien_id: '' }) : empty,
    type === 'rj' ? fetchTask('LIST_DETAIL_KONSULTASI') : empty,
    type === 'ri' ? fetchTask('LIST_DETAIL_KAMAR') : empty,
    fetchTask('LIST_HASIL_PENUNJANG', { limit: 250 })
  ]);

  const diagnosa = (diagRes.parsed.results || []).map((r) => ({
    id: cleanStr(r.diagnosapasien_id),
    kode: cleanStr(r.icd_kode),
    nama: cleanStr(r.icd_nama),
    jenis: cleanStr(r.diagnosapasien_jenis),
    kasus: cleanStr(r.diagnosapasien_kasus),
    dokter: cleanStr(r.diagnosapasien_dokter || r.dokter_nama)
  }));

  const procedure = (icd9Res.parsed.results || []).map((r) => ({
    id: cleanStr(r.diagnosa9pasien_id),
    kode: cleanStr(r.icd9_kode),
    nama: cleanStr(r.icd9_nama),
    jenis: cleanStr(r.diagnosa9pasien_jenis),
    kasus: cleanStr(r.diagnosa9pasien_kasus),
    dokter: cleanStr(r.diagnosa9pasien_dokter || r.dokter_nama)
  }));

  const tindakan = (tindRes.parsed.results || []).map((r) => ({
    id: cleanStr(r.tindakanpasien_id),
    nama: cleanStr(r.tindakan_nama),
    dokter: cleanStr(r.dokter_nama),
    keterangan: cleanStr(r.tindakanpasien_keterangan),
    urllink1: cleanStr(r.urllink1),
    urllink2: cleanStr(r.urllink2)
  }));

  const penunjang_medis = (penunjangRes.parsed.results || []).map((r) => {
    const tgl = parseDateTimeToSiirs(r.pmedispasien_tanggal);
    return {
      id: cleanStr(r.pmedispasien_id),
      pendaftaran_id: cleanStr(r.t_pendaftaran_id || r.pendaftaran_id),
      order_no: cleanStr(r.pmedispasien_no),
      tanggal: tgl.dateTimeDisplay || tgl.dateDisplay,
      jenis: cleanStr(r.pmedispasien_jenis),
      nama_pemeriksaan: cleanStr(r.m_penunjangmedis_id_nama || r.penunjangmedis_nama),
      dokter: cleanStr(r.dokter_nama || r.pmedispasien_dokter),
      keterangan: cleanStr(r.pmedispasien_keterangan),
      hasil: cleanStr(r.pmedispasien_hasil)
    };
  });

  const terapi = (terapiRes.parsed.results || []).map((r) => ({
    id: cleanStr(r.terapipasien_id),
    jual_no: cleanStr(r.jual_no),
    obat: cleanStr(r.obat_nama),
    jumlah: cleanStr(r.terapipasien_jumlah),
    aturan_pakai: cleanStr(r.aturan_pakai),
    keterangan: cleanStr(r.terapipasien_keterangan)
  }));

  const soap = (soapRes.parsed.results || []).map((r) => {
    const tgl = parseDateTimeToSiirs(r.soap_tanggal);
    return {
      id: cleanStr(r.soap_id),
      tanggal: tgl.dateTimeDisplay || tgl.dateDisplay || cleanStr(r.soap_tanggal),
      dokter: cleanStr(r.soap_dokter),
      jenis: cleanStr(r.soap_jenis),
      subject: cleanStr(r.soap_subject),
      object: cleanStr(r.soap_object),
      assesment: cleanStr(r.soap_assesment),
      plan: cleanStr(r.soap_plan)
    };
  });

  const catatan_keperawatan = (caperRes.parsed.results || []).map((r) => {
    const tgl = parseDateTimeToSiirs(r.catatanperawat_tanggal);
    return {
      id: cleanStr(r.catatanperawat_id),
      tanggal: tgl.dateTimeDisplay || tgl.dateDisplay || cleanStr(r.catatanperawat_tanggal),
      pegawai: cleanStr(r.catatanperawat_pegawai),
      isi: cleanStr(r.catatanperawat_isi),
      isi2: cleanStr(r.catatanperawat_isi2)
    };
  });

  const laporan_operasi = (lapOpRes.parsed.results || []).map((r) => {
    const tgl = parseDateTimeToSiirs(r.loperasi_tanggal);
    return {
      id: cleanStr(r.loperasi_id),
      tanggal: tgl.dateTimeDisplay || tgl.dateDisplay || cleanStr(r.loperasi_tanggal),
      operator: cleanStr(r.loperasi_operator),
      pradiagnosa: cleanStr(r.loperasi_pradiagnosa),
      tindakan_op: cleanStr(r.loperasi_tindakanop)
    };
  });

  const konsultasi = (konsulRes.parsed.results || []).map((r) => ({
    id: cleanStr(r.konsulpasien_id),
    dokter: cleanStr(r.dokter_nama),
    keluhan: cleanStr(r.konsulpasien_keluhan),
    saran: cleanStr(r.konsulpasien_saran)
  }));

  const kamar = (kamarRes.parsed.results || []).map((r) => {
    const masuk = parseDateTimeToSiirs(r.kamarpasien_masuk);
    const keluar = parseDateTimeToSiirs(r.kamarpasien_tgl_keluar || r.kamarpasien_keluar);
    return {
      id: cleanStr(r.kamarpasien_id),
      ruang: cleanStr(r.ruang_nama || r.m_ruang_id_nama),
      kamar: cleanStr(r.kamar_no || r.kamarpasien_kamar),
      bed: cleanStr(r.bed_no || r.m_bed_id_nama),
      kelas: cleanStr(r.kelas_nama || r.m_kelas_id_nama),
      masuk: masuk.dateTimeDisplay || masuk.dateDisplay,
      keluar: keluar.dateTimeDisplay || keluar.dateDisplay || cleanStr(r.kamarpasien_keluar)
    };
  });

  const hasil_penunjang = (hasilPmRes.parsed.results || []).map((r) => ({
    pmedispasien_id: cleanStr(r.pmedispasien_id),
    ono: cleanStr(r.hasil_ono),
    order_name: cleanStr(r.hasil_testorder || r.penunjangmedis_nama),
    group: cleanStr(r.hasil_testgroup),
    code: cleanStr(r.hasil_testcode),
    test_name: cleanStr(r.hasil_testname),
    value: cleanStr(r.hasil_testvalue || r.hasil),
    unit: cleanStr(r.hasil_testunit),
    flag: cleanStr(r.hasil_testflag),
    ref_range: cleanStr(r.hasil_refrange || r.hasil_normal || '')
  }));

  const detail = {
    pendaftaran_id: cleanPendaftaranId,
    kamarpasien_id: cleanKamarId,
    visit_type: type,
    diagnosa,
    procedure,
    tindakan,
    penunjang_medis,
    terapi,
    soap,
    catatan_keperawatan,
    laporan_operasi,
    konsultasi,
    kamar,
    hasil_penunjang,
    counts: {
      diagnosa: Number(diagRes.parsed.total ?? diagnosa.length),
      procedure: Number(icd9Res.parsed.total ?? procedure.length),
      tindakan: Number(tindRes.parsed.total ?? tindakan.length),
      penunjang_medis: Number(penunjangRes.parsed.total ?? penunjang_medis.length),
      terapi: Number(terapiRes.parsed.total ?? terapi.length),
      soap: Number(soapRes.parsed.total ?? soap.length),
      catatan_keperawatan: Number(caperRes.parsed.total ?? catatan_keperawatan.length),
      laporan_operasi: Number(lapOpRes.parsed.total ?? laporan_operasi.length),
      konsultasi: Number(konsulRes.parsed.total ?? konsultasi.length),
      kamar: Number(kamarRes.parsed.total ?? kamar.length),
      hasil_penunjang: Number(hasilPmRes.parsed.total ?? hasil_penunjang.length)
    }
  };

  const result = {
    ok: true,
    code: 200,
    cached: false,
    latencyMs: Date.now() - startedAt,
    detail
  };

  simrsVisitDetailCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, result });
  return result;
}

// ============================================================================
// 1B. SIMRS OFFICIAL DOCUMENT PROXY, LIVE BED STATUS & LIVE IGD QUEUE
// ============================================================================

async function simrsPostRaw(endpointPath, paramsObj = {}, retryAuth = true) {
  const cookies = await loginSimrs(false);
  const body = Object.entries(paramsObj)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v === undefined || v === null ? '' : String(v))}`)
    .join('&');

  const url = `${SIMRS_BASE_URL}/${endpointPath.replace(/^\/+/, '')}`;
  const res = await httpRequest(url, {
    method: 'POST',
    headers: {
      Cookie: cookies.join('; '),
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Requested-With': 'XMLHttpRequest'
    },
    body,
    timeoutMs: 15000
  });

  if (res.setCookies.length > 0) {
    simrsSession.cookies = mergeCookies(simrsSession.cookies, res.setCookies);
  }
  if (retryAuth && (res.body.includes('c_login') || res.body.includes('<!DOCTYPE html'))) {
    await loginSimrs(true);
    return simrsPostRaw(endpointPath, paramsObj, false);
  }
  return res;
}

async function fetchSimrsDocumentHtml(docType, queryParams) {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const ymd = `${yyyy}${mm}${dd}`;

  const pasienId = cleanStr(queryParams.get('pasien_id'));
  const pasienNorm = sanitizeNorm(queryParams.get('pasien_norm') || queryParams.get('norm'));
  const pendaftaranId = cleanStr(queryParams.get('pendaftaran_id'));
  const pendaftaranNo = cleanStr(queryParams.get('pendaftaran_no'));
  const pmedisId = cleanStr(queryParams.get('penunjangmedis_id') || queryParams.get('pmedis_id'));
  const hasilResume = cleanStr(queryParams.get('hasil_resume'));
  const ids = cleanStr(queryParams.get('ids'));

  let printRelPath = '';

  if (docType === 'history' || docType === 'history_obat') {
    if (!pasienId || !pasienNorm) throw new Error('Parameter pasien_id dan pasien_norm wajib diisi.');
    const ep = docType === 'history'
      ? 'index.php/rekammedis/c_t_historypasien/cetakHistory'
      : 'index.php/rekammedis/c_t_historypasien/cetakHistoryObat';
    const r = await simrsPostRaw(ep, { pasien_id: pasienId, pasien_norm: pasienNorm });
    const txt = r.body.trim().replace(/^['"]|['"]$/g, '');
    printRelPath = txt.startsWith('print/') || txt.startsWith('./print/')
      ? txt.replace(/^\.\//, '')
      : `print/${yyyy}/${ymd}/t_history_pasien_${pasienId}.html`;
  } else if (docType === 'rm00rj') {
    if (!pasienId || !pasienNorm) throw new Error('Parameter pasien_id dan pasien_norm wajib diisi.');
    await simrsPostRaw('index.php/rekammedis/c_t_historypasien/cetakHistoryrj', { pasien_id: pasienId, pasien_norm: pasienNorm });
    printRelPath = 'print/t_history_pasien.html';
  } else if (docType === 'prmrj') {
    if (!pasienId || !pasienNorm) throw new Error('Parameter pasien_id dan pasien_norm wajib diisi.');
    await simrsPostRaw('index.php/rekammedis/c_t_historypasien/cetakHistoryPRMRJ', { pasien_id: pasienId, pasien_norm: pasienNorm });
    printRelPath = `print/${yyyy}/${ymd}/t_history_pasienPRMRJ_${pasienId}.html`;
  } else if (docType === 'resume') {
    if (!pendaftaranId) throw new Error('Parameter pendaftaran_id wajib diisi.');
    const r = await simrsPostRaw('index.php/rekammedis/c_t_historypasien/cetak_hasil_resumemedis', { pendaftaran_id: pendaftaranId });
    if (r.body.trim() !== '1') throw new Error('Resume medis belum tersedia untuk kunjungan ini di SIMRS.');
    printRelPath = 'print/p_hasil_resumemedis.html';
  } else if (docType === 'soap') {
    if (!pendaftaranId) throw new Error('Parameter pendaftaran_id wajib diisi.');
    const r = await simrsPostRaw('index.php/rekammedis/c_t_historypasien/cetak_soap', { pendaftaran_id: pendaftaranId });
    if (r.body.trim() !== '1') throw new Error('Dokumen SOAP belum tersedia untuk kunjungan ini di SIMRS.');
    printRelPath = 'print/p_cetak_soap.html';
  } else if (docType === 'resumesoap') {
    if (!pendaftaranId) throw new Error('Parameter pendaftaran_id wajib diisi.');
    const r = await simrsPostRaw('index.php/rekammedis/c_t_historypasien/cetak_resumesoap', { pendaftaran_id: pendaftaranId });
    if (r.body.trim() !== '1') throw new Error('Dokumen Resume & SOAP belum tersedia untuk kunjungan ini di SIMRS.');
    printRelPath = 'print/p_cetak_resumesoap.html';
  } else if (docType === 'hasillab') {
    if (!pendaftaranId || !pasienId) throw new Error('Parameter pendaftaran_id dan pasien_id wajib diisi.');
    const r = await simrsPostRaw('index.php/rekammedis/c_t_historypasien/cetak_hasillab', {
      pendaftaran_no: pendaftaranNo,
      pendaftaran_id: pendaftaranId,
      pasien_id: pasienId
    });
    let parsed = null;
    try { parsed = JSON.parse(r.body); } catch { parsed = null; }
    if (parsed && Number(parsed.code) === 302) {
      throw new Error('Hasil Laboratorium belum tersedia atau belum diverifikasi di SIMRS.');
    }
    printRelPath = `print/${yyyy}/${ymd}/t_hasillab_pasien_${pasienId}.html`;
  } else if (docType === 'rad' || docType === 'pacs' || docType === 'pa') {
    if (!pendaftaranId) throw new Error('Parameter pendaftaran_id wajib diisi.');
    const epMap = {
      rad: 'index.php/rekammedis/c_t_historypasien/cetak_hasil_resumefoto',
      pacs: 'index.php/rekammedis/c_t_historypasien/cetak_hasil_resumepacs',
      pa: 'index.php/rekammedis/c_t_historypasien/cetak_hasil_resumePA'
    };
    const r = await simrsPostRaw(epMap[docType], {
      penunjangmedis_id: pmedisId,
      pendaftaran_id: pendaftaranId,
      hasil_resume: hasilResume
    });
    if (r.body.trim() !== '1') throw new Error('Hasil Radiologi/PACS/PA belum tersedia untuk pemeriksaan ini.');
    printRelPath = 'print/hasil_resume.html';
  } else if (docType === 'lapoperasi') {
    if (!ids) throw new Error('Parameter ids laporan operasi wajib diisi.');
    const r = await simrsPostRaw('index.php/erm/c_t_loperasiri/get_action', {
      task: 'CETAK_LAPORANOPERASI',
      ids,
      outputType: 'PRINT'
    });
    if (r.body.trim() !== '1') throw new Error('Dokumen Laporan Operasi belum tersedia di SIMRS.');
    printRelPath = 'print/m_lap_operasi_printlist.html';
  } else {
    throw new Error(`Jenis dokumen "${docType}" tidak dikenali.`);
  }

  const cookies = await loginSimrs(false);
  const docRes = await httpRequest(`${SIMRS_BASE_URL}/${printRelPath.replace(/^\/+/, '')}`, {
    method: 'GET',
    headers: { Cookie: cookies.join('; ') },
    timeoutMs: 12000
  });

  if (docRes.statusCode >= 400 || !docRes.body.trim()) {
    throw new Error('Berkas cetak tidak ditemukan di server SIMRS.');
  }

  // Suntikkan <base> agar logo/CSS relatif dari SIMRS tetap termuat dengan benar
  const baseTag = `<base href="${SIMRS_BASE_URL}/${printRelPath.split('/').slice(0, -1).join('/')}/">`;
  const html = /<head[^>]*>/i.test(docRes.body)
    ? docRes.body.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`)
    : `${baseTag}${docRes.body}`;

  return { html, printRelPath };
}

const NON_INPATIENT_ROOMS = new Set([
  'UNKNOWN',
  'INSTALASI HEMODIALISIS',
  'OK ELEKTIF',
  'OK EMERGENCY',
  'ENDOSKOPI',
  'ESWL',
  'RR',
  'CATHLAB',
  'RUANG TRANSIT'
]);

async function fetchSimrsLiveBedStatus({ bypassCache = false, includeBeds = false } = {}) {
  const cacheKey = includeBeds ? 'bed_status_full' : 'bed_status_summary';
  const now = Date.now();
  if (!bypassCache && simrsOpsCache.has(cacheKey)) {
    const entry = simrsOpsCache.get(cacheKey);
    if (entry.expiresAt > now) return { ...entry.data, cached: true };
    simrsOpsCache.delete(cacheKey);
  }

  const startedAt = Date.now();
  const safePost = (ep, params) =>
    simrsPostJson(ep, params).catch(() => ({ parsed: { total: 0, results: [] } }));

  const [bedsRes, indenRes, igdBedRes] = await Promise.all([
    safePost('index.php/rawatinap/c_t_kamar_kosong/get_action', { task: 'LIST', start: 0, limit: 1500 }),
    safePost('index.php/rawatinap/c_t_inden_kamar/get_action', { task: 'LIST_INDEN', start: 0, limit: 200 }),
    simrsPostRaw('index.php/rawatinap/c_t_displayigd/getTotalBed', {}).catch(() => ({ body: '{}' }))
  ]);

  let igdBedRaw = {};
  try { igdBedRaw = parseExtJsJson(igdBedRes.body); } catch { igdBedRaw = {}; }

  const indenRows = (indenRes.parsed.results || []).map((r) => ({
    id: cleanStr(r.indentkamar_id),
    norm: sanitizeNorm(r.indentkamar_norm),
    nama: cleanStr(r.indentkamar_nama),
    jk: parseGender(r.pasien_kelamin || r.indentkamar_kelamin),
    ruang_tujuan: cleanStr(r.ruang_nama),
    kamar: cleanStr(r.kamar_no),
    bed: cleanStr(r.bed_no),
    kelas: cleanStr(r.kelas_nama),
    ruang_asal: cleanStr(r.indentkamar_ruangasal),
    diagnosa: cleanStr(r.indentkamar_diagnosa),
    jenis_kasus: cleanStr(r.jeniskasus_label || r.indentkamar_jeniskasus),
    status: cleanStr(r.indentkamar_status),
    mulai: cleanStr(r.mulai_tampil),
    batas: cleanStr(r.batas_tampil),
    sisa: cleanStr(r.sisa_teks)
  }));

  const indenByWard = new Map();
  for (const ind of indenRows) {
    const key = (ind.ruang_tujuan || '').toUpperCase();
    if (!key) continue;
    indenByWard.set(key, (indenByWard.get(key) || 0) + 1);
  }

  const wardsMap = new Map();
  const rawBeds = bedsRes.parsed.results || [];
  for (const b of rawBeds) {
    const rawWard = cleanStr(b.ruang_nama).toUpperCase();
    if (!rawWard || NON_INPATIENT_ROOMS.has(rawWard)) continue;

    if (!wardsMap.has(rawWard)) {
      wardsMap.set(rawWard, {
        ruang_nama: rawWard,
        total: 0,
        occupied: 0,
        available: 0,
        inden: indenByWard.get(rawWard) || 0,
        rencana_krs: 0,
        beds: []
      });
    }

    const w = wardsMap.get(rawWard);
    const isOccupied = Boolean(cleanStr(b.pasien_norm)) || cleanStr(b.status_bed).toLowerCase() !== 'kosong';
    const isRencanaKrs = Boolean(cleanStr(b.kamarpasien_rencana));

    w.total += 1;
    if (isOccupied) w.occupied += 1;
    else w.available += 1;
    if (isRencanaKrs) w.rencana_krs += 1;

    if (includeBeds) {
      w.beds.push({
        bed_id: cleanStr(b.bed_id),
        bed_no: cleanStr(b.bed_no),
        kamar_no: cleanStr(b.kamar_no),
        kelas: cleanStr(b.kelas_nama),
        occupied: isOccupied,
        rencana_krs: isRencanaKrs,
        norm: sanitizeNorm(b.pasien_norm),
        nama: cleanStr(b.pasien_nama),
        jk: parseGender(b.pasien_kelamin),
        usia: cleanStr(b.pasien_usia),
        cara_bayar: cleanStr(b.m_bayar_id_nama || b.m_jenispasien_id_nama),
        gol_darah: cleanStr(b.pasien_goldarah)
      });
    }
  }

  const wards = Array.from(wardsMap.values()).sort((a, b) => a.ruang_nama.localeCompare(b.ruang_nama));
  const totalBed = wards.reduce((s, w) => s + w.total, 0);
  const totalOccupied = wards.reduce((s, w) => s + w.occupied, 0);
  const totalAvailable = wards.reduce((s, w) => s + w.available, 0);
  const totalInden = indenRows.length;
  const totalRencanaKrs = wards.reduce((s, w) => s + w.rencana_krs, 0);

  const payload = {
    ok: true,
    source: 'SIMRS_LIVE',
    cached: false,
    latencyMs: Date.now() - startedAt,
    timestamp: new Date().toISOString(),
    summary: {
      total_wards: wards.length,
      total_bed: totalBed,
      occupied: totalOccupied,
      available: totalAvailable,
      inden: totalInden,
      rencana_krs: totalRencanaKrs,
      bor_pct: totalBed > 0 ? Number(((totalOccupied / totalBed) * 100).toFixed(2)) : 0
    },
    igd_bed: {
      total: Number(igdBedRaw.display_total || 0),
      occupied: Number(igdBedRaw.display_terisi || 0),
      extra_bed: Number(igdBedRaw.display_extra_bed || 0)
    },
    wards,
    inden_list: indenRows
  };

  simrsOpsCache.set(cacheKey, { expiresAt: now + OPS_CACHE_TTL_MS, data: payload });
  return payload;
}

async function fetchSimrsLiveIgdQueue({ bypassCache = false, limit = 50 } = {}) {
  const cacheKey = `igd_queue_${limit}`;
  const now = Date.now();
  if (!bypassCache && simrsOpsCache.has(cacheKey)) {
    const entry = simrsOpsCache.get(cacheKey);
    if (entry.expiresAt > now) return { ...entry.data, cached: true };
    simrsOpsCache.delete(cacheKey);
  }

  const startedAt = Date.now();
  const safePost = (ep, params) =>
    simrsPostJson(ep, params).catch(() => ({ parsed: { total: 0, results: [] } }));

  const [igdRes, indenRes, igdBedRes] = await Promise.all([
    safePost('index.php/rawatdarurat/c_t_pendaftaran_igd/get_action', { task: 'LIST', start: 0, limit }),
    safePost('index.php/rawatinap/c_t_inden_kamar/get_action', { task: 'LIST_INDEN', start: 0, limit: 100 }),
    simrsPostRaw('index.php/rawatinap/c_t_displayigd/getTotalBed', {}).catch(() => ({ body: '{}' }))
  ]);

  let igdBedRaw = {};
  try { igdBedRaw = parseExtJsJson(igdBedRes.body); } catch { igdBedRaw = {}; }

  const indenList = (indenRes.parsed.results || []).map((r) => ({
    id: cleanStr(r.indentkamar_id),
    norm: sanitizeNorm(r.indentkamar_norm),
    nama: cleanStr(r.indentkamar_nama),
    jk: parseGender(r.pasien_kelamin || r.indentkamar_kelamin),
    ruang_tujuan: cleanStr(r.ruang_nama),
    kamar: cleanStr(r.kamar_no),
    bed: cleanStr(r.bed_no),
    kelas: cleanStr(r.kelas_nama),
    ruang_asal: cleanStr(r.indentkamar_ruangasal),
    diagnosa: cleanStr(r.indentkamar_diagnosa),
    jenis_kasus: cleanStr(r.jeniskasus_label || r.indentkamar_jeniskasus),
    status: cleanStr(r.indentkamar_status),
    mulai: cleanStr(r.mulai_tampil),
    batas: cleanStr(r.batas_tampil),
    sisa: cleanStr(r.sisa_teks)
  }));

  const indenByNorm = new Map();
  for (const ind of indenList) {
    if (ind.norm && !indenByNorm.has(ind.norm)) {
      indenByNorm.set(ind.norm, ind);
    }
  }

  const patients = (igdRes.parsed.results || []).map((r) => {
    const mrs = parseDateTimeToSiirs(r.pendaftaran_mrs);
    const norm = sanitizeNorm(r.pasien_norm);
    const inden = indenByNorm.get(norm) || null;
    return {
      pendaftaran_id: cleanStr(r.pendaftaran_id),
      pendaftaran_no: cleanStr(r.pendaftaran_no),
      no_urut: cleanStr(r.pendaftaran_nourut),
      tgl_mrs: mrs.dateDisplay,
      jam_mrs: mrs.dateTimeDisplay,
      norm,
      nama: cleanStr(r.pasien_nama),
      jk: parseGender(r.pasien_kelamin),
      usia: cleanStr(r.pasien_usia),
      triage: cleanStr(r.pendaftaran_darurat),
      kondisi: cleanStr(r.kondisi_nama),
      status_pelayanan: cleanStr(r.m_status_id_pelayanan_nama),
      cara_bayar: cleanStr(r.m_bayar_id_nama),
      keterangan: cleanStr(r.pendaftaran_keterangan),
      ruang_tujuan: inden ? `${inden.ruang_tujuan}${inden.kamar ? ` (${inden.kamar})` : ''}` : '',
      diagnosa_inden: inden?.diagnosa || '',
      sisa_inden: inden?.sisa || ''
    };
  });

  const payload = {
    ok: true,
    source: 'SIMRS_LIVE',
    cached: false,
    latencyMs: Date.now() - startedAt,
    timestamp: new Date().toISOString(),
    total_igd_terdaftar: Number(igdRes.parsed.total ?? patients.length),
    igd_bed: {
      total: Number(igdBedRaw.display_total || 0),
      occupied: Number(igdBedRaw.display_terisi || 0),
      extra_bed: Number(igdBedRaw.display_extra_bed || 0)
    },
    inden_count: indenList.length,
    inden_list: indenList,
    patients
  };

  simrsOpsCache.set(cacheKey, { expiresAt: now + OPS_CACHE_TTL_MS, data: payload });
  return payload;
}

async function fetchPatientFromSimrs(rawNorm, { includeHistory = true, bypassCache = false, limit = 20 } = {}) {
  const norm = sanitizeNorm(rawNorm);
  if (!norm) {
    return {
      ok: false,
      found: false,
      code: 400,
      status: 'Bad Request',
      message: 'No. RM harus berisi angka yang valid.',
      data: null,
      source: 'SIMRS_HISTORY'
    };
  }

  const cacheKey = `${norm}:${includeHistory ? 'full' : 'basic'}:${limit}`;
  const now = Date.now();
  if (!bypassCache && simrsPatientCache.has(cacheKey)) {
    const entry = simrsPatientCache.get(cacheKey);
    if (entry.expiresAt > now) {
      return { ...entry.result, cached: true };
    }
    simrsPatientCache.delete(cacheKey);
  }

  const startedAt = Date.now();
  const listRes = await simrsPostJson('index.php/rekammedis/c_t_historypasien/get_action', {
    task: 'LIST',
    query: norm,
    start: 0,
    limit: 10
  });

  const rows = Array.isArray(listRes.parsed.results) ? listRes.parsed.results : [];
  const exactRow = rows.find((item) => sanitizeNorm(item.pasien_norm) === norm) || rows[0] || null;

  if (!exactRow) {
    return {
      ok: true,
      found: false,
      code: 404,
      status: 'Failure',
      message: `Data pasien No. RM ${norm} tidak ditemukan di SIMRS.`,
      data: null,
      cached: false,
      latencyMs: Date.now() - startedAt,
      source: 'SIMRS_HISTORY'
    };
  }

  let history = null;
  if (includeHistory && exactRow.pasien_id) {
    history = await fetchSimrsHistoryByPatient(exactRow.pasien_id, exactRow.pasien_norm, { bypassCache, limit });
  }

  const normalized = normalizeSimrsPatient(exactRow, history);
  const result = {
    ok: true,
    found: true,
    code: 200,
    status: 'Ok',
    message: 'Data pasien ditemukan di SIMRS RSUD.',
    data: normalized,
    raw: exactRow,
    cached: false,
    latencyMs: Date.now() - startedAt,
    source: 'SIMRS_HISTORY'
  };

  simrsPatientCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, result });
  return result;
}

// ============================================================================
// 2. BDRS CONNECTOR (10.250.10.107/apibdrs/apibdrs)
// ============================================================================

function normalizeBdrsPatient(rawData) {
  if (!rawData || typeof rawData !== 'object') return null;
  const norm = sanitizeNorm(rawData.norm || rawData.no_rm || '');
  const nama = cleanStr(rawData.nama || rawData.name);
  const alamat = cleanStr(rawData.alamat);
  const kota = cleanStr(rawData.kota);
  const alamatLengkap = alamat && kota && !alamat.toLowerCase().includes(kota.toLowerCase())
    ? `${alamat}, ${kota}`
    : (alamat || kota);
  const birth = parseBirthInfo(rawData.tgl_lhr || rawData.tglLahir || '');
  const jk = parseGender(rawData.jenkel || rawData.jk || '');

  return {
    id_simrs: cleanStr(rawData.id),
    norm,
    nik: cleanStr(rawData.nik),
    nama,
    name: nama,
    jenkel: cleanStr(rawData.jenkel),
    jk,
    tgl_lhr: birth.iso,
    tglLahir: birth.display,
    usia_tahun: birth.ageYears,
    age: birth.ageText,
    alamat,
    kota,
    alamat_lengkap: alamatLengkap,
    source: 'BDRS_SIMRS'
  };
}

async function fetchPatientFromBdrs(rawNorm, { bypassCache = false } = {}) {
  const norm = sanitizeNorm(rawNorm);
  if (!norm) {
    return {
      ok: false,
      found: false,
      code: 400,
      status: 'Bad Request',
      message: 'No. RM harus berisi angka yang valid.',
      data: null,
      raw: null,
      cached: false,
      source: 'BDRS_SIMRS'
    };
  }

  const now = Date.now();
  if (!bypassCache && bdrsCache.has(norm)) {
    const entry = bdrsCache.get(norm);
    if (entry.expiresAt > now) {
      return { ...entry.result, cached: true };
    }
    bdrsCache.delete(norm);
  }

  const targetUrl = `${BDRS_UPSTREAM_BASE}/getPasien/${encodeURIComponent(norm)}`;
  const upstream = await httpRequest(targetUrl, {
    method: 'GET',
    headers: { Accept: 'application/json, text/plain, */*' },
    timeoutMs: 6000
  });

  let parsedJson;
  try {
    parsedJson = JSON.parse(upstream.body);
  } catch {
    return {
      ok: false,
      found: false,
      code: 502,
      status: 'Bad Gateway',
      message: 'Respons server BDRS bukan JSON yang valid.',
      data: null,
      raw: null,
      cached: false,
      latencyMs: upstream.latencyMs,
      source: 'BDRS_SIMRS'
    };
  }

  const isSuccess = Number(parsedJson.code) === 200 && parsedJson.data;
  const rawPatient = Array.isArray(parsedJson.data) ? parsedJson.data[0] : parsedJson.data;
  const normalized = isSuccess ? normalizeBdrsPatient(rawPatient) : null;

  const result = {
    ok: true,
    found: Boolean(normalized),
    code: Number(parsedJson.code) || (normalized ? 200 : 404),
    status: parsedJson.status || (normalized ? 'Ok' : 'Failure'),
    message: parsedJson.message || (normalized ? 'Data Ditemukan' : 'Data Tidak Ditemukan'),
    data: normalized,
    raw: normalized ? rawPatient : null,
    cached: false,
    latencyMs: upstream.latencyMs,
    source: 'BDRS_SIMRS'
  };

  if (normalized) {
    bdrsCache.set(norm, { expiresAt: now + CACHE_TTL_MS, result });
  }

  return result;
}

// Hybrid lookup: coba SIMRS History (lebih lengkap) -> fallback otomatis ke BDRS
async function fetchPatientHybrid(rawNorm, { includeHistory = true, bypassCache = false, limit = 15 } = {}) {
  let simrsError = null;
  if (isSimrsConfigured()) {
    try {
      const simrsRes = await fetchPatientFromSimrs(rawNorm, { includeHistory, bypassCache, limit });
      if (simrsRes.found || simrsRes.code === 400) {
        return simrsRes;
      }
    } catch (err) {
      simrsError = err.message;
    }
  }

  try {
    const bdrsRes = await fetchPatientFromBdrs(rawNorm, { bypassCache });
    if (simrsError) {
      bdrsRes.fallback_reason = simrsError;
    }
    return bdrsRes;
  } catch (bdrsErr) {
    throw new Error(simrsError ? `SIMRS: ${simrsError} | BDRS: ${bdrsErr.message}` : bdrsErr.message);
  }
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload terlalu besar'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Body request harus berupa JSON valid'));
      }
    });
    req.on('error', reject);
  });
}

async function runBatchLookup(rawNorms, { bypassCache = false, preferSimrs = false } = {}) {
  const uniqueNorms = [];
  const seen = new Set();
  for (const item of rawNorms) {
    const clean = sanitizeNorm(item);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      uniqueNorms.push(clean);
    }
    if (uniqueNorms.length >= MAX_BATCH_SIZE) break;
  }

  const results = [];
  const concurrency = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < uniqueNorms.length) {
      const idx = cursor++;
      const norm = uniqueNorms[idx];
      try {
        const res = preferSimrs
          ? await fetchPatientHybrid(norm, { includeHistory: false, bypassCache })
          : await fetchPatientFromBdrs(norm, { bypassCache });
        results[idx] = { norm, ...res };
      } catch (err) {
        results[idx] = {
          norm,
          ok: false,
          found: false,
          code: 503,
          status: 'Error',
          message: err.message,
          data: null
        };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, uniqueNorms.length) }, () => worker()));

  const foundCount = results.filter((r) => r.found).length;
  return {
    ok: true,
    total_requested: uniqueNorms.length,
    found_count: foundCount,
    not_found_count: results.length - foundCount,
    max_batch_size: MAX_BATCH_SIZE,
    results
  };
}

// ============================================================================
// 3. HTTP ROUTE HANDLERS (/api/simrs/* dan /api/bdrs/*)
// ============================================================================

async function handleSimrsApi(req, res, urlObj) {
  if (req.method === 'OPTIONS') {
    applyCorsHeaders(req, res);
    res.writeHead(204);
    res.end();
    return;
  }

  if (!enforceGatewayAuth(req, res)) return;

  const pathname = urlObj.pathname.replace(/\/+$/, '');
  const bypassCache = urlObj.searchParams.get('refresh') === '1';
  const limit = Math.min(100, Math.max(5, Number(urlObj.searchParams.get('limit') || 50)));

  if (req.method === 'GET' && (pathname === '/api/simrs' || pathname === '/api/simrs/docs')) {
    sendJson(req, res, 200, {
      service: 'SIIRS SIMRS History + BDRS Hybrid Gateway',
      auth_protected: isGatewayAuthEnabled(),
      simrs_configured: isSimrsConfigured(),
      simrs_base: SIMRS_BASE_URL,
      bdrs_base: BDRS_UPSTREAM_BASE,
      endpoints: [
        { method: 'GET', path: '/api/simrs/health', description: 'Cek status koneksi & sesi login SIMRS + BDRS' },
        { method: 'GET', path: '/api/simrs/pasien/search?q=939685', description: 'Cari daftar pasien SIMRS berdasarkan No. RM atau Nama' },
        { method: 'GET', path: '/api/simrs/pasien/:norm', description: 'Data Utama (34 field) + 5 tab History Pasien (RI/RJ/IGD/Penunjang/Rujukan)' },
        { method: 'GET', path: '/api/simrs/pasien/:norm/history', description: 'Khusus 5 tab riwayat medis pasien dari SIMRS' },
        { method: 'GET', path: '/api/simrs/kunjungan/:pendaftaranId/detail?type=ri&kamarpasien_id=...', description: 'Detail kunjungan SIMRS (Diagnosa, Procedure, Tindakan, Penunjang, Terapi, SOAP, Caper, Kamar, Lap. Operasi)' },
        { method: 'GET', path: '/api/simrs/dokumen/:docType', description: 'Proxy cetak dokumen resmi SIMRS (history, history_obat, rm00rj, prmrj, resume, soap, resumesoap, hasillab, rad, pacs, pa, lapoperasi)' },
        { method: 'GET', path: '/api/simrs/bed/status', description: 'Status keterisian bed & daftar inden kamar live dari SIMRS' },
        { method: 'GET', path: '/api/simrs/igd/antrean', description: 'Antrean & triage IGD live + daftar inden kamar dari SIMRS' },
        { method: 'POST', path: '/api/simrs/cache/clear', description: 'Bersihkan cache SIMRS & BDRS' }
      ]
    });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/simrs/health') {
    const startedAt = Date.now();
    const health = {
      ok: false,
      gateway: 'online',
      auth_protected: isGatewayAuthEnabled(),
      simrs: {
        configured: isSimrsConfigured(),
        base: SIMRS_BASE_URL,
        authenticated: false,
        latency_ms: null,
        error: null
      },
      bdrs: {
        base: BDRS_UPSTREAM_BASE,
        reachable: false,
        latency_ms: null,
        error: null
      },
      cache_entries: {
        simrs_patient: simrsPatientCache.size,
        simrs_history: simrsHistoryCache.size,
        bdrs: bdrsCache.size
      },
      timestamp: new Date().toISOString()
    };

    const checks = [
      (async () => {
        if (!isSimrsConfigured()) {
          health.simrs.error = 'File .env belum berisi SIMRS_USERNAME dan SIMRS_PASSWORD.';
          return;
        }
        const t0 = Date.now();
        try {
          await loginSimrs(bypassCache);
          health.simrs.authenticated = true;
          health.simrs.latency_ms = Date.now() - t0;
        } catch (err) {
          health.simrs.error = err.message;
          health.simrs.latency_ms = Date.now() - t0;
        }
      })(),
      (async () => {
        const t0 = Date.now();
        try {
          const probe = await httpRequest(`${BDRS_UPSTREAM_BASE}/getPasien/ping`, { method: 'GET', timeoutMs: 3500 });
          health.bdrs.reachable = probe.statusCode >= 200 && probe.statusCode < 500;
          health.bdrs.latency_ms = probe.latencyMs || (Date.now() - t0);
        } catch (err) {
          health.bdrs.error = err.message;
          health.bdrs.latency_ms = Date.now() - t0;
        }
      })()
    ];

    await Promise.all(checks);
    health.ok = health.simrs.authenticated || health.bdrs.reachable;
    health.total_latency_ms = Date.now() - startedAt;
    sendJson(req, res, health.ok ? 200 : 503, health);
    return;
  }

  if (req.method === 'POST' && pathname === '/api/simrs/cache/clear') {
    const cleared = {
      simrs_patient: simrsPatientCache.size,
      simrs_history: simrsHistoryCache.size,
      simrs_visit_detail: simrsVisitDetailCache.size,
      bdrs: bdrsCache.size
    };
    simrsPatientCache.clear();
    simrsHistoryCache.clear();
    simrsVisitDetailCache.clear();
    simrsOpsCache.clear();
    bdrsCache.clear();
    sendJson(req, res, 200, { ok: true, cleared });
    return;
  }

  // GET /api/simrs/dokumen/:docType
  const docMatch = pathname.match(/^\/api\/simrs\/dokumen\/([A-Za-z0-9_]+)$/);
  if (req.method === 'GET' && docMatch) {
    const docType = docMatch[1].toLowerCase();
    try {
      const { html } = await fetchSimrsDocumentHtml(docType, urlObj.searchParams);
      applyCorsHeaders(req, res);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(html);
    } catch (err) {
      applyCorsHeaders(req, res);
      const errHtml = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Dokumen SIMRS</title>
        <style>body{font-family:Segoe UI,Arial,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:90vh;margin:0}
        .card{max-width:460px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:24px;box-shadow:0 4px 16px rgba(15,23,42,.06)}
        h2{margin:0 0 8px;font-size:16px;color:#991b1b}p{margin:0 0 16px;font-size:13px;color:#475569;line-height:1.5}
        button{padding:8px 14px;border-radius:8px;border:0;background:#0f172a;color:#fff;font-weight:700;cursor:pointer}</style></head>
        <body><div class="card"><h2>Dokumen Belum Tersedia</h2><p>${String(err.message || 'Gagal mengambil dokumen dari SIMRS.').replace(/</g, '&lt;')}</p>
        <button onclick="window.close()">Tutup Tab</button></div></body></html>`;
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(errHtml);
    }
    return;
  }

  // GET /api/simrs/bed/status
  if (req.method === 'GET' && pathname === '/api/simrs/bed/status') {
    const includeBeds = urlObj.searchParams.get('beds') === '1';
    try {
      const result = await fetchSimrsLiveBedStatus({ bypassCache, includeBeds });
      sendJson(req, res, 200, result);
    } catch (err) {
      sendJson(req, res, 503, {
        ok: false,
        message: 'Tidak dapat menarik status bed live dari SIMRS RSUD.',
        error: err.message
      });
    }
    return;
  }

  // GET /api/simrs/igd/antrean
  if (req.method === 'GET' && pathname === '/api/simrs/igd/antrean') {
    const igdLimit = Math.min(100, Math.max(10, Number(urlObj.searchParams.get('limit') || 50)));
    try {
      const result = await fetchSimrsLiveIgdQueue({ bypassCache, limit: igdLimit });
      sendJson(req, res, 200, result);
    } catch (err) {
      sendJson(req, res, 503, {
        ok: false,
        message: 'Tidak dapat menarik antrean IGD live dari SIMRS RSUD.',
        error: err.message
      });
    }
    return;
  }

  // GET /api/simrs/kunjungan/:pendaftaranId/detail?type=ri|igd|rj|pm&kamarpasien_id=...
  const visitDetailMatch = pathname.match(/^\/api\/simrs\/kunjungan\/([^/]+)\/detail$/);
  if (req.method === 'GET' && visitDetailMatch) {
    const pendaftaranId = decodeURIComponent(visitDetailMatch[1]);
    const visitType = urlObj.searchParams.get('type') || 'ri';
    const kamarpasienId = urlObj.searchParams.get('kamarpasien_id') || '';
    try {
      const result = await fetchSimrsVisitDetail(pendaftaranId, {
        visitType,
        kamarpasienId,
        bypassCache,
        limit: Math.min(200, Math.max(20, Number(urlObj.searchParams.get('limit') || 100)))
      });
      sendJson(req, res, result.ok ? 200 : (result.code || 400), result);
    } catch (err) {
      sendJson(req, res, 503, {
        ok: false,
        code: 503,
        message: 'Tidak dapat menarik detail kunjungan dari SIMRS RSUD.',
        error: err.message,
        detail: null
      });
    }
    return;
  }

  // GET /api/simrs/pasien/search?q=...
  if (req.method === 'GET' && pathname === '/api/simrs/pasien/search') {
    const q = urlObj.searchParams.get('q') || urlObj.searchParams.get('query') || '';
    const searchLimit = Math.min(50, Math.max(1, Number(urlObj.searchParams.get('limit') || 20)));
    try {
      const result = await searchPatientsFromSimrs(q, { limit: searchLimit });
      sendJson(req, res, result.ok ? 200 : (result.code || 400), result);
    } catch (err) {
      sendJson(req, res, 503, {
        ok: false,
        code: 503,
        query: q,
        total: 0,
        count: 0,
        results: [],
        message: 'Tidak dapat mencari data pasien di SIMRS RSUD. Pastikan terhubung ke jaringan lokal RS.',
        error: err.message
      });
    }
    return;
  }

  // GET /api/simrs/pasien/:norm/history
  const histMatch = pathname.match(/^\/api\/simrs\/pasien\/([^/]+)\/history$/);
  if (req.method === 'GET' && histMatch) {
    const norm = decodeURIComponent(histMatch[1]);
    try {
      const full = await fetchPatientFromSimrs(norm, { includeHistory: true, bypassCache, limit });
      if (!full.found) {
        sendJson(req, res, full.code === 400 ? 400 : 404, {
          ok: full.ok,
          found: false,
          code: full.code,
          message: full.message,
          history: null
        });
        return;
      }
      sendJson(req, res, 200, {
        ok: true,
        found: true,
        norm: full.data.norm,
        id_simrs: full.data.id_simrs,
        nama: full.data.name,
        cached: full.cached,
        latencyMs: full.latencyMs,
        history: full.data.history
      });
    } catch (err) {
      sendJson(req, res, 503, {
        ok: false,
        found: false,
        code: 503,
        message: 'Tidak dapat menarik riwayat dari SIMRS RSUD. Pastikan terhubung ke jaringan lokal RS.',
        error: err.message,
        history: null
      });
    }
    return;
  }

  // GET /api/simrs/pasien/:norm
  const singleMatch = pathname.match(/^\/api\/simrs\/pasien\/([^/]+)$/);
  if (req.method === 'GET' && singleMatch) {
    const norm = decodeURIComponent(singleMatch[1]);
    const includeHistory = urlObj.searchParams.get('history') !== '0';
    try {
      const result = await fetchPatientHybrid(norm, { includeHistory, bypassCache, limit });
      sendJson(req, res, result.found ? 200 : (result.code === 400 ? 400 : 404), result);
    } catch (err) {
      sendJson(req, res, 503, {
        ok: false,
        found: false,
        code: 503,
        message: 'Tidak dapat menghubungi server SIMRS maupun BDRS RSUD.',
        error: err.message,
        data: null
      });
    }
    return;
  }

  sendJson(req, res, 404, {
    ok: false,
    message: 'Endpoint API SIMRS tidak ditemukan. Lihat /api/simrs/docs.'
  });
}

async function handleBdrsApi(req, res, urlObj) {
  if (req.method === 'OPTIONS') {
    applyCorsHeaders(req, res);
    res.writeHead(204);
    res.end();
    return;
  }

  if (!enforceGatewayAuth(req, res)) return;

  const pathname = urlObj.pathname.replace(/\/+$/, '');
  const bypassCache = urlObj.searchParams.get('refresh') === '1';
  const sourceParam = urlObj.searchParams.get('source') || 'hybrid';

  if (req.method === 'GET' && (pathname === '/api/bdrs' || pathname === '/api/bdrs/docs')) {
    sendJson(req, res, 200, {
      service: 'SIIRS Extended BDRS + SIMRS API Gateway',
      upstream_bdrs: BDRS_UPSTREAM_BASE,
      upstream_simrs: SIMRS_BASE_URL,
      simrs_configured: isSimrsConfigured(),
      cache_ttl_seconds: Math.round(CACHE_TTL_MS / 1000),
      endpoints: [
        { method: 'GET', path: '/api/bdrs/health', description: 'Cek status koneksi ke server BDRS & SIMRS RSUD' },
        { method: 'GET', path: '/api/bdrs/pasien/:norm', description: 'Ambil data pasien (SIMRS History + fallback BDRS)' },
        { method: 'GET', path: '/api/bdrs/pasien/:norm/siirs', description: 'Ambil data pasien terpetakan khusus field SIIRS' },
        { method: 'GET', path: '/api/bdrs/pasien?norms=919759,939685', description: 'Pencarian batch hingga 20 No. RM via query string' },
        { method: 'POST', path: '/api/bdrs/pasien/batch', description: 'Pencarian batch hingga 20 No. RM via JSON body { "norms": [...] }' },
        { method: 'POST', path: '/api/bdrs/cache/clear', description: 'Bersihkan cache lokal gateway' }
      ]
    });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/bdrs/health') {
    const startedAt = Date.now();
    try {
      const probe = await httpRequest(`${BDRS_UPSTREAM_BASE}/getPasien/ping`, { method: 'GET', timeoutMs: 3500 });
      sendJson(req, res, 200, {
        ok: true,
        gateway: 'online',
        upstream: BDRS_UPSTREAM_BASE,
        upstream_reachable: probe.statusCode >= 200 && probe.statusCode < 500,
        upstream_http_status: probe.statusCode,
        simrs_configured: isSimrsConfigured(),
        latency_ms: probe.latencyMs || (Date.now() - startedAt),
        cache_entries: bdrsCache.size + simrsPatientCache.size,
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      sendJson(req, res, 503, {
        ok: false,
        gateway: 'online',
        upstream: BDRS_UPSTREAM_BASE,
        upstream_reachable: false,
        simrs_configured: isSimrsConfigured(),
        latency_ms: Date.now() - startedAt,
        error: err.message,
        hint: 'Pastikan PC/laptop terhubung ke Wi-Fi/LAN RSUD Dr. M. Soewandhie.',
        timestamp: new Date().toISOString()
      });
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/bdrs/cache/clear') {
    const cleared = bdrsCache.size + simrsPatientCache.size + simrsHistoryCache.size;
    bdrsCache.clear();
    simrsPatientCache.clear();
    simrsHistoryCache.clear();
    sendJson(req, res, 200, { ok: true, cleared_entries: cleared });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/bdrs/pasien/batch') {
    try {
      const body = await readJsonBody(req);
      const norms = Array.isArray(body.norms) ? body.norms : [];
      if (norms.length === 0) {
        sendJson(req, res, 400, { ok: false, message: 'Field "norms" harus berupa array No. RM yang tidak kosong.' });
        return;
      }
      const batchResult = await runBatchLookup(norms, {
        bypassCache: Boolean(body.refresh || bypassCache),
        preferSimrs: body.source !== 'bdrs' && isSimrsConfigured()
      });
      sendJson(req, res, 200, batchResult);
    } catch (err) {
      sendJson(req, res, 400, { ok: false, message: err.message });
    }
    return;
  }

  if (req.method === 'GET' && pathname === '/api/bdrs/pasien') {
    const normsParam = urlObj.searchParams.get('norms') || urlObj.searchParams.get('norm') || '';
    const norms = normsParam.split(',').map((s) => s.trim()).filter(Boolean);
    if (norms.length === 0) {
      sendJson(req, res, 400, { ok: false, message: 'Sertakan parameter ?norms=919759,939685 atau gunakan /api/bdrs/pasien/:norm' });
      return;
    }
    try {
      const batchResult = await runBatchLookup(norms, {
        bypassCache,
        preferSimrs: sourceParam !== 'bdrs' && isSimrsConfigured()
      });
      sendJson(req, res, 200, batchResult);
    } catch (err) {
      sendJson(req, res, 503, { ok: false, message: err.message });
    }
    return;
  }

  const siirsMatch = pathname.match(/^\/api\/bdrs\/pasien\/([^/]+)\/siirs$/);
  const singleMatch = pathname.match(/^\/api\/bdrs\/pasien\/([^/]+)$/);
  const match = siirsMatch || singleMatch;

  if (req.method === 'GET' && match) {
    const requestedNorm = decodeURIComponent(match[1]);
    try {
      const result = sourceParam === 'bdrs'
        ? await fetchPatientFromBdrs(requestedNorm, { bypassCache })
        : await fetchPatientHybrid(requestedNorm, { includeHistory: true, bypassCache });
      if (siirsMatch) {
        sendJson(req, res, result.found ? 200 : (result.code === 400 ? 400 : 404), {
          ok: result.ok,
          found: result.found,
          code: result.code,
          message: result.message,
          source: result.source,
          cached: result.cached,
          patient: result.data
        });
        return;
      }
      sendJson(req, res, result.found ? 200 : (result.code === 400 ? 400 : 404), result);
    } catch (err) {
      sendJson(req, res, 503, {
        ok: false,
        found: false,
        code: 503,
        message: 'Tidak dapat menghubungi server SIMRS/BDRS RSUD. Pastikan terhubung ke jaringan lokal RS.',
        error: err.message,
        data: null
      });
    }
    return;
  }

  sendJson(req, res, 404, {
    ok: false,
    message: 'Endpoint API BDRS tidak ditemukan. Lihat /api/bdrs/docs.'
  });
}

function serveStaticFile(req, res, urlObj) {
  let reqPath;
  try {
    reqPath = decodeURIComponent(urlObj.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (reqPath === '/') reqPath = '/index.html';

  if (BLOCKED_FILES.has(reqPath) || BLOCKED_PREFIXES.some((prefix) => reqPath.startsWith(prefix))) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const safePath = path.normalize(reqPath).replace(/^(\.\.[\/\\])+/, '');
  const fullPath = path.join(ROOT_DIR, safePath);

  if (!fullPath.startsWith(ROOT_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      const notFoundPath = path.join(ROOT_DIR, '404.html');
      fs.readFile(notFoundPath, (nfErr, nfData) => {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(nfErr ? '404 Not Found' : nfData);
      });
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=60'
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(fullPath);
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    stream.pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (urlObj.pathname.startsWith('/api/simrs')) {
    handleSimrsApi(req, res, urlObj);
    return;
  }

  if (urlObj.pathname.startsWith('/api/bdrs')) {
    handleBdrsApi(req, res, urlObj);
    return;
  }

  serveStaticFile(req, res, urlObj);
});

server.listen(PORT, HOST, () => {
  console.log('=====================================================================');
  console.log('  SIIRS Server & Hybrid SIMRS History + BDRS Gateway');
  console.log('  RSUD Dr. M. Soewandhie Surabaya');
  console.log('=====================================================================');
  console.log(`  App Lokal      : http://localhost:${PORT}`);
  console.log(`  SIMRS Health   : http://localhost:${PORT}/api/simrs/health`);
  console.log(`  SIMRS Pasien   : http://localhost:${PORT}/api/simrs/pasien/{norm}`);
  console.log(`  SIMRS History  : http://localhost:${PORT}/api/simrs/pasien/{norm}/history`);
  console.log(`  BDRS Pasien    : http://localhost:${PORT}/api/bdrs/pasien/{norm}`);
  console.log(`  SIMRS Target   : ${SIMRS_BASE_URL} (auth: ${isSimrsConfigured() ? 'configured via .env' : 'not set'})`);
  console.log(`  BDRS Target    : ${BDRS_UPSTREAM_BASE}`);
  console.log(`  Gateway Auth   : ${isGatewayAuthEnabled() ? 'AKTIF (Bearer / X-Gateway-Token)' : 'Nonaktif (khusus jaringan lokal)'}`);
  console.log('=====================================================================');
});
