param(
    [Parameter(Mandatory=$true)][string]$BackupPath,
    [Parameter(Mandatory=$true)][int]$Port,
    [Parameter(Mandatory=$true)][int]$OwnerPid,
    [Parameter(Mandatory=$true)][string]$HostName
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DesktopProxy {
    [StructLayout(LayoutKind.Explicit)] public struct Data {
        [FieldOffset(0)] public int Number;
        [FieldOffset(0)] public IntPtr Text;
    }
    [StructLayout(LayoutKind.Sequential)] public struct Option { public int Id; public Data Value; }
    [StructLayout(LayoutKind.Sequential)] public struct List {
        public int Size; public IntPtr Connection; public int Count; public int Error; public IntPtr Options;
    }
    public class Settings {
        public int Flags;
        public string Server;
        public string Bypass;
        public string AutoConfig;
    }
    [DllImport("wininet.dll", SetLastError=true, CharSet=CharSet.Unicode)]
    static extern bool InternetQueryOptionW(IntPtr h, int option, ref List list, ref int size);
    [DllImport("wininet.dll", SetLastError=true, CharSet=CharSet.Unicode)]
    static extern bool InternetSetOptionW(IntPtr h, int option, ref List list, int size);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalFree(IntPtr memory);
    public static Settings Read() { return Apply(null); }
    public static void Write(Settings settings) { Apply(settings); }
    static Settings Apply(Settings settings) {
        int size = Marshal.SizeOf(typeof(Option));
        IntPtr memory = Marshal.AllocHGlobal(size * 4);
        var values = new string[] { null, settings == null ? null : settings.Server,
            settings == null ? null : settings.Bypass, settings == null ? null : settings.AutoConfig };
        bool reading = settings == null;
        bool queried = false;
        try {
            for (int i=0; i<4; i++) {
                var entry = new Option { Id = i+1 };
                if (i==0) entry.Value.Number = reading ? 0 : settings.Flags;
                else entry.Value.Text = values[i] == null ? IntPtr.Zero : Marshal.StringToHGlobalUni(values[i]);
                Marshal.StructureToPtr(entry, IntPtr.Add(memory, i*size), false);
            }
            var list = new List { Size = Marshal.SizeOf(typeof(List)), Count=4, Options=memory };
            int length = list.Size;
            if (reading) {
                if (!InternetQueryOptionW(IntPtr.Zero, 75, ref list, ref length))
                    throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
                queried = true;
                var result = new Settings();
                result.Flags = ((Option)Marshal.PtrToStructure(memory, typeof(Option))).Value.Number;
                result.Server = Marshal.PtrToStringUni(((Option)Marshal.PtrToStructure(IntPtr.Add(memory,size), typeof(Option))).Value.Text);
                result.Bypass = Marshal.PtrToStringUni(((Option)Marshal.PtrToStructure(IntPtr.Add(memory,2*size), typeof(Option))).Value.Text);
                result.AutoConfig = Marshal.PtrToStringUni(((Option)Marshal.PtrToStructure(IntPtr.Add(memory,3*size), typeof(Option))).Value.Text);
                return result;
            }
            if (!InternetSetOptionW(IntPtr.Zero, 75, ref list, list.Size))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            var empty = new List();
            InternetSetOptionW(IntPtr.Zero, 39, ref empty, 0);
            InternetSetOptionW(IntPtr.Zero, 37, ref empty, 0);
            return null;
        } finally {
            for (int i=1; i<4; i++) {
                var pointer = ((Option)Marshal.PtrToStructure(IntPtr.Add(memory,i*size), typeof(Option))).Value.Text;
                if (pointer != IntPtr.Zero) {
                    if (reading && queried) GlobalFree(pointer); else if (!reading) Marshal.FreeHGlobal(pointer);
                }
            }
            Marshal.FreeHGlobal(memory);
        }
    }
}
'@
Add-Type -TypeDefinition @'
public static class DesktopProxyInput {
    public static System.Threading.Tasks.Task<string> Read() {
        return System.Threading.Tasks.Task.Run(() => System.Console.ReadLine());
    }
}
'@

function Same-Settings($a, $b) {
    return $a.Flags -eq $b.Flags -and
        [string]$a.Server -ceq [string]$b.Server -and
        [string]$a.Bypass -ceq [string]$b.Bypass -and
        [string]$a.AutoConfig -ceq [string]$b.AutoConfig
}
function Restore-Backup {
    if (!(Test-Path -LiteralPath $BackupPath)) { return }
    $backup = Get-Content -LiteralPath $BackupPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if (Same-Settings ([DesktopProxy]::Read()) $backup.Applied) {
        [DesktopProxy]::Write([DesktopProxy+Settings]$backup.Original)
    }
    Remove-Item -LiteralPath $BackupPath
}

$mutex = [System.Threading.Mutex]::new($false, 'Local\MitmDesktopSystemProxy')
$locked = $false
$changed = $false
try {
    try { $locked = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $locked = $true }
    if (!$locked) { throw 'Another MITM Desktop instance is managing the system proxy.' }
    if ($Port -lt 1024 -or $Port -gt 65535 -or $HostName -notin @('127.0.0.1', 'localhost', '0.0.0.0', '::1', '::', '[::1]', '[::]')) {
        throw 'System proxy requires a local listener.'
    }
    $owner = Get-Process -Id $OwnerPid
    Restore-Backup
    $original = [DesktopProxy]::Read()
    $address = if ($HostName -in @('::1', '::', '[::1]', '[::]')) { '[::1]' } else { '127.0.0.1' }
    # Chromium recognizes <-loopback> as removal of its implicit loopback bypass.
    $applied = [DesktopProxy+Settings]@{ Flags=3; Server="http=${address}:$Port;https=${address}:$Port"; Bypass='<-loopback>'; AutoConfig=$null }
    $directory = Split-Path -Parent $BackupPath
    [System.IO.Directory]::CreateDirectory($directory) | Out-Null
    $backupJson = @{ Original=$original; Applied=$applied } | ConvertTo-Json -Depth 4
    [System.IO.File]::WriteAllText($BackupPath, $backupJson, [System.Text.UTF8Encoding]::new($false))
    $changed = $true
    [DesktopProxy]::Write($applied)
    [Console]::WriteLine('READY')
    $inputTask = [DesktopProxyInput]::Read()
    while (!$inputTask.IsCompleted -and !$owner.HasExited) {
        Start-Sleep -Milliseconds 250
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
} finally {
    if ($locked) {
        if ($changed) {
            try { Restore-Backup } catch {
                [Console]::Error.WriteLine("Failed to restore system proxy: $($_.Exception.Message). Backup: $BackupPath")
                # Leave the backup for recovery on the next enable.
            }
        }
        $mutex.ReleaseMutex()
    }
    $mutex.Dispose()
}
