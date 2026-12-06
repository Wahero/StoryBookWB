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
Get-NetTCPConnection -LocalPort 5178 -State Listen -ErrorAction SilentlyContinue |
  Select-Object -ExpandProperty OwningProcess -Unique |
  ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '[x] 搵唔到 node：请先装 Node.js 18 或以上（https://nodejs.org/），装完重开终端'
  exit 1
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

Write-Host '[5/5] 开浏览器...'
Start-Process 'http://127.0.0.1:5178/'

Write-Host ''
Write-Host '绘本工作台已启动：http://127.0.0.1:5178'
Write-Host ("停止： Stop-Process -Id {0}" -f $p.Id)
