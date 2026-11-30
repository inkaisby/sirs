/**
 * Client Supabase & Modul Keamanan untuk SIIRS (Sistem Informasi Integrasi Rumah Sakit)
 * RSUD Dr. M. Soewandhie Surabaya
 */

import { createClient } from '@supabase/supabase-js';
import { SIIRS_CONFIG } from './config.js';
import { INITIAL_WARDS_DATA } from '../data/wardsSeed.js';

let supabaseClient = null;
let connectionState = {
  isConnected: false,
  mode: 'offline', // 'local' | 'cloud' | 'offline' | 'migration_needed'
  error: null
};

// ==============================================================================
// 1. LAPIS KEAMANAN OTENTIKASI & RATE LIMITING (BRUTE FORCE PROTECTION)
// ==============================================================================
const RATE_LIMIT_CONFIG = {
  maxAttempts: 5,            // Maksimal 5x percobaan gagal
  lockoutDurationMs: 15 * 60 * 1000, // Kunci 15 menit jika terlewati
  storageKey: 'siirs_login_attempts'
};

const SESSION_CONFIG = {
  sessionKey: 'siirs_active_session',
  ttlMs: 12 * 60 * 60 * 1000,     // Sesi berlaku 12 jam (sesuai jam shift operasional RS)
  idleTimeoutMs: 8 * 60 * 60 * 1000 // Batas toleransi idle 8 jam selama shift jaga
};

/**
 * Sanitasi string input untuk mencegah injeksi karakter berbahaya (XSS & SQLi)
 */
export function sanitizeInput(input) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[<>'";\\]/g, '') // Hapus karakter berisiko
    .trim();
}

/**
 * Validasi format NIP / Username petugas
 */
export function isValidIdentifier(identifier) {
  // Hanya izinkan alfanumerik, titik, strip, dan underscore (panjang 3-32)
  const regex = /^[a-zA-Z0-9.\-_]{3,32}$/;
  return regex.test(identifier);
}

/**
 * Cek status rate limiting untuk NIP tertentu
 */
export function checkRateLimit(identifier) {
  const sanitized = sanitizeInput(identifier).toLowerCase();
  try {
    const raw = localStorage.getItem(RATE_LIMIT_CONFIG.storageKey);
    const store = raw ? JSON.parse(raw) : {};
    const record = store[sanitized];

    if (!record) {
      return { allowed: true, remainingAttempts: RATE_LIMIT_CONFIG.maxAttempts, lockoutSeconds: 0 };
    }

    const now = Date.now();
    if (record.lockedUntil && record.lockedUntil > now) {
      const remainingSeconds = Math.ceil((record.lockedUntil - now) / 1000);
      return {
        allowed: false,
        remainingAttempts: 0,
        lockoutSeconds: remainingSeconds
      };
    }

    // Jika lockout sudah lewat, reset counter
    if (record.lockedUntil && record.lockedUntil <= now) {
      delete store[sanitized];
      localStorage.setItem(RATE_LIMIT_CONFIG.storageKey, JSON.stringify(store));
      return { allowed: true, remainingAttempts: RATE_LIMIT_CONFIG.maxAttempts, lockoutSeconds: 0 };
    }

    const remaining = Math.max(0, RATE_LIMIT_CONFIG.maxAttempts - (record.attempts || 0));
    return {
      allowed: remaining > 0,
      remainingAttempts: remaining,
      lockoutSeconds: 0
    };
  } catch (e) {
    return { allowed: true, remainingAttempts: RATE_LIMIT_CONFIG.maxAttempts, lockoutSeconds: 0 };
  }
}

/**
 * Catat percobaan login gagal
 */
