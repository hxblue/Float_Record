using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Automation;
using System.Windows.Automation.Text;

internal sealed partial class InputTarget
{
    [StructLayout(LayoutKind.Sequential)]
    private struct Point { public int X, Y; }
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr window, uint kind);

    private System.Windows.Rect fieldBounds;
    private volatile bool hasBounds;

    internal bool ClickedOutside(int x, int y)
    {
        return (!hasBounds || !fieldBounds.Contains(x, y)) &&
            GetAncestor(WindowFromPoint(new Point { X = x, Y = y }), 2) == Window;
    }

    // Keep private field values and selection offsets in the native process.
    private sealed class FieldBinding
    {
        internal AutomationElement Field;
        internal AutomationElement Host;
        internal string Title, Original, Selection;
        internal static FieldBinding Capture(IntPtr window, AutomationElement field)
        {
            if (field == null) return null;
            var host = AutomationElement.FromHandle(window);
            return new FieldBinding {
                Field = field, Host = host, Title = host.Current.Name,
                Original = Value(field), Selection = SelectedOffsets(field)
            };
        }

        private static string SelectedOffsets(AutomationElement field)
        {
            object pattern;
            if (!field.TryGetCurrentPattern(TextPattern.Pattern, out pattern)) return null;
            var text = (TextPattern)pattern;
            var selected = text.GetSelection();
            if (selected.Length != 1) return null;
            var prefix = text.DocumentRange;
            prefix.MoveEndpointByRange(TextPatternRangeEndpoint.End, selected[0], TextPatternRangeEndpoint.Start);
            return prefix.GetText(-1).Length + "/" + selected[0].GetText(-1).Length;
        }

        internal bool Matches(AutomationElement current, bool checkSelection)
        {
            if (current == null || !Automation.Compare(Field, current) || Title != Host.Current.Name) return false;
            return !checkSelection || (Selection != null && Selection == SelectedOffsets(current) &&
                Original == Value(current));
        }

        internal string Anchor()
        {
            var r = Field.Current.BoundingRectangle;
            string rect = r.IsEmpty ? "0,0,0,0" : string.Format(CultureInfo.InvariantCulture, "{0:0},{1:0},{2:0},{3:0}",
                r.X, r.Y, r.Width, r.Height);
            string name = Field.Current.Name;
            if (string.IsNullOrWhiteSpace(name)) name = Title;
            if (name.Length > 64) name = name.Substring(0, 64);
            return rect + " " + Convert.ToBase64String(Encoding.UTF8.GetBytes(name));
        }
    }

    internal string Anchor()
    {
        var captured = binding.Result;
        if (captured == null) return "unavailable";
        fieldBounds = captured.Field.Current.BoundingRectangle;
        hasBounds = !fieldBounds.IsEmpty;
        return captured.Anchor();
    }

    internal bool FocusChanged()
    {
        if (!binding.IsCompleted || binding.IsFaulted || !SameWindow()) return false;
        var captured = binding.Result;
        return captured != null && !captured.Matches(EditableFocus(), false);
    }
}
