# Nox — установка стартового набора скиллов
#
# Клонирует только нужные каталоги (sparse checkout), чтобы не тянуть
# сотни мегабайт чужих сайтов. Затем делает junction в глобальный каталог
# opencode, чтобы скиллы были доступны сразу и обновлялись через git pull.
#
#   .\scripts\install-skills.ps1
#   .\scripts\install-skills.ps1 -Force   # пересоздать junction'ы

param([switch]$Force)

$ErrorActionPreference = 'Stop'
$Root    = Split-Path -Parent $PSScriptRoot
$Sources = Join-Path $Root 'skills\_sources'
$OpenCode = Join-Path $env:USERPROFILE '.config\opencode\skills'

New-Item -ItemType Directory -Force $Sources  | Out-Null
New-Item -ItemType Directory -Force $OpenCode | Out-Null

$Plan = @(
  @{ name = 'superpowers'; url = 'https://github.com/obra/superpowers'; paths = @('skills') }
  @{ name = 'ecc'; url = 'https://github.com/affaan-m/ECC'; paths = @(
      'skills/agent-architecture-audit',
      'skills/agent-security-hardening',
      'skills/agent-eval',
      'skills/benchmark-methodology',
      'skills/codebase-onboarding',
      'skills/agent-introspection-debugging',
      'skills/api-design',
      'skills/coding-standards'
    ) }
  @{ name = 'hallmark'; url = 'https://github.com/Nutlope/hallmark'; paths = @('skills/hallmark') }
  @{ name = 'taste'; url = 'https://github.com/Leonxlnx/taste-skill'; paths = @('skills/taste-skill') }
  @{ name = 'caveman'; url = 'https://github.com/JuliusBrussee/caveman'; paths = @(
      'skills/caveman', 'skills/caveman-compress', 'skills/caveman-stats'
    ) }
  @{ name = 'spec-kit'; url = 'https://github.com/github/spec-kit'; paths = @('templates') }
)

function Install-Source($p) {
  $dir = Join-Path $Sources $p.name
  if (-not (Test-Path $dir)) {
    Write-Host "  clone $($p.name)"
    git clone --depth 1 --filter=blob:none --sparse $p.url $dir 2>&1 | Out-Null
  } else {
    Write-Host "  exists $($p.name)"
  }

  # Проверяем каждый путь: отсутствующий не должен ломать весь sparse-checkout.
  $valid = @()
  foreach ($sp in $p.paths) {
    git -C $dir cat-file -e "HEAD:$sp" 2>$null
    if ($LASTEXITCODE -eq 0) { $valid += $sp }
    else { Write-Host "  нет пути: $sp" -ForegroundColor DarkYellow }
  }
  if ($valid.Count -gt 0) {
    $out = git -C $dir sparse-checkout set @valid 2>&1
    if ($LASTEXITCODE -ne 0) { Write-Host "  sparse error: $out" -ForegroundColor Red }
  }
}

function Link-Skills($p) {
  $dir = Join-Path $Sources $p.name
  $found = Get-ChildItem $dir -Recurse -Filter SKILL.md -ErrorAction SilentlyContinue
  foreach ($f in $found) {
    $skillDir = $f.Directory
    $id = $skillDir.Name
    $dest = Join-Path $OpenCode $id
    if (Test-Path $dest) {
      $item = Get-Item $dest -Force
      if ($Force -and $item.LinkType -eq 'Junction') { Remove-Item $dest -Force }
      else { Write-Host "  skip $id (уже есть)"; continue }
    }
    New-Item -ItemType Junction -Path $dest -Target $skillDir.FullName | Out-Null
    Write-Host "  link $id"
  }
}

Write-Host "Источники:"
foreach ($p in $Plan) { Install-Source $p }

Write-Host "Junction'ы в opencode:"
foreach ($p in $Plan) { Link-Skills $p }

Write-Host "Манифест:"
$manifest = foreach ($p in $Plan) {
  $dir = Join-Path $Sources $p.name
  $commit = (git -C $dir rev-parse HEAD 2>$null)
  $license = if (Test-Path (Join-Path $dir 'LICENSE')) { (Get-Content (Join-Path $dir 'LICENSE') -TotalCount 3) -join ' ' } else { '' }
  [pscustomobject]@{
    source  = $p.url
    commit  = $commit
    license = ($license -replace '\s+', ' ').Trim()
    skills  = @(Get-ChildItem $dir -Recurse -Filter SKILL.md -ErrorAction SilentlyContinue |
                ForEach-Object { $_.Directory.Name })
  }
}
$manifest | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $Root 'skills\manifest.json') -Encoding utf8

$total = (Get-ChildItem $OpenCode -Force | Where-Object { $_.LinkType -eq 'Junction' }).Count
Write-Host "Готово. Скиллов подключено: $total"
