import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliEntry = path.join(repoRoot, 'dist', 'cli.js');
if (!fs.existsSync(cliEntry)) {
  throw new Error(`Missing "${cliEntry}". Run "npm run build" first.`);
}

const noLaunch = process.argv.includes('--no-launch');
const maceDir = path.join(os.homedir(), '.mace');
fs.mkdirSync(maceDir, { recursive: true });

const iconPath = path.join(maceDir, 'exporter.ico');
const configPath = path.join(maceDir, 'launcher-config.json');

function writeConfig() {
  const cfg = {
    nodePath: process.execPath,
    cliPath: cliEntry,
    repoRoot,
    iconPath,
  };
  fs.writeFileSync(configPath, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
}

function generateWindowsIco(targetIcoPath) {
  // Render a crisp 64x64 rounded indigo icon with chat bubble + export arrow via System.Drawing.
  const psScript = [
    'Add-Type -AssemblyName System.Drawing',
    '$size = 64',
    '$bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)',
    '$g = [System.Drawing.Graphics]::FromImage($bmp)',
    '$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias',
    '$g.Clear([System.Drawing.Color]::Transparent)',
    '$bgRect = New-Object System.Drawing.Rectangle(3, 3, 58, 58)',
    '$bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($bgRect, [System.Drawing.Color]::FromArgb(228,107,155,245), [System.Drawing.Color]::FromArgb(228,154,127,240), 45)',
    '$g.FillEllipse($bgBrush, $bgRect)',
    '$ringPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(200,255,255,255), 2.5)',
    '$g.DrawEllipse($ringPen, 4, 4, 56, 56)',
    '$fgPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255,248,250,255), 3.1)',
    '$fgPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round',
    '$fgPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round',
    '$fgPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round',
    '$pts = [System.Drawing.PointF[]]@((New-Object System.Drawing.PointF(18,19)),(New-Object System.Drawing.PointF(46,19)),(New-Object System.Drawing.PointF(46,38)),(New-Object System.Drawing.PointF(29,38)),(New-Object System.Drawing.PointF(21,45)),(New-Object System.Drawing.PointF(21,38)),(New-Object System.Drawing.PointF(18,38)))',
    '$g.DrawPolygon($fgPen, $pts)',
    '$g.DrawLine($fgPen, 32, 24, 32, 33)',
    '$g.DrawLine($fgPen, 27.5, 29, 32, 33.5)',
    '$g.DrawLine($fgPen, 36.5, 29, 32, 33.5)',
    '$ms = New-Object System.IO.MemoryStream',
    '$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)',
    '$pngBytes = $ms.ToArray()',
    '$fs = [System.IO.File]::Create($env:MACE_ICO_OUT)',
    '$bw = New-Object System.IO.BinaryWriter($fs)',
    '$bw.Write([UInt16]0)',
    '$bw.Write([UInt16]1)',
    '$bw.Write([UInt16]1)',
    '$bw.Write([byte]64)',
    '$bw.Write([byte]64)',
    '$bw.Write([byte]0)',
    '$bw.Write([byte]0)',
    '$bw.Write([UInt16]1)',
    '$bw.Write([UInt16]32)',
    '$bw.Write([UInt32]$pngBytes.Length)',
    '$bw.Write([UInt32]22)',
    '$bw.Write($pngBytes)',
    '$bw.Dispose()',
    '$fs.Dispose()',
    '$ms.Dispose()',
    '$fgPen.Dispose()',
    '$ringPen.Dispose()',
    '$bgBrush.Dispose()',
    '$g.Dispose()',
    '$bmp.Dispose()',
  ].join('; ');

  const res = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    {
      env: { ...process.env, MACE_ICO_OUT: targetIcoPath },
      encoding: 'utf8',
      windowsHide: true,
    },
  );
  if (res.status !== 0) {
    process.stderr.write(`[warn] Could not render exporter.ico: ${res.stderr}\n`);
  }
}

