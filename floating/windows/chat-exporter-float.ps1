#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Single-instance guard so clicking the shortcut never spawns duplicate orbs.
$createdNew = $false
$script:mutex = New-Object System.Threading.Mutex($true, 'Local\MaceChatExporterFloat_v1', [ref]$createdNew)
if (-not $createdNew) {
    exit 0
}

Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Windows.Forms, System.Drawing

if (-not ('MaceWin32' -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class MaceWin32 {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);
}
"@
}

$script:utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$script:maceDir = Join-Path $env:USERPROFILE '.mace'
$script:configPath = Join-Path $script:maceDir 'launcher-config.json'
$script:prefsPath = Join-Path $script:maceDir 'launcher-prefs.json'
$script:scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$script:ps1Path = $MyInvocation.MyCommand.Path
$script:vbsPath = Join-Path $script:scriptDir 'launch-hidden.vbs'
$script:startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Chat Exporter 悬浮图标.lnk'

$script:themes = [ordered]@{
    midnight = @{ Label = '深空靛蓝'; Start = '#1E293B'; End = '#0F172A'; Ring = '#818CF8'; Glow = '#6366F1'; Fg = '#EEF2FF'; Sheen = '#33FFFFFF' }
    ivory    = @{ Label = '纯净白昼'; Start = '#FFFFFF'; End = '#ECEAE2'; Ring = '#CBD5E1'; Glow = '#64748B'; Fg = '#1E293B'; Sheen = '#99FFFFFF' }
    aurora   = @{ Label = '极光青';   Start = '#0F766E'; End = '#062936'; Ring = '#5EEAD4'; Glow = '#14B8A6'; Fg = '#ECFEFF'; Sheen = '#38FFFFFF' }
    sakura   = @{ Label = '樱花粉';   Start = '#F472B6'; End = '#BE185D'; Ring = '#FBCFE8'; Glow = '#EC4899'; Fg = '#FFF5F8'; Sheen = '#40FFFFFF' }
    amber    = @{ Label = '琥珀金';   Start = '#F59E0B'; End = '#92400E'; Ring = '#FDE68A'; Glow = '#D97706'; Fg = '#FFFBEB'; Sheen = '#42FFFFFF' }
    terminal = @{ Label = '黑客终端'; Start = '#065F46'; End = '#04150E'; Ring = '#34D399'; Glow = '#10B981'; Fg = '#D1FAE5'; Sheen = '#2EFFFFFF' }
}

function ConvertFrom-HexColor([string]$hex) {
    return [System.Windows.Media.ColorConverter]::ConvertFromString($hex)
}

function Read-JsonFile([string]$filePath) {
    if (-not (Test-Path -LiteralPath $filePath)) { return $null }
    try {
        $text = [System.IO.File]::ReadAllText($filePath, [System.Text.Encoding]::UTF8)
        if ([string]::IsNullOrWhiteSpace($text)) { return $null }
        return ($text | ConvertFrom-Json)
    } catch {
        return $null
    }
}

function Load-Config {
    $cfg = Read-JsonFile $script:configPath
    $repoRoot = Split-Path -Parent (Split-Path -Parent $script:scriptDir)
    $nodePath = if ($cfg -and $cfg.nodePath -and (Test-Path -LiteralPath $cfg.nodePath)) { [string]$cfg.nodePath } else { 'node' }
    $cliPath = if ($cfg -and $cfg.cliPath -and (Test-Path -LiteralPath $cfg.cliPath)) { [string]$cfg.cliPath } else { Join-Path $repoRoot 'dist\cli.js' }
    $iconPath = if ($cfg -and $cfg.iconPath -and (Test-Path -LiteralPath $cfg.iconPath)) { [string]$cfg.iconPath } else { Join-Path $script:maceDir 'exporter.ico' }
    return @{ nodePath = $nodePath; cliPath = $cliPath; iconPath = $iconPath }
}

function Load-Prefs {
    $raw = Read-JsonFile $script:prefsPath
    $theme = 'midnight'
    $shape = 'orb'
    $mode = 'always'
    $agent = 'codex'
    $x = $null
    $y = $null
    if ($raw) {
        if ($raw.PSObject.Properties['theme'] -and $script:themes.Contains([string]$raw.theme)) { $theme = [string]$raw.theme }
        if ($raw.PSObject.Properties['shape'] -and (@('orb', 'pill') -contains [string]$raw.shape)) { $shape = [string]$raw.shape }
        if ($raw.PSObject.Properties['mode'] -and (@('always', 'codex') -contains [string]$raw.mode)) { $mode = [string]$raw.mode }
        if ($raw.PSObject.Properties['agent'] -and (@('codex', 'antigravity', 'claude-code', 'dsh', 'all') -contains [string]$raw.agent)) { $agent = [string]$raw.agent }
        if ($raw.PSObject.Properties['x'] -and $null -ne $raw.x) { $x = [double]$raw.x }
        if ($raw.PSObject.Properties['y'] -and $null -ne $raw.y) { $y = [double]$raw.y }
    }
    return @{ theme = $theme; shape = $shape; mode = $mode; agent = $agent; x = $x; y = $y }
}

