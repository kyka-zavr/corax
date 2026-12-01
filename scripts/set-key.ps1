# Corax — сохранение API-ключа
# Ключ шифруется DPAPI (привязка к твоей учётной записи Windows) и лежит
# в %APPDATA%\Corax\secrets\<provider>.txt. В git и в конфиги не попадает.
#
# Использование:
#   .\scripts\set-key.ps1 deepseek
#   .\scripts\set-key.ps1 context7

param(
  [Parameter(Position = 0)]
  [ValidateSet('deepseek', 'context7', 'openrouter', 'elevenlabs', 'huggingface')]
  [string]$Provider = 'deepseek'
)

$secure = Read-Host "Вставь $Provider API key (ввод не отображается)" -AsSecureString
if ($secure.Length -eq 0) { throw "Пустой ключ" }

$dir = Join-Path $env:APPDATA 'Corax\secrets'
New-Item -ItemType Directory -Force $dir | Out-Null
$path = Join-Path $dir "$Provider.txt"

ConvertFrom-SecureString -SecureString $secure | Set-Content -Path $path -NoNewline
Write-Host "Сохранено: $path"
Write-Host "Проверить: .\scripts\get-key.ps1 $Provider"
