using System.Globalization;
using Autodesk.Revit.DB;
using Scout.Revit.Core;

namespace Scout.Revit;

/// <summary>Reads the open model. Nothing here changes it, reloads it or synchronizes it.</summary>
public static class ModelReader
{
    public static ModelRef Reference(Document doc)
    {
        var model = new ModelRef { Name = doc.Title };
        if (doc.IsModelInCloud)
        {
            var cloud = doc.GetCloudModelPath();
            model.CloudProject = cloud.GetProjectGUID().ToString();
            model.CloudModel = cloud.GetModelGUID().ToString();
        }
        model.Path = doc.IsWorkshared && doc.GetWorksharingCentralModelPath() is { } central
            ? ModelPathUtils.ConvertModelPathToUserVisiblePath(central)
            : doc.PathName;
        return model;
    }

    /// <summary>The sheets of the set as it is now, so sheets added later in Revit are included.</summary>
    public static List<ViewSheet> Sheets(Document doc, RevitSet set)
    {
        IEnumerable<ViewSheet> sheets;
        if (set.SheetSet.Length > 0)
        {
            var saved = new FilteredElementCollector(doc).OfClass(typeof(ViewSheetSet)).Cast<ViewSheetSet>()
                .FirstOrDefault(s => s.Name == set.SheetSet)
                ?? throw new InvalidOperationException($"The sheet set \"{set.SheetSet}\" is not in this model.");
            sheets = saved.Views.Cast<View>().OfType<ViewSheet>();
        }
        else
        {
            sheets = set.Sheets.Select(id => doc.GetElement(id) as ViewSheet
                ?? throw new InvalidOperationException("One of the sheets of this set is no longer in the model."));
        }
        return sheets.Where(s => !s.IsPlaceholder && s.CanBePrinted)
            .OrderBy(s => s.SheetNumber, StringComparer.OrdinalIgnoreCase).ToList();
    }

    public static SheetName Name(Document doc, ViewSheet sheet, List<NamePiece> pieces) =>
        Naming.Resolve(pieces.Count > 0 ? pieces : Naming.Default(),
            piece => Text(Find(piece.Source == "project" ? doc.ProjectInformation : sheet, piece)));

    public static ModelState State(Document doc, IEnumerable<ViewSheet> sheets)
    {
        var state = new ModelState { Modified = doc.IsModified, HasAllFromCentral = HasAllFromCentral(doc) };
        if (!state.Modified) state.DocumentVersion = Version(doc);
        state.Links = Links(doc);
        foreach (var sheet in sheets) state.Sheets[sheet.UniqueId] = Fingerprint(doc, sheet);
        return state;
    }

    private static string Version(Document doc) => Document.GetDocumentVersion(doc).VersionGUID.ToString();

    private static bool? HasAllFromCentral(Document doc)
    {
        if (!doc.IsWorkshared) return true;
        if (doc.IsDetached) return null;
        try
        {
            return doc.HasAllChangesFromCentral();
        }
        catch (Autodesk.Revit.Exceptions.ApplicationException)
        {
            return null; // No connection, or the central model is busy.
        }
    }

    private static Dictionary<string, string> Links(Document doc)
    {
        var links = new Dictionary<string, string>();
        var types = new FilteredElementCollector(doc).OfClass(typeof(RevitLinkType)).Cast<RevitLinkType>();
        foreach (var type in types.Where(t => !t.IsNestedLink)) links[type.UniqueId] = "";
        foreach (var link in new FilteredElementCollector(doc).OfClass(typeof(RevitLinkInstance)).Cast<RevitLinkInstance>())
        {
            if (link.GetLinkDocument() is { } linked && doc.GetElement(link.GetTypeId()) is { } type && links.ContainsKey(type.UniqueId))
                links[type.UniqueId] = Version(linked);
        }
        return links;
    }

    /// <summary>
    /// Changes when something the sheet shows is added, edited or removed: its own elements, the
    /// placed views and schedules with what they contain, and the types and templates they use.
    /// </summary>
    private static string Fingerprint(Document doc, ViewSheet sheet)
    {
        var seen = new HashSet<ElementId> { sheet.Id, doc.ProjectInformation.Id };
        var views = new HashSet<ElementId>(sheet.GetAllPlacedViews()) { sheet.Id };
        foreach (var schedule in new FilteredElementCollector(doc, sheet.Id).OfClass(typeof(ScheduleSheetInstance)).Cast<ScheduleSheetInstance>())
            views.Add(schedule.ScheduleId);
        foreach (var id in views)
        {
            seen.Add(id);
            if (doc.GetElement(id) is View view)
            {
                seen.Add(view.ViewTemplateId);
                if (view.AreGraphicsOverridesAllowed()) seen.UnionWith(view.GetFilters());
            }
            foreach (var element in new FilteredElementCollector(doc, id))
            {
                seen.Add(element.Id);
                seen.Add(element.GetTypeId());
            }
        }
        var parts = seen.Select(doc.GetElement).Where(e => e is not null)
            .Select(e => e.UniqueId + e.VersionGuid.ToString("N")).OrderBy(s => s, StringComparer.Ordinal);
        return Store.Hash(string.Join("\n", parts));
    }

    private static Parameter? Find(Element element, NamePiece piece)
    {
        if (Guid.TryParse(piece.Id, out var shared)) return element.get_Parameter(shared);
        if (Enum.TryParse(piece.Id, out BuiltInParameter known) && element.get_Parameter(known) is { } parameter) return parameter;
        return element.LookupParameter(piece.Parameter);
    }

    private static string? Text(Parameter? parameter) => parameter?.StorageType switch
    {
        null => null,
        StorageType.String => parameter.AsString(),
        StorageType.Integer => parameter.AsValueString() ?? parameter.AsInteger().ToString(CultureInfo.InvariantCulture),
        _ => parameter.AsValueString(),
    };
}