function Save-Prefs([hashtable]$p) {
    if (-not (Test-Path -LiteralPath $script:maceDir)) {
        New-Item -ItemType Directory -Force -Path $script:maceDir | Out-Null
    }
    $obj = [ordered]@{
        theme = [string]$p.theme
        shape = [string]$p.shape
        mode  = [string]$p.mode
        agent = [string]$p.agent
    }
    if ($null -ne $p.x) { $obj['x'] = [int][Math]::Round([double]$p.x) }
    if ($null -ne $p.y) { $obj['y'] = [int][Math]::Round([double]$p.y) }
    $json = ($obj | ConvertTo-Json -Depth 4) + "`n"
    [System.IO.File]::WriteAllText($script:prefsPath, $json, $script:utf8NoBom)
    if (Test-Path -LiteralPath $script:prefsPath) {
        $script:lastPrefsMtime = (Get-Item -LiteralPath $script:prefsPath).LastWriteTimeUtc
    }
}

$script:cfg = Load-Config
$script:prefs = Load-Prefs
$script:lastPrefsMtime = if (Test-Path -LiteralPath $script:prefsPath) { (Get-Item -LiteralPath $script:prefsPath).LastWriteTimeUtc } else { [DateTime]::MinValue }
$script:nodeProc = $null
$script:baseUrl = $null
$script:uiToken = $null
$script:isDragging = $false
$script:didMove = $false
$script:dragStartPt = $null
$script:winStartX = 0.0
$script:winStartY = 0.0
$script:exiting = $false

$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Chat Exporter"
        Width="82" Height="82"
        WindowStyle="None"
        AllowsTransparency="True"
        Background="Transparent"
        Topmost="True"
        ShowInTaskbar="False"
        ResizeMode="NoResize"
        Cursor="Hand">
  <Grid Background="Transparent">
    <Border x:Name="PillBorder"
            Width="54" Height="54"
            CornerRadius="27"
            BorderThickness="1.6"
            HorizontalAlignment="Center"
            VerticalAlignment="Center"
            RenderTransformOrigin="0.5,0.5"
            ToolTip="左键：一键导出聊天｜拖动：移动位置｜右键：切换主题与设置">
      <Border.RenderTransform>
        <ScaleTransform x:Name="HoverScale" ScaleX="1" ScaleY="1"/>
      </Border.RenderTransform>
      <Border.Effect>
        <DropShadowEffect x:Name="GlowEffect" BlurRadius="16" ShadowDepth="2" Opacity="0.62" Color="#6366F1"/>
      </Border.Effect>
      <Grid>
        <Border x:Name="SheenBorder" CornerRadius="26" IsHitTestVisible="False" Margin="1" Opacity="0.7">
          <Border.Background>
            <LinearGradientBrush StartPoint="0.5,0" EndPoint="0.5,0.58">
              <GradientStop x:Name="SheenStop" Color="#33FFFFFF" Offset="0"/>
              <GradientStop Color="#00FFFFFF" Offset="1"/>
            </LinearGradientBrush>
          </Border.Background>
        </Border>
        <StackPanel Orientation="Horizontal" HorizontalAlignment="Center" VerticalAlignment="Center">
          <Viewbox Width="24" Height="24" Stretch="Uniform">
            <Canvas Width="24" Height="24">
              <Path x:Name="IconBubble" Stroke="#EEF2FF" StrokeThickness="1.9" StrokeLineJoin="Round" StrokeStartLineCap="Round" StrokeEndLineCap="Round"
                    Data="M21 14a3 3 0 0 1-3 3H9l-4 3v-3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3z"/>
              <Path x:Name="IconArrow" Stroke="#EEF2FF" StrokeThickness="1.9" StrokeLineJoin="Round" StrokeStartLineCap="Round" StrokeEndLineCap="Round"
                    Data="M12 7v6 M9.5 10.5 L12 13 L14.5 10.5"/>
            </Canvas>
          </Viewbox>
          <TextBlock x:Name="PillLabel" Text="导出" FontSize="13.5" FontWeight="SemiBold"
                     Margin="7,0,0,0" VerticalAlignment="Center" Visibility="Collapsed"
                     Foreground="#EEF2FF"
                     FontFamily="Microsoft YaHei UI, Segoe UI, sans-serif"/>
        </StackPanel>
      </Grid>
    </Border>
  </Grid>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader ([xml]$xaml)
