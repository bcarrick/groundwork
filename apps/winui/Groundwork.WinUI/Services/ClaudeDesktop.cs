using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Groundwork.Services;

/// <summary>
/// Adds Groundwork's connector (groundwork-mcp.exe) to Claude Desktop's claude_desktop_config.json, so nobody has to
/// merge JSON by hand. Every other setting in the file (Claude keeps its own "preferences" there) is kept as it is;
/// the file is backed up first and is never rewritten if it can't be read as JSON.
/// </summary>
public static class ClaudeDesktop
{
    /// <summary>The name of Groundwork's entry under mcpServers (the same one the Claude Code setup command uses).</summary>
    public const string ServerName = "groundwork-windows";

    private const string ConfigName = "claude_desktop_config.json";

    public sealed record Outcome(bool Ok, string Message, List<string> Files, bool ClaudeRunning);

    public static string ConnectorPath => Path.Combine(AppPaths.ExeDir, "groundwork-mcp.exe");

    /// <summary>
    /// Claude Desktop's config folders on this PC. The regular installer keeps the file in %APPDATA%\Claude; the
    /// Microsoft Store (MSIX) build may keep it in its own redirected copy of AppData under %LOCALAPPDATA%\Packages.
    /// Every folder that exists is returned, so whichever Claude is installed sees the connector. If none exists yet,
    /// %APPDATA%\Claude is returned so the entry is there once Claude is installed.
    /// </summary>
    public static List<string> ConfigDirs()
    {
        var dirs = new List<string>();
        var roaming = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Claude");
        if (Directory.Exists(roaming)) dirs.Add(roaming);
        try
        {
            var packages = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Packages");
            if (Directory.Exists(packages))
                foreach (var pkg in Directory.EnumerateDirectories(packages, "*Claude*"))
                {
                    var dir = Path.Combine(pkg, "LocalCache", "Roaming", "Claude");
                    if (Directory.Exists(dir)) dirs.Add(dir);
                }
        }
        catch (Exception e) { Log.Error("Looking for the Store build of Claude failed", e); }
        if (dirs.Count == 0) dirs.Add(roaming);
        return dirs;
    }

    public static Outcome AddConnector() => AddConnector(ConnectorPath, ConfigDirs());

    public static Outcome AddConnector(string connectorPath, IEnumerable<string> configDirs)
    {
        if (!File.Exists(connectorPath))
            return new Outcome(false,
                $"This copy of Groundwork has no connector ({Path.GetFileName(connectorPath)} is missing next to Groundwork.exe). Reinstall Groundwork with the latest installer.",
                new List<string>(), IsClaudeRunning());

        var written = new List<string>();
        var problems = new List<string>();
        foreach (var dir in configDirs)
        {
            var file = Path.Combine(dir, ConfigName);
            try
            {
                MergeInto(file, connectorPath); // false = already set up, which counts as done too
                written.Add(file);
            }
            catch (Exception e)
            {
                Log.Error($"Adding the Claude connector to {file} failed", e);
                problems.Add($"{file}: {e.Message}");
            }
        }

        var running = IsClaudeRunning();
        if (problems.Count > 0 && written.Count == 0)
            return new Outcome(false, "Groundwork couldn't add itself to Claude Desktop. " + string.Join(" ", problems), written, running);

        var msg = "Groundwork is set up in Claude Desktop. " + (running
            ? "Quit Claude completely (right-click its icon by the clock → Quit) and open it again to load it."
            : "Open Claude Desktop and Groundwork's tools will be there.");
        if (problems.Count > 0) msg += " Some copies couldn't be changed: " + string.Join(" ", problems);
        return new Outcome(true, msg, written, running);
    }

    /// <summary>
    /// Puts Groundwork's entry in one config file, keeping everything else. Returns false when it was already there
    /// (nothing written). Throws, without touching the file, when the file isn't readable JSON.
    /// </summary>
    public static bool MergeInto(string file, string connectorPath)
    {
        JsonObject root;
        string? original = null;
        if (File.Exists(file))
        {
            original = File.ReadAllText(file);
            if (string.IsNullOrWhiteSpace(original)) root = new JsonObject();
            else
            {
                JsonNode? parsed;
                try
                {
                    parsed = JsonNode.Parse(original, documentOptions: new JsonDocumentOptions
                    {
                        AllowTrailingCommas = true,
                        CommentHandling = JsonCommentHandling.Skip,
                    });
                }
                catch (JsonException e)
                {
                    throw new InvalidOperationException($"it isn't valid JSON ({e.Message}), so it was left alone", e);
                }
                root = parsed as JsonObject ?? throw new InvalidOperationException("it isn't a JSON object, so it was left alone");
            }
        }
        else root = new JsonObject();

        if (root["mcpServers"] is not JsonObject servers)
        {
            if (root["mcpServers"] != null)
                throw new InvalidOperationException("its \"mcpServers\" isn't an object, so it was left alone");
            servers = new JsonObject();
            root["mcpServers"] = servers;
        }

        if (servers[ServerName] is JsonObject existing &&
            string.Equals(existing["command"]?.GetValue<string>(), connectorPath, StringComparison.OrdinalIgnoreCase))
            return false;

        servers[ServerName] = new JsonObject
        {
            ["command"] = connectorPath,
            ["args"] = new JsonArray(),
        };

        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        if (original != null)
            File.Copy(file, file + ".groundwork-backup-" + DateTime.Now.ToString("yyyyMMdd-HHmmss"), overwrite: true);

        var json = root.ToJsonString(new JsonSerializerOptions { WriteIndented = true });
        var temp = file + ".groundwork-tmp";
        File.WriteAllText(temp, json + Environment.NewLine, new UTF8Encoding(false));
        File.Move(temp, file, overwrite: true);
        Log.Info($"Added the Claude connector ({connectorPath}) to {file}");
        return true;
    }

    public static bool IsClaudeRunning()
    {
        try { return Process.GetProcessesByName("Claude").Length > 0; }
        catch { return false; }
    }
}
