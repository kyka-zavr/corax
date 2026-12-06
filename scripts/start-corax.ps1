# Corax launcher: release build if present, otherwise dev mode.
# The DeepSeek key is decrypted into this process and inherited by the app.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

$running = Get-Process corax-app -ErrorAction SilentlyContinue
if ($running) {
    Write-Host "Corax уже запущен (PID $($running.Id))."
    exit 0
}

$keyPath = Join-Path $env:APPDATA 'Corax\secrets\deepseek.txt'
if (Test-Path $keyPath) {
    $secure = Get-Content $keyPath | ConvertTo-SecureString
    $env:DEEPSEEK_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
        [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    )
} else {
    Write-Warning "Ключ DeepSeek не найден: $keyPath"
}

$release = Join-Path $root 'ui\src-tauri\target\release\corax-app.exe'
if (Test-Path $release) {
    Start-Process -FilePath $release -WorkingDirectory $root
    Write-Host "Corax запущен (release)."
    exit 0
}

Write-Host "Release ещё не собран — запускаю dev (первый старт ~20–30 с)."

# A crashed dev run can leave Vite holding 5180 while the app is gone.
# Free the port so Tauri always loads the right dev server.
$stale = Get-NetTCPConnection -LocalPort 5180 -State Listen -ErrorAction SilentlyContinue
foreach ($connection in $stale) {
    Stop-Process -Id $connection.OwningProcess -Force -ErrorAction SilentlyContinue
}

& (Join-Path $PSScriptRoot 'dev-desktop.ps1')