$script:window = [System.Windows.Markup.XamlReader]::Load($reader)
$script:pillBorder = $script:window.FindName('PillBorder')
$script:sheenBorder = $script:window.FindName('SheenBorder')
$script:sheenStop = $script:window.FindName('SheenStop')
$script:hoverScale = $script:window.FindName('HoverScale')
$script:glowEffect = $script:window.FindName('GlowEffect')
$script:iconBubble = $script:window.FindName('IconBubble')
$script:iconArrow = $script:window.FindName('IconArrow')
$script:pillLabel = $script:window.FindName('PillLabel')

function Apply-VisualState {
    $t = $script:themes[[string]$script:prefs.theme]
    if (-not $t) { $t = $script:themes['midnight'] }

    $grad = New-Object System.Windows.Media.LinearGradientBrush
    $grad.StartPoint = New-Object System.Windows.Point(0, 0)
    $grad.EndPoint = New-Object System.Windows.Point(1, 1)
    $grad.GradientStops.Add((New-Object System.Windows.Media.GradientStop((ConvertFrom-HexColor $t.Start), 0.0)))
    $grad.GradientStops.Add((New-Object System.Windows.Media.GradientStop((ConvertFrom-HexColor $t.End), 1.0)))

    $script:pillBorder.Background = $grad
    $script:pillBorder.BorderBrush = New-Object System.Windows.Media.SolidColorBrush((ConvertFrom-HexColor $t.Ring))
    $script:glowEffect.Color = ConvertFrom-HexColor $t.Glow
    $script:sheenStop.Color = ConvertFrom-HexColor $t.Sheen

    $fgBrush = New-Object System.Windows.Media.SolidColorBrush((ConvertFrom-HexColor $t.Fg))
    $script:iconBubble.Stroke = $fgBrush
    $script:iconArrow.Stroke = $fgBrush
    $script:pillLabel.Foreground = $fgBrush

    if ($script:prefs.shape -eq 'pill') {
        $script:window.Width = 140
        $script:window.Height = 72
        $script:pillBorder.Width = 112
        $script:pillBorder.Height = 44
        $script:pillBorder.CornerRadius = New-Object System.Windows.CornerRadius(22)
        $script:sheenBorder.CornerRadius = New-Object System.Windows.CornerRadius(21)
        $script:pillLabel.Visibility = [System.Windows.Visibility]::Visible
    } else {
        $script:window.Width = 82
        $script:window.Height = 82
        $script:pillBorder.Width = 54
        $script:pillBorder.Height = 54
        $script:pillBorder.CornerRadius = New-Object System.Windows.CornerRadius(27)
        $script:sheenBorder.CornerRadius = New-Object System.Windows.CornerRadius(26)
        $script:pillLabel.Visibility = [System.Windows.Visibility]::Collapsed
    }

    Update-TrayMenuChecks
}

function Get-DpiScale {
    $src = [System.Windows.PresentationSource]::FromVisual($script:window)
    if ($src -and $src.CompositionTarget) {
        return @{
            X = $src.CompositionTarget.TransformToDevice.M11
            Y = $src.CompositionTarget.TransformToDevice.M22
        }
    }
    return @{ X = 1.0; Y = 1.0 }
}

function Clamp-WindowPosition {
    $area = [System.Windows.SystemParameters]::WorkArea
    $maxX = [Math]::Max($area.Left, $area.Right - $script:window.Width)
    $maxY = [Math]::Max($area.Top, $area.Bottom - $script:window.Height)
    $script:window.Left = [Math]::Min([Math]::Max($script:window.Left, $area.Left), $maxX)
    $script:window.Top = [Math]::Min([Math]::Max($script:window.Top, $area.Top), $maxY)
}

function Set-InitialPosition {
    $area = [System.Windows.SystemParameters]::WorkArea
    if ($null -ne $script:prefs.x -and $null -ne $script:prefs.y) {
        $script:window.Left = [double]$script:prefs.x
        $script:window.Top = [double]$script:prefs.y
    } else {
        $script:window.Left = $area.Right - $script:window.Width - 20
        $script:window.Top = $area.Top + ($area.Height - $script:window.Height) * 0.62
    }
    Clamp-WindowPosition
}

