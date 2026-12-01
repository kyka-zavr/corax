# Corax — dev-запуск шлюза
# Расшифровывает ключ DeepSeek из DPAPI в переменную окружения текущего процесса
# и запускает gateway. Ключ не пишется на диск в открытом виде.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$keyPath = Join-Path $env:APPDATA 'Corax\secrets\deepseek.txt'

if (Test-Path $keyPath) {
    $secure = Get-Content $keyPath | ConvertTo-SecureString
    $env:DEEPSEEK_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
        [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    )
    Write-Host "Ключ DeepSeek загружен в процесс"
} else {
    Write-Warning "Ключ не найден: $keyPath (запусти scripts\set-key.ps1 deepseek)"
}

$env:RUST_LOG = if ($env:RUST_LOG) { $env:RUST_LOG } else { "corax=info,tower_http=warn" }
Set-Location $root
cargo run -p corax-cli -- serve
