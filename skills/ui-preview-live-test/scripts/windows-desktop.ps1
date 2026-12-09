<#
Runs the Rocket.Chat Desktop steps of a live test that need the logged-in
Windows desktop: start the app with a scratch profile, stop it, answer a native
dialog, and take a screenshot of the screen.

An SSH command runs in session 0, which has no desktop. Then the script starts
itself again in the desktop session of the same user with a one-time scheduled
task, waits for it, and prints its output.

Runbook: skills/ui-preview-live-test/SKILL.md.

  windows-desktop.ps1 -Action start -UserDataDir C:\rcqa\p1 -Server http://localhost:3000
  windows-desktop.ps1 -Action answer -Button 'Load UI'
  windows-desktop.ps1 -Action screenshot -Out C:\Users\Public\desktop.png
  windows-desktop.ps1 -Action stop -UserDataDir C:\rcqa\p1
#>
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('start', 'stop', 'answer', 'screenshot')]
  [string]$Action,
  [string]$UserDataDir = 'C:\rcqa\profile',
  [string]$Server,
  [int]$Port = 9222,
  [string]$Button = 'Load UI',
  [string]$Out = "$env:PUBLIC\rc-desktop.png",
  [string]$Exe,
  [int]$TimeoutSeconds = 60,
  [string]$LogFile
)

$ErrorActionPreference = 'Stop'

function Say([string]$Text) {
  if ($LogFile) { Add-Content -Path $LogFile -Value $Text -Encoding ascii }
  else { Write-Output $Text }
}

function Get-AppProcesses {
  # Matches the profile folder, so other Rocket.Chat instances keep running.
  $marker = "--user-data-dir=$UserDataDir"
  Get-CimInstance Win32_Process -Filter "Name = 'Rocket.Chat.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($marker) }
}

function Stop-App {
  $found = @(Get-AppProcesses)
  $found | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  # A quit from the keyboard can leave the app running, so the stop is forced.
  $deadline = (Get-Date).AddSeconds(15)
  while (@(Get-AppProcesses).Count -gt 0 -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
  Say "stopped $($found.Count) process(es) of $UserDataDir"
}

function Start-App {
  if (-not $Exe) {
    $Exe = @(
      "$env:LOCALAPPDATA\Programs\Rocket.Chat\Rocket.Chat.exe",
      "$env:ProgramFiles\Rocket.Chat\Rocket.Chat.exe"
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $Exe) { throw 'Rocket.Chat.exe is not installed. Give -Exe.' }
  }
  Stop-App
  # A port that already answers belongs to another app, and every later step would drive it.
  try {
    Invoke-WebRequest "http://127.0.0.1:$Port/json/version" -UseBasicParsing -TimeoutSec 2 | Out-Null
    throw "The CDP port $Port already answers. Stop that app or give another -Port."
  } catch [System.Net.WebException] { }
  New-Item -ItemType Directory -Force -Path $UserDataDir | Out-Null
  if ($Server) {
    # WriteAllText writes no byte order mark. The app cannot parse a JSON file with one.
    $json = @{ QA = $Server } | ConvertTo-Json -Compress
    [IO.File]::WriteAllText((Join-Path $UserDataDir 'servers.json'), $json)
  }
  $process = Start-Process -FilePath $Exe -PassThru -ArgumentList @(
    "--user-data-dir=$UserDataDir", "--remote-debugging-port=$Port")
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    try {
      Invoke-WebRequest "http://127.0.0.1:$Port/json/version" -UseBasicParsing -TimeoutSec 2 | Out-Null
      Say "started pid $($process.Id), CDP port $Port answers, version $((Get-Item $Exe).VersionInfo.ProductVersion)"
      return
    } catch { Start-Sleep -Milliseconds 500 }
  }
  throw "The CDP port $Port did not answer in $TimeoutSeconds s. Is another app using it?"
}

# The buttons of a native message box have no Invoke pattern, so they get a real mouse click.
function Click-Element($dialog, $element) {
  Add-Type -Namespace RcQa -Name User32 -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(int flags, int dx, int dy, int data, int extra);
'@
  [RcQa.User32]::SetProcessDPIAware() | Out-Null
  [RcQa.User32]::SetForegroundWindow([IntPtr]$dialog.Current.NativeWindowHandle) | Out-Null
  Start-Sleep -Milliseconds 300
  $box = $element.Current.BoundingRectangle
  [RcQa.User32]::SetCursorPos([int]($box.X + $box.Width / 2), [int]($box.Y + $box.Height / 2)) | Out-Null
  Start-Sleep -Milliseconds 100
  [RcQa.User32]::mouse_event(0x2, 0, 0, 0, 0)
  [RcQa.User32]::mouse_event(0x4, 0, 0, 0, 0)
}