function Get-ChromiumBrowser {
    $candidates = @()
    if ($env:MACE_BROWSER_PATH) { $candidates += $env:MACE_BROWSER_PATH }
    $candidates += @(
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
        (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
    )
    foreach ($c in $candidates) {
        if ($c -and (Test-Path -LiteralPath $c)) { return $c }
    }
    return $null
}

function Stop-UiServer {
    if ($script:nodeProc) {
        try {
            if (-not $script:nodeProc.HasExited) {
                $script:nodeProc.Kill()
                $script:nodeProc.WaitForExit(1500) | Out-Null
            }
        } catch {
            # Ignore process teardown errors.
        }
        try { $script:nodeProc.Dispose() } catch {}
        $script:nodeProc = $null
    }
    $script:baseUrl = $null
    $script:uiToken = $null
}

function Ensure-UiServer {
    if ($script:nodeProc -and -not $script:nodeProc.HasExited -and $script:baseUrl -and $script:uiToken) {
        return $true
    }
    Stop-UiServer
    if (-not (Test-Path -LiteralPath $script:cfg.cliPath)) {
        Show-Balloon 'Chat Exporter 启动失败' '找不到 dist/cli.js，请先运行 npm run build。' ([System.Windows.Forms.ToolTipIcon]::Error)
        return $false
    }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $script:cfg.nodePath
    $psi.Arguments = "`"$($script:cfg.cliPath)`" ui --no-open --ready-json --theme $($script:prefs.theme)"
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true

    try {
        $proc = [System.Diagnostics.Process]::Start($psi)
    } catch {
        Show-Balloon 'Chat Exporter 启动失败' ($_.Exception.Message) ([System.Windows.Forms.ToolTipIcon]::Error)
        return $false
    }

    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    $readTask = $proc.StandardOutput.ReadLineAsync()
    while ([DateTime]::UtcNow -lt $deadline) {
        if ($readTask.Wait(200)) {
            $line = $readTask.Result
            if ($null -eq $line) {
                break
            }
            if ($line.StartsWith('MACE_UI_READY ')) {
                $jsonText = $line.Substring('MACE_UI_READY '.Length)
                $info = $jsonText | ConvertFrom-Json
                $script:nodeProc = $proc
                $script:baseUrl = [string]$info.baseUrl
                $script:uiToken = [string]$info.token
                return $true
            }
            $readTask = $proc.StandardOutput.ReadLineAsync()
        } elseif ($proc.HasExited) {
            break
        }
    }
    if ($proc.HasExited) {
        $errText = ''
        try { $errText = $proc.StandardError.ReadToEnd() } catch {}
        Show-Balloon 'Chat Exporter 服务退出' ($(if ($errText) { $errText.Trim() } else { "Exit code $($proc.ExitCode)" })) ([System.Windows.Forms.ToolTipIcon]::Error)
        try { $proc.Dispose() } catch {}
        return $false
    }

    try { $proc.Kill() } catch {}
    try { $proc.Dispose() } catch {}
    Show-Balloon 'Chat Exporter 启动超时' '本地 Web UI 服务在 10 秒内未就绪。' ([System.Windows.Forms.ToolTipIcon]::Error)
    return $false
}

function Show-Balloon([string]$title, [string]$text, $icon) {
    if ($script:trayIcon) {
        try { $script:trayIcon.ShowBalloonTip(3500, $title, $text, $icon) } catch {}
    }
}

function Open-ExporterWindow {
    if (-not (Ensure-UiServer)) { return }
    $agentQs = if ($script:prefs.agent -and $script:prefs.agent -ne 'all') { "agent=$([Uri]::EscapeDataString([string]$script:prefs.agent))&" } else { '' }
    $themeQs = "theme=$([Uri]::EscapeDataString([string]$script:prefs.theme))&"
    $url = "$($script:baseUrl)/?${agentQs}${themeQs}token=$([Uri]::EscapeDataString($script:uiToken))"

    $browser = Get-ChromiumBrowser
    if ($browser) {
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $browser
        $psi.Arguments = "--app=`"$url`" --window-size=1080,760"
        $psi.UseShellExecute = $false
        $psi.CreateNoWindow = $false
        try {
            [System.Diagnostics.Process]::Start($psi) | Out-Null
            return
        } catch {
            # Fall through to default browser open.
        }
    }
    try {
        Start-Process -FilePath $url | Out-Null
    } catch {
        Show-Balloon '打开窗口失败' ($_.Exception.Message) ([System.Windows.Forms.ToolTipIcon]::Error)
    }
}