export function recordFailedAttempt(identifier) {
  const sanitized = sanitizeInput(identifier).toLowerCase();
  try {
    const raw = localStorage.getItem(RATE_LIMIT_CONFIG.storageKey);
    const store = raw ? JSON.parse(raw) : {};
    const now = Date.now();
    const current = store[sanitized] || { attempts: 0 };

    current.attempts = (current.attempts || 0) + 1;
    current.lastAttempt = now;

    if (current.attempts >= RATE_LIMIT_CONFIG.maxAttempts) {
      current.lockedUntil = now + RATE_LIMIT_CONFIG.lockoutDurationMs;
    }

    store[sanitized] = current;
    localStorage.setItem(RATE_LIMIT_CONFIG.storageKey, JSON.stringify(store));

    return {
      locked: Boolean(current.lockedUntil && current.lockedUntil > now),
      attempts: current.attempts,
      remaining: Math.max(0, RATE_LIMIT_CONFIG.maxAttempts - current.attempts)
    };
  } catch (e) {
    return { locked: false, attempts: 1, remaining: 4 };
  }
}

/**
 * Reset catatan percobaan gagal setelah login berhasil
 */
export function resetRateLimit(identifier) {
  const sanitized = sanitizeInput(identifier).toLowerCase();
  try {
    const raw = localStorage.getItem(RATE_LIMIT_CONFIG.storageKey);
    if (!raw) return;
    const store = JSON.parse(raw);
    delete store[sanitized];
    localStorage.setItem(RATE_LIMIT_CONFIG.storageKey, JSON.stringify(store));
  } catch (e) {
    // Ignore storage errors
  }
}

// ==============================================================================
// 2. SESSION SECURITY (TOKEN KRIPTOGRAFIS & EXPIRATION)
// ==============================================================================

/**
 * Buat sesi terenkripsi/token acak pada sessionStorage & localStorage
 * Mempertahankan sesi secara aman dan persisten saat refresh halaman
 */
export function createSecureSession(userProfile) {
  const token = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : 'siirs_' + Math.random().toString(36).substring(2) + Date.now();

  const now = Date.now();
  const userName = userProfile.fullName || userProfile.user || userProfile.nip;
  const sessionData = {
    token,
    user: userName,
    fullName: userName,
    nip: userProfile.nip,
    role: userProfile.role,
    allowedWard: userProfile.allowedWard || 'ALL',
    activeTab: userProfile.activeTab || (userProfile.role === 'cathlab' ? 'cathlab' : (userProfile.role === 'igd_admission' ? 'igd' : 'dashboard')),
    activeWard: userProfile.activeWard || (userProfile.allowedWard && userProfile.allowedWard !== 'ALL' && userProfile.allowedWard !== 'NONE' ? userProfile.allowedWard : 'DAHLIA'),
    authProvider: userProfile.authProvider || 'LOCAL_CREDENTIALS',
    issuedAt: now,
    expiresAt: now + SESSION_CONFIG.ttlMs,
    lastActiveAt: now
  };

  try {
    const serialized = JSON.stringify(sessionData);
    sessionStorage.setItem(SESSION_CONFIG.sessionKey, serialized);
    localStorage.setItem(SESSION_CONFIG.sessionKey, serialized);
  } catch (e) {
    console.warn('Gagal menyimpan sesi:', e);
  }

  return sessionData;
}

/**
 * Validasi keabsahan sesi saat ini (dengan fallback cerdas antara sessionStorage dan localStorage)
 */
export function getActiveSession() {
  try {
    let raw = sessionStorage.getItem(SESSION_CONFIG.sessionKey);
    if (!raw) {
      raw = localStorage.getItem(SESSION_CONFIG.sessionKey);
      if (raw) {
        sessionStorage.setItem(SESSION_CONFIG.sessionKey, raw);
      }
    }
    if (!raw) return null;
    const session = JSON.parse(raw);
    const now = Date.now();

    // Cek kedaluwarsa waktu total (TTL)
    if (now > session.expiresAt) {
      destroySession();
      return null;
    }

    // Cek timeout idle
    if (now - session.lastActiveAt > SESSION_CONFIG.idleTimeoutMs) {
      destroySession();
      return null;
    }

    // Perbarui waktu aktif terakhir
    session.lastActiveAt = now;
    const serialized = JSON.stringify(session);
    sessionStorage.setItem(SESSION_CONFIG.sessionKey, serialized);
    localStorage.setItem(SESSION_CONFIG.sessionKey, serialized);
    return session;
  } catch (e) {
    return null;
  }
}

