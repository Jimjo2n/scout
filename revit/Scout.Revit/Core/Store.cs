using System.Security.Cryptography;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Newtonsoft.Json.Serialization;

namespace Scout.Revit.Core;

public sealed class ModelRef
{
    public string CloudProject { get; set; } = "";
    public string CloudModel { get; set; } = "";
    public string Path { get; set; } = "";
    public string Name { get; set; } = "";

    /// <summary>A cloud model is known by its identifiers, so the link survives a move or a new name.</summary>
    public bool Same(ModelRef other) => CloudModel.Length > 0 || other.CloudModel.Length > 0
        ? Equal(CloudModel, other.CloudModel) && Equal(CloudProject, other.CloudProject)
        : Path.Length > 0 && Equal(Path, other.Path);

    private static bool Equal(string a, string b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
}

public sealed class SetOutput
{
    /// <summary>"pdf" or "dwg".</summary>
    public string Format { get; set; } = "pdf";
    /// <summary>Relative to the project folder, with "/".</summary>
    public string Folder { get; set; } = "";
    public JObject Options { get; set; } = new();
}

/// <summary>What the extension keeps in the "revit" field of a set.</summary>
public sealed class RevitSet
{
    public ModelRef Model { get; set; } = new();
    /// <summary>Name of a sheet set saved in Revit. When empty, Sheets is used.</summary>
    public string SheetSet { get; set; } = "";
    public List<string> Sheets { get; set; } = new();
    public List<SetOutput> Outputs { get; set; } = new();
    public List<NamePiece> Naming { get; set; } = new();
    public bool KeepPrevious { get; set; }
    [JsonExtensionData] public IDictionary<string, JToken> Other { get; set; } = new Dictionary<string, JToken>();
}

public sealed class FileSet
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public List<string> Files { get; set; } = new();
    public List<string> Folders { get; set; } = new();
    public long At { get; set; }
    public string By { get; set; } = "";
    [JsonProperty(NullValueHandling = NullValueHandling.Ignore)] public RevitSet? Revit { get; set; }
    [JsonExtensionData] public IDictionary<string, JToken> Other { get; set; } = new Dictionary<string, JToken>();
}

public sealed class ExportedFile
{
    /// <summary>Relative to the project folder.</summary>
    public string Rel { get; set; } = "";
    public string Number { get; set; } = "";
    public string Name { get; set; } = "";
    public string Format { get; set; } = "";
    public string Error { get; set; } = "";
}

public sealed class ExportRecord
{
    public string Id { get; set; } = "";
    public string Set { get; set; } = "";
    public string SetName { get; set; } = "";
    public ModelRef Model { get; set; } = new();
    /// <summary>Empty when the model had unsaved changes, because no saved version matches the files.</summary>
    public string DocumentVersion { get; set; } = "";
    /// <summary>Linked model to version. Empty version when the link was not loaded.</summary>
    public Dictionary<string, string> Links { get; set; } = new();
    public bool Complete { get; set; }
    public List<ExportedFile> Files { get; set; } = new();
    /// <summary>Sheet UniqueId to fingerprint.</summary>
    public Dictionary<string, string> Sheets { get; set; } = new();
    public long At { get; set; }
    public string By { get; set; } = "";
}

/// <summary>Reads and writes the same files as the app. See src-tauri/src/store.rs.</summary>
public sealed class Store
{
    private static readonly JsonSerializerSettings Json = new()
    {
        Formatting = Formatting.Indented,
        ContractResolver = new DefaultContractResolver
        {
            // Dictionary keys are identifiers and stay as they are.
            NamingStrategy = new CamelCaseNamingStrategy(processDictionaryKeys: false, overrideSpecifiedNames: true),
        },
    };

    private readonly string _root;

    public Store(string root) => _root = root;

    public static string LocalFolder => Environment.GetEnvironmentVariable("SCOUT_DATA") is { Length: > 0 } folder
        ? folder
        : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Scout");

    /// <summary>The shared folder chosen in the app, or null when Scout has not been set up.</summary>
    public static string? ReadRoot()
    {
        var path = Path.Combine(LocalFolder, "settings.json");
        if (!File.Exists(path)) return null;
        var root = JObject.Parse(File.ReadAllText(path)).Value<string>("root");
        return string.IsNullOrWhiteSpace(root) ? null : root;
    }

    public static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public static string NewId()
    {
        var bytes = new byte[6];
        using var random = RandomNumberGenerator.Create();
        random.GetBytes(bytes);
        return Hex(bytes);
    }

    public static bool ValidId(string id) =>
        id.Length == 12 && id.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');

    public static string Hash(string text)
    {
        using var sha = SHA256.Create();
        return Hex(sha.ComputeHash(Encoding.UTF8.GetBytes(text)));
    }

    /// <summary>Absolute path of the project folder.</summary>
    public string ProjectFolder(string project)
    {
        var folder = JObject.Parse(File.ReadAllText(Path.Combine(ProjectData(project), "project.json"))).Value<string>("folder");
        return Inside(_root, folder ?? "");
    }

    public List<FileSet> Sets(string project)
    {
        var folder = Path.Combine(ProjectData(project), "sets");
        if (!Directory.Exists(folder)) return new();
        var sets = new Dictionary<string, FileSet>();
        // The plain name is the shortest, so it wins over a conflict copy left by the cloud.
        foreach (var file in Directory.GetFiles(folder, "*.json").OrderByDescending(f => f.Length))
        {
            try
            {
                if (JsonConvert.DeserializeObject<FileSet>(File.ReadAllText(file), Json) is { } set && ValidId(set.Id))
                    sets[set.Id] = set;
            }
            catch (JsonException) { } // Half-synced file: it will be readable later.
        }
        return sets.Values.OrderBy(s => s.Name, StringComparer.OrdinalIgnoreCase).ToList();
    }

