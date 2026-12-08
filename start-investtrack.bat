@echo off
title InvestTrack IDX Dev Server
cd /d "D:\APLIKASI SAHAM\web"
echo.
echo  Menjalankan InvestTrack IDX...
echo  Server: http://localhost:3000
echo  Browser akan terbuka otomatis setelah server siap.
echo.
start "" cmd /c "timeout /t 9 /nobreak >nul & start http://localhost:3000"
npm run dev
pause
