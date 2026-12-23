# Tests the Chocolatey package in Windows Sandbox: a throwaway copy of
# Windows, so the Studio installed on this machine is untouched.
#
#   .\test-in-sandbox.ps1
#
# Needs the Windows Sandbox feature (Windows Pro or Enterprise). To turn it
# on once, from an elevated PowerShell, then restart:
#   Enable-WindowsOptionalFeature -Online -FeatureName Containers-DisposableClientVM
#
# The sandbox installs Chocolatey, then the package, checks the install,
# uninstalls it and checks that too. The package has no dependencies: without
# the .NET 10 Desktop Runtime, Studio's installer downloads and installs it
# itself (several minutes with no output). The results land in result.txt in
# the work folder this script prints; close the sandbox when it says "done".
#
# -Tag picks the release to package (default: the latest). The committed
# nuspec and install script are filled in with its version, installer URL and
# checksum, as chocolatey.yml does on publish.
#
# -RuntimePresent installs the .NET 10 Desktop Runtime (from Microsoft)
# before the package, to test a machine that already has it.
param([string] $Tag, [switch] $RuntimePresent)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

if (-not $Tag) {
  $Tag = (Invoke-RestMethod 'https://api.github.com/repos/mdzip-project/mdzip-studio/releases/latest').tag_name
}
$version = $Tag.TrimStart('v')
Write-Output "Packaging MDZip Studio $version"

$work = Join-Path $env:TEMP 'mdzip-choco-sandbox'
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $work | Out-Null

# Fill in a copy of the package for this release (same edits as chocolatey.yml).
$pkg = Join-Path $work 'package'
New-Item -ItemType Directory -Force $pkg | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'mdzip-studio.nuspec') $pkg
Copy-Item (Join-Path $PSScriptRoot 'tools') $pkg -Recurse
$url = "https://github.com/mdzip-project/mdzip-studio/releases/download/$Tag/MDZip-Studio-Setup-$version.exe"
$setup = Join-Path $work 'setup.exe'
Invoke-WebRequest -UseBasicParsing $url -OutFile $setup
$hash = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
Remove-Item $setup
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

$runtimeStep = if ($RuntimePresent) { '$runtimeFirst = $true' } else { '$runtimeFirst = $false' }
($runtimeStep + "`r`n" + @'
$ErrorActionPreference = 'Continue'
# Windows PowerShell 5.1 downloads very slowly while drawing a progress bar.
$ProgressPreference = 'SilentlyContinue'
$log = 'C:\pkg\result.txt'
function Say($text) { Add-Content -Path $log -Value $text -Encoding utf8 }
function Check($label, $ok) { Say ($(if ($ok) { 'PASS ' } else { 'FAIL ' }) + $label) }
function Run($label, [scriptblock]$cmd) { Say "== $label"; & $cmd 2>&1 | Out-File $log -Append -Encoding utf8; Say "exit code $LASTEXITCODE" }

Set-ExecutionPolicy Bypass -Scope Process -Force
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Run 'Install Chocolatey' { Invoke-Expression ((New-Object Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1')) }
$choco = 'C:\ProgramData\chocolatey\bin\choco.exe'

$runtimeDir = 'C:\Program Files\dotnet\shared\Microsoft.WindowsDesktop.App\10.*'
if ($runtimeFirst) {
  Run 'Install .NET 10 Desktop Runtime (Microsoft installer)' {
    $rt = Join-Path $env:TEMP 'windowsdesktop-runtime.exe'
    Invoke-WebRequest -UseBasicParsing 'https://aka.ms/dotnet/10.0/windowsdesktop-runtime-win-x64.exe' -OutFile $rt
    Start-Process $rt -ArgumentList '/install /quiet /norestart' -Wait
  }
}
Say ('.NET 10 Desktop Runtime before the install: ' + $(if (Test-Path $runtimeDir) { 'present' } else { 'absent' }))
$started = Get-Date
Run 'choco install mdzip-studio' { & $choco install mdzip-studio --source C:\pkg -y --no-progress }
Say ('Install took {0:n1} minutes' -f ((Get-Date) - $started).TotalMinutes)
$exe = 'C:\Program Files\MDZip Studio\MDZip Studio.exe'
Check 'Studio installed for all users' (Test-Path $exe)
Check '.mdz opens with Studio' ((Get-ItemProperty 'HKLM:\Software\Classes\.mdz' -ErrorAction SilentlyContinue).'(default)' -eq 'MDZip.Studio.Document')
Check 'Explorer preview registered' ($null -ne (Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\PreviewHandlers' -ErrorAction SilentlyContinue).'{CA7A244F-7A83-4B5E-9D7A-9F13EF5E8B3A}')
Check 'Explorer preview whatever app opens .mdz' ((Get-ItemProperty -LiteralPath 'HKLM:\Software\Classes\SystemFileAssociations\.mdz\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}' -ErrorAction SilentlyContinue).'(default)' -eq '{CA7A244F-7A83-4B5E-9D7A-9F13EF5E8B3A}')
Check '.NET 10 Desktop Runtime installed' (Test-Path 'C:\Program Files\dotnet\shared\Microsoft.WindowsDesktop.App\10.*')

Run 'choco uninstall mdzip-studio' { & $choco uninstall mdzip-studio -y --no-progress }
Check 'Studio removed' (-not (Test-Path $exe))
Check 'Explorer preview removed' ($null -eq (Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\PreviewHandlers' -ErrorAction SilentlyContinue).'{CA7A244F-7A83-4B5E-9D7A-9F13EF5E8B3A}')
Check 'SystemFileAssociations preview removed' (-not (Test-Path -LiteralPath 'HKLM:\Software\Classes\SystemFileAssociations\.mdz\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}'))
Say 'done'
'@) | Set-Content (Join-Path $work 'run.ps1') -Encoding utf8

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
