namespace Loupedeck.OrcaDeckPlugin.Backend
{
    using System;
    using System.Collections.Concurrent;
    using System.Diagnostics;
    using System.IO;
    using System.Linq;
    using System.Reflection;
    using System.Text;
    using System.Text.Json;
    using System.Threading;
    using System.Threading.Tasks;

    public sealed class DeckBackendClient : IDisposable
    {
        private readonly ConcurrentDictionary<String, BitmapImage> _svgImages = new(StringComparer.Ordinal);
        private readonly ConcurrentDictionary<(String Key, PluginImageSize Size), BitmapImage> _renderedImages = new();
        private readonly SemaphoreSlim _writeLock = new(1, 1);
        private readonly CancellationTokenSource _cts = new();
        private readonly Object _procLock = new();

        private Process _process;
        private Task _supervisorTask;
        private Boolean _disposed;

        public String KeyTheme { get; private set; } = "graphite";

        public Boolean HighContrast { get; private set; }

        public String[] FolderActions { get; private set; } = new[] { "exit" };

        public event Action<String> ImageUpdated;

        public event Action AppearanceUpdated;

        public event Action FolderLayoutChanged;

        public event Action FolderCloseRequested;

        public void Start()
        {
            if (this._supervisorTask != null)
            {
                return;
            }

            this._supervisorTask = Task.Run(() => this.SuperviseLoopAsync(this._cts.Token));
        }

        public BitmapImage GetImage(String key, PluginImageSize imageSize)
        {
            if (this._renderedImages.TryGetValue((key, imageSize), out var cached))
            {
                return cached;
            }

            if (!this._svgImages.TryGetValue(key, out var svgImage) || svgImage == null)
            {
                return null;
            }

            var rendered = RasterizeFullBleed(svgImage, imageSize);
            if (rendered != null)
            {
                this._renderedImages[(key, imageSize)] = rendered;
            }

            return rendered;
        }

        internal static BitmapImage RasterizeFullBleed(BitmapImage svgImage, PluginImageSize imageSize)
        {
            if (svgImage == null)
            {
                return null;
            }

            using var bb = new BitmapBuilder(imageSize);
            bb.Clear(BitmapColor.Black);
            bb.DrawImage(svgImage, 0, 0, bb.Width, bb.Height);
            return bb.ToImage();
        }

        public void SendKeyDown(String key) => this.SendFireAndForget(new { type = "keyDown", key });

        public void SendKeyHold(String key) => this.SendFireAndForget(new { type = "keyHold", key });

        public void SendKeyUp(String key) => this.SendFireAndForget(new { type = "keyUp", key });

        public void SendTap(String key) => this.SendFireAndForget(new { type = "tap", key });

        public void SendCycleTheme() => this.SendFireAndForget(new { type = "cycleTheme" });

        public void SendToggleHighContrast() => this.SendFireAndForget(new { type = "toggleHighContrast" });

        public void SendFolderActivate() => this.SendFireAndForget(new { type = "folderActivate" });

        public void SendFolderDeactivate() => this.SendFireAndForget(new { type = "folderDeactivate" });

        public void SendFolderTap(String action) => this.SendFireAndForget(new { type = "folderTap", action });

        private void SendFireAndForget(Object payload)
        {
            _ = Task.Run(() => this.SendAsync(payload));
        }

        private async Task SendAsync(Object payload)
        {
            if (this._disposed)
            {
                return;
            }

            Process proc;
            lock (this._procLock)
            {
                proc = this._process;
            }

            if (proc == null || proc.HasExited)
            {
                return;
            }

            var line = JsonSerializer.Serialize(payload);
            await this._writeLock.WaitAsync().ConfigureAwait(false);
            try
            {
                if (!proc.HasExited)
                {
                    await proc.StandardInput.WriteLineAsync(line).ConfigureAwait(false);
                    await proc.StandardInput.FlushAsync().ConfigureAwait(false);
                }
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Failed to send command to backend: {ex.Message}");
            }
            finally
            {
                this._writeLock.Release();
            }
        }

        private async Task SuperviseLoopAsync(CancellationToken ct)
        {
            var backoffMs = 1000;

            while (!ct.IsCancellationRequested)
            {
                var startedAt = DateTime.UtcNow;
                try
                {
                    await this.RunBackendOnceAsync(ct).ConfigureAwait(false);
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    break;
                }
                catch (Exception ex)
                {
                    PluginLog.Error(ex, "OrcaDeck backend loop error");
                }

                if (ct.IsCancellationRequested)
                {
                    break;
                }

                if ((DateTime.UtcNow - startedAt).TotalSeconds > 15)
                {
                    backoffMs = 1000;
                }

                PluginLog.Warning($"OrcaDeck backend exited; restarting in {backoffMs}ms");
                try
                {
                    await Task.Delay(backoffMs, ct).ConfigureAwait(false);
                }
                catch (OperationCanceledException)
                {
                    break;
                }

                backoffMs = Math.Min(backoffMs * 2, 10000);
            }
        }

