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
REM Remember whether it was already up: if so the user already has the page open
REM in a browser tab, so do NOT open another tab (tabs piled up on every launch).
set "ALREADY=0"
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":5178" ^| findstr "LISTENING"') do (
  set "ALREADY=1"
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

REM Optional: MiniMax key for image + Cantonese voice (.sb-image-key, same places as above).
REM It goes into SB_IMAGE_API_KEY / MINIMAX_API_KEY, both read by the adapters.
if not defined SB_IMAGE_API_KEY if exist ".sb-image-key" for /f "usebackq delims=" %%k in (".sb-image-key") do set "SB_IMAGE_API_KEY=%%k"
if not defined SB_IMAGE_API_KEY if exist "..\.sb-image-key" for /f "usebackq delims=" %%k in ("..\.sb-image-key") do set "SB_IMAGE_API_KEY=%%k"
if not defined MINIMAX_API_KEY if defined SB_IMAGE_API_KEY set "MINIMAX_API_KEY=%SB_IMAGE_API_KEY%"

REM Keep CLI dependencies (edge-tts etc.) in one persistent folder, so the
REM installed edge-tts stays new enough (old ones get 403 from Bing).
if not defined SB_DEPS set "SB_DEPS=%USERPROFILE%\.cache\storybook-studio"

REM The skill CLI lives in the sibling skills/ folder or inside this workbench.
REM Point SB_CLI at it so sb.mjs finds the real CLI (not the mock fallback).
REM Use an ABSOLUTE path (%~dp0 is the scripts\ folder): a relative SB_CLI breaks
REM as soon as the sidecar runs a command with cwd set to the project folder.
if not defined SB_CLI (
  if exist "%~dp0..\..\skills\storybook-studio\scripts\sb.mjs" set "SB_CLI=%~dp0..\..\skills\storybook-studio\scripts\sb.mjs"
  if not defined SB_CLI if exist "%~dp0..\skills\storybook-studio\scripts\sb.mjs" set "SB_CLI=%~dp0..\skills\storybook-studio\scripts\sb.mjs"
)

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
REM Use cmd /c (NOT /k): the window closes by itself when the sidecar stops, so
REM repeated launches do not leave orphan console windows behind.
start "Storybook Workbench" cmd /c "node sidecar\server.mjs"
timeout /t 5 /nobreak >nul

REM Health check: if the sidecar did not come up, say so instead of failing silently.
curl.exe -s --max-time 10 "http://127.0.0.1:5178/health" >nul 2>&1
if errorlevel 1 (
  echo [x] sidecar did not come up on port 5178 - check the window above for the error.
  pause
  exit /b 1
)

if "%ALREADY%"=="0" start "" "http://127.0.0.1:5178/"

echo.
echo Workbench started: http://127.0.0.1:5178
echo Close the black window to stop it.
pause
