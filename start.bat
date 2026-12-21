@echo off
cd /d %~dp0
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
if not exist web\dist (
  echo Building frontend...
  call npm run build
)
node server/index.js
pause
