# Nox — менеджер локальных моделей
# Использование:
#   .\scripts\models.ps1 list
#   .\scripts\models.ps1 pull coder-14b-abl
#   .\scripts\models.ps1 pull all
#   .\scripts\models.ps1 status

param(
  [Parameter(Position = 0)]
  [ValidateSet('list', 'pull', 'status', 'all')]
  [string]$Action = 'list',

  [Parameter(Position = 1)]
  [string]$Name
)

$ErrorActionPreference = 'Stop'
$Root   = Split-Path -Parent $PSScriptRoot
$Models = Join-Path $Root 'models'
$Swap   = 'http://127.0.0.1:5800'

$Manifest = [ordered]@{
  'coder-14b-abl' = @{
    file = 'coder-14b-abl-Q4_K_M.gguf'
    gb   = 8.99
    url  = 'https://huggingface.co/bartowski/Qwen2.5-Coder-14B-Instruct-abliterated-GGUF/resolve/main/Qwen2.5-Coder-14B-Instruct-abliterated-Q4_K_M.gguf'
  }
  'general-8b-abl' = @{
    file = 'general-8b-abl-Q4_K_M.gguf'
    gb   = 4.92
    url  = 'https://huggingface.co/bartowski/Meta-Llama-3.1-8B-Instruct-abliterated-GGUF/resolve/main/Meta-Llama-3.1-8B-Instruct-abliterated-Q4_K_M.gguf'
  }
}

function Get-Local {
  if (-not (Test-Path $Models)) { return @() }
  Get-ChildItem $Models -Filter *.gguf | ForEach-Object {
    [pscustomobject]@{
      Name = $_.Name
      GB   = [math]::Round($_.Length / 1GB, 2)
    }
  }
}

function Invoke-Pull([string]$key) {
  $m = $Manifest[$key]
  if (-not $m) { throw "Неизвестная модель: $key" }
  $dest = Join-Path $Models $m.file
  if (Test-Path $dest) {
    $size = (Get-Item $dest).Length / 1GB
    if ($size -gt ($m.gb * 0.95)) { Write-Host "  уже есть: $key ($([math]::Round($size,2)) GB)"; return }
    Remove-Item $dest
  }
  New-Item -ItemType Directory -Force $Models | Out-Null
  Write-Host "  качаю $key (~$($m.gb) GB)..."
  Invoke-WebRequest -Uri $m.url -OutFile $dest
  Write-Host "  готово: $dest"
}

switch ($Action) {
  'list' {
    Write-Host "Доступные модели:"
    foreach ($k in $Manifest.Keys) {
      $dest = Join-Path $Models $Manifest[$k].file
      $state = if (Test-Path $dest) { "local, $([math]::Round((Get-Item $dest).Length/1GB,2)) GB" } else { "не скачана" }
      Write-Host ("  {0,-16} {1,6} GB  {2}" -f $k, $Manifest[$k].gb, $state)
    }
    $extra = Get-Local | Where-Object { $_.Name -notin ($Manifest.Values.file) }
    if ($extra) { Write-Host "Прочие GGUF в models\:"; $extra | Format-Table -AutoSize | Out-String | Write-Host }
  }
  'pull' {
    if (-not $Name) { throw "Укажи имя модели или 'all'" }
    if ($Name -eq 'all') { foreach ($k in $Manifest.Keys) { Invoke-Pull $k } }
    else { Invoke-Pull $Name }
  }
  'status' {
    try {
      $models = Invoke-RestMethod "$Swap/v1/models" -TimeoutSec 5
      Write-Host "llama-swap: онлайн"
      $models.data | ForEach-Object { Write-Host "  - $($_.id)" }
    } catch {
      Write-Host "llama-swap: офлайн (запусти scripts\start-models.ps1)"
    }
    $local = Get-Local
    if ($local) { Write-Host "Локальные файлы:"; $local | Format-Table -AutoSize | Out-String | Write-Host }
  }
}
