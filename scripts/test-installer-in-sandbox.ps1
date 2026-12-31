# Tests the Windows installer's Explorer integration in Windows Sandbox: a
# throwaway copy of Windows with no .NET, as on a new PC. The preview handler
# is one native DLL (mdz_win_prev.dll), so nothing else may be downloaded or
# installed, and the DLL must load on a bare Windows. The Studio installed on
# this machine is untouched.
#
#   .\scripts\test-installer-in-sandbox.ps1 [-Installer dist\MDZip-Studio-Setup-x.y.z.exe]
#
# Needs the Windows Sandbox feature (see packaging/chocolatey/test-in-sandbox.ps1).
#
# Two runs, one after the other:
#   1. With the installer window, all users + Explorer integration, pressing
#      Enter through the pages and taking a screenshot every 3 seconds
#      (shots\), so the pages can be checked. It must take well under a
#      minute: it used to download and install .NET (#21).
#   2. Silent, with WinGet's switches, after removing Studio, while Windows
#      Installer is busy (the test holds its _MSIExecute lock for 75 seconds,
#      as a running install does). Nothing in the install uses Windows
#      Installer any more, so it must finish without waiting for the lock.
#    Then a silent upgrade without /mdzipExplorerIntegration: the
#    integration already there is kept.
# 3. Silent again, as an upgrade, after Studio's switch turned the preview
#    off: the preview stays off; then a real uninstall forgets that, and
#    also removes a registration left naming the old .NET DLL.
# 4. Silent with /mdzipNoMarkdownPreview, then an upgrade without it: no
#    Markdown preview either time; a real uninstall forgets that.
# Along the way it asks Windows for a thumbnail of a new .mdz, as File Explorer
# does, just before an upgrade and an uninstall: the dllhost.exe that draws it
# keeps the DLL locked, and the installer has to end it.
# The Windows Search filter's DLL is held open the same way (loaded in a
# process of the test's own, as the search service doesn't run in Sandbox):
# the installer must leave that process alone and still replace the DLL.
# Both runs log when each process the installer starts begins and ends, so
# slow steps show up.
# Results land in result.txt in the work folder this script prints; close the
# sandbox when it says "done".
param([string] $Installer)
$ErrorActionPreference = 'Stop'

$root = Split-Path $PSScriptRoot -Parent
if (-not $Installer) {
  $Installer = Get-ChildItem (Join-Path $root 'dist') -Filter 'MDZip-Studio-Setup-*.exe' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $Installer -or -not (Test-Path $Installer)) { throw 'No installer found. Run npm run build first.' }

$work = Join-Path $env:TEMP 'mdzip-installer-sandbox'
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force (Join-Path $work 'shots') | Out-Null
Copy-Item $Installer (Join-Path $work 'setup.exe')

