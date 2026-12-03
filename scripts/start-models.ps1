# Corax — запуск локального модельного шлюза
#
# Генерирует config.yaml из config.example.yaml (подставляет реальный путь)
# и поднимает llama-swap на 127.0.0.1:5800.

param([switch]$Background)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Tpl  = Join-Path $Root 'runtime\llama-swap\config.example.yaml'
$Cfg  = Join-Path $Root 'runtime\llama-swap\config.yaml'

if (-not (Test-Path $Tpl)) { throw "Нет шаблона: $Tpl" }

$swap = (Get-Command llama-swap -ErrorAction SilentlyContinue).Source
if (-not $swap) { throw "llama-swap не найден. winget install mostlygeek.llama-swap" }

(Get-Content $Tpl -Raw).Replace('${ROOT}', $Root) | Set-Content $Cfg -NoNewline
Write-Host "Конфиг: $Cfg"
Write-Host "Endpoint: http://127.0.0.1:5800/v1"

if ($Background) {
  Start-Process -FilePath $swap -ArgumentList '--config', $Cfg, '-listen', '127.0.0.1:5800' -WindowStyle Hidden
  Write-Host "llama-swap запущен в фоне"
} else {
  & $swap --config $Cfg -listen 127.0.0.1:5800
}
