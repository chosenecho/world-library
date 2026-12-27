@echo off
setlocal
python -B -X utf8 "%~dp0portal.py" --store "%~dp0..\world-library-data" --port 8766 --reader-port 8770
if errorlevel 1 pause
