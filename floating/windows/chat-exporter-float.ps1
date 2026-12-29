#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:codexBound = ($args -contains '--codex-bound') -or ($args -contains '-CodexBound')

# Single-instance guard so clicking the shortcut or Codex auto-launch never spawns duplicate orbs.
$createdNew = $false
$script:mutex = New-Object System.Threading.Mutex($true, 'Local\MaceChatExporterFloat_v1', [ref]$createdNew)
if (-not $createdNew) {
    exit 0
}

Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Windows.Forms, System.Drawing

# Avoid D3D9 layered-window surface loss after Windows sleep / standby / GPU reset.
[System.Windows.Media.RenderOptions]::ProcessRenderMode = [System.Windows.Interop.RenderMode]::SoftwareOnly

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

    public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
    public const uint SWP_NOSIZE = 0x0001;
    public const uint SWP_NOMOVE = 0x0002;
    public const uint SWP_NOACTIVATE = 0x0010;

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
}
"@
}

$script:utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$script:maceDir = Join-Path $env:USERPROFILE '.mace'
$script:configPath = Join-Path $script:maceDir 'launcher-config.json'
$script:prefsPath = Join-Path $script:maceDir 'launcher-prefs.json'
$script:logPath = Join-Path $script:maceDir 'float.log'
$script:scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$script:ps1Path = $MyInvocation.MyCommand.Path
$script:vbsPath = Join-Path $script:scriptDir 'launch-hidden.vbs'
$script:startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Chat Exporter 悬浮图标.lnk'

function Write-FloatLog([string]$msg) {
    try {
        if (-not (Test-Path -LiteralPath $script:maceDir)) {
            New-Item -ItemType Directory -Force -Path $script:maceDir | Out-Null
        }
        if ((Test-Path -LiteralPath $script:logPath) -and ((Get-Item -LiteralPath $script:logPath).Length -gt 65536)) {
            [System.IO.File]::WriteAllText($script:logPath, '', $script:utf8NoBom)
        }
        $line = "[{0}] {1}`n" -f ([DateTime]::Now.ToString('yyyy-MM-dd HH:mm:ss')), $msg
        [System.IO.File]::AppendAllText($script:logPath, $line, $script:utf8NoBom)
    } catch {}
}

$script:hexRegex = '^#[0-9a-fA-F]{6}$'

# Calm translucent Liquid Glass palettes (Gemini Mist default + toned-down presets)
$script:themes = [ordered]@{
    gemini   = @{ LabelZh = 'Gemini 雾紫蓝'; LabelEn = 'Gemini Mist';   Stops = @('#C26B9BF5', '#C29A7FF0', '#BCC98BB8'); Solid = '#C48490F0'; Fg = '#F8FAFF'; Glow = '#4E5D8C' }
    midnight = @{ LabelZh = '静谧深空';       LabelEn = 'Quiet Slate';   Stops = @('#CF2B3447', '#D61D2433');               Solid = '#D4242C3D'; Fg = '#E2E8F2'; Glow = '#0F172A' }
    ivory    = @{ LabelZh = '柔和白昼';       LabelEn = 'Soft Ivory';    Stops = @('#DCFAF9F6', '#D4EAE7E0');               Solid = '#DAEBE7E0'; Fg = '#2E3440'; Glow = '#64748B' }
    aurora   = @{ LabelZh = '浅雾极光';       LabelEn = 'Mist Aurora';   Stops = @('#C82D5C62', '#D01D353C');               Solid = '#CC24474E'; Fg = '#E3F2F2'; Glow = '#16353B' }
    sakura   = @{ LabelZh = '淡樱雾粉';       LabelEn = 'Dusty Sakura';  Stops = @('#CBDCA3B8', '#CCBD7A95');               Solid = '#CCCE8FA6'; Fg = '#FFF7FA'; Glow = '#8C5870' }
    amber    = @{ LabelZh = '暖沙琥珀';       LabelEn = 'Warm Sand';     Stops = @('#CCDFBF86', '#CCB58E52');               Solid = '#CCCA9F64'; Fg = '#FFFBF2'; Glow = '#785A2F' }
    terminal = @{ LabelZh = '柔雾终端';       LabelEn = 'Soft Terminal'; Stops = @('#CA285443', '#D2192E26');               Solid = '#CE204034'; Fg = '#DCEFE4'; Glow = '#122920' }
}

$script:strings = @{
    zh = @{
        open         = '打开 Chat Exporter'
        themeMenu    = '切换主题'
        customTheme  = '自定义颜色'
        fillMenu     = '填充样式'
        fillGradient = '渐变'
        fillSolid    = '纯色'
        pickColor1   = '自定义颜色…'
        pickColor2   = '自定义渐变次色…'
        shapeMenu    = '图标形态'
        shapeOrb     = '圆形悬浮球'
        shapePill    = '胶囊文字按钮'
        modeMenu     = '显示方式'
        modeAlways   = '始终悬浮'
        modeCodex    = '仅跟随 Codex 窗口'
        modeGemini   = '仅跟随 Gemini 桌面端'
        modeBoth     = '跟随 Codex 或 Gemini'
        agentMenu    = '默认助手'
        agentAll     = '全部助手'
        langMenu     = '语言 / Language'
        startup      = '跟随 Codex 自动启动'
        exit         = '退出悬浮图标'
        pillText     = '导出'
        tooltip      = '左键：一键导出聊天｜拖动：移动位置｜右键：换主题/液态玻璃/语言'
        trayText     = 'Chat Exporter 悬浮图标'
        errMissing   = '找不到 dist/cli.js，请先运行 npm run build。'
        errStart     = 'Chat Exporter 启动失败'
        errExit      = 'Chat Exporter 服务退出'
        errTimeout   = 'Chat Exporter 启动超时'
        errTimeoutMs = '本地 Web UI 服务在 10 秒内未就绪。'
        errOpen      = '打开窗口失败'
        startupOffT  = '已取消随 Codex 启动'
        startupOffM  = '以后双击桌面「Chat Exporter 悬浮图标」即可手动打开。'
        startupOnT   = '已绑定 Codex 自动启动'
        startupOnM   = '下次打开 Codex 时会自动显示悬浮图标，关闭后自动退出。'
    }
    en = @{
        open         = 'Open Chat Exporter'
        themeMenu    = 'Theme'
        customTheme  = 'Custom'
        fillMenu     = 'Fill Style'
        fillGradient = 'Gradient'
        fillSolid    = 'Solid'
        pickColor1   = 'Custom Color…'
        pickColor2   = 'Custom Second Color…'
        shapeMenu    = 'Shape'
        shapeOrb     = 'Floating Orb'
        shapePill    = 'Pill Button'
        modeMenu     = 'Display Mode'
        modeAlways   = 'Always Float'
        modeCodex    = 'Follow Codex Window'
        modeGemini   = 'Follow Gemini Desktop'
        modeBoth     = 'Follow Codex or Gemini'
        agentMenu    = 'Default Agent'
        agentAll     = 'All Agents'
        langMenu     = 'Language / 语言'
        startup      = 'Launch with Codex'
        exit         = 'Quit'
        pillText     = 'Export'
        tooltip      = 'Click: Export chats | Drag: Move | Right-click: Theme, color & language'
        trayText     = 'Chat Exporter Floating Icon'
        errMissing   = 'dist/cli.js not found. Run npm run build first.'
        errStart     = 'Failed to start Chat Exporter'
        errExit      = 'Chat Exporter server exited'
        errTimeout   = 'Startup timed out'
        errTimeoutMs = 'Local Web UI did not become ready within 10 seconds.'
        errOpen      = 'Failed to open window'
        startupOffT  = 'Codex auto-launch off'
        startupOffM  = 'Double-click the desktop shortcut to launch manually.'
        startupOnT   = 'Bound to Codex'
        startupOnM   = 'The floating icon now launches and closes with Codex.'
    }
}