    public void SaveSet(string project, FileSet set)
    {
        // What is exported has to belong to the set.
        foreach (var output in set.Revit?.Outputs ?? new())
            if (!set.Folders.Contains(output.Folder, StringComparer.OrdinalIgnoreCase)) set.Folders.Add(output.Folder);
        SaveItem(project, "sets", set.Id, set);
    }

    public void SaveExport(string project, ExportRecord record) => SaveItem(project, "exports", record.Id, record);

    public ExportRecord? LastExport(string project, string set)
    {
        var folder = Path.Combine(ProjectData(project), "exports");
        if (!Directory.Exists(folder)) return null;
        ExportRecord? last = null;
        foreach (var file in Directory.GetFiles(folder, "*.json"))
        {
            // An unreadable record could be the newest one, so the caller must not say "up to date".
            var record = JsonConvert.DeserializeObject<ExportRecord>(File.ReadAllText(file), Json)
                ?? throw new JsonException($"{Path.GetFileName(file)} is empty.");
            if (record.Set == set && (last is null || record.At > last.At)) last = record;
        }
        return last;
    }

    /// <summary>Copies a file to the project's versions before it is replaced.</summary>
    public void SaveVersion(string project, string rel, string note, string user)
    {
        var source = Inside(ProjectFolder(project), rel);
        var id = NewId();
        var folder = Path.Combine(ProjectData(project), "versions", id);
        Directory.CreateDirectory(folder);
        var file = Path.GetFileName(source);
        var copy = Path.Combine(folder, file);
        File.Copy(source, copy);
        string sha256;
        using (var sha = SHA256.Create())
        using (var stream = File.OpenRead(copy)) sha256 = Hex(sha.ComputeHash(stream));
        WriteJson(Path.Combine(folder, "version.json"), new
        {
            id, rel, file, note, size = new FileInfo(copy).Length,
            modified = new DateTimeOffset(File.GetLastWriteTimeUtc(source)).ToUnixTimeMilliseconds(),
            sha256, at = Now(), by = user,
        });
    }

    /// <summary>Project linked to a model on this computer, or null.</summary>
    public static string? LinkedProject(ModelRef model) =>
        ReadLinks().FirstOrDefault(l => l.Model.Same(model))?.Project;

    public static void LinkProject(ModelRef model, string project)
    {
        var links = ReadLinks().Where(l => !l.Model.Same(model)).ToList();
        links.Add(new ModelLink { Model = model, Project = project });
        WriteJson(LinksPath, new { links });
    }

    private static string LinksPath => Path.Combine(LocalFolder, "revit.json");

    private static List<ModelLink> ReadLinks() => File.Exists(LinksPath)
        ? JObject.Parse(File.ReadAllText(LinksPath))["links"]?.ToObject<List<ModelLink>>(JsonSerializer.Create(Json)) ?? new()
        : new();

    private sealed class ModelLink
    {
        public ModelRef Model { get; set; } = new();
        public string Project { get; set; } = "";
    }

    /// <summary>Joins and refuses any path that leaves the folder.</summary>
    public static string Inside(string folder, string rel)
    {
        var full = Path.GetFullPath(folder).TrimEnd('/', '\\');
        if (rel.IndexOf(':') >= 0 || rel.StartsWith("/") || rel.StartsWith("\\"))
            throw new ArgumentException("The folder must be inside the project folder.");
        var path = Path.GetFullPath(Path.Combine(full, rel.Replace('\\', '/').Replace('/', Path.DirectorySeparatorChar)))
            .TrimEnd('/', '\\');
        if (path != full && !path.StartsWith(full + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("The folder must be inside the project folder.");
        return path;
    }

    /// <summary>Moves a finished file into place. It passes through the target folder, so nobody sees half a file.</summary>
    public static void Place(string source, string target)
    {
        var folder = Path.GetDirectoryName(target)!;
        Directory.CreateDirectory(folder);
        var temporary = Path.Combine(folder, NewId() + ".scout-tmp");
        try
        {
            File.Copy(source, temporary);
            if (File.Exists(target)) File.Replace(temporary, target, null);
            else File.Move(temporary, target);
        }
        finally
        {
            if (File.Exists(temporary)) File.Delete(temporary);
        }
    }

    private string ProjectData(string project) => ValidId(project)
        ? Path.Combine(_root, "_SCOUT", "projects", project)
        : throw new ArgumentException("Invalid project.");

    private void SaveItem(string project, string kind, string id, object value)
    {
        if (!ValidId(id)) throw new ArgumentException("Invalid item.");
        WriteJson(Path.Combine(ProjectData(project), kind, id + ".json"), value);
    }

    private static void WriteJson(string path, object value)
    {
        var temporary = Path.GetTempFileName();
        try
        {
            File.WriteAllText(temporary, JsonConvert.SerializeObject(value, Json), new UTF8Encoding(false));
            Place(temporary, path);
        }
        finally
        {
            File.Delete(temporary);
        }
    }

    private static string Hex(byte[] bytes) => string.Concat(bytes.Select(b => b.ToString("x2")));
}
