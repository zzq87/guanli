@echo off
chcp 65001 >nul
cd /d %~dp0
set HOST=0.0.0.0
if not exist node_modules (
  echo Installing dependencies...
  call npm install --registry=https://registry.npmmirror.com
)
if not exist web\dist (
  echo Building frontend...
  call npm run build
)
echo LAN mode: phone can open http://PC-LAN-IP:3000
node server/index.js
pause
