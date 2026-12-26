@echo off
title WMS Affiliate - Local Server
cd /d "%~dp0"
powershell -ExecutionPolicy Bypass -File "%~dp0server.ps1" -Port 3090
pause
