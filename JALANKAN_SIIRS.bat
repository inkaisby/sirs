@echo off
title SIIRS RSUD Dr. M. Soewandhie - Server Lokal & Gateway API BDRS
chcp 65001 >nul
cls

echo =====================================================================
echo   SIIRS - Sistem Informasi Integrasi Rumah Sakit
echo   RSUD Dr. M. Soewandhie Surabaya
echo =====================================================================
echo.
echo   [1/2] Membuka SIIRS di browser (http://localhost:3300)...
start http://localhost:3300

echo   [2/2] Menjalankan server lokal & Gateway API BDRS di port 3300...
echo.
echo   -------------------------------------------------------------------
echo   * URL Lokalhost   : http://localhost:3300
echo   * API SIMRS Health: http://localhost:3300/api/simrs/health
echo   * API Pasien Full : http://localhost:3300/api/simrs/pasien/{norm}
echo   * API BDRS Health : http://localhost:3300/api/bdrs/health
echo   * Bridge Vercel   : https://siirs.vercel.app (otomatis terhubung)
echo   * Database        : Terhubung ke Supabase Cloud (Shared IDIK-App)
echo   * Tekan Ctrl + C untuk menghentikan server lokal.
echo   -------------------------------------------------------------------
echo.

where node >nul 2>nul
if %errorlevel% equ 0 (
    node --max-http-header-size=262144 server.js
    goto :end
)

echo Node.js tidak ditemukan, beralih ke Python (tanpa Gateway API BDRS)...
python -m http.server 3300
if %errorlevel% neq 0 (
    echo Python tidak ditemukan, beralih ke npx serve...
    npx serve . -l 3300
)

:end
pause
