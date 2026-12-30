namespace Scout.Revit.Core;

public enum Freshness { UpToDate, MayHaveChanged, SaveFirst, CentralHasChanges, CouldNotCheck }

/// <summary>What was read from the open model. Null means that it could not be read.</summary>
public sealed class ModelState
{
    public bool Modified { get; set; }
    public bool? HasAllFromCentral { get; set; }
    public string DocumentVersion { get; set; } = "";
    public Dictionary<string, string> Links { get; set; } = new();
    /// <summary>Sheet UniqueId to fingerprint, for the sheets that the set has now.</summary>
    public Dictionary<string, string> Sheets { get; set; } = new();
}

public static class FreshnessRule
{
    /// <summary>Anything unknown ends in CouldNotCheck, never in UpToDate.</summary>
    public static Freshness Compare(ExportRecord? export, ModelState now)
    {
        if (now.Modified) return Freshness.SaveFirst;
        if (now.HasAllFromCentral == false) return Freshness.CentralHasChanges;
        if (now.HasAllFromCentral is null || export is null || !export.Complete) return Freshness.CouldNotCheck;
        if (export.DocumentVersion.Length == 0 || now.DocumentVersion.Length == 0) return Freshness.CouldNotCheck;
        if (export.Sheets.Count == 0) return Freshness.CouldNotCheck;

        if (!SameKeys(export.Sheets, now.Sheets) || !SameKeys(export.Links, now.Links)) return Freshness.MayHaveChanged;
        if (export.DocumentVersion != now.DocumentVersion && export.Sheets.Any(s => now.Sheets[s.Key] != s.Value))
            return Freshness.MayHaveChanged;
        if (export.Links.Any(l => l.Value.Length > 0 && now.Links[l.Key].Length > 0 && now.Links[l.Key] != l.Value))
            return Freshness.MayHaveChanged;
        // A link that was not loaded has no version to compare.
        if (export.Links.Any(l => l.Value.Length == 0 || now.Links[l.Key].Length == 0)) return Freshness.CouldNotCheck;
        return Freshness.UpToDate;
    }

    private static bool SameKeys(Dictionary<string, string> a, Dictionary<string, string> b) =>
        a.Count == b.Count && a.Keys.All(b.ContainsKey);
}
