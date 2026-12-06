@echo off
REM ============================================================
REM  Storybook Workbench - start sidecar + front-end (Windows 11)
REM  This file is ASCII-only on purpose (cmd.exe reads .cmd as ANSI/GBK)
REM  Use start-production.cmd for the full one-click flow.
REM ============================================================
setlocal
if "%SB_PORT%"=="" set SB_PORT=5178
if "%SB_WEB_PORT%"=="" set SB_WEB_PORT=5173
cd /d "%~dp0.."

where node >nul 2>&1
if errorlevel 1 (
  echo [x] node not found. Install Node.js 18+ from https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\.bin\vite.cmd" (
  echo [i] installing front-end deps...
  call npm install
)

if "%SB_LLM_API_KEY%"=="" (
  echo [i] SB_LLM_API_KEY not set - writing uses the MCP queue / assistant
) else (
  echo [i] server-side writing backend detected: %SB_LLM_MODEL%
)

echo [i] starting sidecar on %SB_PORT%...
start "Storybook Workbench sidecar" cmd /k "node sidecar\server.mjs"

timeout /t 3 /nobreak >nul
echo [i] starting front-end on %SB_WEB_PORT%...
start "Storybook Workbench front-end" cmd /k "node_modules\.bin\vite.cmd --host 127.0.0.1 --port %SB_WEB_PORT% --strictPort"

echo.
echo Front-end: http://127.0.0.1:%SB_WEB_PORT%
echo Close both windows to stop.
pause
