@echo off
cd /d "%~dp0"
if exist "%~dp0..\runtime\node.exe" (
  "%~dp0..\runtime\node.exe" "%~dp0servidor_previa_upload.mjs"
) else (
  node "%~dp0servidor_previa_upload.mjs"
)
if errorlevel 1 pause
