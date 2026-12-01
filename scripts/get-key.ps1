# Corax — чтение API-ключа (для проверки, не для печати в логи)

param(
  [Parameter(Position = 0)]
  [ValidateSet('deepseek', 'context7', 'openrouter', 'elevenlabs', 'huggingface')]
  [string]$Provider = 'deepseek'
)

$path = Join-Path $env:APPDATA "Corax\secrets\$Provider.txt"
if (-not (Test-Path $path)) { throw "Ключ не найден: $path (запусти set-key.ps1 $Provider)" }

$secure = Get-Content $path | ConvertTo-SecureString
$plain  = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
  [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
)

Write-Host "Провайдер: $Provider"
Write-Host "Длина:     $($plain.Length)"
Write-Host "Начало:    $($plain.Substring(0, [Math]::Min(6, $plain.Length)))…"
