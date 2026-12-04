/**
 * SIIRS Hybrid SIMRS History + BDRS Patient API Client SDK
 * RSUD Dr. M. Soewandhie Surabaya
 *
 * Mendukung:
 * - Same-origin gateway (/api/simrs & /api/bdrs) saat diakses lewat localhost / LAN RS
 * - Local Bridge (http://127.0.0.1:3300/api/...) saat diakses dari https://siirs.vercel.app
 * - Custom HTTPS reverse proxy via localStorage ('SIIRS_BDRS_API_URL')
 */

const STORAGE_KEY_API_URL = 'SIIRS_BDRS_API_URL';
const STORAGE_KEY_GATEWAY_TOKEN = 'SIIRS_GATEWAY_TOKEN';
const DEFAULT_LOCAL_ORIGIN = 'http://127.0.0.1:3300';
const CLIENT_CACHE_TTL_MS = 3 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12000;

const clientCache = new Map();
const historyClientCache = new Map();
const visitDetailClientCache = new Map();

export function sanitizeNorm(raw) {
  return String(raw || '').replace(/\D/g, '').trim();
}

export function getCustomGatewayUrl() {
  return (
    window.SIIRS_ENV?.BDRS_API_URL ||
    localStorage.getItem(STORAGE_KEY_API_URL) ||
    ''
  ).trim();
}

export function getGatewayAuthToken() {
  return (
    window.SIIRS_ENV?.GATEWAY_API_TOKEN ||
    localStorage.getItem(STORAGE_KEY_GATEWAY_TOKEN) ||
    ''
  ).trim();
}

export function setGatewayAuthToken(token) {
  const clean = String(token || '').trim();
  if (!clean) {
    localStorage.removeItem(STORAGE_KEY_GATEWAY_TOKEN);
  } else {
    localStorage.setItem(STORAGE_KEY_GATEWAY_TOKEN, clean);
  }
  clearBdrsClientCache();
  return clean;
}

export function getGatewayOrigin() {
  const custom = getCustomGatewayUrl();

  if (custom) {
    return custom.replace(/\/api\/(bdrs|simrs)\/?$/i, '').replace(/\/+$/, '');
  }

  const host = window.location.hostname;
  const isLocal =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.');

  if (isLocal && window.location.protocol === 'http:') {
    return window.location.origin;
  }

  return DEFAULT_LOCAL_ORIGIN;
}

export function getGatewayConfig() {
  const customUrl = getCustomGatewayUrl();
  const token = getGatewayAuthToken();
  return {
    customUrl,
    activeOrigin: getGatewayOrigin(),
    hasToken: Boolean(token),
    token,
    isHttpsPage: window.location.protocol === 'https:'
  };
}

export function saveGatewayConfig({ url = '', token = '' } = {}) {
  const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
  if (cleanUrl) {
    let parsed;
    try {
      parsed = new URL(cleanUrl);
    } catch {
      return { ok: false, message: 'Format URL gateway tidak valid. Contoh: https://simrs-gw.rsud.go.id' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, message: 'URL gateway harus diawali http:// atau https://.' };
    }
    const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (window.location.protocol === 'https:' && parsed.protocol === 'http:' && !isLoopback) {
      return {
        ok: false,
        message: 'Halaman ini memakai HTTPS. Gateway non-localhost wajib memakai https:// agar tidak diblokir browser.'
      };
    }
    localStorage.setItem(STORAGE_KEY_API_URL, cleanUrl.replace(/\/api\/(bdrs|simrs)\/?$/i, ''));
  } else {
    localStorage.removeItem(STORAGE_KEY_API_URL);
  }

  setGatewayAuthToken(token);
  return { ok: true, config: getGatewayConfig() };
}

export function getBdrsApiBaseUrl() {
  const custom = getCustomGatewayUrl();

  if (custom) {
    return /\/api\/bdrs$/i.test(custom)
      ? custom.replace(/\/+$/, '')
      : `${getGatewayOrigin()}/api/bdrs`;
  }

  return `${getGatewayOrigin()}/api/bdrs`;
}

export function getSimrsApiBaseUrl() {
  return `${getGatewayOrigin()}/api/simrs`;
}

export function setBdrsApiBaseUrl(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  if (!clean) {
    localStorage.removeItem(STORAGE_KEY_API_URL);
  } else {
    localStorage.setItem(STORAGE_KEY_API_URL, clean);
  }
  clearBdrsClientCache();
  return getBdrsApiBaseUrl();
}

