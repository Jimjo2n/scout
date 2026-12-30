using Autodesk.Revit.DB;
using Newtonsoft.Json;
using Scout.Revit.Core;

namespace Scout.Revit;

public static class FreshnessCheck
{
    /// <summary>
    /// Says whether the last export of the set still matches the model. It never reloads:
    /// on CentralHasChanges, offer it to the person and call this again.
    /// </summary>
    public static Freshness Run(Document doc, Store store, string project, FileSet set)
    {
        if (set.Revit is not { } revit || !revit.Model.Same(ModelReader.Reference(doc))) return Freshness.CouldNotCheck;
        try
        {
            return FreshnessRule.Compare(store.LastExport(project, set.Id), ModelReader.State(doc, ModelReader.Sheets(doc, revit)));
        }
        catch (Exception error) when (error is Autodesk.Revit.Exceptions.ApplicationException
            or InvalidOperationException or System.IO.IOException or JsonException)
        {
            return Freshness.CouldNotCheck;
        }
    }
}