/**
 * Perbarui data sesi aktif (role, activeTab, activeWard, dll) secara instan
 */
export function updateSessionData(updates = {}) {
  try {
    const session = getActiveSession();
    if (!session) return null;
    const updated = {
      ...session,
      ...updates,
      lastActiveAt: Date.now()
    };
    const serialized = JSON.stringify(updated);
    sessionStorage.setItem(SESSION_CONFIG.sessionKey, serialized);
    localStorage.setItem(SESSION_CONFIG.sessionKey, serialized);
    return updated;
  } catch (e) {
    return null;
  }
}

/**
 * Hapus sesi dan bersihkan jejak di browser
 */
export function destroySession() {
  try {
    sessionStorage.removeItem(SESSION_CONFIG.sessionKey);
    localStorage.removeItem(SESSION_CONFIG.sessionKey);
  } catch (e) {
    // Ignore
  }
}

// ==============================================================================
// 3. INISIALISASI SUPABASE & AUDIT LOGGING KEAMANAN
// ==============================================================================

export async function initSupabase() {
  const url = SIIRS_CONFIG.supabaseUrl;
  const key = SIIRS_CONFIG.supabaseAnonKey;

  if (!url || !key || key.includes('replace-with-status')) {
    connectionState.mode = 'offline';
    connectionState.isConnected = false;
    return null;
  }

  connectionState.mode = 'checking';

  try {
    supabaseClient = createClient(url, key, {
      auth: { persistSession: true },
      realtime: { params: { eventsPerSecond: 10 } }
    });

    // 1. Uji koneksi ringan ke tabel siirs_beds
    const { data, error: bedErr } = await supabaseClient.from('siirs_beds').select('id').limit(1);
    
    if (!bedErr || bedErr.code === '42501') {
      connectionState.isConnected = true;
      connectionState.mode = SIIRS_CONFIG.isLocal ? 'local' : 'cloud';
      connectionState.endpoint = url;
      connectionState.hasTables = true;
      connectionState.error = null;
    } else {
      const { error: probeErr } = await supabaseClient.from('siirs_public_beds_view').select('id').limit(1);
      const isPostgresReachable = !probeErr || (bedErr && (bedErr.code === '42P01' || bedErr.message?.includes('does not exist')));

      if (isPostgresReachable) {
        // Basis data Supabase berhasil terhubung, namun tabel siirs_beds belum dimigrasi
        connectionState.isConnected = true;
        connectionState.mode = 'migration_needed';
        connectionState.endpoint = url;
        connectionState.hasTables = false;
        connectionState.error = bedErr?.message || 'Tabel siirs_beds belum dimigrasi';
      } else {
        connectionState.isConnected = false;
        connectionState.mode = 'offline';
        connectionState.error = bedErr.message;
      }
    }
  } catch (err) {
    console.warn('Supabase offline / fallback simulasi lokal:', err.message);
    connectionState.isConnected = false;
    connectionState.mode = 'offline';
    connectionState.error = err.message;
  }

  return supabaseClient;
}

export function getSupabase() {
  return supabaseClient;
}

export function getConnectionState() {
  return connectionState;
}

/**
 * Catat log audit keamanan (Immutable Security Audit Trail)
 */
export async function logSecurityAudit(action, actorUsername, actorRole, details = {}) {
  const payload = {
    action,
    bed_id: details.bed_id || null,
    actor_username: actorUsername || 'SYSTEM',
    actor_role: actorRole || 'ANONYMOUS',
    details: {
      timestamp: new Date().toISOString(),
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown',
      ...details
    }
  };

  // Simpan ke Supabase jika terhubung
  if (supabaseClient && connectionState.isConnected) {
    try {
      await supabaseClient.from('siirs_audit_logs').insert(payload);
    } catch (err) {
      console.warn('Gagal mencatat audit log ke DB:', err.message);
    }
  }

  return payload;
}

