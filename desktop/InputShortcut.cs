using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class InputShortcut : Control
{
    private delegate IntPtr MouseProc(int code, IntPtr message, IntPtr data);
    private delegate void ForegroundProc(IntPtr hook, uint evt, IntPtr window,
        int obj, int child, uint thread, uint time);
    [DllImport("user32.dll")]
    private static extern IntPtr SetWindowsHookEx(int kind, MouseProc proc, IntPtr module, uint thread);
    [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")]
    private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr GetModuleHandle(string name);
    [DllImport("user32.dll")] private static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr module,
        ForegroundProc callback, uint pid, uint thread, uint flags);
    [DllImport("user32.dll")] private static extern bool UnhookWinEvent(IntPtr hook);
    [DllImport("user32.dll")] private static extern uint GetDoubleClickTime();
    [DllImport("user32.dll")]
    private static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
    [DllImport("user32.dll")] private static extern bool UnregisterHotKey(IntPtr window, int id);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);

    [DllImport("user32.dll")] internal static extern bool SetProcessDpiAwarenessContext(IntPtr context);

    private MouseProc mouseProc;
    private ForegroundProc foregroundProc;
    private IntPtr mouseHook, focusHook;
    private readonly System.Windows.Forms.Timer release = new System.Windows.Forms.Timer();
    private int side;
    private bool enabled, down, first, stopped, filled, keyboard, awaiting, checking;
    private readonly System.Windows.Forms.Timer watch = new System.Windows.Forms.Timer();
    private uint lastDown, startedAt;
    private InputTarget target;

    private void Press(uint tick)
    {
        if (down || (!enabled && target == null)) return;
        down = true;
        first = target == null;
        if (first)
        {
            startedAt = tick;
            target = new InputTarget();
            stopped = filled = false;
            Emit("start", target.Id);
        }
        else if (awaiting && !target.Lost)
        {
            first = true;
            awaiting = stopped = false;
            Emit("resume", target.Id);
        }
        else if (!stopped && unchecked(tick - lastDown) <= GetDoubleClickTime()) Stop();
        lastDown = tick;
    }

    private static void Emit(string kind, string id)
    {
        Console.WriteLine(kind + " " + id);
    }

    private void Release(uint tick)
    {
        if (down && first && target != null && !stopped && unchecked(tick - lastDown) >= 350) Stop();
        down = false;
    }

    private void Stop()
    {
        stopped = true;
        Emit("stop", target.Id);
    }

    private IntPtr Mouse(int code, IntPtr message, IntPtr data)
    {
        int msg = message.ToInt32();
        if (code >= 0 && msg == 0x201 && target != null && !target.Lost && !filled &&
            target.ClickedOutside(Marshal.ReadInt32(data), Marshal.ReadInt32(data, 4))) LoseTarget();
        if (code >= 0 && side != 0 && (msg == 0x20B || msg == 0x20C) &&
            ((Marshal.ReadInt32(data, 8) >> 16) & 65535) == side &&
            (enabled || target != null || down) && (msg == 0x20C ? down : !InputTarget.ModifierDown()))
        {
            uint tick = unchecked((uint)Marshal.ReadInt32(data, 16));
            if (msg == 0x20B) Press(tick); else Release(tick);
            return new IntPtr(1);
        }
        return CallNextHookEx(mouseHook, code, message, data);
    }

    protected override void WndProc(ref Message message)
    {
        if (keyboard && message.Msg == 0x312)
        {
            Press(unchecked((uint)Environment.TickCount));
            release.Start();
        }
        base.WndProc(ref message);
    }

    private bool WatchForeground()
    {
        watch.Interval = 220;
        watch.Tick += async (sender, args) => {
            var captured = target;
            if (captured == null || captured.Lost || filled || checking) return;
            checking = true;
            try
            {
                if (await Task.Run(() => captured.FocusChanged()) && captured == target && !filled && !captured.Lost)
                    LoseTarget();
            }
            catch (Exception) { if (captured == target && !filled && !captured.Lost) LoseTarget(); }
            finally { checking = false; }
        };
        foregroundProc = (hook, evt, window, obj, child, thread, time) => {
            if (target != null && unchecked((int)(time - startedAt)) >= 0 && target.Window != window && !target.Lost)
            {
                LoseTarget();
            }
        };
        focusHook = SetWinEventHook(3, 3, IntPtr.Zero, foregroundProc, 0, 0, 0);
        return focusHook != IntPtr.Zero;
    }

    private void LoseTarget()
    {
        target.Lost = stopped = true;
        awaiting = false;
        Emit("lost", target.Id);
    }

    private void DescribeTarget(InputTarget captured)
    {
        Task.Run(() => {
            string data;
            try { data = captured.Anchor(); }
            catch (Exception) { data = "unavailable"; }
            Console.WriteLine("anchor " + captured.Id + " " + data);
        });
    }

    private bool Install(string mode)
    {
        var handle = Handle;
        if (!WatchForeground()) return false;
        mouseProc = Mouse;
        mouseHook = SetWindowsHookEx(14, mouseProc, GetModuleHandle(null), 0);
        if (mouseHook == IntPtr.Zero) return false;
        if (mode == "keyboard")
        {
            keyboard = RegisterHotKey(handle, 1, 0x4003, 0x78); // Ctrl+Alt+F9, no repeat
            release.Interval = 15;
            release.Tick += (s, e) => {
                if (GetAsyncKeyState(0x78) >= 0) { Release(unchecked((uint)Environment.TickCount)); release.Stop(); }
            };
            return keyboard;
        }
        if (mode != "x1" && mode != "x2") return false;
        side = mode == "x2" ? 2 : 1;
        return true;
    }

    private void Command(string line)
    {
        if (line == null) { Application.ExitThread(); return; }
        var parts = line.Split(new char[] { ' ' }, 3);
        if (line == "enable" || line == "busy") { enabled = line == "enable"; return; }
        if (parts.Length < 2 || target == null || parts[1] != target.Id) return;
        if (parts[0] == "reset")
        {
            watch.Stop();
            awaiting = false;
            target.Lost = true;
            target = null;
            return;
        }
        if (parts[0] == "watch")
        {
            target.Review = parts.Length == 3 && parts[2] == "review";
            DescribeTarget(target);
            watch.Start();
            return;
        }
        if (parts[0] == "wait")
        {
            target.Review = stopped = awaiting = true;
            return;
        }
        if (parts[0] == "listen")
        {
            awaiting = stopped = false;
            return;
        }
        if (parts.Length != 3 || parts[0] != "fill" || filled) return;
        filled = stopped = true;
        var captured = target;
        Task.Run(() => {
            bool ok = false;
            try { ok = captured.Fill(Encoding.UTF8.GetString(Convert.FromBase64String(parts[2]))); }
            catch (Exception) { /* Unavailable or expired UIA provider: retain a draft. */ }
            Emit(ok ? "inserted" : "draft", captured.Id);
        });
    }

    private void ReadCommands()
    {
        string line;
        do {
            line = Console.ReadLine();
            string command = line;
            BeginInvoke(new Action(() => Command(command)));
        } while (line != null);
    }

    [STAThread]
    private static int Main(string[] args)
    {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        using (var host = new InputShortcut())
        {
            try
            {
                if (args.Length != 1 || !host.Install(args[0])) return 2;
                var reader = new Thread(host.ReadCommands) { IsBackground = true };
                reader.Start();
                Console.WriteLine("ready");
                Application.Run();
                return 0;
            }
            finally
            {
                if (host.target != null) host.target.Lost = true;
                if (host.keyboard) UnregisterHotKey(host.Handle, 1);
                if (host.mouseHook != IntPtr.Zero) UnhookWindowsHookEx(host.mouseHook);
                if (host.focusHook != IntPtr.Zero) UnhookWinEvent(host.focusHook);
            }
        }
    }
}
