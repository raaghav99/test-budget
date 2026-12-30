# Holds one test on Windows with a job object: Windows itself keeps every program of the test under the cap,
# and ends all of them when this script ends, whatever happens to the rest of the tool.
# Reads one command per line:  cap <percent>  |  own  |  stop        The end of the input ends the test.
param([int]$Target)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.ComponentModel; using System.Runtime.InteropServices;
public static class Job {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObjectW(IntPtr a, string n);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr j, int c, IntPtr p, uint l);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr j, int c, IntPtr p, uint l, IntPtr r);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateJobObject(IntPtr j, uint c);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint a, bool i, int p);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] struct Basic { public long PerProcess, PerJob; public uint Flags; public UIntPtr Min, Max; public uint Active; public UIntPtr Affinity; public uint Priority, Scheduling; }
  [StructLayout(LayoutKind.Sequential)] struct Extended { public Basic B; public ulong R, W, O, RB, WB, OB; public UIntPtr PM, JM, PP, PJ; }
  [StructLayout(LayoutKind.Sequential)] struct Rate { public uint Flags, Value; }
  [StructLayout(LayoutKind.Sequential)] struct Used { public long User, Kernel, PUser, PKernel; public uint Faults, Total, Active, Ended; }
  static IntPtr job;
  static void Check(bool ok) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }
  static void Set(int kind, object value) { int n = Marshal.SizeOf(value); IntPtr p = Marshal.AllocHGlobal(n); try { Marshal.StructureToPtr(value, p, false); Check(SetInformationJobObject(job, kind, p, (uint)n)); } finally { Marshal.FreeHGlobal(p); } }
  public static void Hold(int pid) {
    job = CreateJobObjectW(IntPtr.Zero, null); Check(job != IntPtr.Zero);
    Extended e = new Extended(); e.B.Flags = 0x2000 | 0x20; e.B.Priority = 0x4000; Set(9, e);   // end all when closed; priority below normal
    IntPtr h = OpenProcess(0x0101, false, pid); Check(h != IntPtr.Zero); try { Check(AssignProcessToJobObject(job, h)); } finally { CloseHandle(h); }
  }
  public static void Cap(double percent) { Rate r = new Rate(); r.Flags = percent < 100 ? 5u : 0u; r.Value = percent < 100 ? (uint)Math.Max(1, percent * 100) : 0u; Set(15, r); }
  public static double Seconds() { int n = Marshal.SizeOf(typeof(Used)); IntPtr p = Marshal.AllocHGlobal(n); try { Check(QueryInformationJobObject(job, 1, p, (uint)n, IntPtr.Zero)); Used u = (Used)Marshal.PtrToStructure(p, typeof(Used)); return (u.User + u.Kernel) / 1e7; } finally { Marshal.FreeHGlobal(p); } }
  public static void End() { TerminateJobObject(job, 1); }
}
'@
$inv = [Globalization.CultureInfo]::InvariantCulture
[Job]::Hold($Target)
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $word, $value = $line.Trim() -split ' ', 2
  if ($word -eq 'cap') { [Job]::Cap([double]::Parse($value, $inv)) }
  elseif ($word -eq 'own') { [Console]::Out.WriteLine('own ' + [Job]::Seconds().ToString('0.000', $inv)) }
  elseif ($word -eq 'stop') { break }
}
[Job]::End()