function Toggle-Startup {
    if (Test-Path -LiteralPath $script:startupLnk) {
        Remove-Item -LiteralPath $script:startupLnk -Force -ErrorAction SilentlyContinue
        Show-Balloon '已关闭开机自启' '以后双击桌面「Chat Exporter 悬浮图标」即可启动。' ([System.Windows.Forms.ToolTipIcon]::Info)
    } else {
        $wsh = New-Object -ComObject WScript.Shell
        $sc = $wsh.CreateShortcut($script:startupLnk)
        $sc.TargetPath = (Join-Path $env:SystemRoot 'System32\wscript.exe')
        $sc.Arguments = "`"$($script:vbsPath)`" `"$($script:ps1Path)`""
        $sc.WorkingDirectory = $script:scriptDir
        if (Test-Path -LiteralPath $script:cfg.iconPath) {
            $sc.IconLocation = "$($script:cfg.iconPath),0"
        }
        $sc.Save()
        Show-Balloon '已开启开机自启' '下次登录 Windows 会自动显示悬浮图标。' ([System.Windows.Forms.ToolTipIcon]::Info)
    }
    Update-TrayMenuChecks
}

function Set-ThemePref([string]$themeId) {
    $script:prefs.theme = $themeId
    Save-Prefs $script:prefs
    Apply-VisualState
}

function Set-ShapePref([string]$shapeId) {
    $script:prefs.shape = $shapeId
    Save-Prefs $script:prefs
    Apply-VisualState
    Clamp-WindowPosition
}

function Set-ModePref([string]$modeId) {
    $script:prefs.mode = $modeId
    Save-Prefs $script:prefs
    if ($modeId -eq 'always') {
        $script:window.Visibility = [System.Windows.Visibility]::Visible
        Set-InitialPosition
    } else {
        Sync-CodexWindowPosition
    }
    Update-TrayMenuChecks
}

function Set-AgentPref([string]$agentId) {
    $script:prefs.agent = $agentId
    Save-Prefs $script:prefs
    Update-TrayMenuChecks
}

function Exit-FloatingApp {
    if ($script:exiting) { return }
    $script:exiting = $true
    try { $script:pollTimer.Stop() } catch {}
    Stop-UiServer
    if ($script:trayIcon) {
        $script:trayIcon.Visible = $false
        try { $script:trayIcon.Dispose() } catch {}
        $script:trayIcon = $null
    }
    try { $script:window.Close() } catch {}
}

# Build Tray Icon + Menu
$script:trayIcon = New-Object System.Windows.Forms.NotifyIcon
$script:trayIcon.Text = 'Chat Exporter 悬浮图标'
if (Test-Path -LiteralPath $script:cfg.iconPath) {
    try {
        $script:trayIcon.Icon = New-Object System.Drawing.Icon($script:cfg.iconPath)
    } catch {
        $script:trayIcon.Icon = [System.Drawing.SystemIcons]::Application
    }
} else {
    $script:trayIcon.Icon = [System.Drawing.SystemIcons]::Application
}
$script:trayIcon.Visible = $true

$script:trayMenu = New-Object System.Windows.Forms.ContextMenuStrip
$trayOpen = $script:trayMenu.Items.Add('打开 Chat Exporter')
$trayOpen.Add_Click({ Open-ExporterWindow })
$script:trayMenu.Items.Add('-') | Out-Null

$trayThemeMenu = New-Object System.Windows.Forms.ToolStripMenuItem('切换主题')
$script:trayThemeItems = @{}
foreach ($kv in $script:themes.GetEnumerator()) {
    $key = [string]$kv.Key
    $mi = New-Object System.Windows.Forms.ToolStripMenuItem([string]$kv.Value.Label)
    $mi.Tag = $key
    $mi.Add_Click({ param($s, $e) Set-ThemePref ([string]$s.Tag) })
    [void]$trayThemeMenu.DropDownItems.Add($mi)
    $script:trayThemeItems[$key] = $mi
}
[void]$script:trayMenu.Items.Add($trayThemeMenu)

$trayShapeMenu = New-Object System.Windows.Forms.ToolStripMenuItem('图标形态')
$script:trayShapeOrb = New-Object System.Windows.Forms.ToolStripMenuItem('圆形悬浮球')
$script:trayShapeOrb.Add_Click({ Set-ShapePref 'orb' })
$script:trayShapePill = New-Object System.Windows.Forms.ToolStripMenuItem('胶囊文字按钮')
$script:trayShapePill.Add_Click({ Set-ShapePref 'pill' })
[void]$trayShapeMenu.DropDownItems.Add($script:trayShapeOrb)
[void]$trayShapeMenu.DropDownItems.Add($script:trayShapePill)
[void]$script:trayMenu.Items.Add($trayShapeMenu)

$trayModeMenu = New-Object System.Windows.Forms.ToolStripMenuItem('显示方式')
$script:trayModeAlways = New-Object System.Windows.Forms.ToolStripMenuItem('始终悬浮')
$script:trayModeAlways.Add_Click({ Set-ModePref 'always' })
$script:trayModeCodex = New-Object System.Windows.Forms.ToolStripMenuItem('仅跟随 Codex 窗口')
$script:trayModeCodex.Add_Click({ Set-ModePref 'codex' })
[void]$trayModeMenu.DropDownItems.Add($script:trayModeAlways)
[void]$trayModeMenu.DropDownItems.Add($script:trayModeCodex)
[void]$script:trayMenu.Items.Add($trayModeMenu)

