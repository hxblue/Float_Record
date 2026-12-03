using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

// Only compiled by the smoke. Synthetic edges are scoped to its own Electron fixture HWND.
internal sealed partial class InputShortcut
{

    [StructLayout(LayoutKind.Sequential)]
    private struct ProbePoint { public int X, Y; }
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(ProbePoint point);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr hwnd, uint kind);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] private static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out ProbePoint point);
    [DllImport("user32.dll")] private static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);

    // The probe only clicks the supplied smoke-owned surface while its editor is foreground.
    private static void ClickCard(string command, long editor)
    {
        var parts = command.Split(' ');
        var card = new IntPtr(long.Parse(parts[1]));
        var point = new ProbePoint { X = int.Parse(parts[2]), Y = int.Parse(parts[3]) };
        uint owner, cardOwner;
        GetWindowThreadProcessId(new IntPtr(editor), out owner);
        GetWindowThreadProcessId(card, out cardOwner);
        if (owner == 0 || owner != cardOwner || card.ToInt64() == editor) { Console.WriteLine("reject-owner"); return; }
        if (InputTarget.GetForegroundWindow().ToInt64() != editor) { Console.WriteLine("reject-foreground"); return; }
        if (GetAncestor(WindowFromPoint(point), 2) != card) { Console.WriteLine("reject-hit-test"); return; }
        ProbePoint previous;
        GetCursorPos(out previous);
        if (!SetCursorPos(point.X, point.Y)) return;
        if (GetAncestor(WindowFromPoint(point), 2) == card && InputTarget.GetForegroundWindow().ToInt64() == editor)
        {
            mouse_event(2, 0, 0, 0, UIntPtr.Zero);
            mouse_event(4, 0, 0, 0, UIntPtr.Zero);
            Console.WriteLine("clicked-card");
        }
        // Allow Windows to route both edges before moving away.
        var restore = new System.Windows.Forms.Timer { Interval = 100 };
        restore.Tick += (s, e) => {
            restore.Stop();
            ProbePoint current;
            if (GetCursorPos(out current) && current.X == point.X && current.Y == point.Y)
                SetCursorPos(previous.X, previous.Y);
            restore.Dispose();
        };
        restore.Start();
    }

    internal void Probe(string expected)
    {
        var handle = Handle;
        if (!WatchForeground()) throw new InvalidOperationException("Foreground hook unavailable");
        long window = long.Parse(expected);
        bool diagnosed = false;
        var reader = new Thread(() => {
            string line;
            do {
                line = Console.ReadLine();
                string command = line;
                BeginInvoke(new Action(() => {
                    uint tick = unchecked((uint)Environment.TickCount);
                    if (command != null && command.StartsWith("click-card ")) ClickCard(command, window);
                    else if (command == "check-focus")
                    {
                        long actual = InputTarget.GetForegroundWindow().ToInt64();
                        if (actual == window) Console.WriteLine("focused");
                        else if (!diagnosed)
                        {
                            Console.WriteLine("awaiting-editor");
                            diagnosed = true;
                        }
                    }
                    else if (command == "press")
                    {
                        if (target != null || InputTarget.GetForegroundWindow().ToInt64() == window) Press(tick);
                        else Console.WriteLine("wrong-window");
                    }
                    else if (command == "release") Release(tick);
                    else Command(command);
                }));
            } while (line != null);
        }) { IsBackground = true };
        reader.Start();
        Console.WriteLine("ready");
        try { Application.Run(); }
        finally { UnhookWinEvent(focusHook); }
    }
}

internal static class InputProbe
{
    [STAThread]
    private static void Main(string[] args)
    {
        InputShortcut.SetProcessDpiAwarenessContext(new IntPtr(-4));
        using (var host = new InputShortcut()) host.Probe(args[0]);
    }
}
