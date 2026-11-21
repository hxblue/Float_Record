'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

if (process.platform !== 'win32') {
  throw new Error('The GUI launcher requires Windows.');
}
const root = path.resolve(__dirname, '..');
const directory = path.join(process.env.LOCALAPPDATA, 'FloatRecord', 'launcher');
fs.mkdirSync(directory, { recursive: true });
const fingerprint = require('node:crypto')
  .createHash('sha256')
  .update(fs.readFileSync(path.join(__dirname, 'Launcher.cs')))
  .update(fs.readFileSync(path.join(root, 'Resources', 'Float Record.ico')))
  .digest('hex')
  .slice(0, 12);
const target = path.join(directory, `Float Record-${fingerprint}.exe`);
const icon = path.join(directory, 'Float Record.ico');
fs.writeFileSync(icon, fs.readFileSync(path.join(root, 'Resources', 'Float Record.ico')));
const compiler = path.join(
  process.env.WINDIR,
  'Microsoft.NET',
  'Framework64',
  'v4.0.30319',
  'csc.exe',
);
if (!fs.existsSync(target)) {
  execFileSync(
    compiler,
    [
      '/nologo',
      '/target:winexe',
      '/optimize+',
      '/reference:System.Windows.Forms.dll',
      `/win32icon:${icon}`,
      `/out:${target}`,
      path.join(__dirname, 'Launcher.cs'),
    ],
    { windowsHide: true, stdio: 'pipe' },
  );
}
// A fixed command and environment values avoid shell-interpolating project paths.
execFileSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-NonInteractive',
    '-WindowStyle',
    'Hidden',
    '-Command',
    `
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $env:FLOAT_RECORD_PROJECT 'Start Float Record.lnk'))
$shortcut.TargetPath = $env:FLOAT_RECORD_LAUNCHER
$shortcut.Arguments = '"' + $env:FLOAT_RECORD_PROJECT + '"'
$shortcut.WorkingDirectory = $env:FLOAT_RECORD_PROJECT
$shortcut.Description = 'Float Record - silent desktop launcher'
$shortcut.IconLocation = $env:FLOAT_RECORD_ICON + ',0'
$shortcut.Save()
$desktopShortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Float Record.lnk'))
$desktopShortcut.TargetPath = $env:FLOAT_RECORD_LAUNCHER
$desktopShortcut.Arguments = '"' + $env:FLOAT_RECORD_PROJECT + '"'
$desktopShortcut.WorkingDirectory = $env:FLOAT_RECORD_PROJECT
$desktopShortcut.IconLocation = $env:FLOAT_RECORD_ICON + ',0'
$desktopShortcut.Description = 'HJ Float Record'
$desktopShortcut.Save()
`,
  ],
  {
    windowsHide: true,
    env: {
      ...process.env,
      FLOAT_RECORD_PROJECT: root,
      FLOAT_RECORD_LAUNCHER: target,
      FLOAT_RECORD_ICON: icon,
    },
    stdio: 'pipe',
  },
);
console.log(`Silent launcher ready: ${target}`);
