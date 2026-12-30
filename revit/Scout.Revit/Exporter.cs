using System.IO;
using Autodesk.Revit.DB;
using Newtonsoft.Json.Linq;
using Scout.Revit.Core;

namespace Scout.Revit;

/// <summary>One file that the export will write.</summary>
public sealed class PlannedFile
{
    public ViewSheet Sheet { get; set; } = null!;
    public SetOutput Output { get; set; } = null!;
    public SheetName Name { get; set; } = null!;
    public string Rel { get; set; } = "";
    public string Path { get; set; } = "";
    public bool Replaces { get; set; }
}

/// <summary>Exports a set sheet by sheet. Call it from a Revit command, with no transaction open.</summary>
public sealed class Exporter
{
    private readonly Document _doc;
    private readonly Store _store;
    private readonly string _project;
    private readonly FileSet _set;
    private readonly RevitSet _revit;

    public Exporter(Document doc, Store store, string project, FileSet set)
    {
        _doc = doc;
        _store = store;
        _project = project;
        _set = set;
        _revit = set.Revit ?? throw new ArgumentException("This set is not linked to Revit.");
        if (!_revit.Model.Same(ModelReader.Reference(doc)))
            throw new InvalidOperationException("This set belongs to another model.");
    }

    /// <summary>What will be created and replaced. Show it before calling Run. Writes nothing.</summary>
    public List<PlannedFile> Plan()
    {
        var sheets = ModelReader.Sheets(_doc, _revit);
        if (sheets.Count == 0) throw new InvalidOperationException("The set has no sheets to export.");
        if (_revit.Outputs.Count == 0) throw new InvalidOperationException("Choose PDF or DWG for this set.");
        var folder = _store.ProjectFolder(_project);
        var plan = new List<PlannedFile>();
        foreach (var output in _revit.Outputs)
        {
            if (output.Format is not ("pdf" or "dwg")) throw new InvalidOperationException($"Unknown format: {output.Format}.");
            foreach (var sheet in sheets)
            {
                var name = ModelReader.Name(_doc, sheet, _revit.Naming);
                if (name.Name.Length == 0) throw new InvalidOperationException($"Sheet {sheet.SheetNumber} has no file name.");
                var rel = $"{output.Folder.Replace('\\', '/').Trim('/')}/{name.Name}.{output.Format}".TrimStart('/');
                var path = Store.Inside(folder, rel);
                plan.Add(new PlannedFile { Sheet = sheet, Output = output, Name = name, Rel = rel, Path = path, Replaces = File.Exists(path) });
            }
        }
        var repeated = Naming.Repeated(plan.Select(p => p.Rel));
        if (repeated.Count > 0) throw new InvalidOperationException($"More than one sheet would be saved as {repeated[0]}.");
        return plan;
    }

    /// <summary>Exports the plan and records it. A sheet that fails does not stop the others.</summary>
    public ExportRecord Run(List<PlannedFile> plan, string user, Action<int, int>? progress = null)
    {
        // Read before exporting, so a change made later is never taken as exported.
        var state = ModelReader.State(_doc, plan.Select(p => p.Sheet).GroupBy(s => s.Id).Select(g => g.First()));
        var record = new ExportRecord
        {
            Id = Store.NewId(), Set = _set.Id, SetName = _set.Name, Model = ModelReader.Reference(_doc),
            DocumentVersion = state.DocumentVersion, Links = state.Links, Sheets = state.Sheets, By = user,
        };
        var temporary = Path.Combine(Path.GetTempPath(), "Scout-" + record.Id);
        try
        {
            for (var i = 0; i < plan.Count; i++)
            {
                progress?.Invoke(i, plan.Count);
                record.Files.Add(Export(plan[i], Path.Combine(temporary, i.ToString()), user));
            }
        }
        finally
        {
            if (Directory.Exists(temporary)) Directory.Delete(temporary, true);
        }
        progress?.Invoke(plan.Count, plan.Count);
        record.Complete = record.Files.Count > 0 && record.Files.All(f => f.Error.Length == 0);
        record.At = Store.Now();
        _store.SaveExport(_project, record);
        return record;
    }

    private ExportedFile Export(PlannedFile file, string temporary, string user)
    {
        var result = new ExportedFile
        {
            Rel = file.Rel, Number = file.Sheet.SheetNumber, Name = file.Sheet.Name, Format = file.Output.Format,
        };
        try
        {
            Directory.CreateDirectory(temporary);
            // A plain name avoids what Revit adds to DWG names. The final name is given below.
            var done = file.Output.Format == "pdf"
                ? _doc.Export(temporary, new List<ElementId> { file.Sheet.Id }, Pdf(file.Output.Options))
                : _doc.Export(temporary, "sheet", new List<ElementId> { file.Sheet.Id }, Dwg(file.Output.Options));
            var written = Directory.GetFiles(temporary, "*." + file.Output.Format);
            if (!done || written.Length != 1 || new FileInfo(written[0]).Length == 0)
                throw new InvalidOperationException("Revit did not produce the file.");
            if (_revit.KeepPrevious && File.Exists(file.Path))
                _store.SaveVersion(_project, file.Rel, $"Before exporting {_set.Name} from Revit", user);
            Store.Place(written[0], file.Path);
        }
        catch (Exception error)
        {
            result.Error = error.Message;
        }
        return result;
    }

    internal static PDFExportOptions Pdf(JObject options)
    {
        bool On(string name, bool otherwise) => options.Value<bool?>(name) ?? otherwise;
        return new PDFExportOptions
        {
            Combine = true, // One sheet per call, so FileName is used as it is.
            FileName = "sheet",
            PaperFormat = ExportPaperFormat.Default, // The size of the sheet.
            ZoomType = On("fitToPage", false) ? ZoomType.FitToPage : ZoomType.Zoom,
            ZoomPercentage = 100,
            PaperPlacement = PaperPlacementType.Center,
            ColorDepth = options.Value<string>("color") switch
            {
                "gray" => ColorDepthType.GrayScale,
                "black" => ColorDepthType.BlackLine,
                _ => ColorDepthType.Color,
            },
            RasterQuality = options.Value<string>("quality") switch
            {
                "low" => RasterQualityType.Low,
                "medium" => RasterQualityType.Medium,
                "presentation" => RasterQualityType.Presentation,
                _ => RasterQualityType.High,
            },
            AlwaysUseRaster = On("raster", false),
            HideReferencePlane = On("hideReferencePlanes", true),
            HideScopeBoxes = On("hideScopeBoxes", true),
            HideCropBoundaries = On("hideCropBoundaries", true),
            HideUnreferencedViewTags = On("hideUnreferencedViewTags", true),
            MaskCoincidentLines = On("maskCoincidentLines", true),
            ViewLinksInBlue = On("viewLinksInBlue", false),
            StopOnError = true,
        };
    }

    private DWGExportOptions Dwg(JObject options)
    {
        var setup = options.Value<string>("setup") ?? "";
        var dwg = setup.Length == 0
            ? new DWGExportOptions()
            : DWGExportOptions.GetPredefinedOptions(_doc, setup)
                ?? throw new InvalidOperationException($"The DWG setup \"{setup}\" is not in this model.");
        dwg.MergedViews = true; // One file per sheet, without external references.
        return dwg;
    }
}