function parseGenderLabel(val) {
  const s = String(val || '').trim().toUpperCase();
  if (s === 'L' || s === 'M' || s === '1' || s.startsWith('LAKI')) return 'Laki-laki';
  if (s === 'P' || s === 'F' || s === '2' || s.startsWith('PEREM')) return 'Perempuan';
  return '';
}

function formatBirthAndAge(tglLhr) {
  const raw = String(tglLhr || '').trim();
  if (!raw) return { display: '', iso: '', ageText: '' };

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

  if (!y || !m || !d) return { display: raw, iso: raw, ageText: '' };

  const birth = new Date(y, m - 1, d);
  if (Number.isNaN(birth.getTime())) return { display: raw, iso: raw, ageText: '' };

  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const md = today.getMonth() - birth.getMonth();
  if (md < 0 || (md === 0 && today.getDate() < birth.getDate())) age--;

  return {
    display: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`,
    iso: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    ageText: age >= 0 && age <= 130 ? `${age} Th` : ''
  };
}

export function normalizePatientPayload(payload) {
  if (!payload || typeof payload !== 'object') return null;

  const norm = sanitizeNorm(payload.norm || payload.no_rm || payload.pasien_norm || '');
  const name = String(payload.name || payload.nama || payload.pasien_nama || '').trim();
  const nik = String(payload.nik || payload.pasien_nik || '').trim();
  const alamat = String(payload.alamat || payload.pasien_alamat || '').trim();
  const kota = String(payload.kota || payload.m_kota_id_nama || '').trim();
  const alamatLengkap = String(
    payload.alamat_lengkap ||
    (alamat && kota && !alamat.toLowerCase().includes(kota.toLowerCase()) ? `${alamat}, ${kota}` : (alamat || kota))
  ).trim();
  const jk = parseGenderLabel(payload.jk || payload.jenkel || payload.pasien_kelamin || '');
  const birth = formatBirthAndAge(payload.tgl_lhr || payload.tglLahir || payload.pasien_tanggallahir || '');

  return {
    idSimrs: String(payload.id_simrs || payload.id || payload.pasien_id || '').trim(),
    norm,
    nik,
    name,
    nama: name,
    sebutan: String(payload.sebutan || payload.pasien_sebut || '').trim(),
    jk,
    jenkel: String(payload.jenkel || (jk === 'Laki-laki' ? 'L' : jk === 'Perempuan' ? 'P' : '')).trim(),
    tglLahir: payload.tglLahir || birth.display,
    tglLahirIso: payload.tgl_lhr || birth.iso,
    tempatLahir: String(payload.tempat_lahir || payload.m_kota_id_tempatlahir_nama || '').trim(),
    age: payload.age || birth.ageText,
    usiaDetail: String(payload.usia_detail || payload.pasien_usia || '').trim(),
    noTelpRumah: String(payload.no_telp || payload.pasien_notelp || '').trim(),
    noHp: String(payload.no_hp || payload.pasien_nohp || '').trim(),
    noTelp: String(payload.noTelp || payload.no_hp || payload.no_telp || '').trim(),
    golDarah: String(payload.golDarah || payload.gol_darah || '').trim(),
    bb: String(payload.bb || '').trim(),
    tb: String(payload.tb || '').trim(),
    alamat,
    kelurahan: String(payload.kelurahan || payload.m_kelurahan_id_nama || '').trim(),
    kecamatan: String(payload.kecamatan || payload.m_kecamatan_id_nama || '').trim(),
    kota,
    propinsi: String(payload.propinsi || payload.m_propinsi_id_nama || '').trim(),
    negara: String(payload.negara || payload.m_negara_id_nama || '').trim(),
    alamatLengkap,
    jenisPasien: String(payload.jenis_pasien || '').trim(),
    caraBayar: String(payload.cara_bayar || '').trim(),
    pembiayaan: String(payload.pembiayaan || '').trim(),
    dpjp: String(payload.dpjp || '').trim(),
    tglMrs: String(payload.tglMrs || '').trim(),
    jamMrs: String(payload.jamMrs || '').trim(),
    ruangTerakhir: String(payload.ruang_terakhir || '').trim(),
    bedTerakhir: String(payload.bed_terakhir || '').trim(),
    kelasTerakhir: String(payload.kelas_terakhir || '').trim(),
    triageIgdTerakhir: String(payload.triage_igd_terakhir || '').trim(),
    aktif: String(payload.aktif || payload.pasien_aktif || '').trim(),
    normAktif: String(payload.norm_aktif || payload.pasien_norm_aktif || '').trim(),
    tempatMenaruh: String(payload.tempat_menaruh || payload.prdokter_tempat || '').trim(),
    keterangan: String(payload.keterangan || payload.pasien_keterangan || '').trim(),
    statusKawin: String(payload.status_kawin || payload.m_status_id_nama || '').trim(),
    history: payload.history || null,
    raw: payload.raw || null,
    source: payload.source || 'BDRS_SIMRS'
  };
}

function buildGatewayHeaders(extraHeaders = {}) {
  const headers = { ...extraHeaders };
  const token = getGatewayAuthToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['X-Gateway-Token'] = token;
  }
  return headers;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      headers: buildGatewayHeaders(options.headers || {}),
      signal: controller.signal
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkBdrsHealth() {
  const baseUrl = getBdrsApiBaseUrl();
  try {
    const res = await fetchWithTimeout(`${baseUrl}/health`, { method: 'GET' }, 4500);
    if (res.json && typeof res.json === 'object') {
      return {
        ...res.json,
        baseUrl,
        reachable: Boolean(res.json.ok && res.json.upstream_reachable)
      };
    }
    return { ok: false, reachable: false, baseUrl, error: `HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      reachable: false,
      baseUrl,
      error: err.name === 'AbortError'
        ? 'Gateway API BDRS tidak merespons (timeout).'
        : 'Gateway API lokal belum aktif. Jalankan JALANKAN_SIIRS.bat di PC jaringan RS.'
    };
  }
}

