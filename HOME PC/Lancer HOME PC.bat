@echo off
chcp 65001 >nul
title HOME PC
cd /d "%~dp0"
if not exist "python\python.exe" (
  echo.
  echo  Le dossier n est pas encore extrait.
  echo  Faites un clic droit sur le fichier zip, puis "Extraire tout",
  echo  et relancez depuis le nouveau dossier.
  echo.
  pause
  exit /b 1
)
python\python.exe -E -s -B -X utf8 lancer.py
if errorlevel 1 pause
