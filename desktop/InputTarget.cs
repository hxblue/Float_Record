using System;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Automation;
using System.Windows.Automation.Text;

// Keep window identity from the down edge through transcription and editing.
// The UIA calls run on a worker, never in the mouse hook.
internal sealed partial class InputTarget
{
    [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] private static extern uint SendInput(uint count, Input[] input, int size);

    [StructLayout(LayoutKind.Sequential)]
    private struct Keyboard { public ushort vk, scan; public uint flags, time; public UIntPtr extra; }
    [StructLayout(LayoutKind.Sequential)]
    private struct Mouse { public int x, y; public uint data, flags, time; public UIntPtr extra; }
    [StructLayout(LayoutKind.Explicit)]
    private struct Payload
    {
        [FieldOffset(0)] public Keyboard keyboard;
        [FieldOffset(0)] public Mouse mouse;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct Input { public uint type; public Payload payload; }

    internal readonly string Id = Guid.NewGuid().ToString();
    internal readonly IntPtr Window = GetForegroundWindow();
    internal volatile bool Lost;
    private readonly Task<FieldBinding> binding;
    internal volatile bool Review;

    internal InputTarget()
    {
        binding = Task.Run(() => SameWindow() ? FieldBinding.Capture(Window, EditableFocus()) : null);
    }

    private bool SameWindow()
    {
        return !Lost && Window != IntPtr.Zero && GetForegroundWindow() == Window;
    }

    internal static bool ModifierDown()
    {
        return GetAsyncKeyState(16) < 0 || GetAsyncKeyState(17) < 0 || GetAsyncKeyState(18) < 0 ||
            GetAsyncKeyState(91) < 0 || GetAsyncKeyState(92) < 0;
    }

    private static AutomationElement EditableFocus()
    {
        var item = AutomationElement.FocusedElement;
        if (item == null || !item.Current.IsEnabled || item.Current.IsPassword ||
            !item.Current.HasKeyboardFocus) return null;
        var type = item.Current.ControlType;
        if (type != ControlType.Edit && type != ControlType.Document && type != ControlType.ComboBox)
            return null;
        object pattern;
        if (item.TryGetCurrentPattern(ValuePattern.Pattern, out pattern))
            return ((ValuePattern)pattern).Current.IsReadOnly ? null : item;
        if (item.TryGetCurrentPattern(TextPattern.Pattern, out pattern))
        {
            var selection = ((TextPattern)pattern).GetSelection();
            if (selection.Length == 1 &&
                Equals(selection[0].GetAttributeValue(TextPattern.IsReadOnlyAttribute), false)) return item;
        }
        return null;
    }

    private static string Value(AutomationElement item)
    {
        object pattern;
        return item.TryGetCurrentPattern(ValuePattern.Pattern, out pattern)
            ? ((ValuePattern)pattern).Current.Value : null;
    }

    private static bool AtCaret(AutomationElement item, string line)
    {
        object pattern;
        if (!item.TryGetCurrentPattern(TextPattern.Pattern, out pattern)) return false;
        var ranges = ((TextPattern)pattern).GetSelection();
        if (ranges.Length != 1) return false;
        var tail = ranges[0].Clone();
        tail.MoveEndpointByRange(TextPatternRangeEndpoint.Start, tail, TextPatternRangeEndpoint.End);
        tail.MoveEndpointByUnit(TextPatternRangeEndpoint.Start, TextUnit.Character, -line.Length);
        return tail.GetText(-1).EndsWith(line, StringComparison.Ordinal);
    }

    // Literal Unicode packets preserve the caret and clipboard. Control characters
    // (including CR, LF, Escape, Tab) never become keyboard commands.
    internal bool Fill(string body)
    {
        if (!SameWindow() || body.Length == 0 || body.Length > 250000) return false;
        string line = new string(body.Select(c => char.IsControl(c) || c == 0x2028 || c == 0x2029 ? ' ' : c)
            .ToArray()).Trim();
        if (line.Length == 0) return false;
        var packets = new Input[line.Length * 2];
        for (int i = 0; i < packets.Length; i++)
        {
            packets[i].type = 1;
            packets[i].payload.keyboard.scan = line[i / 2];
            packets[i].payload.keyboard.flags = (uint)(i % 2 == 0 ? 4 : 6);
        }
        var original = binding.Result;
        var current = EditableFocus();
        if (original == null || !original.Matches(current, Review)) return false;
        string before = Value(current);
        if (ModifierDown() || !SameWindow() ||
            SendInput((uint)packets.Length, packets, Marshal.SizeOf(typeof(Input))) != packets.Length) return false;
        // Acceptance into the Win32 input queue alone does not prove the editor consumed it.
        for (int attempt = 0; attempt < 12 && SameWindow(); attempt++)
        {
            Thread.Sleep(35);
            string after = Value(current);
            if (after != null && after != before && after.Contains(line)) return true;
            if (AtCaret(current, line)) return true;
        }
        return false;
    }
}