export async function checkSimrsHealth() {
  const baseUrl = getSimrsApiBaseUrl();
  try {
    const res = await fetchWithTimeout(`${baseUrl}/health`, { method: 'GET' }, 7000);
    if (res.json && typeof res.json === 'object') {
      return {
        ...res.json,
        status: res.status,
        authRequired: Boolean(res.status === 401 || res.json.auth_required),
        baseUrl,
        reachable: Boolean(res.json.ok)
      };
    }
    return { ok: false, reachable: false, status: res.status, authRequired: res.status === 401, baseUrl, error: `HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      reachable: false,
      baseUrl,
      error: err.name === 'AbortError'
        ? 'Gateway SIMRS tidak merespons (timeout).'
        : 'Gateway SIMRS belum aktif atau tidak terjangkau. Periksa JALANKAN_SIIRS.bat atau Pengaturan Gateway.'
    };
  }
}

export async function lookupPatientByNorm(rawNorm, { refresh = false, includeHistory = true, limit = 50 } = {}) {
  const norm = sanitizeNorm(rawNorm);
  if (!norm) {
    return {
      ok: false,
      found: false,
      code: 400,
      message: 'Masukkan No. RM berupa angka (contoh: 939685 atau 919759).',
      data: null
    };
  }

  const cacheKey = `${norm}:${includeHistory ? 'full' : 'basic'}:${limit}`;
  const now = Date.now();
  if (!refresh && clientCache.has(cacheKey)) {
    const cached = clientCache.get(cacheKey);
    if (cached.expiresAt > now) {
      return { ...cached.result, cached: true };
    }
    clientCache.delete(cacheKey);
  }

  const simrsUrl = `${getSimrsApiBaseUrl()}/pasien/${encodeURIComponent(norm)}?history=${includeHistory ? '1' : '0'}&limit=${limit}${refresh ? '&refresh=1' : ''}`;

  try {
    const res = await fetchWithTimeout(simrsUrl, { method: 'GET' });
    const body = res.json;

    if (!body) {
      return {
        ok: false,
        found: false,
        code: res.status || 502,
        message: 'Respons server API tidak valid. Pastikan server.js berjalan di port 3300.',
        data: null
      };
    }

    if (body.found && body.data) {
      const normalized = normalizePatientPayload(body.data);
      const result = {
        ok: true,
        found: true,
        code: body.code || 200,
        source: body.source || normalized.source,
        message: body.message || 'Data pasien ditemukan di SIMRS RSUD.',
        data: normalized,
        raw: body.raw || null,
        cached: Boolean(body.cached),
        latencyMs: body.latencyMs || null
      };
      clientCache.set(cacheKey, { expiresAt: now + CLIENT_CACHE_TTL_MS, result });
      if (normalized.history) {
        historyClientCache.set(norm, {
          expiresAt: now + CLIENT_CACHE_TTL_MS,
          result: { ok: true, found: true, norm, nama: normalized.name, history: normalized.history }
        });
      }
      return result;
    }

    return {
      ok: Boolean(body.ok),
      found: false,
      code: body.code || res.status || 404,
      source: body.source || 'SIMRS_HISTORY',
      message: body.message || `Data pasien No. RM ${norm} tidak ditemukan.`,
      data: null
    };
  } catch (err) {
    const isAbort = err.name === 'AbortError';
    return {
      ok: false,
      found: false,
      code: 503,
      offline: true,
      message: isAbort
        ? 'Waktu koneksi ke server SIMRS/BDRS habis. Periksa jaringan Wi-Fi/LAN RS.'
        : 'Gateway API SIMRS belum aktif. Jalankan JALANKAN_SIIRS.bat (Node.js) di jaringan RS.',
      data: null
    };
  }
}

export async function lookupPatientHistoryByNorm(rawNorm, { refresh = false, limit = 20 } = {}) {
  const norm = sanitizeNorm(rawNorm);
  if (!norm) {
    return { ok: false, found: false, code: 400, message: 'No. RM belum diisi.', history: null };
  }

  const now = Date.now();
  if (!refresh && historyClientCache.has(norm)) {
    const cached = historyClientCache.get(norm);
    if (cached.expiresAt > now) {
      return { ...cached.result, cached: true };
    }
    historyClientCache.delete(norm);
  }

  const url = `${getSimrsApiBaseUrl()}/pasien/${encodeURIComponent(norm)}/history?limit=${limit}${refresh ? '&refresh=1' : ''}`;
  try {
    const res = await fetchWithTimeout(url, { method: 'GET' }, 15000);
    const body = res.json;
    if (!body) {
      return { ok: false, found: false, code: res.status || 502, message: 'Respons riwayat SIMRS tidak valid.', history: null };
    }
    if (body.found && body.history) {
      const result = {
        ok: true,
        found: true,
        norm: body.norm || norm,
        nama: body.nama || '',
        history: body.history,
        cached: Boolean(body.cached),
        latencyMs: body.latencyMs || null
      };
      historyClientCache.set(norm, { expiresAt: now + CLIENT_CACHE_TTL_MS, result });
      return result;
    }
    return {
      ok: Boolean(body.ok),
      found: false,
      code: body.code || res.status || 404,
      message: body.message || `Riwayat SIMRS untuk No. RM ${norm} tidak ditemukan.`,
      history: null
    };
  } catch (err) {
    return {
      ok: false,
      found: false,
      offline: true,
      code: 503,
      message: err.name === 'AbortError'
        ? 'Waktu koneksi ke History SIMRS habis.'
        : 'Gateway SIMRS lokal belum aktif. Jalankan JALANKAN_SIIRS.bat di PC jaringan RS.',
      history: null
    };
  }
}

export async function lookupPatientsBatch(norms = [], { refresh = false } = {}) {
  const cleanNorms = norms.map(sanitizeNorm).filter(Boolean);
  if (cleanNorms.length === 0) {
    return { ok: false, total_requested: 0, found_count: 0, results: [], message: 'Daftar No. RM kosong.' };
  }

  const baseUrl = getBdrsApiBaseUrl();
  try {
    const res = await fetchWithTimeout(`${baseUrl}/pasien/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ norms: cleanNorms, refresh })
    }, 18000);

    if (!res.json) {
      return { ok: false, total_requested: cleanNorms.length, found_count: 0, results: [], message: 'Respons batch tidak valid.' };
    }

    const mappedResults = (res.json.results || []).map((item) => ({
      ...item,
      data: item.found && item.data ? normalizePatientPayload(item.data) : null
    }));

    return {
      ...res.json,
      results: mappedResults
    };
  } catch {
    return {
      ok: false,
      offline: true,
      total_requested: cleanNorms.length,
      found_count: 0,
      results: [],
      message: 'Gagal menjalankan pencarian batch ke Gateway API.'
    };
  }
}

