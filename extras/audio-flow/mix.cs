// Copies audio for connections Windows cannot make itself: an application or an input to one more output.
// Each line on stdin is the whole list wanted, tab-separated: source|render device|gain, the source being p:<process id>
// or c:<capture device>. It ends with stdin. Built by install.mjs with the compiler that comes with Windows (C# 5).
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Threading;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { void EnumAudioEndpoints(); void GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d); void GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice d); }
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { void Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioClient {
    void Initialize(int share, uint flags, long buffer, long period, ref WaveFormat f, IntPtr session);
    void GetBufferSize(out int n); void GetStreamLatency(out long l); void GetCurrentPadding(out int n);
    void IsFormatSupported(); void GetMixFormat(); void GetDevicePeriod();
    void Start(); void Stop(); void Reset(); void SetEventHandle(IntPtr h);
    void GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o);
}
[ComImport, Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioRenderClient { void GetBuffer(int n, out IntPtr p); void ReleaseBuffer(int n, int flags); }
[ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioCaptureClient { [PreserveSig] int GetBuffer(out IntPtr p, out int n, out int flags, out long pos, out long qpc); void ReleaseBuffer(int n); void GetNextPacketSize(out int n); }
[ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ICompletionHandler { void ActivateCompleted(IActivateOperation op); }
[ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateOperation { void GetActivateResult(out int hr, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[StructLayout(LayoutKind.Sequential, Pack = 2)]
struct WaveFormat { public short Tag, Channels; public int Rate, BytesPerSec; public short Align, Bits, Extra; }
[StructLayout(LayoutKind.Sequential)]
struct BlobVariant { public short Type, R1, R2, R3; public int Size; public IntPtr Data; }

[ComImport, Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAgileObject { } // the activation refuses a handler without it

class Activated : ICompletionHandler, IAgileObject {
    public readonly ManualResetEvent Done = new ManualResetEvent(false);
    public void ActivateCompleted(IActivateOperation op) { Done.Set(); }
}

static class Wasapi {
    public const int Rate = 48000;
    const uint Convert = 0x80000000 | 0x08000000, Loopback = 0x20000, Event = 0x40000;
    [DllImport("mmdevapi.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void ActivateAudioInterfaceAsync(string path, ref Guid iid, ref BlobVariant p, ICompletionHandler h, out IActivateOperation op);

    public static T Service<T>(IAudioClient c) { object o; var iid = typeof(T).GUID; c.GetService(ref iid, out o); return (T)o; }
    public static IMMDevice Device(string id) { IMMDevice d; ((IMMDeviceEnumerator)new MMDeviceEnumerator()).GetDevice(id, out d); return d; }
    static IAudioClient Client(string id) { object o; var iid = typeof(IAudioClient).GUID; Device(id).Activate(ref iid, 23, IntPtr.Zero, out o); return (IAudioClient)o; }
    static void Init(IAudioClient c, uint flags, long buffer) {
        var f = new WaveFormat { Tag = 3, Channels = 2, Rate = Rate, Bits = 32, Align = 8, BytesPerSec = Rate * 8 };
        c.Initialize(0, flags | Convert, buffer, 0, ref f, IntPtr.Zero);
    }
    public static IAudioClient Render(string id) { var c = Client(id); Init(c, 0, 1000000); return c; }
    public static IAudioClient Capture(string source, AutoResetEvent ready) {
        var process = source.StartsWith("p:");
        var c = process ? Process(int.Parse(source.Substring(2))) : Client(source.Substring(2));
        Init(c, Event | (process ? Loopback : 0), 1000000);
        c.SetEventHandle(ready.SafeWaitHandle.DangerousGetHandle());
        return c;
    }
    static IAudioClient Process(int pid) {
        var data = Marshal.AllocHGlobal(12);
        try {
            Marshal.WriteInt32(data, 0, 1);   // process loopback
            Marshal.WriteInt32(data, 4, pid);
            Marshal.WriteInt32(data, 8, 0);   // with its child processes
            var p = new BlobVariant { Type = 65, Size = 12, Data = data };
            var h = new Activated(); IActivateOperation op; var iid = typeof(IAudioClient).GUID;
            ActivateAudioInterfaceAsync("VAD\\Process_Loopback", ref iid, ref p, h, out op);
            if (!h.Done.WaitOne(5000)) throw new TimeoutException();
            int hr; object o; op.GetActivateResult(out hr, out o);
            Marshal.ThrowExceptionForHR(hr);
            return (IAudioClient)o;
        } finally { Marshal.FreeHGlobal(data); }
    }
    /// <summary>The next captured packet as stereo floats, or null when there is none yet.</summary>
    public static float[] Read(IAudioCaptureClient c) {
        IntPtr p; int n, flags; long a, b;
        var hr = c.GetBuffer(out p, out n, out flags, out a, out b);
        Marshal.ThrowExceptionForHR(hr);
        if (hr != 0 || n == 0) return null;
        var s = new float[n * 2];
        if ((flags & 2) == 0) Marshal.Copy(p, s, 0, s.Length); // 2 = silent
        c.ReleaseBuffer(n);
        return s;
    }
}

class Link {
    const int Ahead = Wasapi.Rate / 50, Most = Wasapi.Rate / 12; // frames: 20 ms kept in the output, 83 ms waiting at most
    readonly string source, target;
    public volatile float Gain;
    volatile bool stop;
    public Link(string source, string target) {
        this.source = source; this.target = target;
        var t = new Thread(Run) { IsBackground = true, Priority = ThreadPriority.Highest };
        t.SetApartmentState(ApartmentState.MTA);
        pending = t;
    }
    readonly Thread pending;
    public void Start() { pending.Start(); }
    public void Stop() { stop = true; }
    void Run() {
        var said = "";
        while (!stop) {
            try { Copy(); }
            catch (Exception e) { // the device or the application went away: keep trying while the connection is wanted
                var why = e.HResult == unchecked((int)0x8889000A) ? "dispositivo em uso por outro programa" : e.Message;
                if (why != said) { said = why; Mix.Say(source + "|" + target + "|" + said.Replace('\n', ' ').Replace('\r', ' ')); }
                for (var i = 0; i < 20 && !stop; i++) Thread.Sleep(100);
            }
        }
    }
    void Copy() {
        using (var ready = new AutoResetEvent(false)) {
            IAudioClient input = null, output = null;
            try {
                output = Wasapi.Render(target); input = Wasapi.Capture(source, ready);
                var reader = Wasapi.Service<IAudioCaptureClient>(input); var writer = Wasapi.Service<IAudioRenderClient>(output);
                var queue = new Queue<float>();
                output.Start(); input.Start();
                while (!stop) {
                    ready.WaitOne(10);
                    for (float[] s; (s = Wasapi.Read(reader)) != null;) foreach (var x in s) queue.Enqueue(x);
                    // shortcut: two clocks drift apart, so frames are dropped when too many wait; resample if that is ever heard
                    if (queue.Count > Most * 2) while (queue.Count > Ahead * 2) queue.Dequeue();
                    int padding; output.GetCurrentPadding(out padding);
                    var n = Math.Min(Ahead * 2 - padding, queue.Count / 2);
                    if (n <= 0) continue;
                    var b = new float[n * 2]; var g = Gain;
                    for (var i = 0; i < b.Length; i++) b[i] = queue.Dequeue() * g;
                    IntPtr p; writer.GetBuffer(n, out p); Marshal.Copy(b, 0, p, b.Length); writer.ReleaseBuffer(n, 0);
                }
            } finally {
                foreach (var c in new[] { input, output }) if (c != null) { try { c.Stop(); } catch { } Marshal.ReleaseComObject(c); }
            }
        }
    }
}

static class Mix {
    static readonly System.IO.StreamWriter log = new System.IO.StreamWriter(Console.OpenStandardOutput()) { AutoFlush = true }; // UTF-8
    public static void Say(string s) { lock (log) log.WriteLine(s); }
    [MTAThread] static void Main() {
        var links = new Dictionary<string, Link>();
        for (string line; (line = Console.ReadLine()) != null;) {
            var wanted = new HashSet<string>();
            foreach (var item in line.Split(new[] { '\t' }, StringSplitOptions.RemoveEmptyEntries)) {
                var f = item.Split('|'); var key = f[0] + "|" + f[1]; Link l;
                wanted.Add(key);
                var fresh = !links.TryGetValue(key, out l);
                if (fresh) links[key] = l = new Link(f[0], f[1]);
                l.Gain = float.Parse(f[2], CultureInfo.InvariantCulture);
                if (fresh) l.Start();
            }
            foreach (var k in new List<string>(links.Keys)) if (!wanted.Contains(k)) { links[k].Stop(); links.Remove(k); }
        }
    }
}