function S([string]$key) {
    $lang = if ($script:prefs -and $script:prefs.lang -eq 'en') { 'en' } else { 'zh' }
    return [string]$script:strings[$lang][$key]
}

function ConvertFrom-HexColor([string]$hex) {
    return [System.Windows.Media.ColorConverter]::ConvertFromString($hex)
}

function Apply-AlphaHex([string]$rrggbb, [byte]$alpha) {
    $c = ConvertFrom-HexColor $rrggbb
    return [System.Windows.Media.Color]::FromArgb($alpha, $c.R, $c.G, $c.B)
}

function Get-AutoForeground([string]$rrggbb) {
    $c = ConvertFrom-HexColor $rrggbb
    $lum = (0.299 * $c.R + 0.587 * $c.G + 0.114 * $c.B) / 255.0
    if ($lum -gt 0.62) { return '#242A36' }
    return '#F7FAFF'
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
    $theme = 'gemini'
    $fillStyle = 'gradient'
    $customColor = '#6B9BF5'
    $customColor2 = '#9A7FF0'
    $lang = 'zh'
    $shape = 'orb'
    $mode = 'always'
    $agent = 'codex'
    $bindCodex = $true
    $x = $null
    $y = $null
    if ($raw) {
        if ($raw.PSObject.Properties['theme']) {
            $tv = [string]$raw.theme
            if ($script:themes.Contains($tv) -or $tv -eq 'custom') { $theme = $tv }
        }
        if ($raw.PSObject.Properties['fillStyle'] -and (@('gradient', 'solid') -contains [string]$raw.fillStyle)) { $fillStyle = [string]$raw.fillStyle }
        if ($raw.PSObject.Properties['customColor'] -and ([string]$raw.customColor -match $script:hexRegex)) { $customColor = [string]$raw.customColor }
        if ($raw.PSObject.Properties['customColor2'] -and ([string]$raw.customColor2 -match $script:hexRegex)) { $customColor2 = [string]$raw.customColor2 }
        if ($raw.PSObject.Properties['lang'] -and (@('zh', 'en') -contains [string]$raw.lang)) { $lang = [string]$raw.lang }
        if ($raw.PSObject.Properties['shape'] -and (@('orb', 'pill') -contains [string]$raw.shape)) { $shape = [string]$raw.shape }
        if ($raw.PSObject.Properties['mode'] -and (@('always', 'codex', 'gemini', 'both') -contains [string]$raw.mode)) { $mode = [string]$raw.mode }
        if ($raw.PSObject.Properties['agent'] -and (@('codex', 'antigravity', 'gemini', 'claude-code', 'dsh', 'all') -contains [string]$raw.agent)) { $agent = [string]$raw.agent }
        if ($raw.PSObject.Properties['bindCodex'] -and ($raw.bindCodex -is [bool])) { $bindCodex = [bool]$raw.bindCodex }
        if ($raw.PSObject.Properties['x'] -and $null -ne $raw.x) { $x = [double]$raw.x }
        if ($raw.PSObject.Properties['y'] -and $null -ne $raw.y) { $y = [double]$raw.y }
    }
    return @{
        theme        = $theme
        fillStyle    = $fillStyle
        customColor  = $customColor
        customColor2 = $customColor2
        lang         = $lang
        shape        = $shape
        mode         = $mode
        agent        = $agent
        bindCodex    = $bindCodex
        x            = $x
        y            = $y
    }
}