export function formatPatientVerificationLine(patient) {
  if (!patient) return '';
  const parts = [];
  if (patient.jk) parts.push(patient.jk);
  if (patient.tglLahir) {
    const usiaTxt = patient.usiaDetail || patient.age;
    parts.push(`Lahir ${patient.tglLahir}${usiaTxt ? ` (${usiaTxt})` : ''}`);
  }
  if (patient.caraBayar || patient.pembiayaan) parts.push(patient.caraBayar || patient.pembiayaan);
  if (patient.golDarah) parts.push(`Gol. ${patient.golDarah}`);
  if (patient.ruangTerakhir) parts.push(`Unit: ${patient.ruangTerakhir}`);
  if (patient.nik) parts.push(`NIK ${patient.nik}`);
  if (patient.kota || patient.alamatLengkap) parts.push(patient.kota || patient.alamatLengkap);
  return parts.join(' • ');
}

export function clearBdrsClientCache() {
  clientCache.clear();
  historyClientCache.clear();
  visitDetailClientCache.clear();
}

export async function lookupVisitDetailById(
  pendaftaranId,
  { type = 'ri', kamarpasienId = '', refresh = false, limit = 100 } = {}
) {
  const cleanId = String(pendaftaranId || '').trim();
  if (!cleanId) {
    return { ok: false, code: 400, message: 'ID pendaftaran kunjungan tidak tersedia.', detail: null };
  }

  const cacheKey = `${type}:${cleanId}:${kamarpasienId || ''}`;
  const now = Date.now();
  if (!refresh && visitDetailClientCache.has(cacheKey)) {
    const cached = visitDetailClientCache.get(cacheKey);
    if (cached.expiresAt > now) {
      return { ...cached.result, cached: true };
    }
    visitDetailClientCache.delete(cacheKey);
  }

  const params = new URLSearchParams({
    type: String(type || 'ri'),
    limit: String(limit)
  });
  if (kamarpasienId) params.set('kamarpasien_id', String(kamarpasienId));
  if (refresh) params.set('refresh', '1');

  const url = `${getSimrsApiBaseUrl()}/kunjungan/${encodeURIComponent(cleanId)}/detail?${params.toString()}`;
  try {
    const res = await fetchWithTimeout(url, { method: 'GET' }, 18000);
    const body = res.json;
    if (!body) {
      return { ok: false, code: res.status || 502, message: 'Respons detail kunjungan SIMRS tidak valid.', detail: null };
    }
    if (body.ok && body.detail) {
      const result = {
        ok: true,
        code: 200,
        cached: Boolean(body.cached),
        latencyMs: body.latencyMs || null,
        detail: body.detail
      };
      visitDetailClientCache.set(cacheKey, { expiresAt: now + CLIENT_CACHE_TTL_MS, result });
      return result;
    }
    return {
      ok: false,
      code: body.code || res.status || 500,
      message: body.message || 'Gagal memuat detail kunjungan SIMRS.',
      detail: null
    };
  } catch (err) {
    return {
      ok: false,
      offline: true,
      code: 503,
      message: err.name === 'AbortError'
        ? 'Waktu koneksi detail kunjungan SIMRS habis.'
        : 'Gateway SIMRS lokal belum aktif. Jalankan JALANKAN_SIIRS.bat di PC jaringan RS.',
      detail: null
    };
  }
}

