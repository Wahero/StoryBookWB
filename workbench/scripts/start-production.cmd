@echo off
REM ============================================================
REM  Storybook Workbench - one-click launcher (Windows 11)
REM  1) stop old sidecar on 5178  2) install deps  3) build front-end
REM  4) start sidecar  5) open browser
REM  Web UI: http://127.0.0.1:5178
REM  NOTE: keep this file ASCII-only. cmd.exe reads .cmd as ANSI/GBK,
REM        so non-ASCII text here turns into garbage commands.
REM ============================================================
setlocal
cd /d "%~dp0.."

echo.
echo [1/5] Stop old sidecar on port 5178...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":5178" ^| findstr "LISTENING"') do (
  taskkill /PID %%p /F >nul 2>&1
)
timeout /t 1 /nobreak >nul

echo [2/5] Check node...
where node >nul 2>&1
if errorlevel 1 (
  echo [x] node not found. Install Node.js 18+ from https://nodejs.org/ then run this file again.
  pause
  exit /b 1
)

REM Optional: put your LLM key in .sb-llm-key (one line) -> sidecar writes scripts by itself
REM The key may live in this workbench folder or one level up (repo root); check both.
if not defined SB_LLM_API_KEY if exist ".sb-llm-key" for /f "usebackq delims=" %%k in (".sb-llm-key") do set "SB_LLM_API_KEY=%%k"
if not defined SB_LLM_API_KEY if exist "..\.sb-llm-key" for /f "usebackq delims=" %%k in ("..\.sb-llm-key") do set "SB_LLM_API_KEY=%%k"
if not defined SB_LLM_BASE_URL set "SB_LLM_BASE_URL=https://api.deepseek.com/v1"
if not defined SB_LLM_MODEL set "SB_LLM_MODEL=deepseek-flash"

echo [3/5] Install front-end deps (only if missing)...
if not exist "node_modules\.bin\vite.cmd" (
  call npm install
  if errorlevel 1 (
    echo [x] npm install failed. For slow network run first: npm config set registry https://registry.npmmirror.com
    pause
    exit /b 1
  )
)

echo [4/5] Build front-end into dist...
if not exist "dist\index.html" (
  call npm run build
  if errorlevel 1 (
    echo [x] build failed - please paste the error above to the assistant
    pause
    exit /b 1
  )
)

echo [5/5] Start workbench...
start "Storybook Workbench" cmd /k "node sidecar\server.mjs"
timeout /t 5 /nobreak >nul
start "" "http://127.0.0.1:5178/"

echo.
echo Workbench started: http://127.0.0.1:5178
echo Close the black window to stop it.
pause
