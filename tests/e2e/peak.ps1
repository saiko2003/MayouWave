# Niveau de crête mesuré par Windows pour les sessions audio d'un processus et de ses enfants directs.
param([int]$RootPid, [int]$Ms = 1500)
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Threading;
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDE {}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IEnum { int N(); [PreserveSig] int GetDefaultAudioEndpoint(int f, int r, out IDev d); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IDev { [PreserveSig] int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMgr { int a(); int b(); [PreserveSig] int GetSessionEnumerator(out ISE e); }
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface ISE { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object s); }
[Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface ISC2 { int a(); int b(); int c(); int d(); int e(); int f(); int g(); int h(); int i(); int j(); int k(); [PreserveSig] int GetProcessId(out uint pid); }
[Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMeter { [PreserveSig] int GetPeakValue(out float p); }
public static class Peak { public static float Run(int[] pids, int ms) { var set = new HashSet<int>(pids); float max = 0; var en = (IEnum)new MMDE(); IDev d; en.GetDefaultAudioEndpoint(0, 0, out d); var g = typeof(IMgr).GUID; object o; d.Activate(ref g, 23, IntPtr.Zero, out o); var end = DateTime.Now.AddMilliseconds(ms);
 while (DateTime.Now < end) { ISE se; ((IMgr)o).GetSessionEnumerator(out se); int n; se.GetCount(out n); for (int i = 0; i < n; i++) { object s; se.GetSession(i, out s); uint p; ((ISC2)s).GetProcessId(out p); if (!set.Contains((int)p)) continue; float v; ((IMeter)s).GetPeakValue(out v); if (v > max) max = v; } Thread.Sleep(30); } return max; } }
'@
$ids = @($RootPid) + @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$RootPid" | ForEach-Object { $_.ProcessId })
[Peak]::Run([int[]]$ids, $Ms).ToString([Globalization.CultureInfo]::InvariantCulture)
