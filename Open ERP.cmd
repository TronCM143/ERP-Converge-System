@echo off
setlocal
title Converge ERP
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\open-erp.ps1"
if errorlevel 1 pause
