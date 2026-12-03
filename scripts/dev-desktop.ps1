# Corax — запуск нативного приложения (Tauri + встроенный шлюз)
# Расшифровывает ключ DeepSeek в память процесса и запускает окно.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$ui = Join-Path $root 'ui'

$running = Get-Process corax-app -ErrorAction SilentlyContinue
if ($running) {
    Write-Host "Corax уже запущен (PID $($running.Id)). Закрой окно перед перезапуском."
    exit 0
}

$keyPath = Join-Path $env:APPDATA 'Corax\secrets\deepseek.txt'
if (Test-Path $keyPath) {
    $secure = Get-Content $keyPath | ConvertTo-SecureString
    $env:DEEPSEEK_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
        [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    )
    Write-Host "Ключ DeepSeek загружен"
} else {
    Write-Warning "Ключ не найден: $keyPath. DeepSeek-профили будут недоступны."
}

Set-Location $ui
npm run tauri dev