$trayAgentMenu = New-Object System.Windows.Forms.ToolStripMenuItem('默认助手')
$script:trayAgentItems = @{}
foreach ($pair in @(@('codex', 'Codex'), @('antigravity', 'Antigravity'), @('all', '全部助手'))) {
    $aId = $pair[0]
    $mi = New-Object System.Windows.Forms.ToolStripMenuItem($pair[1])
    $mi.Tag = $aId
    $mi.Add_Click({ param($s, $e) Set-AgentPref ([string]$s.Tag) })
    [void]$trayAgentMenu.DropDownItems.Add($mi)
    $script:trayAgentItems[$aId] = $mi
}
[void]$script:trayMenu.Items.Add($trayAgentMenu)

$script:trayStartupItem = New-Object System.Windows.Forms.ToolStripMenuItem('开机自动启动')
$script:trayStartupItem.Add_Click({ Toggle-Startup })
[void]$script:trayMenu.Items.Add($script:trayStartupItem)

$script:trayMenu.Items.Add('-') | Out-Null
$trayExit = $script:trayMenu.Items.Add('退出悬浮图标')
$trayExit.Add_Click({ Exit-FloatingApp })

$script:trayIcon.ContextMenuStrip = $script:trayMenu
$script:trayIcon.Add_MouseClick({
    param($s, $e)
    if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
        Open-ExporterWindow
    }
})

# Build WPF Right-Click Menu on the floating icon itself
$script:wpfMenu = New-Object System.Windows.Controls.ContextMenu
$wpfOpen = New-Object System.Windows.Controls.MenuItem
$wpfOpen.Header = '打开 Chat Exporter'
$wpfOpen.Add_Click({ Open-ExporterWindow })
[void]$script:wpfMenu.Items.Add($wpfOpen)
[void]$script:wpfMenu.Items.Add((New-Object System.Windows.Controls.Separator))

$wpfThemeRoot = New-Object System.Windows.Controls.MenuItem
$wpfThemeRoot.Header = '切换主题'
$script:wpfThemeItems = @{}
foreach ($kv in $script:themes.GetEnumerator()) {
    $key = [string]$kv.Key
    $mi = New-Object System.Windows.Controls.MenuItem
    $mi.Header = [string]$kv.Value.Label
    $mi.Tag = $key
    $mi.Add_Click({ param($s, $e) Set-ThemePref ([string]$s.Tag) })
    [void]$wpfThemeRoot.Items.Add($mi)
    $script:wpfThemeItems[$key] = $mi
}
[void]$script:wpfMenu.Items.Add($wpfThemeRoot)

$wpfShapeRoot = New-Object System.Windows.Controls.MenuItem
$wpfShapeRoot.Header = '图标形态'
$script:wpfShapeOrb = New-Object System.Windows.Controls.MenuItem
$script:wpfShapeOrb.Header = '圆形悬浮球'
$script:wpfShapeOrb.Add_Click({ Set-ShapePref 'orb' })
$script:wpfShapePill = New-Object System.Windows.Controls.MenuItem
$script:wpfShapePill.Header = '胶囊文字按钮'
$script:wpfShapePill.Add_Click({ Set-ShapePref 'pill' })
[void]$wpfShapeRoot.Items.Add($script:wpfShapeOrb)
[void]$wpfShapeRoot.Items.Add($script:wpfShapePill)
[void]$script:wpfMenu.Items.Add($wpfShapeRoot)

$wpfModeRoot = New-Object System.Windows.Controls.MenuItem
$wpfModeRoot.Header = '显示方式'
$script:wpfModeAlways = New-Object System.Windows.Controls.MenuItem
$script:wpfModeAlways.Header = '始终悬浮'
$script:wpfModeAlways.Add_Click({ Set-ModePref 'always' })
$script:wpfModeCodex = New-Object System.Windows.Controls.MenuItem
$script:wpfModeCodex.Header = '仅跟随 Codex 窗口'
$script:wpfModeCodex.Add_Click({ Set-ModePref 'codex' })
[void]$wpfModeRoot.Items.Add($script:wpfModeAlways)
[void]$wpfModeRoot.Items.Add($script:wpfModeCodex)
[void]$script:wpfMenu.Items.Add($wpfModeRoot)

