# 绘本工作台 · 一键启动（Windows PowerShell）
#
#   .\scripts\start-production.ps1
#
# 自动：关旧 sidecar → 装依赖 → 构建前端 → 起服务 → 开浏览器
# 网页：http://127.0.0.1:5178
$ErrorActionPreference = 'Continue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
Set-Location $root

Write-Host '[1/5] 关掉占住 5178 的旧 sidecar...'
$alreadyRunning = @(Get-NetTCPConnection -LocalPort 5178 -State Listen -ErrorAction SilentlyContinue).Count -gt 0
Get-NetTCPConnection -LocalPort 5178 -State Listen -ErrorAction SilentlyContinue |
  Select-Object -ExpandProperty OwningProcess -Unique |
  ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '[x] 搵唔到 node：请先装 Node.js 18 或以上（https://nodejs.org/），装完重开终端'
  exit 1
}

# 可选：把写稿后端的 key 放在 .sb-llm-key（一行）-> sidecar 自己写稿，唔使插件接单
# key 放喺 workbench/ 入面或上一層（仓库根目录）都得，两处都搵
if (-not $env:SB_LLM_API_KEY) {
  $kf = Join-Path $root '.sb-llm-key'
  if (-not (Test-Path $kf)) {
    $kf = Join-Path (Split-Path -Parent $root) '.sb-llm-key'
  }
  if (Test-Path $kf) { $env:SB_LLM_API_KEY = (Get-Content $kf -Raw).Trim() }
}
if ($env:SB_LLM_API_KEY) {
  if (-not $env:SB_LLM_BASE_URL) { $env:SB_LLM_BASE_URL = 'https://api.deepseek.com/v1' }
  if (-not $env:SB_LLM_MODEL) { $env:SB_LLM_MODEL = 'deepseek-flash' }
  Write-Host ("[i] 写稿后端：{0}（页面按「写稿」会直接出稿并落盘）" -f $env:SB_LLM_MODEL)
}

# 可选：MiniMax key（出图 + 粤语配音），同 .sb-llm-key 一样两处都搵
if (-not $env:SB_IMAGE_API_KEY) {
  $kf = Join-Path $root '.sb-image-key'
  if (-not (Test-Path $kf)) { $kf = Join-Path (Split-Path -Parent $root) '.sb-image-key' }
  if (Test-Path $kf) { $env:SB_IMAGE_API_KEY = (Get-Content $kf -Raw).Trim() }
}
if ($env:SB_IMAGE_API_KEY -and -not $env:MINIMAX_API_KEY) { $env:MINIMAX_API_KEY = $env:SB_IMAGE_API_KEY }
if ($env:SB_IMAGE_API_KEY) { Write-Host '[i] 出图/配音后端：MiniMax（SB_IMAGE_API_KEY）' }

# CLI 依赖（edge-tts 等）放同一个持久目录，装的版本才不会太旧被 Bing 403
if (-not $env:SB_DEPS) { $env:SB_DEPS = Join-Path $HOME '.cache\storybook-studio' }

# 指住真正嘅技能 CLI（唔系 mock 回落）
if (-not $env:SB_CLI) {
  $c = Join-Path (Split-Path -Parent $root) 'skills\storybook-studio\scripts\sb.mjs'
  if (-not (Test-Path $c)) { $c = Join-Path $root 'skills\storybook-studio\scripts\sb.mjs' }
  if (Test-Path $c) { $env:SB_CLI = $c }
}

Write-Host '[2/5] 装前端依赖...'
if (-not (Test-Path 'node_modules\.bin\vite.cmd')) {
  npm install
  if (-not (Test-Path 'node_modules\.bin\vite.cmd')) {
    Write-Host '[x] npm install 失败；网络慢可以先执行：npm config set registry https://registry.npmmirror.com'
    exit 1
  }
}

Write-Host '[3/5] 构建前端到 dist...'
if (-not (Test-Path 'dist\index.html')) {
  npm run build
  if (-not (Test-Path 'dist\index.html')) {
    Write-Host '[x] 构建失败，请把上面的报错贴给助手'
    exit 1
  }
}

Write-Host '[4/5] 起绘本工作台...'
$p = Start-Process -FilePath 'node' -ArgumentList 'sidecar\server.mjs' -WorkingDirectory $root -PassThru -WindowStyle Minimized
Start-Sleep -Seconds 4

# 健康检查：起唔到就直接讲，唔好静咗死
try {
  $null = Invoke-WebRequest -Uri 'http://127.0.0.1:5178/health' -UseBasicParsing -TimeoutSec 10
} catch {
  Write-Host '[x] sidecar 起唔到（5178 无回应），请看上面的错误'
  exit 1
}

# 已经开着就别再开新分页，免得 Edge 分页越堆越多
if (-not $alreadyRunning) {
  Write-Host '[5/5] 开浏览器...'
  Start-Process 'http://127.0.0.1:5178/'
} else {
  Write-Host '[5/5] 已开着，跳过开新浏览器分页'
}

Write-Host ''
Write-Host '绘本工作台已启动：http://127.0.0.1:5178'
Write-Host ("停止： Stop-Process -Id {0}" -f $p.Id)