@'
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$log = 'C:\pkg\result.txt'
function Say($text) { Add-Content -Path $log -Value ("{0:HH:mm:ss} {1}" -f (Get-Date), $text) -Encoding utf8 }
function Check($label, $ok) { Say ($(if ($ok) { 'PASS ' } else { 'FAIL ' }) + $label) }
$exe = 'C:\Program Files\MDZip Studio\MDZip Studio.exe'
$clsid = '{CA7A244F-7A83-4B5E-9D7A-9F13EF5E8B3A}'
$mdClsid = '{5B4B0C7E-2B53-4E43-9C3E-3F7C1A6D2E91}'
$other = '{6F3A5A7E-9B2C-4D1E-8F0A-2B3C4D5E6F7A}'
function MdPreview($ext) { (Get-ItemProperty -LiteralPath "HKLM:\Software\Classes\$ext\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" -ErrorAction SilentlyContinue).'(default)' }
$dotnetDir = 'C:\Program Files\dotnet'
$dll = 'C:\Program Files\MDZip Studio\resources\preview-handler\mdz_win_prev.dll'
$oldDll = 'C:\Program Files\MDZip Studio\resources\preview-handler\mdz.WinPrev.comhost.dll'
$handlerLog = Join-Path $env:TEMP 'mdz-win-prev.log'
function Server($id) { (Get-ItemProperty -LiteralPath "HKLM:\Software\Classes\CLSID\$id\InprocServer32" -ErrorAction SilentlyContinue).'(default)' }
# Creates each handler as COM does, in a PowerShell of its own (so the DLL
# isn't left loaded, and locked, here): the DLL loads, its class factory
# answers, and the handler writes "constructed" to its log.
function CheckHandlerLoads {
  foreach ($pair in @(@($clsid, 'MdzPreviewHandler'), @($mdClsid, 'MarkdownPreviewHandler'))) {
    $before = if (Test-Path $handlerLog) { (Get-Content $handlerLog).Count } else { 0 }
    & powershell.exe -NoProfile -Command "[void][Activator]::CreateInstance([Type]::GetTypeFromCLSID([guid]'$($pair[0])'))" 2>&1 |
      ForEach-Object { Say "  creating $($pair[1]): $_" }
    $made = $LASTEXITCODE -eq 0
    $lines = if (Test-Path $handlerLog) { Get-Content $handlerLog | Select-Object -Skip $before } else { @() }
    Check "$($pair[1]) loads on a bare Windows" ($made -and ($lines -match "\[rust\] $($pair[1]) constructed"))
  }
}
$thumbClsid = '{BCF97231-E9B4-4860-8093-C871C0F4CB6D}'
$thumbKeys = @('.mdz', 'MDZip.Studio.Document', 'SystemFileAssociations\.mdz') |
  ForEach-Object { "HKLM:\Software\Classes\$_\ShellEx\{e357fccd-a995-4576-b01f-234630154e96}" }
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class Thumb {
  [StructLayout(LayoutKind.Sequential)] public struct Size { public int X, Y; }
  [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemImageFactory { [PreserveSig] int GetImage(Size size, int flags, out IntPtr bitmap); }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr context, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory item);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr handle);
  // 0 when there's a thumbnail; only the icon is an error (SIIGBF_THUMBNAILONLY).
  public static int Get(string path) {
    Guid iid = typeof(IShellItemImageFactory).GUID; IShellItemImageFactory item; IntPtr bitmap;
    SHCreateItemFromParsingName(path, IntPtr.Zero, ref iid, out item);
    int result = item.GetImage(new Size { X = 256, Y = 256 }, 8, out bitmap);
    if (result == 0) DeleteObject(bitmap);
    return result;
  }
}
"@
# A new file each time, so Windows can't answer from its thumbnail cache.
function HasThumbnail {
  $file = Join-Path $env:TEMP "thumb-$([guid]::NewGuid()).mdz"
  $zip = [IO.Compression.ZipFile]::Open($file, 'Create')
  $writer = New-Object IO.StreamWriter ($zip.CreateEntry('index.md').Open()); $writer.Write('# A title'); $writer.Dispose(); $zip.Dispose()
  $result = [Thumb]::Get($file)
  Say ('  thumbnail: 0x{0:X8}' -f $result)
  $result -eq 0
}
function ThumbnailHosts { @(Get-Process dllhost -ErrorAction SilentlyContinue | Where-Object { $_.Modules.ModuleName -contains 'mdz_win_prev.dll' }) }
function CheckThumbnail {
  Check 'a new .mdz gets a thumbnail' (HasThumbnail)
  $script:hosts = @(ThumbnailHosts).Id
  Check 'dllhost.exe has the DLL loaded' ($script:hosts.Count -gt 0)
}
function CheckHostsEnded { Check 'the installer ended that dllhost.exe' (-not (Get-Process -Id $script:hosts -ErrorAction SilentlyContinue)) }
$searchHandler = '{A3D5E1C2-6B7F-4E08-8C19-5F20B4D7E63A}'
$searchClsid = '{7C0F2E5B-4D36-4B0A-9E57-2A6D81C3F94E}'
$searchKey = 'HKLM:\Software\Classes\.mdz\PersistentHandler'
$searchDll = 'C:\Program Files\MDZip Studio\resources\preview-handler\mdz_win_search.dll'
function SearchHandler { (Get-ItemProperty -LiteralPath $searchKey -ErrorAction SilentlyContinue).'(default)' }
# Loads the filter as COM does and keeps it loaded.
function HoldSearchDll {
  $script:holder = Start-Process powershell.exe -WindowStyle Hidden -PassThru -ArgumentList "-NoProfile -Command `"`$f = [Activator]::CreateInstance([Type]::GetTypeFromCLSID([guid]'$searchClsid')); Start-Sleep 600`""
  Start-Sleep -Seconds 4
  $holding = Get-Process -Id $script:holder.Id -ErrorAction SilentlyContinue
  Check 'the search filter loads on a bare Windows' ($holding -and $holding.Modules.ModuleName -contains 'mdz_win_search.dll')
}
function CheckSearchHolderLeft {
  Check 'the installer left the process using the search DLL alone' ($null -ne (Get-Process -Id $script:holder.Id -ErrorAction SilentlyContinue))
  Stop-Process -Id $script:holder.Id -Force -ErrorAction SilentlyContinue
}
function CheckInstall {
  Check 'Windows Search filter registered' ((SearchHandler) -eq $searchHandler -and (Server $searchClsid) -eq $searchDll -and (Test-Path $searchDll))
  Check 'thumbnails registered' ((Server $thumbClsid) -eq $dll -and -not ($thumbKeys | Where-Object { (Get-ItemProperty -LiteralPath $_ -ErrorAction SilentlyContinue).'(default)' -ne $thumbClsid }))
  Check 'Studio installed for all users' (Test-Path $exe)
  Check 'no .NET installed' (-not (Test-Path "$dotnetDir\shared"))
  Check 'preview registered to the native DLL' ((Server $clsid) -eq $dll -and (Server $mdClsid) -eq $dll -and (Test-Path $dll))
  Check 'no .NET preview files' (-not (Test-Path $oldDll))
  Check 'Explorer preview registered' ($null -ne (Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\PreviewHandlers' -ErrorAction SilentlyContinue).$clsid)
  Check 'Explorer preview whatever app opens .mdz' ((Get-ItemProperty -LiteralPath 'HKLM:\Software\Classes\SystemFileAssociations\.mdz\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}' -ErrorAction SilentlyContinue).'(default)' -eq $clsid)
  Check 'Open with offers Studio for .mkd' ($null -ne (Get-ItemProperty -LiteralPath 'HKLM:\Software\Classes\.mkd\OpenWithProgids' -ErrorAction SilentlyContinue).'MDZip.Studio.Markdown')
  Check 'Default apps lists Studio for .mdtext' ((Get-ItemProperty -LiteralPath 'HKLM:\Software\MDZip Studio\Capabilities\FileAssociations' -ErrorAction SilentlyContinue).'.mdtext' -eq 'MDZip.Studio.Markdown')
  Check 'Markdown preview registered' ($null -ne (Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\PreviewHandlers' -ErrorAction SilentlyContinue).$mdClsid)
  Check 'Markdown preview for .md and .mkd' ((MdPreview '.md') -eq $mdClsid -and (MdPreview '.mkd') -eq $mdClsid)
  foreach ($ext in '.mmd', '.mermaid') {
    Check "Open with and Default apps offer Studio for $ext" ($null -ne (Get-ItemProperty -LiteralPath "HKLM:\Software\Classes\$ext\OpenWithProgids" -ErrorAction SilentlyContinue).'MDZip.Studio.Mermaid' -and (Get-ItemProperty -LiteralPath 'HKLM:\Software\MDZip Studio\Capabilities\FileAssociations' -ErrorAction SilentlyContinue).$ext -eq 'MDZip.Studio.Mermaid')
    Check "Studio isn't made the default for $ext" (-not (Get-ItemProperty -LiteralPath "HKLM:\Software\Classes\$ext" -ErrorAction SilentlyContinue).'(default)')
  }
  Check 'Mermaid files open with the installed Studio' ((Get-ItemProperty -LiteralPath 'HKLM:\Software\Classes\MDZip.Studio.Mermaid\shell\open\command' -ErrorAction SilentlyContinue).'(default)' -eq "`"$exe`" `"%1`"")
}
$script:baseline = @{}
$script:running = @{}
function TrackStart {
  $script:baseline = @{}; $script:running = @{}
  Get-Process | ForEach-Object { $script:baseline[$_.Id] = $true }
}
function TrackTick {
  $now = @{}
  foreach ($proc in Get-Process) {
    if ($script:baseline[$proc.Id]) { continue }
    $now[$proc.Id] = $true
    if (-not $script:running[$proc.Id]) {
      $script:running[$proc.Id] = @{ Name = $proc.ProcessName; Start = Get-Date }
      Say "  started $($proc.ProcessName) (pid $($proc.Id))"
    }
  }
  foreach ($id in @($script:running.Keys)) {
    if (-not $now[$id]) {
      $r = $script:running[$id]
      Say ("  ended   {0} (pid {1}) after {2:N0} s" -f $r.Name, $id, ((Get-Date) - $r.Start).TotalSeconds)
      $script:running.Remove($id)
    }
  }
}
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Shot($path) {
  $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object Drawing.Bitmap $b.Width, $b.Height
  $g = [Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size)
  $bmp.Save($path, [Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
}

Say ".NET present before: $(Test-Path "$dotnetDir\shared")"

# Run 1: installer window.
Say '== Run 1: installer window, all users + Explorer integration'
$shell = New-Object -ComObject WScript.Shell
TrackStart
$start = Get-Date
$p = Start-Process 'C:\pkg\setup.exe' -ArgumentList '/allusers /mdzipExplorerIntegration' -PassThru
$i = 0
while (-not $p.HasExited -and ((Get-Date) - $start).TotalMinutes -lt 5) {
  Start-Sleep -Seconds 3
  $i++
  Shot ('C:\pkg\shots\run1-{0:D3}.png' -f $i)
  TrackTick
  # Next/Install on the wizard pages. Enter does nothing while installing;
  # on the last page it clicks Finish.
  if ($shell.AppActivate($p.Id)) { $shell.SendKeys('{ENTER}') }
}
TrackTick
$took = ((Get-Date) - $start).TotalSeconds
Say ("exit code {0}, {1:N0} s" -f $p.ExitCode, $took)
Check 'installed in under a minute' ($took -lt 60)
Start-Sleep -Seconds 5
Get-Process 'MDZip Studio' -ErrorAction SilentlyContinue | Stop-Process -Force
CheckInstall
CheckHandlerLoads

# Reset: remove Studio.
Say '== Reset: uninstall Studio'
CheckThumbnail
HoldSearchDll
$un = Get-ChildItem 'C:\Program Files\MDZip Studio' -Filter 'Uninstall*.exe' | Select-Object -First 1
if ($un) { Start-Process $un.FullName -ArgumentList '/S /allusers' -Wait; Start-Sleep -Seconds 10 }
Check 'Studio removed' (-not (Test-Path $exe))
Check 'SystemFileAssociations preview removed' (-not (Test-Path -LiteralPath 'HKLM:\Software\Classes\SystemFileAssociations\.mdz\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}'))
Check '.mdz preview handler removed' (-not (Test-Path "HKLM:\Software\Classes\CLSID\$clsid"))
Check 'preview DLL removed' (-not (Test-Path $dll))
Check 'search filter removed' (-not (Test-Path $searchKey) -and -not (Test-Path "HKLM:\Software\Classes\CLSID\$searchClsid") -and -not (Test-Path "HKLM:\Software\Classes\CLSID\$searchHandler"))
Check "Studio's folder removed, search DLL in use or not" (-not (Test-Path 'C:\Program Files\MDZip Studio'))
CheckSearchHolderLeft
CheckHostsEnded
Check 'thumbnails removed' (-not ($thumbKeys | Where-Object { Test-Path -LiteralPath $_ }) -and -not (Test-Path "HKLM:\Software\Classes\CLSID\$thumbClsid"))
Check 'no thumbnail any more' (-not (HasThumbnail))
Check 'Open with no longer offers Studio for .mkd' ($null -eq (Get-ItemProperty -LiteralPath 'HKLM:\Software\Classes\.mkd\OpenWithProgids' -ErrorAction SilentlyContinue).'MDZip.Studio.Markdown')
Check 'Mermaid entries removed' ($null -eq (Get-ItemProperty -LiteralPath 'HKLM:\Software\Classes\.mmd\OpenWithProgids' -ErrorAction SilentlyContinue).'MDZip.Studio.Mermaid' -and -not (Test-Path 'HKLM:\Software\Classes\MDZip.Studio.Mermaid'))
Check 'Markdown preview removed' ($null -eq (MdPreview '.mkd') -and -not (Test-Path "HKLM:\Software\Classes\CLSID\$mdClsid"))
# Another program's Markdown preview, for Run 2 to leave alone.
New-Item -Path "HKLM:\Software\Classes\.markdown\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" -Force | Out-Null
Set-Item -LiteralPath "HKLM:\Software\Classes\.markdown\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}" -Value $other

# Run 2: silent, while another install holds Windows Installer.
Say '== Run 2: silent (/S /allusers /mdzipExplorerIntegration) while Windows Installer is busy for 75 s'
$holder = Start-Process powershell.exe -WindowStyle Hidden -PassThru -ArgumentList `
  '-NoProfile -Command "$m = New-Object Threading.Mutex($true, ''Global\_MSIExecute''); Start-Sleep -Seconds 75; $m.ReleaseMutex()"'
Start-Sleep -Seconds 2
TrackStart
$start = Get-Date
$p = Start-Process 'C:\pkg\setup.exe' -ArgumentList '/S /allusers /mdzipExplorerIntegration' -PassThru
while (-not $p.HasExited -and ((Get-Date) - $start).TotalMinutes -lt 5) {
  Start-Sleep -Seconds 2
  TrackTick
}
TrackTick
Say ("exit code {0}, {1:N0} s; lock holder finished: {2}" -f $p.ExitCode, ((Get-Date) - $start).TotalSeconds, $holder.HasExited)
Check "didn't wait for Windows Installer" ($p.ExitCode -eq 0 -and -not $holder.HasExited)
CheckInstall
Check "another program's .markdown preview left alone" ((MdPreview '.markdown') -eq $other)
Say '== Run 2b: silent upgrade without /mdzipExplorerIntegration (/S /allusers --updated)'
CheckThumbnail
HoldSearchDll
$oldSearchDll = (Get-Item $searchDll).CreationTimeUtc
$p = Start-Process 'C:\pkg\setup.exe' -ArgumentList '/S /allusers --updated' -PassThru -Wait
Say "exit code $($p.ExitCode)"
CheckInstall
Check 'the search DLL was replaced while in use' ((Get-Item $searchDll -ErrorAction SilentlyContinue).CreationTimeUtc -gt $oldSearchDll)
CheckSearchHolderLeft
CheckHostsEnded
Check 'still a thumbnail after the upgrade' (HasThumbnail)

# Run 3: Studio's switch turned the preview off; an upgrade keeps it off.
Say '== Run 3: preview turned off in Studio, then an upgrade (silent)'
$iid = '{8895b1c6-b41f-4c1c-a562-0d564250836f}'
$previewKeys = @(".mdz\ShellEx\$iid", "MDZip.Studio.Document\ShellEx\$iid", "SystemFileAssociations\.mdz\ShellEx\$iid") |
  ForEach-Object { "HKLM:\Software\Classes\$_" }
foreach ($key in $previewKeys + $thumbKeys) { Remove-Item -LiteralPath $key -Force -ErrorAction SilentlyContinue }
New-Item -Path 'HKLM:\Software\MDZip\Studio' -Force | Out-Null
Set-ItemProperty -Path 'HKLM:\Software\MDZip\Studio' -Name ExplorerPreview -Value off
Remove-Item -LiteralPath $searchKey -Force
Set-ItemProperty -Path 'HKLM:\Software\MDZip\Studio' -Name WindowsSearch -Value off
$p = Start-Process 'C:\pkg\setup.exe' -ArgumentList '/S /allusers /mdzipExplorerIntegration' -PassThru -Wait
Say "exit code $($p.ExitCode)"
Check 'Studio installed for all users' (Test-Path $exe)
Check 'preview and thumbnails still off after the upgrade' (-not ($previewKeys + $thumbKeys | Where-Object { Test-Path -LiteralPath $_ }))
Check 'Windows Search still off after the upgrade' (-not (Test-Path $searchKey) -and (Get-ItemProperty 'HKLM:\Software\MDZip\Studio' -ErrorAction SilentlyContinue).WindowsSearch -eq 'off')
Check 'no thumbnail while off' (-not (HasThumbnail))
Check 'off setting kept' ((Get-ItemProperty 'HKLM:\Software\MDZip\Studio' -ErrorAction SilentlyContinue).ExplorerPreview -eq 'off')
Check 'preview handler still registered' (Test-Path "HKLM:\Software\Classes\CLSID\$clsid\InprocServer32")
# As left by 1.10 or earlier, whose preview was a .NET DLL.
Set-Item -LiteralPath "HKLM:\Software\Classes\CLSID\$clsid\InprocServer32" -Value $oldDll
$un = Get-ChildItem 'C:\Program Files\MDZip Studio' -Filter 'Uninstall*.exe' | Select-Object -First 1
if ($un) { Start-Process $un.FullName -ArgumentList '/S /allusers' -Wait; Start-Sleep -Seconds 10 }
Check 'uninstall forgets the off setting' ($null -eq (Get-ItemProperty 'HKLM:\Software\MDZip\Studio' -ErrorAction SilentlyContinue).ExplorerPreview)
Check 'uninstall forgets that search was off' ($null -eq (Get-ItemProperty 'HKLM:\Software\MDZip\Studio' -ErrorAction SilentlyContinue).WindowsSearch)
Check 'uninstall removes a registration naming the .NET DLL' (-not (Test-Path "HKLM:\Software\Classes\CLSID\$clsid"))
Check "uninstall leaves another program's .markdown preview" ((MdPreview '.markdown') -eq $other)

# Run 4: Markdown previews left out; an upgrade without the switch keeps them out.
Say '== Run 4: /mdzipNoMarkdownPreview, then an upgrade without it (silent)'
New-Item -Path $searchKey -Force | Out-Null
Set-Item -LiteralPath $searchKey -Value $other
$p = Start-Process 'C:\pkg\setup.exe' -ArgumentList '/S /allusers /mdzipExplorerIntegration /mdzipNoMarkdownPreview' -PassThru -Wait
Say "exit code $($p.ExitCode)"
Check 'no Markdown preview' ($null -eq (MdPreview '.md') -and -not (Test-Path "HKLM:\Software\Classes\CLSID\$mdClsid"))
Check '.mdz preview still there' ((Get-ItemProperty -LiteralPath 'HKLM:\Software\Classes\SystemFileAssociations\.mdz\ShellEx\{8895b1c6-b41f-4c1c-a562-0d564250836f}' -ErrorAction SilentlyContinue).'(default)' -eq $clsid)
$p = Start-Process 'C:\pkg\setup.exe' -ArgumentList '/S /allusers /mdzipExplorerIntegration' -PassThru -Wait
Check 'still no Markdown preview after the upgrade' ($null -eq (MdPreview '.md'))
Check 'Markdown off setting kept' ((Get-ItemProperty 'HKLM:\Software\MDZip\Studio' -ErrorAction SilentlyContinue).MarkdownPreview -eq 'off')
$un = Get-ChildItem 'C:\Program Files\MDZip Studio' -Filter 'Uninstall*.exe' | Select-Object -First 1
if ($un) { Start-Process $un.FullName -ArgumentList '/S /allusers' -Wait; Start-Sleep -Seconds 10 }
Check "another program's search filter for .mdz left alone" ((SearchHandler) -eq $other)
Check 'uninstall forgets the Markdown off setting' ($null -eq (Get-ItemProperty 'HKLM:\Software\MDZip\Studio' -ErrorAction SilentlyContinue).MarkdownPreview)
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