/**
 * Verifikasi login dengan verifikasi database `app_users` jika terhubung,
 * atau kredensial sandbox resmi RSUD untuk kebutuhan operasional mandiri.
 */
export async function authenticatePetugas(nipInput, passwordInput, roleSelected) {
  const nip = sanitizeInput(nipInput);
  const password = sanitizeInput(passwordInput);

  // 1. Cek validasi format input
  if (!nip || !isValidIdentifier(nip)) {
    return {
      success: false,
      message: 'Format NIP tidak valid. Gunakan 3-32 karakter alfanumerik.'
    };
  }

  if (!password || password.length < 6) {
    return {
      success: false,
      message: 'Kata sandi minimal 6 karakter.'
    };
  }

  // 2. Cek Brute Force Rate Limiting
  const rateStatus = checkRateLimit(nip);
  if (!rateStatus.allowed) {
    await logSecurityAudit('AUTH_LOCKED_OUT', nip, roleSelected, {
      reason: 'Exceeded maximum failed login attempts',
      lockoutSeconds: rateStatus.lockoutSeconds
    });
    return {
      success: false,
      isLocked: true,
      message: `Akun terkunci sementara karena 5x kesalahan login. Coba lagi dalam ${rateStatus.lockoutSeconds} detik.`
    };
  }

  // 3. Verifikasi terhadap database Supabase jika online (Tabel app_users)
  let isVerified = false;
  let userDetails = null;
  let dbCheckPerformed = false;

  if (supabaseClient && connectionState.isConnected) {
    try {
      // Panggil RPC terpadu verify_app_user_credentials (SECURITY DEFINER dengan pgcrypto bcrypt)
      const { data: rpcRes, error: rpcErr } = await supabaseClient
        .rpc('verify_app_user_credentials', {
          p_username: nip,
          p_password: password
        });

      dbCheckPerformed = true;

      if (!rpcErr && rpcRes) {
        if (rpcRes.success) {
          isVerified = true;
          userDetails = rpcRes;
        } else {
          // Database aktif dan menolak kredensial (user tidak terdaftar atau kata sandi keliru)
          const attemptResult = recordFailedAttempt(nip);
          await logSecurityAudit('AUTH_LOGIN_FAILED', nip, roleSelected, {
            reason: rpcRes.message || 'Kredensial tidak valid di database',
            attemptCount: attemptResult.attempts,
            remainingAttempts: attemptResult.remaining
          });

          return {
            success: false,
            message: attemptResult.locked
              ? 'Terlalu banyak percobaan gagal. Akun dikunci sementara 15 menit.'
              : 'Pengguna tidak ditemukan atau username password salah.'
          };
        }
      }
    } catch (e) {
      console.warn('Verifikasi RPC app_users dilewati karena galat jaringan:', e);
    }
  }

  // 4. Verifikasi cadangan (Stand-Alone Offline Mode) jika database offline atau RPC tidak terjangkau
  if (!dbCheckPerformed && !isVerified) {
    const offlineUsers = {
      cathlab: { password: 'password', altPassword: '123456', role: 'cathlab', name: 'Petugas Cathlab' },
      admin: { password: 'password', altPassword: '123456', role: 'admin_yanmed', name: 'Admin Pelayanan Medik' },
      '199204152020121004': { password: 'password', altPassword: '123456', role: 'admin_yanmed', name: 'dr. Moch. Faishal Riza, Sp.JP' },
      '199508102022032008': { password: 'password', altPassword: '123456', role: 'igd_admission', name: 'Ns. Ratna Sari, S.Kep' },
      dahlia: { password: 'password', altPassword: '123456', role: 'nurse_dahlia', name: 'Ruang Rawat Inap DAHLIA', ward: 'DAHLIA' },
      nurse_dahlia: { password: 'password', altPassword: '123456', role: 'nurse_dahlia', name: 'Ruang Rawat Inap DAHLIA', ward: 'DAHLIA' },
      teratai: { password: 'password', altPassword: '123456', role: 'nurse_teratai', name: 'Ruang Rawat Inap TERATAI', ward: 'TERATAI' },
      nurse_teratai: { password: 'password', altPassword: '123456', role: 'nurse_teratai', name: 'Ruang Rawat Inap TERATAI', ward: 'TERATAI' },
      icu: { password: 'password', altPassword: '123456', role: 'nurse_icu', name: 'Instalasi Perawatan Intensif (ICU)', ward: 'ICU' },
      nurse_icu: { password: 'password', altPassword: '123456', role: 'nurse_icu', name: 'Instalasi Perawatan Intensif (ICU)', ward: 'ICU' }
    };

    const uname = (nip || '').toLowerCase();
    let fallbackUser = offlineUsers[uname];

    if (!fallbackUser && Array.isArray(INITIAL_WARDS_DATA)) {
      const matched = INITIAL_WARDS_DATA.find(w => w.id.toLowerCase() === uname || w.name.toLowerCase() === uname);
      if (matched) {
        fallbackUser = {
          password: 'password',
          altPassword: '123456',
          role: `nurse_${matched.id.toLowerCase()}`,
          name: `Ruang Rawat Inap ${matched.name}`,
          ward: matched.id
        };
      }
    }

    if (fallbackUser && (password === fallbackUser.password || password === fallbackUser.altPassword)) {
      isVerified = true;
      userDetails = {
        id: 'offline-' + uname,
        username: uname,
        role: fallbackUser.role,
        full_name: fallbackUser.name,
        ruangan_id: fallbackUser.ward || null,
        is_offline_fallback: true
      };
    }
  }

  if (isVerified) {
    // Reset rate limit
    resetRateLimit(nip);

    // Deteksi role efektif (prioritas user cathlab -> unit cathlab)
    let effectiveRole = 'admin_yanmed';
    const dbRole = (userDetails?.role || '').toLowerCase();
    const uname = (nip || userDetails?.username || '').toLowerCase();

    if (uname === 'cathlab' || dbRole === 'cathlab') {
      effectiveRole = 'cathlab';
    } else if (roleSelected && roleSelected !== 'new_account') {
      effectiveRole = roleSelected;
    } else if (uname === 'dahlia' || uname === 'nurse_dahlia' || dbRole === 'nurse_dahlia') {
      effectiveRole = 'nurse_dahlia';
    } else if (dbRole.startsWith('nurse_')) {
      effectiveRole = dbRole;
    } else if (dbRole === 'admin' || dbRole === 'administrator' || dbRole === 'superadmin') {
      effectiveRole = 'admin_yanmed';
    } else if (dbRole === 'perawat' || dbRole === 'nurse') {
      const wardId = (userDetails?.ruangan_id || uname || '').toLowerCase();
      effectiveRole = wardId ? `nurse_${wardId}` : 'nurse_dahlia';
    } else if (dbRole && dbRole !== 'user') {
      effectiveRole = dbRole;
    }

    // Catat log sukses
    await logSecurityAudit('AUTH_LOGIN_SUCCESS', nip, effectiveRole, {
      authMode: connectionState.isConnected ? 'DATABASE_CONNECTED' : 'STANDALONE_VALIDATED',
      ruanganId: userDetails?.ruangan_id || null,
      dbUserRole: userDetails?.role || null
    });

    return {
      success: true,
      nip,
      role: effectiveRole,
      userDetails
    };
  } else {
    // Catat kegagalan
    const attemptResult = recordFailedAttempt(nip);
    await logSecurityAudit('AUTH_LOGIN_FAILED', nip, roleSelected, {
      attemptCount: attemptResult.attempts,
      remainingAttempts: attemptResult.remaining
    });

    return {
      success: false,
      message: attemptResult.locked
        ? 'Terlalu banyak percobaan gagal. Akun dikunci sementara 15 menit.'
        : 'Pengguna tidak ditemukan atau username password salah.'
    };
  }
}