function installWindows() {
  const ps1Path = path.join(repoRoot, 'floating', 'windows', 'chat-exporter-float.ps1');
  const vbsPath = path.join(repoRoot, 'floating', 'windows', 'launch-hidden.vbs');
  if (!fs.existsSync(ps1Path) || !fs.existsSync(vbsPath)) {
    throw new Error('Missing floating/windows launcher scripts.');
  }

  generateWindowsIco(iconPath);
  writeConfig();

  const wscriptPath = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
  const shortcutScript = [
    "$legacyStartup = Join-Path ([Environment]::GetFolderPath('Startup')) $env:MACE_LNK_NAME",
    'if (Test-Path -LiteralPath $legacyStartup) { Remove-Item -LiteralPath $legacyStartup -Force -ErrorAction SilentlyContinue }',
    "$wsh = New-Object -ComObject WScript.Shell",
    "$targets = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))",
    'foreach ($dir in $targets) {',
    '  if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { continue }',
    '  $lnk = Join-Path $dir $env:MACE_LNK_NAME',
    '  $sc = $wsh.CreateShortcut($lnk)',
    '  $sc.TargetPath = $env:MACE_WSCRIPT',
    '  $sc.Arguments = """" + $env:MACE_VBS + """ """ + $env:MACE_PS1 + """"',
    '  $sc.WorkingDirectory = $env:MACE_WORKDIR',
    '  $sc.Description = "Chat Exporter Floating Button"',
    '  if (Test-Path -LiteralPath $env:MACE_ICO) { $sc.IconLocation = "$env:MACE_ICO,0" }',
    '  $sc.Save()',
    '  Write-Output "SHORTCUT=$lnk"',
    '}',
  ].join('; ');

  const res = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', shortcutScript],
    {
      env: {
        ...process.env,
        MACE_LNK_NAME: 'Chat Exporter 悬浮图标.lnk',
        MACE_WSCRIPT: wscriptPath,
        MACE_VBS: vbsPath,
        MACE_PS1: ps1Path,
        MACE_WORKDIR: path.dirname(ps1Path),
        MACE_ICO: iconPath,
      },
      encoding: 'utf8',
      windowsHide: true,
    },
  );
  if (res.status !== 0) {
    throw new Error(`Failed to create shortcuts (exit ${res.status}):\n${res.stderr || res.stdout}`);
  }
  process.stdout.write(res.stdout);
  process.stdout.write(`Config saved: ${configPath}\n`);

  if (!noLaunch) {
    const child = spawn(wscriptPath, [vbsPath, ps1Path], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    process.stdout.write('Launched Chat Exporter floating icon.\n');
  }
}

function installMac() {
  writeConfig();
  const swiftSrc = path.join(repoRoot, 'floating', 'macos', 'ChatExporterFloat.swift');
  const appDir = path.join(os.homedir(), 'Applications', 'Chat Exporter.app');
  const macosDir = path.join(appDir, 'Contents', 'MacOS');
  const binPath = path.join(macosDir, 'ChatExporterFloat');
  fs.mkdirSync(macosDir, { recursive: true });

  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Chat Exporter</string>
  <key>CFBundleIdentifier</key><string>com.mace.chat-exporter-float</string>
  <key>CFBundleExecutable</key><string>ChatExporterFloat</string>
  <key>CFBundleVersion</key><string>0.9.0</string>
  <key>CFBundleShortVersionString</key><string>0.9.0</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>
`;
  fs.writeFileSync(path.join(appDir, 'Contents', 'Info.plist'), plist, 'utf8');

  const checkSwift = spawnSync('xcrun', ['--find', 'swiftc'], { encoding: 'utf8' });
  if (checkSwift.status === 0 && fs.existsSync(swiftSrc)) {
    const compile = spawnSync(
      'swiftc',
      ['-O', '-framework', 'Cocoa', '-framework', 'QuartzCore', swiftSrc, '-o', binPath],
      { encoding: 'utf8' },
    );
    if (compile.status !== 0) {
      throw new Error(`swiftc failed (exit ${compile.status}):\n${compile.stderr || compile.stdout}`);
    }
    process.stdout.write(`Compiled native macOS floating app: ${appDir}\n`);
  } else {
    const fallback = `#!/bin/sh\nexec "${process.execPath}" "${cliEntry}" ui --app\n`;
    fs.writeFileSync(binPath, fallback, { encoding: 'utf8', mode: 0o755 });
    process.stdout.write(
      `Created fallback launcher app: ${appDir}\n` +
        'Tip: run "xcode-select --install" and re-run "npm run install:float" to compile the native floating orb.\n',
    );
  }

  const legacyPlist = path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.mace.chat-exporter-float.plist');
  if (fs.existsSync(legacyPlist)) fs.rmSync(legacyPlist, { force: true });

  if (!noLaunch) {
    const child = spawn('open', [appDir], { detached: true, stdio: 'ignore' });
    child.unref();
    process.stdout.write('Launched Chat Exporter.app.\n');
  }
}

if (process.platform === 'win32') {
  installWindows();
} else if (process.platform === 'darwin') {
  installMac();
} else {
  writeConfig();
  throw new Error(
    `Native floating orb currently supports Windows and macOS. On ${process.platform}, run "npm run ui -- --app".`,
  );
}
