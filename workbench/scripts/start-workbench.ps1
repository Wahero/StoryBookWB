# 绘本工作台 · 起 sidecar + 前端（Windows PowerShell）
#
#   .\scripts\start-workbench.ps1
#
# 端口：5173 = vite 前端（开发版）｜5178 = sidecar（后端 + 构建版网页）｜5179 = MCP server
# 想一个进程一个网址，请用 .\scripts\start-production.ps1
$ErrorActionPreference = 'Continue'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
Set-Location $root

if (-not $env:SB_PORT) { $env:SB_PORT = '5178' }
if (-not $env:SB_WEB_PORT) { $env:SB_WEB_PORT = '5173' }

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '[x] 搵唔到 node：请先装 Node.js 18 或以上（https://nodejs.org/）'
  exit 1
}

$localVite = Join-Path $root 'node_modules\.bin\vite.cmd'
if (-not (Test-Path 'node_modules')) {
  Write-Host '[i] 装前端依赖（npm install）...'
  npm install
}
if (-not (Test-Path $localVite)) {
  Write-Host '[x] node_modules 里没有 vite：请在项目目录跑 npm install'
  Write-Host '    网络慢可以先执行：npm config set registry https://registry.npmmirror.com'
  exit 1
}

if ($env:SB_LLM_API_KEY) {
  Write-Host ("[i] 服务端写稿后端：{0}" -f $env:SB_LLM_MODEL)
} else {
  Write-Host '[i] 未设 SB_LLM_API_KEY：写稿走 MCP 队列（助手/插件接单）'
}

Write-Host '[i] 起 sidecar ...'
$p1 = Start-Process -FilePath 'node' -ArgumentList 'sidecar\server.mjs' -WorkingDirectory $root -PassThru -WindowStyle Minimized
Start-Sleep -Seconds 3
Write-Host '[i] 起前端 ...'
$p2 = Start-Process -FilePath $localVite -ArgumentList '--host','127.0.0.1','--port',$env:SB_WEB_PORT,'--strictPort' -WorkingDirectory $root -PassThru -WindowStyle Minimized
Write-Host ''
Write-Host ("前端 http://127.0.0.1:{0}   sidecar http://127.0.0.1:{1}" -f $env:SB_WEB_PORT, $env:SB_PORT)
Write-Host ("停止： Stop-Process -Id {0},{1}" -f $p1.Id, $p2.Id)
