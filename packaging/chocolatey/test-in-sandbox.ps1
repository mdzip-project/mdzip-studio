# Tests the Chocolatey package in Windows Sandbox: a throwaway copy of
# Windows with no .NET, so the Studio installed on this machine is untouched.
#
#   .\test-in-sandbox.ps1
#
# Needs the Windows Sandbox feature (Windows Pro or Enterprise). To turn it
# on once, from an elevated PowerShell, then restart:
#   Enable-WindowsOptionalFeature -Online -FeatureName Containers-DisposableClientVM
#
# The sandbox installs Chocolatey, then the package, checks the install,
# uninstalls it and checks that too. The package has no dependencies, and
# Studio's File Explorer preview is one native DLL (mdz_win_prev.dll), so the
# install must not bring .NET or anything else, and must be quick. The results
# land in result.txt in the work folder this script prints; close the sandbox
# when it says "done".
#
# -Tag picks the release to package (default: the latest). The committed
# nuspec and install script are filled in with its version, installer URL and
# checksum, as chocolatey.yml does on publish.
#
# -Installer packages a local build instead (for example
# ..\..\dist\MDZip-Studio-Setup-1.11.0.exe), copied into the sandbox and named
# by a file:/// URL. The version comes from its file name.
param([string] $Tag, [string] $Installer)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$work = Join-Path $env:TEMP 'mdzip-choco-sandbox'
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $work | Out-Null

if ($Installer) {
  $Installer = (Resolve-Path $Installer).Path
  if ([IO.Path]::GetFileName($Installer) -notmatch '^MDZip-Studio-Setup-(\d+\.\d+\.\d+)\.exe$') {
    throw "Can't read a version from $Installer (expected MDZip-Studio-Setup-x.y.z.exe)."
  }
  $version = $Matches[1]
  $Tag = "v$version"
  Copy-Item $Installer (Join-Path $work 'setup.exe')
  $url = 'file:///C:/pkg/setup.exe'
  $hash = (Get-FileHash $Installer -Algorithm SHA256).Hash.ToLower()
} else {
  if (-not $Tag) {
    $Tag = (Invoke-RestMethod 'https://api.github.com/repos/mdzip-project/mdzip-studio/releases/latest').tag_name
  }
  $version = $Tag.TrimStart('v')
  $url = "https://github.com/mdzip-project/mdzip-studio/releases/download/$Tag/MDZip-Studio-Setup-$version.exe"
  $setup = Join-Path $work 'setup.exe'
  Invoke-WebRequest -UseBasicParsing $url -OutFile $setup
  $hash = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
  Remove-Item $setup
}
Write-Output "Packaging MDZip Studio $version"

# Fill in a copy of the package for this release (same edits as chocolatey.yml).
$pkg = Join-Path $work 'package'
New-Item -ItemType Directory -Force $pkg | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'mdzip-studio.nuspec') $pkg
Copy-Item (Join-Path $PSScriptRoot 'tools') $pkg -Recurse
(Get-Content "$pkg\mdzip-studio.nuspec" -Raw) `
  -replace '<version>[^<]+</version>', "<version>$version</version>" `
  -replace 'releases/tag/v[^<]+', "releases/tag/$Tag" |
  Set-Content "$pkg\mdzip-studio.nuspec" -NoNewline
(Get-Content "$pkg\tools\chocolateyinstall.ps1" -Raw) `
  -replace "url64bit\s*=\s*'[^']+'", "url64bit       = '$url'" `
  -replace "checksum64\s*=\s*'[^']+'", "checksum64     = '$hash'" |
  Set-Content "$pkg\tools\chocolateyinstall.ps1" -NoNewline

Push-Location $pkg
try { choco pack --out $work | Out-Host } finally { Pop-Location }

@'
$ErrorActionPreference = 'Continue'
# Windows PowerShell 5.1 downloads very slowly while drawing a progress bar.
$ProgressPreference = 'SilentlyContinue'
$log = 'C:\pkg\result.txt'
function Say($text) { Add-Content -Path $log -Value $text -Encoding utf8 }
function Check($label, $ok) { Say ($(if ($ok) { 'PASS ' } else { 'FAIL ' }) + $label) }
function Run($label, [scriptblock]$cmd) { Say "== $label"; & $cmd 2>&1 | Out-File $log -Append -Encoding utf8; Say "exit code $LASTEXITCODE" }
$clsid = '{CA7A244F-7A83-4B5E-9D7A-9F13EF5E8B3A}'
$mdClsid = '{5B4B0C7E-2B53-4E43-9C3E-3F7C1A6D2E91}'
$iid = '{8895b1c6-b41f-4c1c-a562-0d564250836f}'
$dll = 'C:\Program Files\MDZip Studio\resources\preview-handler\mdz_win_prev.dll'
function Server($id) { (Get-ItemProperty -LiteralPath "HKLM:\Software\Classes\CLSID\$id\InprocServer32" -ErrorAction SilentlyContinue).'(default)' }
$thumbClsid = '{BCF97231-E9B4-4860-8093-C871C0F4CB6D}'
$thumbKey = 'HKLM:\Software\Classes\SystemFileAssociations\.mdz\ShellEx\{e357fccd-a995-4576-b01f-234630154e96}'
function Preview($key) { (Get-ItemProperty -LiteralPath "HKLM:\Software\Classes\$key\ShellEx\$iid" -ErrorAction SilentlyContinue).'(default)' }

