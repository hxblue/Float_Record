using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

internal static class Launcher {
    private static readonly object LogLock = new object();
    private static string log;
    private static string Q(string value) { return "\"" + value.TrimEnd('\\') + "\""; }
    private static void Write(string line) {
        if (line == null) return;
        lock (LogLock) File.AppendAllText(log, line + Environment.NewLine);
    }
    private static void ShowFailure(string directory, string reason) {
        using (var window = new Form()) {
            window.Text = "Float Record";
            window.StartPosition = FormStartPosition.CenterScreen;
            window.FormBorderStyle = FormBorderStyle.FixedDialog;
            window.MaximizeBox = window.MinimizeBox = false;
            window.AutoScaleMode = AutoScaleMode.Dpi;
            window.Font = SystemFonts.MessageBoxFont;
            window.BackColor = Color.FromArgb(255, 254, 250);
            window.ClientSize = new Size(446, 228);
            var heading = new Label {Text = "Float Record 未能正常运行", AutoSize = true,
                Font = new Font(window.Font.FontFamily, 14, FontStyle.Bold), Location = new Point(20, 16)};
            var details = new TextBox {Text = reason + Environment.NewLine + Environment.NewLine +
                "日志目录" + Environment.NewLine + directory, Multiline = true, ReadOnly = true,
                ScrollBars = ScrollBars.Vertical, BorderStyle = BorderStyle.None, BackColor = window.BackColor,
                Bounds = new Rectangle(20, 59, 406, 106)};
            var logs = new Button {Text = "打开日志目录", Bounds = new Rectangle(216, 181, 116, 32)};
            logs.Click += (sender, e) => {
                try { Process.Start(new ProcessStartInfo(directory) {UseShellExecute = true}); }
                catch (Exception error) { details.AppendText(Environment.NewLine + error.Message); }
            };
            var close = new Button {Text = "关闭", DialogResult = DialogResult.Cancel,
                Bounds = new Rectangle(342, 181, 84, 32)};
            window.Controls.AddRange(new Control[] {heading, details, logs, close});
            window.CancelButton = close;
            window.AcceptButton = close;
            window.ActiveControl = close;
            window.ShowDialog();
        }
    }
    [STAThread]
    private static int Main(string[] args) {
        string directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FloatRecord", "logs");
        Directory.CreateDirectory(directory);
        log = Path.Combine(directory, "launcher.log");
        try {
            if (args.Length < 1 || !File.Exists(Path.Combine(args[0], "desktop", "launch.cjs")))
                throw new Exception("找不到项目目录，请在项目中运行 npm run desktop:launcher 重建快捷方式。");
            string entry = Path.GetFullPath(Path.Combine(args[0], "desktop", "launch.cjs"));
            string extra = args.Length > 1 && args[1] == "--smoke-test" ? " --smoke-test" : "";
            var start = new ProcessStartInfo("node.exe", Q(entry) + " --background" + extra) {
                WorkingDirectory = Path.GetFullPath(args[0]), UseShellExecute = false,
                CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardOutput = true, RedirectStandardError = true
            };
            Write("[" + DateTime.UtcNow.ToString("o") + "] Start " + entry);
            using (var child = new Process { StartInfo = start }) {
                child.OutputDataReceived += (sender, e) => Write(e.Data);
                child.ErrorDataReceived += (sender, e) => Write(e.Data);
                if (!child.Start()) throw new Exception("无法启动 Node.js。");
                child.BeginOutputReadLine(); child.BeginErrorReadLine();
                child.WaitForExit();
                Write("Exit: " + child.ExitCode);
                if (child.ExitCode != 0) throw new Exception("桌面程序已退出，退出码为 " + child.ExitCode);
            }
            return 0;
        } catch (Exception error) {
            Write(error.ToString());
            ShowFailure(directory, error.Message);
            return 1;
        }
    }
}
