using System;
using System.Diagnostics;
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
    [STAThread]
    private static int Main(string[] args) {
        string directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FloatRecord", "logs");
        Directory.CreateDirectory(directory);
        log = Path.Combine(directory, "launcher.log");
        try {
            if (args.Length < 1 || !File.Exists(Path.Combine(args[0], "desktop", "launch.cjs")))
                throw new Exception("Project path is missing. Run npm run desktop:launcher to recreate the shortcut.");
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
                if (!child.Start()) throw new Exception("Cannot start Node.js.");
                child.BeginOutputReadLine(); child.BeginErrorReadLine();
                child.WaitForExit();
                Write("Exit: " + child.ExitCode);
                if (child.ExitCode != 0) throw new Exception("Desktop startup or runtime failed. Exit: " + child.ExitCode);
            }
            return 0;
        } catch (Exception error) {
            Write(error.ToString());
            MessageBox.Show(error.Message + "\n\nLog: " + log + "\nElectron log: " + Path.Combine(directory, "desktop.log"),
                "Float Record", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