function Save-Prefs([hashtable]$p) {
    if (-not (Test-Path -LiteralPath $script:maceDir)) {
        New-Item -ItemType Directory -Force -Path $script:maceDir | Out-Null
    }
    $obj = [ordered]@{
        theme        = [string]$p.theme
        fillStyle    = [string]$p.fillStyle
        customColor  = [string]$p.customColor
        customColor2 = [string]$p.customColor2
        lang         = [string]$p.lang
        shape        = [string]$p.shape
        mode         = [string]$p.mode
        agent        = [string]$p.agent
        bindCodex    = [bool]$p.bindCodex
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
$script:recoveryCountdown = @()
$script:codexAbsentTicks = 0

# Liquid Glass WPF layout with Fresnel diagonal rim, upper lens sheen, and soft lower caustic bounce.
$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Chat Exporter"
        Width="86" Height="86"
        WindowStyle="None"
        AllowsTransparency="True"
        Background="Transparent"
        Topmost="True"
        ShowInTaskbar="False"
        ResizeMode="NoResize"
        Cursor="Hand">
  <Grid Background="Transparent">
    <Border x:Name="PillBorder"
            Width="56" Height="56"
            CornerRadius="28"
            BorderThickness="1.35"
            HorizontalAlignment="Center"
            VerticalAlignment="Center"
            RenderTransformOrigin="0.5,0.5">
      <Border.RenderTransform>
        <ScaleTransform x:Name="HoverScale" ScaleX="1" ScaleY="1"/>
      </Border.RenderTransform>
      <Border.BorderBrush>
        <LinearGradientBrush StartPoint="0,0" EndPoint="1,1">
          <GradientStop Color="#C4FFFFFF" Offset="0.0"/>
          <GradientStop Color="#30FFFFFF" Offset="0.48"/>
          <GradientStop Color="#72FFFFFF" Offset="1.0"/>
        </LinearGradientBrush>
      </Border.BorderBrush>
      <Border.Effect>
        <DropShadowEffect x:Name="GlowEffect" BlurRadius="18" ShadowDepth="3" Opacity="0.34" Color="#4E5D8C"/>
      </Border.Effect>
      <Grid ClipToBounds="True">
        <Border x:Name="SheenBorder" CornerRadius="27" IsHitTestVisible="False" Margin="2,1,2,22" Opacity="0.85">
          <Border.Background>
            <LinearGradientBrush StartPoint="0.5,0" EndPoint="0.5,1">
              <GradientStop Color="#5CFFFFFF" Offset="0.0"/>
              <GradientStop Color="#18FFFFFF" Offset="0.55"/>
              <GradientStop Color="#00FFFFFF" Offset="1.0"/>
            </LinearGradientBrush>
          </Border.Background>
        </Border>
        <Border x:Name="CausticBorder" CornerRadius="27" IsHitTestVisible="False" Margin="8,30,8,2" Opacity="0.55">
          <Border.Background>
            <LinearGradientBrush StartPoint="0.5,1" EndPoint="0.5,0">
              <GradientStop Color="#44FFFFFF" Offset="0.0"/>
              <GradientStop Color="#00FFFFFF" Offset="1.0"/>
            </LinearGradientBrush>
          </Border.Background>
        </Border>
        <StackPanel Orientation="Horizontal" HorizontalAlignment="Center" VerticalAlignment="Center">
          <Viewbox Width="23" Height="23" Stretch="Uniform">
            <Canvas Width="24" Height="24">
              <Path x:Name="IconBubble" Stroke="#F8FAFF" StrokeThickness="1.85" StrokeLineJoin="Round" StrokeStartLineCap="Round" StrokeEndLineCap="Round"
                    Data="M21 14a3 3 0 0 1-3 3H9l-4 3v-3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3z"/>
              <Path x:Name="IconArrow" Stroke="#F8FAFF" StrokeThickness="1.85" StrokeLineJoin="Round" StrokeStartLineCap="Round" StrokeEndLineCap="Round"
                    Data="M12 7v6 M9.5 10.5 L12 13 L14.5 10.5"/>
            </Canvas>
          </Viewbox>
          <TextBlock x:Name="PillLabel" Text="导出" FontSize="13.5" FontWeight="SemiBold"
                     Margin="7,0,0,0" VerticalAlignment="Center" Visibility="Collapsed"
                     Foreground="#F8FAFF"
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
$script:causticBorder = $script:window.FindName('CausticBorder')
$script:hoverScale = $script:window.FindName('HoverScale')
$script:glowEffect = $script:window.FindName('GlowEffect')
$script:iconBubble = $script:window.FindName('IconBubble')
$script:iconArrow = $script:window.FindName('IconArrow')
$script:pillLabel = $script:window.FindName('PillLabel')

function Apply-VisualState {
    $themeId = [string]$script:prefs.theme
    $isSolid = ($script:prefs.fillStyle -eq 'solid')

    if ($themeId -eq 'custom') {
        $c1Hex = [string]$script:prefs.customColor
        $c2Hex = [string]$script:prefs.customColor2
        if ($isSolid) {
            $script:pillBorder.Background = New-Object System.Windows.Media.SolidColorBrush((Apply-AlphaHex $c1Hex 0xCC))
        } else {
            $grad = New-Object System.Windows.Media.LinearGradientBrush
            $grad.StartPoint = New-Object System.Windows.Point(0, 0)
            $grad.EndPoint = New-Object System.Windows.Point(1, 1)
            $grad.GradientStops.Add((New-Object System.Windows.Media.GradientStop((Apply-AlphaHex $c1Hex 0xC6), 0.0)))
            $grad.GradientStops.Add((New-Object System.Windows.Media.GradientStop((Apply-AlphaHex $c2Hex 0xC6), 1.0)))
            $script:pillBorder.Background = $grad
        }
        $fgHex = Get-AutoForeground $c1Hex
        $script:glowEffect.Color = ConvertFrom-HexColor $c1Hex
    } else {
        $t = $script:themes[$themeId]
        if (-not $t) { $t = $script:themes['gemini'] }
        if ($isSolid) {
            $script:pillBorder.Background = New-Object System.Windows.Media.SolidColorBrush((ConvertFrom-HexColor $t.Solid))
        } else {
            $grad = New-Object System.Windows.Media.LinearGradientBrush
            $grad.StartPoint = New-Object System.Windows.Point(0, 0)
            $grad.EndPoint = New-Object System.Windows.Point(1, 1)
            $stops = $t.Stops
            $lastIdx = [Math]::Max(1, $stops.Count - 1)
            for ($i = 0; $i -lt $stops.Count; $i++) {
                $offset = [double]$i / [double]$lastIdx
                $grad.GradientStops.Add((New-Object System.Windows.Media.GradientStop((ConvertFrom-HexColor $stops[$i]), $offset)))
            }
            $script:pillBorder.Background = $grad
        }
        $fgHex = $t.Fg
        $script:glowEffect.Color = ConvertFrom-HexColor $t.Glow
    }

    $fgBrush = New-Object System.Windows.Media.SolidColorBrush((ConvertFrom-HexColor $fgHex))
    $script:iconBubble.Stroke = $fgBrush
    $script:iconArrow.Stroke = $fgBrush
    $script:pillLabel.Foreground = $fgBrush
    $script:pillLabel.Text = S 'pillText'
    $script:pillBorder.ToolTip = S 'tooltip'
    if ($script:trayIcon) {
        $script:trayIcon.Text = S 'trayText'
    }

    if ($script:prefs.shape -eq 'pill') {
        $script:window.Width = 148
        $script:window.Height = 76
        $script:pillBorder.Width = 118
        $script:pillBorder.Height = 46
        $script:pillBorder.CornerRadius = New-Object System.Windows.CornerRadius(23)
        $script:sheenBorder.CornerRadius = New-Object System.Windows.CornerRadius(22)
        $script:sheenBorder.Margin = New-Object System.Windows.Thickness(2, 1, 2, 20)
        $script:causticBorder.CornerRadius = New-Object System.Windows.CornerRadius(22)
        $script:causticBorder.Margin = New-Object System.Windows.Thickness(10, 26, 10, 2)
        $script:pillLabel.Visibility = [System.Windows.Visibility]::Visible
    } else {
        $script:window.Width = 86
        $script:window.Height = 86
        $script:pillBorder.Width = 56
        $script:pillBorder.Height = 56
        $script:pillBorder.CornerRadius = New-Object System.Windows.CornerRadius(28)
        $script:sheenBorder.CornerRadius = New-Object System.Windows.CornerRadius(27)
        $script:sheenBorder.Margin = New-Object System.Windows.Thickness(2, 1, 2, 22)
        $script:causticBorder.CornerRadius = New-Object System.Windows.CornerRadius(27)
        $script:causticBorder.Margin = New-Object System.Windows.Thickness(8, 30, 8, 2)
        $script:pillLabel.Visibility = [System.Windows.Visibility]::Collapsed
    }

    Update-MenuChecks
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
    # Skip clamping if the display is asleep or transitioning to a collapsed rect.
    if ($area.Width -lt 200 -or $area.Height -lt 200) { return }
    $maxX = [Math]::Max($area.Left, $area.Right - $script:window.Width)
    $maxY = [Math]::Max($area.Top, $area.Bottom - $script:window.Height)
    $script:window.Left = [Math]::Min([Math]::Max($script:window.Left, $area.Left), $maxX)
    $script:window.Top = [Math]::Min([Math]::Max($script:window.Top, $area.Top), $maxY)
}

function Refresh-TrayIcon {
    if ($script:trayIcon) {
        try {
            $script:trayIcon.Visible = $false
            $script:trayIcon.Visible = $true
        } catch {}
    }
}

function Ensure-TopmostAndVisible {
    if ($script:exiting -or $script:window.Visibility -ne [System.Windows.Visibility]::Visible) { return }
    try {
        $script:window.WindowState = [System.Windows.WindowState]::Normal
        $script:window.Opacity = 1.0
        $script:window.Topmost = $true
        Clamp-WindowPosition
        $hwnd = (New-Object System.Windows.Interop.WindowInteropHelper($script:window)).Handle
        if ($hwnd -ne [IntPtr]::Zero) {
            [void][MaceWin32]::SetWindowPos(
                $hwnd,
                [MaceWin32]::HWND_TOPMOST,
                0, 0, 0, 0,
                ([MaceWin32]::SWP_NOMOVE -bor [MaceWin32]::SWP_NOSIZE -bor [MaceWin32]::SWP_NOACTIVATE)
            )
        }
        $script:pillBorder.InvalidateVisual()
    } catch {
        Write-FloatLog "Ensure-TopmostAndVisible error: $($_.Exception.Message)"
    }
}

function Schedule-Recovery {
    # Trigger recovery passes at ~1s and ~2.5s after sleep resume / unlock / display change.
    $script:recoveryCountdown = @(2, 5)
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
        } catch {}
        try { $script:nodeProc.Dispose() } catch {}
        $script:nodeProc = $null
    }
    $script:baseUrl = $null
    $script:uiToken = $null
}