export async function searchPatientsInSimrs(rawQuery, { limit = 20 } = {}) {
  const query = String(rawQuery || '').trim();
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

  const url = `${getSimrsApiBaseUrl()}/pasien/search?q=${encodeURIComponent(query)}&limit=${limit}`;
  try {
    const res = await fetchWithTimeout(url, { method: 'GET' }, 14000);
    const body = res.json;
    if (!body) {
      return {
        ok: false,
        code: res.status || 502,
        query,
        total: 0,
        count: 0,
        results: [],
        message: 'Respons pencarian SIMRS tidak valid.'
      };
    }

    const mapped = (body.results || []).map((row) => ({
      ...normalizePatientPayload(row),
      raw: row.raw || null
    }));

    return {
      ok: Boolean(body.ok),
      code: body.code || res.status || 200,
      source: body.source || 'SIMRS_HISTORY',
      query: body.query || query,
      total: Number(body.total ?? mapped.length),
      count: mapped.length,
      latencyMs: body.latencyMs || null,
      fallbackReason: body.fallback_reason || null,
      message: body.message || '',
      results: mapped
    };
  } catch (err) {
    return {
      ok: false,
      offline: true,
      code: 503,
      query,
      total: 0,
      count: 0,
      results: [],
      message: err.name === 'AbortError'
        ? 'Waktu pencarian ke server SIMRS habis.'
        : 'Gateway SIMRS lokal belum aktif. Jalankan JALANKAN_SIIRS.bat di PC jaringan RS.'
    };
  }
}

export function getSimrsDocumentUrl(docType, params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v).trim());
    }
  });
  return `${getSimrsApiBaseUrl()}/dokumen/${encodeURIComponent(docType)}?${qs.toString()}`;
}

