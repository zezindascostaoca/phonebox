// What Node.js cannot do itself: "mix" copies audio (mix.cs), "temps" prints temperatures, a line of JSON every 2 s.
// The CPU's comes from the thermal zone Windows already reads, the hot spot from the AMD driver's own library: no driver
// is installed. Both end with stdin, so nothing is left behind.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

static class Amd {
    const int HotSpot = 27; // ADL_PMLOG_TEMPERATURE_HOTSPOT
    delegate IntPtr Alloc(int size);
    static readonly Alloc alloc = Marshal.AllocHGlobal; // kept: the driver calls it later too
    static IntPtr context;
    [DllImport("atiadlxx.dll")] static extern int ADL2_Main_Control_Create(Alloc a, int connected, out IntPtr context);
    [DllImport("atiadlxx.dll")] static extern int ADL2_New_QueryPMLogData_Get(IntPtr context, int adapter, [Out] int[] data);

    /// <summary>The hot spot of the first AMD adapter, or null without one.</summary>
    public static int? Read() {
        try {
            if (context == IntPtr.Zero && ADL2_Main_Control_Create(alloc, 1, out context) != 0) { context = IntPtr.Zero; return null; }
            var data = new int[1 + 256 * 2]; // size, then supported and value of each sensor
            // shortcut: adapter 0 only, look through all of them if a computer ever has two AMD GPUs
            return ADL2_New_QueryPMLogData_Get(context, 0, data) == 0 && data[1 + HotSpot * 2] != 0 ? data[2 + HotSpot * 2] : (int?)null;
        } catch (DllNotFoundException) { return null; } catch (EntryPointNotFoundException) { return null; }
    }
}

static class Native {
    static PerformanceCounter zone;
    static int? Cpu() {
        try {
            // shortcut: the first thermal zone, which on this board is the CPU; choose by name if another board has several
            if (zone == null) zone = new PerformanceCounter("Thermal Zone Information", "High Precision Temperature", new PerformanceCounterCategory("Thermal Zone Information").GetInstanceNames()[0]);
            return (int)Math.Round(zone.NextValue() / 10 - 273.15); // tenths of a kelvin
        } catch (Exception) { zone = null; return null; } // this computer has none
    }
    static string Json(int? v) { return v == null ? "null" : v.ToString(); }

    [MTAThread] static void Main(string[] args) {
        if (args.Length > 0 && args[0] == "mix") { Mix.Run(); return; }
        new Thread(() => { while (Console.Read() >= 0) { } Environment.Exit(0); }) { IsBackground = true }.Start();
        for (;; Thread.Sleep(2000)) Console.WriteLine("{\"cpu\":" + Json(Cpu()) + ",\"gpuHotSpot\":" + Json(Amd.Read()) + "}");
    }
}