Set-ExecutionPolicy Bypass -Scope Process -Force
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Run 'Install Chocolatey' { Invoke-Expression ((New-Object Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1')) }
$choco = 'C:\ProgramData\chocolatey\bin\choco.exe'

$dotnet = 'C:\Program Files\dotnet\shared'
Say ('.NET before the install: ' + $(if (Test-Path $dotnet) { 'present' } else { 'absent' }))
$started = Get-Date
Run 'choco install mdzip-studio' { & $choco install mdzip-studio --source C:\pkg -y --no-progress }
$minutes = ((Get-Date) - $started).TotalMinutes
Say ('Install took {0:n1} minutes' -f $minutes)
Check 'installed in under 2 minutes' ($minutes -lt 2)
$exe = 'C:\Program Files\MDZip Studio\MDZip Studio.exe'
Check 'Studio installed for all users' (Test-Path $exe)
Check '.mdz opens with Studio' ((Get-ItemProperty 'HKLM:\Software\Classes\.mdz' -ErrorAction SilentlyContinue).'(default)' -eq 'MDZip.Studio.Document')
Check 'Explorer preview registered' ($null -ne (Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\PreviewHandlers' -ErrorAction SilentlyContinue).$clsid)
Check 'Explorer preview whatever app opens .mdz' ((Preview 'SystemFileAssociations\.mdz') -eq $clsid)
Check 'thumbnails whatever app opens .mdz' ((Get-ItemProperty -LiteralPath $thumbKey -ErrorAction SilentlyContinue).'(default)' -eq $thumbClsid -and (Server $thumbClsid) -eq $dll)
Check 'Markdown preview for .md' ((Preview '.md') -eq $mdClsid)
Check 'both previews on the native DLL' ((Server $clsid) -eq $dll -and (Server $mdClsid) -eq $dll -and (Test-Path $dll))
Check 'no .NET installed' (-not (Test-Path $dotnet))
# Creates the handler as COM does, in a PowerShell of its own (so the DLL isn't
# left loaded, and locked, here): its log then says it was constructed.
$handlerLog = Join-Path $env:TEMP 'mdz-win-prev.log'
& powershell.exe -NoProfile -Command "[void][Activator]::CreateInstance([Type]::GetTypeFromCLSID([guid]'$clsid'))" 2>&1 | ForEach-Object { Say "  $_" }
Check 'the .mdz preview handler loads' ((Test-Path $handlerLog) -and [bool]((Get-Content $handlerLog) -match '\[rust\] MdzPreviewHandler constructed'))

Run 'choco uninstall mdzip-studio' { & $choco uninstall mdzip-studio -y --no-progress }
Check 'Studio removed' (-not (Test-Path $exe))
Check 'Explorer preview removed' ($null -eq (Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\PreviewHandlers' -ErrorAction SilentlyContinue).$clsid)
Check 'SystemFileAssociations preview removed' (-not (Test-Path -LiteralPath "HKLM:\Software\Classes\SystemFileAssociations\.mdz\ShellEx\$iid"))
Check 'thumbnails removed' (-not (Test-Path -LiteralPath $thumbKey) -and -not (Test-Path "HKLM:\Software\Classes\CLSID\$thumbClsid"))
Check 'Markdown preview removed' ($null -eq (Preview '.md') -and -not (Test-Path "HKLM:\Software\Classes\CLSID\$mdClsid"))
Check 'preview DLL removed' (-not (Test-Path $dll))
Say 'done'
'@ | Set-Content (Join-Path $work 'run.ps1') -Encoding utf8

@"
<Configuration>
  <MappedFolders>
    <MappedFolder><HostFolder>$work</HostFolder><SandboxFolder>C:\pkg</SandboxFolder><ReadOnly>false</ReadOnly></MappedFolder>
  </MappedFolders>
  <LogonCommand>
    <Command>powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\pkg\run.ps1</Command>
  </LogonCommand>
</Configuration>
"@ | Set-Content (Join-Path $work 'test.wsb') -Encoding utf8

Write-Output "Starting Windows Sandbox. Results: $work\result.txt"
Start-Process (Join-Path $work 'test.wsb')