export async function openSimrsDocumentWindow(docType, params = {}) {
  const url = getSimrsDocumentUrl(docType, params);
  const token = getGatewayAuthToken();

  if (!token) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return { ok: true };
  }

  // Buka tab terlebih dulu agar tidak diblokir popup blocker, lalu muat HTML dengan header token
  const win = window.open('', '_blank');
  if (win) {
    win.document.write(
      '<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Memuat Dokumen SIMRS...</title>' +
      '<style>body{font-family:Segoe UI,Arial,sans-serif;background:#f8fafc;color:#0f172a;display:flex;align-items:center;justify-content:center;min-height:90vh;margin:0;font-size:13px;font-weight:600}</style>' +
      '</head><body>Mengambil dokumen resmi dari SIMRS...</body></html>'
    );
    win.document.close();
  }

  try {
    const res = await fetchWithTimeout(url, { method: 'GET' }, 18000);
    if (!res.ok) {
      const errMsg = res.json?.message || `Gagal memuat dokumen (HTTP ${res.status}).`;
      if (win && !win.closed) {
        win.document.open();
        win.document.write(
          `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Dokumen SIMRS</title></head><body style="font-family:Segoe UI,Arial,sans-serif;padding:24px;color:#991b1b"><h3>Dokumen tidak dapat dibuka</h3><p>${String(errMsg).replace(/</g, '&lt;')}</p></body></html>`
        );
        win.document.close();
      }
      return { ok: false, status: res.status, message: errMsg };
    }

    const blob = new Blob([res.text], { type: 'text/html; charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    if (win && !win.closed) {
      win.location.replace(blobUrl);
    } else {
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    return { ok: true };
  } catch (err) {
    if (win && !win.closed) win.close();
    return {
      ok: false,
      message: err.name === 'AbortError'
        ? 'Waktu pengambilan dokumen SIMRS habis.'
        : 'Tidak dapat menghubungi Gateway SIMRS.'
    };
  }
}

export async function fetchSimrsBedStatus({ refresh = false, includeBeds = false } = {}) {
  const qs = new URLSearchParams();
  if (refresh) qs.set('refresh', '1');
  if (includeBeds) qs.set('beds', '1');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const url = `${getSimrsApiBaseUrl()}/bed/status${suffix}`;
  try {
    const res = await fetchWithTimeout(url, { method: 'GET' }, 18000);
    if (res.json && res.json.ok) return res.json;
    return { ok: false, message: res.json?.message || `HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      offline: true,
      message: err.name === 'AbortError'
        ? 'Waktu sinkronisasi status bed SIMRS habis.'
        : 'Gateway SIMRS lokal belum aktif.'
    };
  }
}

export async function fetchSimrsIgdQueue({ refresh = false, limit = 50 } = {}) {
  const qs = new URLSearchParams({ limit: String(limit) });
  if (refresh) qs.set('refresh', '1');
  const url = `${getSimrsApiBaseUrl()}/igd/antrean?${qs.toString()}`;
  try {
    const res = await fetchWithTimeout(url, { method: 'GET' }, 16000);
    if (res.json && res.json.ok) return res.json;
    return { ok: false, message: res.json?.message || `HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      offline: true,
      message: err.name === 'AbortError'
        ? 'Waktu penarikan antrean IGD SIMRS habis.'
        : 'Gateway SIMRS lokal belum aktif.'
    };
  }
}

export const SIIRS_BDRS_API = {
  searchPasien: searchPatientsInSimrs,
  getPasien: lookupPatientByNorm,
  getPasienLengkap: lookupPatientByNorm,
  getHistoryPasien: lookupPatientHistoryByNorm,
  getDetailKunjungan: lookupVisitDetailById,
  getDokumenUrl: getSimrsDocumentUrl,
  openDokumen: openSimrsDocumentWindow,
  getBedStatus: fetchSimrsBedStatus,
  getAntreanIgd: fetchSimrsIgdQueue,
  getPasienBatch: lookupPatientsBatch,
  checkHealth: checkSimrsHealth,
  checkBdrsHealth,
  checkSimrsHealth,
  getBaseUrl: getBdrsApiBaseUrl,
  getSimrsBaseUrl: getSimrsApiBaseUrl,
  getGatewayOrigin,
  getGatewayConfig,
  saveGatewayConfig,
  getGatewayAuthToken,
  setGatewayAuthToken,
  setBaseUrl: setBdrsApiBaseUrl,
  clearCache: clearBdrsClientCache,
  sanitizeNorm,
  normalizePatient: normalizePatientPayload,
  formatSummary: formatPatientVerificationLine
};