        private async Task RunBackendOnceAsync(CancellationToken ct)
        {
            var scriptPath = ResolveBackendScriptPath();
            if (scriptPath == null)
            {
                PluginLog.Error("Could not locate backend/orca-deck-backend.mjs next to plugin DLL.");
                await Task.Delay(5000, ct).ConfigureAwait(false);
                return;
            }

            var nodePath = ResolveNodeExecutable();
            if (nodePath == null)
            {
                PluginLog.Error("Could not find Node.js binary on this machine. Install Node.js 22+.");
                await Task.Delay(10000, ct).ConfigureAwait(false);
                return;
            }

            var psi = new ProcessStartInfo
            {
                FileName = nodePath,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
                StandardInputEncoding = new UTF8Encoding(false),
                StandardOutputEncoding = new UTF8Encoding(false),
                StandardErrorEncoding = new UTF8Encoding(false),
            };
            psi.ArgumentList.Add(scriptPath);

            // GUI services on macOS start with a minimal PATH; ensure Homebrew and local bins are discoverable.
            var existingPath = Environment.GetEnvironmentVariable("PATH") ?? String.Empty;
            var extraPaths = new[]
            {
                Path.GetDirectoryName(nodePath),
                "/opt/homebrew/bin",
                "/usr/local/bin",
                "/usr/bin",
                "/bin",
                "/usr/sbin",
                "/sbin",
            }.Where(p => !String.IsNullOrEmpty(p));

            var mergedPath = String.Join(
                Path.PathSeparator,
                extraPaths.Concat(existingPath.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
                    .Distinct(StringComparer.Ordinal));
            psi.Environment["PATH"] = mergedPath;

            PluginLog.Info($"Starting OrcaDeck backend: {nodePath} {scriptPath}");

            using var proc = new Process { StartInfo = psi };
            if (!proc.Start())
            {
                PluginLog.Error("Failed to start Node.js backend process.");
                return;
            }

            lock (this._procLock)
            {
                this._process = proc;
            }

            var stderrTask = Task.Run(
                async () =>
                {
                    try
                    {
                        while (true)
                        {
                            var errLine = await proc.StandardError.ReadLineAsync(ct).ConfigureAwait(false);
                            if (errLine == null)
                            {
                                break;
                            }

                            if (!String.IsNullOrWhiteSpace(errLine))
                            {
                                PluginLog.Warning($"[backend stderr] {errLine}");
                            }
                        }
                    }
                    catch (OperationCanceledException)
                    {
                    }
                    catch (Exception ex)
                    {
                        PluginLog.Warning($"[backend stderr read] {ex.Message}");
                    }
                },
                ct);

            try
            {
                while (!ct.IsCancellationRequested)
                {
                    var line = await proc.StandardOutput.ReadLineAsync(ct).ConfigureAwait(false);
                    if (line == null)
                    {
                        break;
                    }

                    if (!String.IsNullOrWhiteSpace(line))
                    {
                        this.HandleMessage(line);
                    }
                }
            }
            finally
            {
                lock (this._procLock)
                {
                    if (ReferenceEquals(this._process, proc))
                    {
                        this._process = null;
                    }
                }

                if (!proc.HasExited)
                {
                    try
                    {
                        proc.Kill(entireProcessTree: true);
                    }
                    catch
                    {
                        // Ignore cleanup races.
                    }
                }

                try
                {
                    await stderrTask.ConfigureAwait(false);
                }
                catch
                {
                }
            }
        }

        private void HandleMessage(String jsonLine)
        {
            try
            {
                using var doc = JsonDocument.Parse(jsonLine);
                var root = doc.RootElement;
                if (!root.TryGetProperty("type", out var typeProp))
                {
                    return;
                }

                var msgType = typeProp.GetString();
                switch (msgType)
                {
                    case "image":
                    {
                        var key = root.GetProperty("key").GetString();
                        var svg = root.GetProperty("svg").GetString();
                        if (String.IsNullOrEmpty(key) || String.IsNullOrEmpty(svg))
                        {
                            return;
                        }

                        if (BitmapImage.TryCreateFromSvg(svg, out var img) && img != null)
                        {
                            this._svgImages[key] = img;
                            foreach (var cacheKey in this._renderedImages.Keys.Where(k => k.Key == key).ToArray())
                            {
                                this._renderedImages.TryRemove(cacheKey, out _);
                            }

                            this.ImageUpdated?.Invoke(key);
                        }
                        else
                        {
                            PluginLog.Warning($"Failed to parse SVG image for key '{key}'");
                        }

                        break;
                    }
                    case "folderLayout":
                    {
                        if (root.TryGetProperty("actions", out var actionsProp) && actionsProp.ValueKind == JsonValueKind.Array)
                        {
                            this.FolderActions = actionsProp
                                .EnumerateArray()
                                .Select(el => el.GetString())
                                .Where(s => !String.IsNullOrEmpty(s))
                                .ToArray();
                            this.FolderLayoutChanged?.Invoke();
                        }

                        break;
                    }
                    case "folderClose":
                    {
                        this.FolderCloseRequested?.Invoke();
                        break;
                    }
                    case "appearance":
                    {
                        if (root.TryGetProperty("keyTheme", out var themeProp))
                        {
                            this.KeyTheme = themeProp.GetString() ?? "graphite";
                        }

                        if (root.TryGetProperty("highContrast", out var hcProp))
                        {
                            this.HighContrast = hcProp.GetBoolean();
                        }

                        this.AppearanceUpdated?.Invoke();
                        break;
                    }
                    case "log":
                    {
                        var level = root.TryGetProperty("level", out var lvlProp) ? lvlProp.GetString() : "info";
                        var msg = root.TryGetProperty("message", out var msgProp) ? msgProp.GetString() : String.Empty;
                        if (level == "error")
                        {
                            PluginLog.Error($"[backend] {msg}");
                        }
                        else if (level == "warn")
                        {
                            PluginLog.Warning($"[backend] {msg}");
                        }
                        else
                        {
                            PluginLog.Info($"[backend] {msg}");
                        }

                        break;
                    }
                    case "ready":
                    {
                        PluginLog.Info("OrcaDeck backend ready.");
                        break;
                    }
                }
            }
            catch (Exception ex)
            {
                PluginLog.Warning($"Error parsing backend message: {ex.Message}");
            }
        }

        private static String ResolveBackendScriptPath()
        {
            var assembly = Assembly.GetExecutingAssembly();

            // Prefer the file next to the DLL when loaded from disk (e.g. local dev).
            var assemblyDir = Path.GetDirectoryName(assembly.Location);
            if (!String.IsNullOrEmpty(assemblyDir))
            {
                var sideBySide = Path.Combine(assemblyDir, "backend", "orca-deck-backend.mjs");
                if (File.Exists(sideBySide))
                {
                    return sideBySide;
                }
            }

            // LogiPluginService loads plugin assemblies into memory / shadow copies, so extract the embedded bundle.
            using var stream = assembly.GetManifestResourceStream("orca-deck-backend.mjs");
            if (stream == null)
            {
                return null;
            }

            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            var runtimeDir = Path.Combine(home, ".orca-deck", "runtime");
            Directory.CreateDirectory(runtimeDir);
            var targetPath = Path.Combine(runtimeDir, "orca-deck-backend.mjs");
            var tempPath = Path.Combine(runtimeDir, $"orca-deck-backend.{Environment.ProcessId}.tmp");

            using (var fs = File.Create(tempPath))
            {
                stream.CopyTo(fs);
            }

            File.Move(tempPath, targetPath, overwrite: true);
            return targetPath;
        }

        private static String ResolveNodeExecutable()
        {
            var envOverride = Environment.GetEnvironmentVariable("ORCA_DECK_NODE");
            if (!String.IsNullOrEmpty(envOverride) && File.Exists(envOverride))
            {
                return envOverride;
            }

            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            var candidates = new[]
            {
                "/opt/homebrew/bin/node",
                "/usr/local/bin/node",
                Path.Combine(home, ".volta", "bin", "node"),
                Path.Combine(home, ".asdf", "shims", "node"),
                Path.Combine(home, ".local", "share", "mise", "shims", "node"),
                "/usr/bin/node",
            };

            foreach (var path in candidates)
            {
                if (File.Exists(path))
                {
                    return path;
                }
            }

            // Check nvm versions directory (newest version first).
            var nvmVersions = Path.Combine(home, ".nvm", "versions", "node");
            if (Directory.Exists(nvmVersions))
            {
                var nvmNode = Directory.GetDirectories(nvmVersions)
                    .OrderByDescending(d => d, StringComparer.Ordinal)
                    .Select(d => Path.Combine(d, "bin", "node"))
                    .FirstOrDefault(File.Exists);
                if (nvmNode != null)
                {
                    return nvmNode;
                }
            }

            var pathVar = Environment.GetEnvironmentVariable("PATH") ?? String.Empty;
            foreach (var dir in pathVar.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
            {
                var p = Path.Combine(dir, "node");
                if (File.Exists(p))
                {
                    return p;
                }
            }

            return null;
        }

        public void Dispose()
        {
            if (this._disposed)
            {
                return;
            }

            this._disposed = true;
            try
            {
                Process proc;
                lock (this._procLock)
                {
                    proc = this._process;
                }

                if (proc != null && !proc.HasExited)
                {
                    try
                    {
                        proc.StandardInput.WriteLine("{\"type\":\"shutdown\"}");
                        proc.StandardInput.Flush();
                        proc.StandardInput.Close();
                        proc.WaitForExit(1500);
                    }
                    catch
                    {
                    }

                    if (!proc.HasExited)
                    {
                        try
                        {
                            proc.Kill(entireProcessTree: true);
                        }
                        catch
                        {
                        }
                    }
                }
            }
            finally
            {
                this._cts.Cancel();
                this._cts.Dispose();
                this._writeLock.Dispose();
            }
        }
    }
}