// ==============================================================================
// 4. OPERASI DATA BED DENGAN VERIFIKASI AKSES (RBAC)
// ==============================================================================

/**
 * Mengambil data bed dari database atau null jika offline
 */
export async function fetchBedsFromDb(wardId) {
  if (!supabaseClient || !connectionState.isConnected) {
    return null;
  }
  try {
    let query = supabaseClient.from('siirs_beds').select('*');
    if (wardId) {
      query = query.eq('ward_id', wardId.toLowerCase());
    }
    const { data, error } = await query;
    if (error) throw error;
    return data;
  } catch (e) {
    console.error('Gagal mengambil data bed dari DB:', e);
    return null;
  }
}

/**
 * Simpan / Autosave detail pasien & operasional tempat tidur ke Supabase
 */
export async function saveBedPatientDetailsDb(wardId, bedNumber, wardName, classType, status, patientData = {}, actorUsername = 'system', actorRole = 'nurse_ward') {
  if (!supabaseClient || !connectionState.isConnected) {
    try {
      const offlineKey = `siirs_offline_bed_${(wardId || '').toLowerCase()}_${bedNumber}`;
      localStorage.setItem(offlineKey, JSON.stringify({
        wardId, bedNumber, wardName, classType, status, patientData, savedAt: new Date().toISOString()
      }));
    } catch (_) {}
    return { success: true, offline: true };
  }

  try {
    const { data, error } = await supabaseClient.rpc('siirs_save_bed_patient_details', {
      p_ward_id: (wardId || '').toLowerCase(),
      p_bed_number: String(bedNumber),
      p_ward_name: wardName || null,
      p_class_type: classType || null,
      p_status: status || null,
      p_patient_data: patientData || {},
      p_actor_username: actorUsername || 'system',
      p_actor_role: actorRole || 'nurse_ward'
    });

    if (error) throw error;
    return { success: true, data };
  } catch (err) {
    console.warn('Galat menyimpan detail pasien ke DB:', err.message);
    try {
      const offlineKey = `siirs_offline_bed_${(wardId || '').toLowerCase()}_${bedNumber}`;
      localStorage.setItem(offlineKey, JSON.stringify({
        wardId, bedNumber, wardName, classType, status, patientData, savedAt: new Date().toISOString()
      }));
    } catch (_) {}
    return { success: false, error: err.message };
  }
}