$wpfAgentRoot = New-Object System.Windows.Controls.MenuItem
$wpfAgentRoot.Header = '默认助手'
$script:wpfAgentItems = @{}
foreach ($pair in @(@('codex', 'Codex'), @('antigravity', 'Antigravity'), @('all', '全部助手'))) {
    $aId = $pair[0]
    $mi = New-Object System.Windows.Controls.MenuItem
    $mi.Header = $pair[1]
    $mi.Tag = $aId
    $mi.Add_Click({ param($s, $e) Set-AgentPref ([string]$s.Tag) })
    [void]$wpfAgentRoot.Items.Add($mi)
    $script:wpfAgentItems[$aId] = $mi
}
[void]$script:wpfMenu.Items.Add($wpfAgentRoot)

$script:wpfStartupItem = New-Object System.Windows.Controls.MenuItem
$script:wpfStartupItem.Header = '开机自动启动'
$script:wpfStartupItem.Add_Click({ Toggle-Startup })
[void]$script:wpfMenu.Items.Add($script:wpfStartupItem)

[void]$script:wpfMenu.Items.Add((New-Object System.Windows.Controls.Separator))
$wpfExit = New-Object System.Windows.Controls.MenuItem
$wpfExit.Header = '退出悬浮图标'
$wpfExit.Add_Click({ Exit-FloatingApp })
[void]$script:wpfMenu.Items.Add($wpfExit)

$script:pillBorder.ContextMenu = $script:wpfMenu

function Update-TrayMenuChecks {
    foreach ($k in $script:themes.Keys) {
        if ($script:trayThemeItems.ContainsKey($k)) { $script:trayThemeItems[$k].Checked = ($script:prefs.theme -eq $k) }
        if ($script:wpfThemeItems.ContainsKey($k)) { $script:wpfThemeItems[$k].IsChecked = ($script:prefs.theme -eq $k) }
    }
    $script:trayShapeOrb.Checked = ($script:prefs.shape -eq 'orb')
    $script:trayShapePill.Checked = ($script:prefs.shape -eq 'pill')
    $script:wpfShapeOrb.IsChecked = ($script:prefs.shape -eq 'orb')
    $script:wpfShapePill.IsChecked = ($script:prefs.shape -eq 'pill')

    $script:trayModeAlways.Checked = ($script:prefs.mode -eq 'always')
    $script:trayModeCodex.Checked = ($script:prefs.mode -eq 'codex')
    $script:wpfModeAlways.IsChecked = ($script:prefs.mode -eq 'always')
    $script:wpfModeCodex.IsChecked = ($script:prefs.mode -eq 'codex')

    foreach ($k in @('codex', 'antigravity', 'all')) {
        if ($script:trayAgentItems.ContainsKey($k)) { $script:trayAgentItems[$k].Checked = ($script:prefs.agent -eq $k) }
        if ($script:wpfAgentItems.ContainsKey($k)) { $script:wpfAgentItems[$k].IsChecked = ($script:prefs.agent -eq $k) }
    }

    $startupOn = Test-Path -LiteralPath $script:startupLnk
    $script:trayStartupItem.Checked = $startupOn
    $script:wpfStartupItem.IsChecked = $startupOn
}

function Find-CodexWindowRect {
    $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object {
        ($_.ProcessName -in @('Codex', 'ChatGPT') -or $_.MainWindowTitle -match 'Codex') -and $_.MainWindowHandle -ne [IntPtr]::Zero
    }
    foreach ($p in $procs) {
        $h = $p.MainWindowHandle
        if (-not [MaceWin32]::IsWindowVisible($h)) { continue }
        if ([MaceWin32]::IsIconic($h)) { continue }
        $rect = New-Object MaceWin32+RECT
        if ([MaceWin32]::GetWindowRect($h, [ref]$rect)) {
            $w = $rect.Right - $rect.Left
            $ht = $rect.Bottom - $rect.Top
            if ($w -ge 300 -and $ht -ge 200) {
                return $rect
            }
        }
    }
    return $null
}

function Sync-CodexWindowPosition {
    if ($script:isDragging) { return }
    if ($script:prefs.mode -ne 'codex') {
        if ($script:window.Visibility -ne [System.Windows.Visibility]::Visible) {
            $script:window.Visibility = [System.Windows.Visibility]::Visible
        }
        return
    }
    $rect = Find-CodexWindowRect
    if (-not $rect) {
        $script:window.Visibility = [System.Windows.Visibility]::Hidden
        return
    }
    $dpi = Get-DpiScale
    $dipRight = $rect.Right / $dpi.X
    $dipTop = $rect.Top / $dpi.Y
    $dipBottom = $rect.Bottom / $dpi.Y
    $script:window.Left = $dipRight - $script:window.Width - 18
    $script:window.Top = $dipTop + (($dipBottom - $dipTop) * 0.62) - ($script:window.Height / 2)
    Clamp-WindowPosition
    $script:window.Visibility = [System.Windows.Visibility]::Visible
}

