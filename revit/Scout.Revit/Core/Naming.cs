using System.Text;

namespace Scout.Revit.Core;

/// <summary>One part of a file name: a parameter of the sheet or of the project.</summary>
public sealed class NamePiece
{
    /// <summary>"sheet" or "project".</summary>
    public string Source { get; set; } = "sheet";
    /// <summary>The name the person sees. It depends on the language of Revit.</summary>
    public string Parameter { get; set; } = "";
    /// <summary>Stable identifier: a BuiltInParameter name or the GUID of a shared parameter.</summary>
    public string Id { get; set; } = "";
    public string Prefix { get; set; } = "";
    public string Suffix { get; set; } = "";
    /// <summary>Goes between this piece and the next one that has a value.</summary>
    public string Separator { get; set; } = "";
}

public sealed class SheetName
{
    public string Name { get; set; } = "";
    public List<string> EmptyParameters { get; } = new();
    public bool ReplacedCharacters { get; set; }
}

public static class Naming
{
    private const string Invalid = "<>:\"/\\|?*";

    public static List<NamePiece> Default() => new()
    {
        new NamePiece { Parameter = "Sheet Number", Id = "SHEET_NUMBER", Separator = " - " },
        new NamePiece { Parameter = "Sheet Name", Id = "SHEET_NAME" },
    };

    /// <summary>Builds the name without extension. A piece without a value leaves no separator behind.</summary>
    public static SheetName Resolve(IEnumerable<NamePiece> pieces, Func<NamePiece, string?> valueOf)
    {
        var result = new SheetName();
        var text = new StringBuilder();
        var separator = "";
        foreach (var piece in pieces)
        {
            var value = valueOf(piece)?.Trim() ?? "";
            if (value.Length == 0)
            {
                result.EmptyParameters.Add(piece.Parameter);
                continue;
            }
            if (text.Length > 0) text.Append(separator);
            text.Append(piece.Prefix).Append(value).Append(piece.Suffix);
            separator = piece.Separator;
        }
        var raw = text.ToString();
        var clean = new string(raw.Select(c => char.IsControl(c) || Invalid.IndexOf(c) >= 0 ? '-' : c).ToArray());
        result.ReplacedCharacters = clean != raw;
        result.Name = clean.Trim().TrimEnd('.', ' ');
        return result;
    }

    /// <summary>Names that more than one sheet would write. Windows ignores upper and lower case.</summary>
    public static List<string> Repeated(IEnumerable<string> names) => names
        .GroupBy(n => n, StringComparer.OrdinalIgnoreCase)
        .Where(g => g.Count() > 1)
        .Select(g => g.Key)
        .ToList();
}
