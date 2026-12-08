@echo off
setlocal
pushd "%~dp0" || exit /b 1
set "HOST=127.0.0.1"
set "PORT=4173"
node server.mjs
set "serverExit=%errorlevel%"
popd
if not "%serverExit%"=="0" pause
exit /b %serverExit%
