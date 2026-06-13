@echo off
cd /d "%~dp0.."
echo [%date% %time%] Starting backlink automator >> scripts\automator.log
node scripts\automator.js >> scripts\automator.log 2>&1
echo [%date% %time%] Finished >> scripts\automator.log