# Hover animation
$animDuration = New-Object System.Windows.Duration([TimeSpan]::FromMilliseconds(120))
$script:pillBorder.Add_MouseEnter({
    $a = New-Object System.Windows.Media.Animation.DoubleAnimation(1.08, $animDuration)
    $script:hoverScale.BeginAnimation([System.Windows.Media.ScaleTransform]::ScaleXProperty, $a)
    $script:hoverScale.BeginAnimation([System.Windows.Media.ScaleTransform]::ScaleYProperty, $a)
})
$script:pillBorder.Add_MouseLeave({
    $a = New-Object System.Windows.Media.Animation.DoubleAnimation(1.0, $animDuration)
    $script:hoverScale.BeginAnimation([System.Windows.Media.ScaleTransform]::ScaleXProperty, $a)
    $script:hoverScale.BeginAnimation([System.Windows.Media.ScaleTransform]::ScaleYProperty, $a)
})

# Left click vs drag
$script:pillBorder.Add_MouseLeftButtonDown({
    param($s, $e)
    $script:isDragging = $true
    $script:didMove = $false
    $script:dragStartPt = [System.Windows.Forms.Control]::MousePosition
    $script:winStartX = $script:window.Left
    $script:winStartY = $script:window.Top
    [void]$script:pillBorder.CaptureMouse()
})

$script:pillBorder.Add_MouseMove({
    param($s, $e)
    if (-not $script:isDragging) { return }
    $cur = [System.Windows.Forms.Control]::MousePosition
    $dx = $cur.X - $script:dragStartPt.X
    $dy = $cur.Y - $script:dragStartPt.Y
    if (-not $script:didMove -and ([Math]::Abs($dx) -gt 5 -or [Math]::Abs($dy) -gt 5)) {
        $script:didMove = $true
    }
    if ($script:didMove) {
        $dpi = Get-DpiScale
        $script:window.Left = $script:winStartX + ($dx / $dpi.X)
        $script:window.Top = $script:winStartY + ($dy / $dpi.Y)
    }
})

$script:pillBorder.Add_MouseLeftButtonUp({
    param($s, $e)
    if (-not $script:isDragging) { return }
    $script:pillBorder.ReleaseMouseCapture()
    $moved = $script:didMove
    $script:isDragging = $false
    $script:didMove = $false
    if ($moved) {
        Clamp-WindowPosition
        $script:prefs.x = $script:window.Left
        $script:prefs.y = $script:window.Top
        Save-Prefs $script:prefs
    } else {
        Open-ExporterWindow
    }
})

# Lightweight prefs watcher + Codex dock polling
$script:pollTick = 0
$script:pollTimer = New-Object System.Windows.Threading.DispatcherTimer
$script:pollTimer.Interval = [TimeSpan]::FromMilliseconds(500)
$script:pollTimer.Add_Tick({
    $script:pollTick++
    if ($script:prefs.mode -eq 'codex') {
        Sync-CodexWindowPosition
    }
    if (($script:pollTick % 3) -eq 0 -and (Test-Path -LiteralPath $script:prefsPath)) {
        try {
            $mt = (Get-Item -LiteralPath $script:prefsPath).LastWriteTimeUtc
            if ($mt -gt $script:lastPrefsMtime) {
                $script:lastPrefsMtime = $mt
                $newPrefs = Load-Prefs
                $changed = ($newPrefs.theme -ne $script:prefs.theme) -or ($newPrefs.shape -ne $script:prefs.shape) -or ($newPrefs.mode -ne $script:prefs.mode) -or ($newPrefs.agent -ne $script:prefs.agent)
                $script:prefs = $newPrefs
                if ($changed) {
                    Apply-VisualState
                    if ($script:prefs.mode -eq 'codex') { Sync-CodexWindowPosition }
                    else { $script:window.Visibility = [System.Windows.Visibility]::Visible; Clamp-WindowPosition }
                }
            }
        } catch {}
    }
})

$script:window.Add_Closed({
    Stop-UiServer
    if ($script:trayIcon) {
        $script:trayIcon.Visible = $false
        try { $script:trayIcon.Dispose() } catch {}
        $script:trayIcon = $null
    }
})

Apply-VisualState
Set-InitialPosition
if ($script:prefs.mode -eq 'codex') { Sync-CodexWindowPosition }
$script:pollTimer.Start()

try {
    [void]$script:window.ShowDialog()
} finally {
    Stop-UiServer
    if ($script:trayIcon) {
        $script:trayIcon.Visible = $false
        try { $script:trayIcon.Dispose() } catch {}
    }
    try { $script:mutex.ReleaseMutex() } catch {}
    try { $script:mutex.Dispose() } catch {}
}
