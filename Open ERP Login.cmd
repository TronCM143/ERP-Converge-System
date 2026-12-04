@echo off
setlocal
title Converge ERP - local sales login
cd /d "%~dp0"
node "%~dp0scripts\open-erp-login.cjs"
if errorlevel 1 pause