/**
 * Mengambil data detail semua bed dalam satu bangsal beserta data klinis & pasien
 */
export async function fetchWardBedsDetailDb(wardId) {
  if (!supabaseClient || !connectionState.isConnected || !wardId) {
    return null;
  }
  try {
    const { data, error } = await supabaseClient.rpc('siirs_get_ward_beds_detail', {
      p_ward_id: wardId.toLowerCase()
    });
    if (error) throw error;
    return data || [];
  } catch (err) {
    console.warn('Galat fetch detail bed bangsal:', err.message);
    return null;
  }
}

/**
 * Update status bed ke Supabase dengan audit logging
 */
export async function updateBedStatusDb(bedId, newStatus, actorUsername, actorRole, details = {}) {
  const wardId = details.ward || details.ward_id || '';
  const bedCode = details.bed_code || bedId;

  if (wardId && bedCode) {
    return saveBedPatientDetailsDb(
      wardId,
      bedCode,
      details.ward_name || null,
      details.class_type || null,
      newStatus,
      details,
      actorUsername,
      actorRole
    );
  }

  if (!supabaseClient || !connectionState.isConnected) {
    return { success: false, offline: true };
  }
  try {
    const { data: updatedBed, error: updateError } = await supabaseClient
      .from('siirs_beds')
      .update({
        status: newStatus,
        updated_by: actorUsername,
        updated_at: new Date().toISOString()
      })
      .eq('id', bedId)
      .select()
      .single();

    if (updateError) throw updateError;

    // Catat mutasi ke siirs_audit_logs
    await logSecurityAudit('STATUS_CHANGE', actorUsername, actorRole, {
      bed_id: bedId,
      new_status: newStatus,
      ...details
    });

    return { success: true, data: updatedBed };
  } catch (e) {
    console.error('Gagal update status bed di DB:', e);
    return { success: false, error: e.message };
  }
}

// ==============================================================================
// 5. OPERASI DATA TINDAKAN MEDIS (LAYANAN CATHLAB)
// ==============================================================================