function Invoke-DialogButton {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  $automation = [System.Windows.Automation.AutomationElement]
  $scope = [System.Windows.Automation.TreeScope]
  # Electron shows a native message box as a #32770 dialog, and its buttons as panes.
  $dialogClass = New-Object System.Windows.Automation.PropertyCondition($automation::ClassNameProperty, '#32770')
  $named = New-Object System.Windows.Automation.PropertyCondition($automation::NameProperty, $Button)
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    $ids = @(Get-Process -Name 'Rocket.Chat' -ErrorAction SilentlyContinue | ForEach-Object Id)
    foreach ($window in $automation::RootElement.FindAll($scope::Children, [System.Windows.Automation.Condition]::TrueCondition)) {
      if ($ids -notcontains $window.Current.ProcessId) { continue }
      foreach ($dialog in $window.FindAll($scope::Subtree, $dialogClass)) {
        $target = $dialog.FindFirst($scope::Descendants, $named)
        if (-not $target) { continue }
        $texts = $dialog.FindAll($scope::Descendants, (New-Object System.Windows.Automation.PropertyCondition(
          $automation::ControlTypeProperty, [System.Windows.Automation.ControlType]::Text))) |
          ForEach-Object { $_.Current.Name } | Where-Object { $_ }
        Say "dialog '$($dialog.Current.Name)': $($texts -join ' | ')"
        Click-Element $dialog $target
        Say "clicked '$Button'"
        return
      }
    }
    Start-Sleep -Milliseconds 500
  }
  throw "No Rocket.Chat dialog has a button '$Button' after $TimeoutSeconds s. Take a screenshot."
}

function Save-Screenshot {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bitmap = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
  $bitmap.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose(); $bitmap.Dispose()
  Say "saved $Out ($($bounds.Width)x$($bounds.Height))"
}

function Invoke-InDesktopSession {
  $log = Join-Path $env:TEMP "rc-desktop-$([guid]::NewGuid().ToString('N')).log"
  $taskName = "rc-desktop-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
  $forward = @('-Action', $Action, '-UserDataDir', $UserDataDir, '-Port', $Port, '-Button', $Button,
    '-Out', $Out, '-TimeoutSeconds', $TimeoutSeconds, '-LogFile', $log)
  if ($Server) { $forward += @('-Server', $Server) }
  if ($Exe) { $forward += @('-Exe', $Exe) }
  $quoted = ($forward | ForEach-Object { '"' + ([string]$_).Replace('"', '\"') + '"' }) -join ' '
  $taskAction = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument (
    "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`" $quoted")
  $principal = New-ScheduledTaskPrincipal -LogonType Interactive -UserId (
    [System.Security.Principal.WindowsIdentity]::GetCurrent().Name)
  Register-ScheduledTask -TaskName $taskName -Action $taskAction -Principal $principal | Out-Null
  try {
    Start-ScheduledTask -TaskName $taskName
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds + 30)
    do {
      Start-Sleep -Milliseconds 500
      $state = (Get-ScheduledTask -TaskName $taskName).State
    } while ($state -eq 'Running' -and (Get-Date) -lt $deadline)
    if (Test-Path $log) { Get-Content $log }
    $result = (Get-ScheduledTaskInfo -TaskName $taskName).LastTaskResult
    if ($state -eq 'Running') { throw 'The desktop task still runs after the time limit.' }
    if ($result -ne 0) { throw "The desktop task failed with code $result. Is the user logged in on the desktop?" }
  } finally {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Remove-Item $log -ErrorAction SilentlyContinue
  }
}

try {
  if ((Get-Process -Id $PID).SessionId -eq 0 -and $Action -ne 'stop') {
    Invoke-InDesktopSession
    exit 0
  }
  switch ($Action) {
    'start' { Start-App }
    'stop' { Stop-App }
    'answer' { Invoke-DialogButton }
    'screenshot' { Save-Screenshot }
  }
} catch {
  Say "error: $($_.Exception.Message)"
  exit 1
}