function Show-Balloon([string]$title, [string]$text, $icon) {
    if ($script:trayIcon) {
        try { $script:trayIcon.ShowBalloonTip(3500, $title, $text, $icon) } catch {}
    }
}

function Ensure-UiServer {
    if ($script:nodeProc -and -not $script:nodeProc.HasExited -and $script:baseUrl -and $script:uiToken) {
        return $true
    }
    Stop-UiServer
    if (-not (Test-Path -LiteralPath $script:cfg.cliPath)) {
        Show-Balloon (S 'errStart') (S 'errMissing') ([System.Windows.Forms.ToolTipIcon]::Error)
        return $false
    }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $script:cfg.nodePath
    $psi.Arguments = "`"$($script:cfg.cliPath)`" ui --no-open --ready-json --theme $($script:prefs.theme) --fill $($script:prefs.fillStyle) --lang $($script:prefs.lang)"
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true

    try {
        $proc = [System.Diagnostics.Process]::Start($psi)
    } catch {
        Show-Balloon (S 'errStart') ($_.Exception.Message) ([System.Windows.Forms.ToolTipIcon]::Error)
        return $false
    }

    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    $readTask = $proc.StandardOutput.ReadLineAsync()
    while ([DateTime]::UtcNow -lt $deadline) {
        if ($readTask.Wait(200)) {
            $line = $readTask.Result
            if ($null -eq $line) { break }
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
        Show-Balloon (S 'errExit') ($(if ($errText) { $errText.Trim() } else { "Exit code $($proc.ExitCode)" })) ([System.Windows.Forms.ToolTipIcon]::Error)
        try { $proc.Dispose() } catch {}
        return $false
    }

    try { $proc.Kill() } catch {}
    try { $proc.Dispose() } catch {}
    Show-Balloon (S 'errTimeout') (S 'errTimeoutMs') ([System.Windows.Forms.ToolTipIcon]::Error)
    return $false
}

function Open-ExporterWindow {
    if (-not (Ensure-UiServer)) { return }
    $openGeminiImport = ($script:prefs.agent -eq 'gemini') -or ($script:prefs.mode -eq 'gemini')
    $agentQs = if ($openGeminiImport) {
        'agent=gemini&'
    } elseif ($script:prefs.agent -and $script:prefs.agent -ne 'all') {
        "agent=$([Uri]::EscapeDataString([string]$script:prefs.agent))&"
    } else {
        ''
    }
    $tabQs = if ($openGeminiImport) { 'tab=import&' } else { '' }
    $themeQs = "theme=$([Uri]::EscapeDataString([string]$script:prefs.theme))&"
    $fillQs = "fill=$([Uri]::EscapeDataString([string]$script:prefs.fillStyle))&"
    $langQs = "lang=$([Uri]::EscapeDataString([string]$script:prefs.lang))&"
    $url = "$($script:baseUrl)/?${agentQs}${tabQs}${themeQs}${fillQs}${langQs}token=$([Uri]::EscapeDataString($script:uiToken))"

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
        } catch {}
    }
    try {
        Start-Process -FilePath $url | Out-Null
    } catch {
        Show-Balloon (S 'errOpen') ($_.Exception.Message) ([System.Windows.Forms.ToolTipIcon]::Error)
    }
}

function Pick-CustomColor([int]$slot) {
    $dlg = New-Object System.Windows.Forms.ColorDialog
    $dlg.FullOpen = $true
    $dlg.AnyColor = $true
    $currentHex = if ($slot -eq 2) { [string]$script:prefs.customColor2 } else { [string]$script:prefs.customColor }
    try {
        $mc = ConvertFrom-HexColor $currentHex
        $dlg.Color = [System.Drawing.Color]::FromArgb($mc.R, $mc.G, $mc.B)
    } catch {}
    if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        $hex = ('#{0:X2}{1:X2}{2:X2}' -f $dlg.Color.R, $dlg.Color.G, $dlg.Color.B)
        if ($slot -eq 2) {
            $script:prefs.customColor2 = $hex
            $script:prefs.fillStyle = 'gradient'
        } else {
            $script:prefs.customColor = $hex
        }
        $script:prefs.theme = 'custom'
        Save-Prefs $script:prefs
        Apply-VisualState
    }
    $dlg.Dispose()
}

function Toggle-BindCodex {
    $script:prefs.bindCodex = -not [bool]$script:prefs.bindCodex
    Save-Prefs $script:prefs
    # Clean up legacy OS-boot startup shortcut if it still exists.
    if (Test-Path -LiteralPath $script:startupLnk) {
        Remove-Item -LiteralPath $script:startupLnk -Force -ErrorAction SilentlyContinue
    }
    if ($script:prefs.bindCodex) {
        Show-Balloon (S 'startupOnT') (S 'startupOnM') ([System.Windows.Forms.ToolTipIcon]::Info)
    } else {
        Show-Balloon (S 'startupOffT') (S 'startupOffM') ([System.Windows.Forms.ToolTipIcon]::Info)
    }
    Update-MenuChecks
}

function Set-ThemePref([string]$themeId) {
    $script:prefs.theme = $themeId
    Save-Prefs $script:prefs
    Apply-VisualState
}

function Set-FillPref([string]$fillId) {
    $script:prefs.fillStyle = $fillId
    Save-Prefs $script:prefs
    Apply-VisualState
}

function Set-LangPref([string]$langId) {
    $script:prefs.lang = $langId
    Save-Prefs $script:prefs
    Build-Menus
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
    Update-MenuChecks
}

function Set-AgentPref([string]$agentId) {
    $script:prefs.agent = $agentId
    Save-Prefs $script:prefs
    Update-MenuChecks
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

$script:trayIcon = New-Object System.Windows.Forms.NotifyIcon
if (Test-Path -LiteralPath $script:cfg.iconPath) {
    try { $script:trayIcon.Icon = New-Object System.Drawing.Icon($script:cfg.iconPath) }
    catch { $script:trayIcon.Icon = [System.Drawing.SystemIcons]::Application }
} else {
    $script:trayIcon.Icon = [System.Drawing.SystemIcons]::Application
}
$script:trayIcon.Visible = $true
$script:trayIcon.Add_MouseClick({
    param($s, $e)
    if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Open-ExporterWindow }
})

function Build-Menus {
    $isEn = ($script:prefs.lang -eq 'en')

    # Tray context menu
    $tm = New-Object System.Windows.Forms.ContextMenuStrip
    $tOpen = $tm.Items.Add((S 'open'))
    $tOpen.Add_Click({ Open-ExporterWindow })
    $tm.Items.Add('-') | Out-Null

    $tTheme = New-Object System.Windows.Forms.ToolStripMenuItem((S 'themeMenu'))
    $script:trayThemeItems = @{}
    foreach ($kv in $script:themes.GetEnumerator()) {
        $key = [string]$kv.Key
        $label = if ($isEn) { [string]$kv.Value.LabelEn } else { [string]$kv.Value.LabelZh }
        $mi = New-Object System.Windows.Forms.ToolStripMenuItem($label)
        $mi.Tag = $key
        $mi.Add_Click({ param($s, $e) Set-ThemePref ([string]$s.Tag) })
        [void]$tTheme.DropDownItems.Add($mi)
        $script:trayThemeItems[$key] = $mi
    }
    $tCustom = New-Object System.Windows.Forms.ToolStripMenuItem((S 'customTheme'))
    $tCustom.Add_Click({ Set-ThemePref 'custom' })
    [void]$tTheme.DropDownItems.Add($tCustom)
    $script:trayThemeItems['custom'] = $tCustom
    $tTheme.DropDownItems.Add('-') | Out-Null
    $tPick1 = New-Object System.Windows.Forms.ToolStripMenuItem((S 'pickColor1'))
    $tPick1.Add_Click({ Pick-CustomColor 1 })
    [void]$tTheme.DropDownItems.Add($tPick1)
    $tPick2 = New-Object System.Windows.Forms.ToolStripMenuItem((S 'pickColor2'))
    $tPick2.Add_Click({ Pick-CustomColor 2 })
    [void]$tTheme.DropDownItems.Add($tPick2)
    [void]$tm.Items.Add($tTheme)

    $tFill = New-Object System.Windows.Forms.ToolStripMenuItem((S 'fillMenu'))
    $script:trayFillGrad = New-Object System.Windows.Forms.ToolStripMenuItem((S 'fillGradient'))
    $script:trayFillGrad.Add_Click({ Set-FillPref 'gradient' })
    $script:trayFillSolid = New-Object System.Windows.Forms.ToolStripMenuItem((S 'fillSolid'))
    $script:trayFillSolid.Add_Click({ Set-FillPref 'solid' })
    [void]$tFill.DropDownItems.Add($script:trayFillGrad)
    [void]$tFill.DropDownItems.Add($script:trayFillSolid)
    [void]$tm.Items.Add($tFill)

    $tShape = New-Object System.Windows.Forms.ToolStripMenuItem((S 'shapeMenu'))
    $script:trayShapeOrb = New-Object System.Windows.Forms.ToolStripMenuItem((S 'shapeOrb'))
    $script:trayShapeOrb.Add_Click({ Set-ShapePref 'orb' })
    $script:trayShapePill = New-Object System.Windows.Forms.ToolStripMenuItem((S 'shapePill'))
    $script:trayShapePill.Add_Click({ Set-ShapePref 'pill' })
    [void]$tShape.DropDownItems.Add($script:trayShapeOrb)
    [void]$tShape.DropDownItems.Add($script:trayShapePill)
    [void]$tm.Items.Add($tShape)

    $tMode = New-Object System.Windows.Forms.ToolStripMenuItem((S 'modeMenu'))
    $script:trayModeAlways = New-Object System.Windows.Forms.ToolStripMenuItem((S 'modeAlways'))
    $script:trayModeAlways.Add_Click({ Set-ModePref 'always' })
    $script:trayModeCodex = New-Object System.Windows.Forms.ToolStripMenuItem((S 'modeCodex'))
    $script:trayModeCodex.Add_Click({ Set-ModePref 'codex' })
    $script:trayModeGemini = New-Object System.Windows.Forms.ToolStripMenuItem((S 'modeGemini'))
    $script:trayModeGemini.Add_Click({ Set-ModePref 'gemini' })
    $script:trayModeBoth = New-Object System.Windows.Forms.ToolStripMenuItem((S 'modeBoth'))
    $script:trayModeBoth.Add_Click({ Set-ModePref 'both' })
    [void]$tMode.DropDownItems.Add($script:trayModeAlways)
    [void]$tMode.DropDownItems.Add($script:trayModeCodex)
    [void]$tMode.DropDownItems.Add($script:trayModeGemini)
    [void]$tMode.DropDownItems.Add($script:trayModeBoth)
    [void]$tm.Items.Add($tMode)

    $tAgent = New-Object System.Windows.Forms.ToolStripMenuItem((S 'agentMenu'))
    $script:trayAgentItems = @{}
    foreach ($pair in @(@('codex', 'Codex'), @('antigravity', 'Antigravity'), @('gemini', 'Gemini Desktop'), @('all', (S 'agentAll')))) {
        $mi = New-Object System.Windows.Forms.ToolStripMenuItem($pair[1])
        $mi.Tag = $pair[0]
        $mi.Add_Click({ param($s, $e) Set-AgentPref ([string]$s.Tag) })
        [void]$tAgent.DropDownItems.Add($mi)
        $script:trayAgentItems[$pair[0]] = $mi
    }
    [void]$tm.Items.Add($tAgent)

    $tLang = New-Object System.Windows.Forms.ToolStripMenuItem((S 'langMenu'))
    $script:trayLangZh = New-Object System.Windows.Forms.ToolStripMenuItem('简体中文')
    $script:trayLangZh.Add_Click({ Set-LangPref 'zh' })
    $script:trayLangEn = New-Object System.Windows.Forms.ToolStripMenuItem('English')
    $script:trayLangEn.Add_Click({ Set-LangPref 'en' })
    [void]$tLang.DropDownItems.Add($script:trayLangZh)
    [void]$tLang.DropDownItems.Add($script:trayLangEn)
    [void]$tm.Items.Add($tLang)

    $script:trayStartupItem = New-Object System.Windows.Forms.ToolStripMenuItem((S 'startup'))
    $script:trayStartupItem.Add_Click({ Toggle-BindCodex })
    [void]$tm.Items.Add($script:trayStartupItem)

    $tm.Items.Add('-') | Out-Null
    $tExit = $tm.Items.Add((S 'exit'))
    $tExit.Add_Click({ Exit-FloatingApp })
    $script:trayIcon.ContextMenuStrip = $tm

    # WPF right-click menu on the orb itself
    $wm = New-Object System.Windows.Controls.ContextMenu
    $wOpen = New-Object System.Windows.Controls.MenuItem
    $wOpen.Header = S 'open'
    $wOpen.Add_Click({ Open-ExporterWindow })
    [void]$wm.Items.Add($wOpen)
    [void]$wm.Items.Add((New-Object System.Windows.Controls.Separator))

    $wTheme = New-Object System.Windows.Controls.MenuItem
    $wTheme.Header = S 'themeMenu'
    $script:wpfThemeItems = @{}
    foreach ($kv in $script:themes.GetEnumerator()) {
        $key = [string]$kv.Key
        $label = if ($isEn) { [string]$kv.Value.LabelEn } else { [string]$kv.Value.LabelZh }
        $mi = New-Object System.Windows.Controls.MenuItem
        $mi.Header = $label
        $mi.Tag = $key
        $mi.Add_Click({ param($s, $e) Set-ThemePref ([string]$s.Tag) })
        [void]$wTheme.Items.Add($mi)
        $script:wpfThemeItems[$key] = $mi
    }
    $wCustom = New-Object System.Windows.Controls.MenuItem
    $wCustom.Header = S 'customTheme'
    $wCustom.Add_Click({ Set-ThemePref 'custom' })
    [void]$wTheme.Items.Add($wCustom)
    $script:wpfThemeItems['custom'] = $wCustom
    [void]$wTheme.Items.Add((New-Object System.Windows.Controls.Separator))
    $wPick1 = New-Object System.Windows.Controls.MenuItem
    $wPick1.Header = S 'pickColor1'
    $wPick1.Add_Click({ Pick-CustomColor 1 })
    [void]$wTheme.Items.Add($wPick1)
    $wPick2 = New-Object System.Windows.Controls.MenuItem
    $wPick2.Header = S 'pickColor2'
    $wPick2.Add_Click({ Pick-CustomColor 2 })
    [void]$wTheme.Items.Add($wPick2)
    [void]$wm.Items.Add($wTheme)

    $wFill = New-Object System.Windows.Controls.MenuItem
    $wFill.Header = S 'fillMenu'
    $script:wpfFillGrad = New-Object System.Windows.Controls.MenuItem
    $script:wpfFillGrad.Header = S 'fillGradient'
    $script:wpfFillGrad.Add_Click({ Set-FillPref 'gradient' })
    $script:wpfFillSolid = New-Object System.Windows.Controls.MenuItem
    $script:wpfFillSolid.Header = S 'fillSolid'
    $script:wpfFillSolid.Add_Click({ Set-FillPref 'solid' })
    [void]$wFill.Items.Add($script:wpfFillGrad)
    [void]$wFill.Items.Add($script:wpfFillSolid)
    [void]$wm.Items.Add($wFill)

    $wShape = New-Object System.Windows.Controls.MenuItem
    $wShape.Header = S 'shapeMenu'
    $script:wpfShapeOrb = New-Object System.Windows.Controls.MenuItem
    $script:wpfShapeOrb.Header = S 'shapeOrb'
    $script:wpfShapeOrb.Add_Click({ Set-ShapePref 'orb' })
    $script:wpfShapePill = New-Object System.Windows.Controls.MenuItem
    $script:wpfShapePill.Header = S 'shapePill'
    $script:wpfShapePill.Add_Click({ Set-ShapePref 'pill' })
    [void]$wShape.Items.Add($script:wpfShapeOrb)
    [void]$wShape.Items.Add($script:wpfShapePill)
    [void]$wm.Items.Add($wShape)

    $wMode = New-Object System.Windows.Controls.MenuItem
    $wMode.Header = S 'modeMenu'
    $script:wpfModeAlways = New-Object System.Windows.Controls.MenuItem
    $script:wpfModeAlways.Header = S 'modeAlways'
    $script:wpfModeAlways.Add_Click({ Set-ModePref 'always' })
    $script:wpfModeCodex = New-Object System.Windows.Controls.MenuItem
    $script:wpfModeCodex.Header = S 'modeCodex'
    $script:wpfModeCodex.Add_Click({ Set-ModePref 'codex' })
    $script:wpfModeGemini = New-Object System.Windows.Controls.MenuItem
    $script:wpfModeGemini.Header = S 'modeGemini'
    $script:wpfModeGemini.Add_Click({ Set-ModePref 'gemini' })
    $script:wpfModeBoth = New-Object System.Windows.Controls.MenuItem
    $script:wpfModeBoth.Header = S 'modeBoth'
    $script:wpfModeBoth.Add_Click({ Set-ModePref 'both' })
    [void]$wMode.Items.Add($script:wpfModeAlways)
    [void]$wMode.Items.Add($script:wpfModeCodex)
    [void]$wMode.Items.Add($script:wpfModeGemini)
    [void]$wMode.Items.Add($script:wpfModeBoth)
    [void]$wm.Items.Add($wMode)

    $wAgent = New-Object System.Windows.Controls.MenuItem
    $wAgent.Header = S 'agentMenu'
    $script:wpfAgentItems = @{}
    foreach ($pair in @(@('codex', 'Codex'), @('antigravity', 'Antigravity'), @('gemini', 'Gemini Desktop'), @('all', (S 'agentAll')))) {
        $mi = New-Object System.Windows.Controls.MenuItem
        $mi.Header = $pair[1]
        $mi.Tag = $pair[0]
        $mi.Add_Click({ param($s, $e) Set-AgentPref ([string]$s.Tag) })
        [void]$wAgent.Items.Add($mi)
        $script:wpfAgentItems[$pair[0]] = $mi
    }
    [void]$wm.Items.Add($wAgent)

    $wLang = New-Object System.Windows.Controls.MenuItem
    $wLang.Header = S 'langMenu'
    $script:wpfLangZh = New-Object System.Windows.Controls.MenuItem
    $script:wpfLangZh.Header = '简体中文'
    $script:wpfLangZh.Add_Click({ Set-LangPref 'zh' })
    $script:wpfLangEn = New-Object System.Windows.Controls.MenuItem
    $script:wpfLangEn.Header = 'English'
    $script:wpfLangEn.Add_Click({ Set-LangPref 'en' })
    [void]$wLang.Items.Add($script:wpfLangZh)
    [void]$wLang.Items.Add($script:wpfLangEn)
    [void]$wm.Items.Add($wLang)

    $script:wpfStartupItem = New-Object System.Windows.Controls.MenuItem
    $script:wpfStartupItem.Header = S 'startup'
    $script:wpfStartupItem.Add_Click({ Toggle-BindCodex })
    [void]$wm.Items.Add($script:wpfStartupItem)

    [void]$wm.Items.Add((New-Object System.Windows.Controls.Separator))
    $wExit = New-Object System.Windows.Controls.MenuItem
    $wExit.Header = S 'exit'
    $wExit.Add_Click({ Exit-FloatingApp })
    [void]$wm.Items.Add($wExit)
    $script:pillBorder.ContextMenu = $wm
}

function Update-MenuChecks {
    foreach ($k in $script:trayThemeItems.Keys) {
        $script:trayThemeItems[$k].Checked = ($script:prefs.theme -eq $k)
        if ($script:wpfThemeItems.ContainsKey($k)) { $script:wpfThemeItems[$k].IsChecked = ($script:prefs.theme -eq $k) }
    }
    $script:trayFillGrad.Checked = ($script:prefs.fillStyle -eq 'gradient')
    $script:trayFillSolid.Checked = ($script:prefs.fillStyle -eq 'solid')
    $script:wpfFillGrad.IsChecked = ($script:prefs.fillStyle -eq 'gradient')
    $script:wpfFillSolid.IsChecked = ($script:prefs.fillStyle -eq 'solid')

    $script:trayShapeOrb.Checked = ($script:prefs.shape -eq 'orb')
    $script:trayShapePill.Checked = ($script:prefs.shape -eq 'pill')
    $script:wpfShapeOrb.IsChecked = ($script:prefs.shape -eq 'orb')
    $script:wpfShapePill.IsChecked = ($script:prefs.shape -eq 'pill')

    $script:trayModeAlways.Checked = ($script:prefs.mode -eq 'always')
    $script:trayModeCodex.Checked = ($script:prefs.mode -eq 'codex')
    $script:trayModeGemini.Checked = ($script:prefs.mode -eq 'gemini')
    $script:trayModeBoth.Checked = ($script:prefs.mode -eq 'both')
    $script:wpfModeAlways.IsChecked = ($script:prefs.mode -eq 'always')
    $script:wpfModeCodex.IsChecked = ($script:prefs.mode -eq 'codex')
    $script:wpfModeGemini.IsChecked = ($script:prefs.mode -eq 'gemini')
    $script:wpfModeBoth.IsChecked = ($script:prefs.mode -eq 'both')

    foreach ($k in @('codex', 'antigravity', 'gemini', 'all')) {
        if ($script:trayAgentItems.ContainsKey($k)) { $script:trayAgentItems[$k].Checked = ($script:prefs.agent -eq $k) }
        if ($script:wpfAgentItems.ContainsKey($k)) { $script:wpfAgentItems[$k].IsChecked = ($script:prefs.agent -eq $k) }
    }

    $script:trayLangZh.Checked = ($script:prefs.lang -eq 'zh')
    $script:trayLangEn.Checked = ($script:prefs.lang -eq 'en')
    $script:wpfLangZh.IsChecked = ($script:prefs.lang -eq 'zh')
    $script:wpfLangEn.IsChecked = ($script:prefs.lang -eq 'en')

    $bindOn = [bool]$script:prefs.bindCodex
    $script:trayStartupItem.Checked = $bindOn
    $script:wpfStartupItem.IsChecked = $bindOn
}

function Test-CodexRunning {
    $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object {
        $_.ProcessName -in @('Codex', 'ChatGPT', 'codex') -or $_.MainWindowTitle -match 'Codex'
    }
    return [bool]($procs | Select-Object -First 1)
}

function Test-GeminiRunning {
    $procs = Get-Process -Name 'Gemini' -ErrorAction SilentlyContinue
    return [bool]($procs | Select-Object -First 1)
}

function Test-TargetAppRunning {
    $m = [string]$script:prefs.mode
    if ($m -eq 'gemini') { return (Test-GeminiRunning) }
    if ($m -eq 'both') { return ((Test-CodexRunning) -or (Test-GeminiRunning)) }
    return (Test-CodexRunning)
}

function Find-WindowRectForProcs($procs) {
    foreach ($p in $procs) {
        $h = $p.MainWindowHandle
        if (-not [MaceWin32]::IsWindowVisible($h)) { continue }
        if ([MaceWin32]::IsIconic($h)) { continue }
        $rect = New-Object MaceWin32+RECT
        if ([MaceWin32]::GetWindowRect($h, [ref]$rect)) {
            $w = $rect.Right - $rect.Left
            $ht = $rect.Bottom - $rect.Top
            if ($w -ge 300 -and $ht -ge 200) { return $rect }
        }
    }
    return $null
}

function Find-CodexWindowRect {
    $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object {
        ($_.ProcessName -in @('Codex', 'ChatGPT') -or $_.MainWindowTitle -match 'Codex') -and $_.MainWindowHandle -ne [IntPtr]::Zero
    }
    return (Find-WindowRectForProcs $procs)
}

function Find-GeminiWindowRect {
    $procs = Get-Process -Name 'Gemini' -ErrorAction SilentlyContinue | Where-Object {
        $_.MainWindowHandle -ne [IntPtr]::Zero
    }
    return (Find-WindowRectForProcs $procs)
}

function Find-TargetWindowRect {
    $m = [string]$script:prefs.mode
    if ($m -eq 'codex') { return (Find-CodexWindowRect) }
    if ($m -eq 'gemini') { return (Find-GeminiWindowRect) }
    if ($m -eq 'both') {
        $fg = [MaceWin32]::GetForegroundWindow()
        if ($fg -ne [IntPtr]::Zero) {
            $fgPid = [uint32]0
            [void][MaceWin32]::GetWindowThreadProcessId($fg, [ref]$fgPid)
            $fgProc = Get-Process -Id $fgPid -ErrorAction SilentlyContinue
            if ($fgProc) {
                if ($fgProc.ProcessName -eq 'Gemini') {
                    $gr = Find-GeminiWindowRect
                    if ($gr) { return $gr }
                } elseif ($fgProc.ProcessName -in @('Codex', 'ChatGPT') -or $fgProc.MainWindowTitle -match 'Codex') {
                    $cr = Find-CodexWindowRect
                    if ($cr) { return $cr }
                }
            }
        }
        $c = Find-CodexWindowRect
        if ($c) { return $c }
        return (Find-GeminiWindowRect)
    }
    return $null
}

function Sync-CodexWindowPosition {
    if ($script:isDragging) { return }
    if ($script:prefs.mode -eq 'always') {
        if ($script:window.Visibility -ne [System.Windows.Visibility]::Visible) {
            $script:window.Visibility = [System.Windows.Visibility]::Visible
            Ensure-TopmostAndVisible
        }
        return
    }
    $rect = Find-TargetWindowRect
    if (-not $rect) {
        if ($script:window.Visibility -ne [System.Windows.Visibility]::Hidden) {
            $script:window.Visibility = [System.Windows.Visibility]::Hidden
        }
        return
    }
    if ($null -ne $script:prefs.x -and $null -ne $script:prefs.y) {
        # Respect the user's dragged position instead of snapping back on every tick.
        if ([Math]::Abs($script:window.Left - [double]$script:prefs.x) -gt 1) {
            $script:window.Left = [double]$script:prefs.x
        }
        if ([Math]::Abs($script:window.Top - [double]$script:prefs.y) -gt 1) {
            $script:window.Top = [double]$script:prefs.y
        }
    } else {
        $dpi = Get-DpiScale
        $dipRight = $rect.Right / $dpi.X
        $dipTop = $rect.Top / $dpi.Y
        $dipBottom = $rect.Bottom / $dpi.Y
        $script:window.Left = $dipRight - $script:window.Width - 18
        $script:window.Top = $dipTop + (($dipBottom - $dipTop) * 0.62) - ($script:window.Height / 2)
    }
    Clamp-WindowPosition
    if ($script:window.Visibility -ne [System.Windows.Visibility]::Visible) {
        $script:window.Visibility = [System.Windows.Visibility]::Visible
        Ensure-TopmostAndVisible
    }
}

# Subtle Liquid Glass hover lift
$animDuration = New-Object System.Windows.Duration([TimeSpan]::FromMilliseconds(130))
$script:pillBorder.Add_MouseEnter({
    $a = New-Object System.Windows.Media.Animation.DoubleAnimation(1.06, $animDuration)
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

# Lightweight prefs watcher, Codex dock polling, Z-order heartbeat, and sleep recovery
$script:pollTick = 0
$script:pollTimer = New-Object System.Windows.Threading.DispatcherTimer
$script:pollTimer.Interval = [TimeSpan]::FromMilliseconds(500)
$script:pollTimer.Add_Tick({
    try {
        $script:pollTick++

        # Process pending post-sleep / unlock / display-change recovery passes.
        if ($script:recoveryCountdown.Count -gt 0) {
            $remaining = @()
            $fireNow = $false
            foreach ($cnt in $script:recoveryCountdown) {
                $next = $cnt - 1
                if ($next -le 0) { $fireNow = $true } else { $remaining += $next }
            }
            $script:recoveryCountdown = $remaining
            if ($fireNow) {
                Refresh-TrayIcon
                if ($script:prefs.mode -ne 'always') { Sync-CodexWindowPosition }
                Ensure-TopmostAndVisible
            }
        }

        if ($script:prefs.mode -ne 'always') { Sync-CodexWindowPosition }

        # Periodically re-assert HWND_TOPMOST so long idle sessions never bury the orb.
        if (($script:pollTick % 10) -eq 0 -and -not $script:isDragging -and $script:window.Visibility -eq [System.Windows.Visibility]::Visible) {
            Ensure-TopmostAndVisible
        }

        # When auto-launched by Codex MCP, exit cleanly ~15s after target host app exits.
        if ($script:codexBound -and [bool]$script:prefs.bindCodex -and ($script:pollTick % 2) -eq 0) {
            if (Test-TargetAppRunning) {
                $script:codexAbsentTicks = 0
            } else {
                $script:codexAbsentTicks++
                if ($script:codexAbsentTicks -ge 15) {
                    Write-FloatLog 'Codex closed; exiting codex-bound floating icon.'
                    Exit-FloatingApp
                    return
                }
            }
        }

        if (($script:pollTick % 3) -eq 0 -and (Test-Path -LiteralPath $script:prefsPath)) {
            $mt = (Get-Item -LiteralPath $script:prefsPath).LastWriteTimeUtc
            if ($mt -gt $script:lastPrefsMtime) {
                $script:lastPrefsMtime = $mt
                $newPrefs = Load-Prefs
                $langChanged = ($newPrefs.lang -ne $script:prefs.lang)
                $changed = $langChanged -or ($newPrefs.theme -ne $script:prefs.theme) -or ($newPrefs.fillStyle -ne $script:prefs.fillStyle) -or ($newPrefs.customColor -ne $script:prefs.customColor) -or ($newPrefs.customColor2 -ne $script:prefs.customColor2) -or ($newPrefs.shape -ne $script:prefs.shape) -or ($newPrefs.mode -ne $script:prefs.mode) -or ($newPrefs.agent -ne $script:prefs.agent) -or ($newPrefs.bindCodex -ne $script:prefs.bindCodex)
                $script:prefs = $newPrefs
                if ($changed) {
                    if ($langChanged) { Build-Menus }
                    Apply-VisualState
                    if ($script:prefs.mode -ne 'always') { Sync-CodexWindowPosition }
                    else { $script:window.Visibility = [System.Windows.Visibility]::Visible; Ensure-TopmostAndVisible }
                }
            }
        }
    } catch {
        Write-FloatLog "Timer tick error: $($_.Exception.Message)"
    }
})

# Subscribe to Windows sleep resume, lock/unlock, and display-change events.
$script:powerHandler = [Microsoft.Win32.PowerModeChangedEventHandler]{
    param($s, $e)
    if ($e.Mode -eq [Microsoft.Win32.PowerModes]::Resume) {
        try { $null = $script:window.Dispatcher.BeginInvoke([Action]{ Write-FloatLog 'Power resume recovery'; Schedule-Recovery }) } catch {}
    }
}
$script:sessionHandler = [Microsoft.Win32.SessionSwitchEventHandler]{
    param($s, $e)
    if ($e.Reason -eq [Microsoft.Win32.SessionSwitchReason]::SessionUnlock) {
        try { $null = $script:window.Dispatcher.BeginInvoke([Action]{ Write-FloatLog 'Session unlock recovery'; Schedule-Recovery }) } catch {}
    }
}
$script:displayHandler = [EventHandler]{
    param($s, $e)
    try { $null = $script:window.Dispatcher.BeginInvoke([Action]{ Write-FloatLog 'Display change recovery'; Schedule-Recovery }) } catch {}
}

[Microsoft.Win32.SystemEvents]::add_PowerModeChanged($script:powerHandler)
[Microsoft.Win32.SystemEvents]::add_SessionSwitch($script:sessionHandler)
[Microsoft.Win32.SystemEvents]::add_DisplaySettingsChanged($script:displayHandler)

$script:window.Add_Closed({
    Stop-UiServer
    if ($script:trayIcon) {
        $script:trayIcon.Visible = $false
        try { $script:trayIcon.Dispose() } catch {}
        $script:trayIcon = $null
    }
})

Build-Menus
Apply-VisualState
Set-InitialPosition
if ($script:prefs.mode -ne 'always') { Sync-CodexWindowPosition }
$script:pollTimer.Start()

try {
    [void]$script:window.ShowDialog()
} catch {
    Write-FloatLog "ShowDialog fatal error: $($_.Exception.Message)"
    throw
} finally {
    try { [Microsoft.Win32.SystemEvents]::remove_PowerModeChanged($script:powerHandler) } catch {}
    try { [Microsoft.Win32.SystemEvents]::remove_SessionSwitch($script:sessionHandler) } catch {}
    try { [Microsoft.Win32.SystemEvents]::remove_DisplaySettingsChanged($script:displayHandler) } catch {}
    Stop-UiServer
    if ($script:trayIcon) {
        $script:trayIcon.Visible = $false
        try { $script:trayIcon.Dispose() } catch {}
    }
    try { $script:mutex.ReleaseMutex() } catch {}
    try { $script:mutex.Dispose() } catch {}
}
