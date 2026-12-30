using Newtonsoft.Json.Linq;
using Scout.Revit.Core;
using Xunit;

public sealed class CoreTests : IDisposable
{
    private const string Project = "0123456789ab";
    private readonly string _root = Directory.CreateTempSubdirectory("scout").FullName;
    private readonly Store _store;

    public CoreTests()
    {
        _store = new Store(_root);
        Directory.CreateDirectory(Path.Combine(_root, "_SCOUT/projects", Project, "sets"));
        Directory.CreateDirectory(Path.Combine(_root, "North/PDF"));
        File.WriteAllText(Path.Combine(_root, "_SCOUT/projects", Project, "project.json"), """{"folder":"North"}""");
    }

    public void Dispose() => Directory.Delete(_root, true);

    private static SheetName Name(string number, string name, List<NamePiece>? pieces = null) =>
        Naming.Resolve(pieces ?? Naming.Default(), p => p.Id == "SHEET_NUMBER" ? number : name);

    [Fact]
    public void Names_follow_the_pieces()
    {
        Assert.Equal("E03 - PLANTA ELÉCTRICA", Name("E03", "PLANTA ELÉCTRICA").Name);
        var pieces = Naming.Default();
        pieces[0].Prefix = "["; pieces[0].Suffix = "]"; pieces[0].Separator = "_";
        Assert.Equal("[E03]_Power", Name("E03", "Power", pieces).Name);
    }

    [Fact]
    public void Names_report_problems()
    {
        var empty = Name("E03", " ");
        Assert.Equal("E03", empty.Name);
        Assert.Equal(new[] { "Sheet Name" }, empty.EmptyParameters);
        var invalid = Name("E03", "VOICE/DATA.");
        Assert.True(invalid.ReplacedCharacters);
        Assert.Equal("E03 - VOICE-DATA", invalid.Name);
        Assert.Equal(new[] { "a" }, Naming.Repeated(new[] { "a", "A", "b" }));
    }

    [Fact]
    public void A_set_keeps_unknown_fields_and_owns_its_output_folder()
    {
        var path = Path.Combine(_root, "_SCOUT/projects", Project, "sets", "aaaaaaaaaaaa.json");
        File.WriteAllText(path, """{"id":"aaaaaaaaaaaa","name":"Power","future":1,"revit":{"later":true,"outputs":[{"format":"pdf","folder":"PDF"}]}}""");
        var set = Assert.Single(_store.Sets(Project));
        _store.SaveSet(Project, set);
        var again = JObject.Parse(File.ReadAllText(path));
        Assert.Equal(1, (int)again["future"]!);
        Assert.True((bool)again["revit"]!["later"]!);
        Assert.Equal("PDF", (string)again["folders"]![0]!);
        Assert.Empty(Directory.GetFiles(Path.GetDirectoryName(path)!, "*.scout-tmp"));
    }

    [Fact]
    public void Returns_the_last_export_and_keeps_sheet_ids()
    {
        foreach (var at in new[] { 5, 9, 7 })
            _store.SaveExport(Project, new ExportRecord { Id = Store.NewId(), Set = "s", At = at, Sheets = { ["ABC-1"] = "x" } });
        var last = _store.LastExport(Project, "s")!;
        Assert.Equal(9, last.At);
        Assert.Equal("x", last.Sheets["ABC-1"]);
        Assert.Null(_store.LastExport(Project, "other"));
    }

    [Fact]
    public void Keeps_the_previous_file()
    {
        var file = Path.Combine(_root, "North/PDF/E01.pdf");
        File.WriteAllText(file, "old");
        _store.SaveVersion(Project, "PDF/E01.pdf", "", "ana");
        var source = Path.Combine(_root, "new.pdf");
        File.WriteAllText(source, "new");
        Store.Place(source, file);
        Assert.Equal("new", File.ReadAllText(file));
        var folder = Assert.Single(Directory.GetDirectories(Path.Combine(_root, "_SCOUT/projects", Project, "versions")));
        Assert.Equal("old", File.ReadAllText(Path.Combine(folder, "E01.pdf")));
        Assert.Equal("PDF/E01.pdf", (string)JObject.Parse(File.ReadAllText(Path.Combine(folder, "version.json")))["rel"]!);
    }

    [Theory]
    [InlineData("../x")]
    [InlineData("C:/x")]
    [InlineData("/x")]
    [InlineData("..\\x")]
    public void Never_leaves_the_folder(string rel) =>
        Assert.Throws<ArgumentException>(() => Store.Inside(_root, rel));

    [Fact]
    public void Cloud_models_match_by_identifier()
    {
        var a = new ModelRef { CloudProject = "p", CloudModel = "M", Path = "one" };
        Assert.True(a.Same(new ModelRef { CloudProject = "P", CloudModel = "m", Path = "two" }));
        Assert.False(a.Same(new ModelRef { Path = "one" }));
        Assert.False(new ModelRef().Same(new ModelRef()));
    }

    private static ExportRecord Exported() => new()
    {
        Complete = true, DocumentVersion = "v1", Sheets = { ["s"] = "1" }, Links = { ["arq"] = "a1" },
    };

    private static ModelState State() => new()
    {
        HasAllFromCentral = true, DocumentVersion = "v1", Sheets = { ["s"] = "1" }, Links = { ["arq"] = "a1" },
    };

    private static Freshness After(Action<ModelState> change)
    {
        var state = State();
        change(state);
        return FreshnessRule.Compare(Exported(), state);
    }

    [Fact]
    public void Tells_whether_a_set_is_up_to_date()
    {
        Assert.Equal(Freshness.UpToDate, After(_ => { }));
        Assert.Equal(Freshness.UpToDate, After(s => s.DocumentVersion = "v2")); // changed something no sheet shows
        Assert.Equal(Freshness.MayHaveChanged, After(s => { s.DocumentVersion = "v2"; s.Sheets["s"] = "2"; }));
        Assert.Equal(Freshness.MayHaveChanged, After(s => s.Sheets["new"] = "1"));
        Assert.Equal(Freshness.MayHaveChanged, After(s => s.Links["arq"] = "a2"));
        Assert.Equal(Freshness.SaveFirst, After(s => s.Modified = true));
        Assert.Equal(Freshness.CentralHasChanges, After(s => s.HasAllFromCentral = false));
    }

    [Fact]
    public void Never_says_up_to_date_without_proof()
    {
        Assert.Equal(Freshness.CouldNotCheck, After(s => s.HasAllFromCentral = null));
        Assert.Equal(Freshness.CouldNotCheck, After(s => s.Links["arq"] = ""));
        Assert.Equal(Freshness.CouldNotCheck, FreshnessRule.Compare(null, State()));
        foreach (var change in new Action<ExportRecord>[] { e => e.Complete = false, e => e.DocumentVersion = "", e => e.Sheets.Clear() })
        {
            var export = Exported();
            change(export);
            Assert.Equal(Freshness.CouldNotCheck, FreshnessRule.Compare(export, State()));
        }
    }
}