/**
 * Mengambil daftar tindakan dari tabel `public.tindakan` Supabase
 */
export async function fetchTindakanFromDb(params = {}) {
  if (!supabaseClient || !connectionState.isConnected) {
    return null;
  }
  try {
    let query = supabaseClient
      .from('tindakan')
      .select('*')
      .order('tanggal', { ascending: false })
      .order('id', { ascending: false });

    if (params.search) {
      const q = params.search.trim();
      query = query.or(`nama.ilike.%${q}%,no_rm.ilike.%${q}%,dokter.ilike.%${q}%,tindakan.ilike.%${q}%`);
    }
    if (params.status && params.status !== 'ALL') {
      query = query.eq('status', params.status);
    }
    if (params.dokter && params.dokter !== 'ALL') {
      query = query.ilike('dokter', `%${params.dokter}%`);
    }
    if (params.ruangan && params.ruangan !== 'ALL') {
      query = query.ilike('ruangan', `%${params.ruangan}%`);
    }
    if (params.limit) {
      query = query.limit(params.limit);
    } else {
      query = query.limit(100);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data;
  } catch (e) {
    console.error('Gagal mengambil data tindakan dari DB:', e);
    return null;
  }
}

/**
 * Update status prosedur tindakan medis di database
 */
export async function updateTindakanStatusDb(id, newStatus, actorUsername = 'cathlab') {
  if (!supabaseClient || !connectionState.isConnected) {
    return { success: false, offline: true };
  }
  try {
    const { data, error } = await supabaseClient
      .from('tindakan')
      .update({
        status: newStatus,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    await logSecurityAudit('TINDAKAN_STATUS_CHANGE', actorUsername, 'cathlab', {
      tindakan_id: id,
      new_status: newStatus
    });

    return { success: true, data };
  } catch (e) {
    console.error('Gagal update status tindakan di DB:', e);
    return { success: false, error: e.message };
  }
}

/**
 * Tambah jadwal / rekam tindakan baru di database
 */
export async function createTindakanDb(recordPayload, actorUsername = 'cathlab') {
  if (!supabaseClient || !connectionState.isConnected) {
    return { success: false, offline: true };
  }
  try {
    const payload = {
      ...recordPayload,
      inserted_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    const { data, error } = await supabaseClient
      .from('tindakan')
      .insert([payload])
      .select()
      .single();

    if (error) throw error;

    await logSecurityAudit('TINDAKAN_CREATE', actorUsername, 'cathlab', {
      tindakan_id: data.id,
      nama: data.nama,
      no_rm: data.no_rm,
      tindakan: data.tindakan
    });

    return { success: true, data };
  } catch (e) {
    console.error('Gagal tambah record tindakan di DB:', e);
    return { success: false, error: e.message };
  }
}

// ==============================================================================
// 7. GOOGLE WORKSPACE OAUTH & SSO LOGIN (SUPABASE AUTH INTEGRATION)
// ==============================================================================

/**
 * Memulai alur login / pendaftaran via Google OAuth Supabase
 */
export async function signInWithGoogle(intendedRole = 'admin_yanmed') {
  let client = getSupabase();
  if (!client) {
    client = await initSupabase();
  }
  if (!client) {
    return { success: false, message: 'Basis data Supabase belum terhubung.' };
  }

  // Simpan role target di localStorage agar dapat diaplikasikan setelah redirect Google
  if (intendedRole) {
    localStorage.setItem('siirs_google_intended_role', intendedRole);
  }

  try {
    const redirectUrl = window.location.origin + '/';
    // Gunakan skipBrowserRedirect agar aplikasi dapat memverifikasi status provider terlebih dahulu
    const { data, error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectUrl,
        skipBrowserRedirect: true,
        queryParams: {
          access_type: 'offline',
          prompt: 'select_account'
        }
      }
    });

    if (error) {
      return { success: false, message: error.message };
    }

    if (data?.url) {
      // Verifikasi awal apakah Supabase mengembalikan error 400 (provider belum diaktifkan di dashboard)
      try {
        const checkRes = await fetch(data.url);
        if (checkRes.status === 400) {
          const errData = await checkRes.json().catch(() => ({}));
          if (errData.msg?.includes('not enabled') || errData.error_code === 'validation_failed') {
            return {
              success: false,
              providerNotEnabled: true,
              message: 'Google provider belum diaktifkan di Supabase Dashboard (Authentication > Providers > Google).'
            };
          }
        }
      } catch (checkErr) {
        // Jika fetch tertahan policy CORS, lanjutkan navigasi browser normal
      }

      window.location.href = data.url;
      return { success: true, data };
    }

    return { success: false, message: 'Tidak menerima tautan otentikasi dari Supabase.' };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/**
 * Tangani kembalinya pengguna dari alur redirect Google OAuth
 */
export async function handleGoogleOAuthCallback() {
  const hash = window.location.hash || '';
  const search = window.location.search || '';
  const isOAuthRedirect = hash.includes('access_token=') || 
                          hash.includes('refresh_token=') || 
                          hash.includes('error=') ||
                          search.includes('code=') ||
                          search.includes('error=');

  if (!isOAuthRedirect) {
    return null;
  }

  let client = getSupabase();
  if (!client) {
    client = await initSupabase();
  }
  if (!client) return null;

  try {
    const { data: { session }, error } = await client.auth.getSession();
    if (error || !session || !session.user) {
      return null;
    }

    const user = session.user;
    const email = (user.email || '').toLowerCase();
    const name = user.user_metadata?.full_name || user.user_metadata?.name || email.split('@')[0];

    // Deteksi role dari preferensi pengguna yang disimpan atau deteksi kata kunci email
    const storedRole = localStorage.getItem('siirs_google_intended_role');
    let resolvedRole = storedRole || 'admin_yanmed';

    if (email.includes('cathlab')) resolvedRole = 'cathlab';
    else if (email.includes('igd') || email.includes('admisi')) resolvedRole = 'igd_admission';
    else if (email.includes('dahlia')) resolvedRole = 'nurse_dahlia';
    else if (email.includes('teratai')) resolvedRole = 'nurse_teratai';
    else if (email.includes('icu')) resolvedRole = 'nurse_icu';

    await logSecurityAudit('AUTH_GOOGLE_SUCCESS', email, resolvedRole, {
      provider: 'google',
      user_id: user.id
    });

    if (window.history && window.history.replaceState) {
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, document.title, cleanUrl);
    }

    return {
      user: `${name} (Google)`,
      nip: email,
      role: resolvedRole,
      avatar: user.user_metadata?.avatar_url || null,
      email: email,
      id: user.id,
      authProvider: 'GOOGLE_SUPABASE'
    };
  } catch (e) {
    console.warn('Gagal membaca sesi Google:', e);
    return null;
  }
}

/**
 * Simulasi instan pendaftaran & login via Akun Google RSUD (Sandbox / Pengujian)
 */
export function simulateGoogleLogin(role = 'cathlab') {
  const roleNames = {
    cathlab: 'dr. Cathlab Soewandhie, Sp.JP',
    admin_yanmed: 'dr. Yanmed Soewandhie, M.Kes',
    igd_admission: 'Petugas Triase IGD Soewandhie',
    nurse_dahlia: 'Ns. Siti Rahma, S.Kep (Dahlia)',
    nurse_teratai: 'Ns. Budi Santoso, S.Kep (Teratai)',
    nurse_icu: 'Ns. Agus Wicaksono, S.Kep (ICU)',
    new_account: 'Staf Medis Baru RSUD (Belum Pilih Ruangan)'
  };

  const email = role === 'new_account' ? 'petugas.baru@soewandhie.id' : `${role}.rsud@soewandhie.id`;
  const name = roleNames[role] || 'Petugas Medis RSUD';

  return {
    user: `${name} (Google RSUD)`,
    nip: email,
    role: role,
    email: email,
    authProvider: 'GOOGLE_OAUTH_SIMULATED'
  };
}
