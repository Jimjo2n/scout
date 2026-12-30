using Autodesk.Revit.DB;
using Autodesk.Revit.DB.Events;
using Autodesk.Revit.UI;
using Autodesk.Revit.Attributes;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using System.Security.Cryptography;
using System.Text;

namespace Scout.Revit;

public sealed class ScoutApplication : IExternalApplication
{
    internal static readonly HashSet<string> Watched = new();
    public Result OnStartup(UIControlledApplication app)
    {
        var panel = app.CreateRibbonPanel("Scout");
        panel.AddItem(new PushButtonData("ScoutLink", "Link to\nScout", typeof(LinkCommand).Assembly.Location,
            typeof(LinkCommand).FullName!) {ToolTip="Share the sheet index with Scout locally. Monitor saves and syncs during this session."});
        app.ControlledApplication.DocumentSaved += Saved;
        app.ControlledApplication.DocumentSynchronizedWithCentral += Synced;
        return Result.Succeeded;
    }
    public Result OnShutdown(UIControlledApplication app)
    {
        app.ControlledApplication.DocumentSaved -= Saved;
        app.ControlledApplication.DocumentSynchronizedWithCentral -= Synced;
        Watched.Clear();
        return Result.Succeeded;
    }
    private static void Saved(object? sender, DocumentSavedEventArgs e)
    {
        if (e.Status == RevitAPIEventStatus.Succeeded) Record(e.Document,"Saved");
    }
    private static void Synced(object? sender, DocumentSynchronizedWithCentralEventArgs e)
    {
        if (e.Status == RevitAPIEventStatus.Succeeded) Record(e.Document,"Synced");
    }
    private static void Record(Document doc,string kind)
    {
        if (Watched.Count==0 || doc.IsFamilyDocument) return;
        try { Publish(doc,kind,false); }
        catch (Exception ex) { System.Diagnostics.Trace.WriteLine(ex.Message); }
    }
    internal static int Publish(Document doc,string kind,bool start)
    {
        var model=ModelReader.Reference(doc);
        var key=model.CloudModel.Length>0 ? model.CloudProject+"/"+model.CloudModel : model.Path;
        if(string.IsNullOrEmpty(key)) throw new InvalidOperationException("Save the project before linking.");
        using var hash=SHA256.Create();
        var id=BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(key.ToUpperInvariant()))).Replace("-","");
        if (!start && !Watched.Contains(id)) return 0;
        var dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Scout","Coordinator","revit");
        Directory.CreateDirectory(dir);
        var path=Path.Combine(dir,id+".json");
        var sheets=new FilteredElementCollector(doc).OfClass(typeof(ViewSheet)).Cast<ViewSheet>()
            .Where(s=>!s.IsPlaceholder).OrderBy(s=>s.SheetNumber)
            .Select(s=>new {id=s.UniqueId,number=s.SheetNumber,name=s.Name}).ToArray();
        var now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        long? at=start ? null : now;
        if(start && File.Exists(path)) at=Newtonsoft.Json.Linq.JObject.Parse(File.ReadAllText(path)).Value<long?>("at");
        var tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        File.WriteAllText(tmp,JsonConvert.SerializeObject(new {id,name=model.Name,kind,at,indexed=now,sheets}));
        if(File.Exists(path)) File.Replace(tmp,path,null); else File.Move(tmp,path);
        if(start) Watched.Add(id);
        return sheets.Length;
    }
}

[Transaction(TransactionMode.ReadOnly)]
public sealed class LinkCommand : IExternalCommand
{
    public Result Execute(ExternalCommandData data,ref string message,ElementSet elements)
    {
        var doc=data.Application.ActiveUIDocument?.Document;
        if(doc==null || doc.IsFamilyDocument) return Result.Cancelled;
        try {
            var count=ScoutApplication.Publish(doc,"Linked",true);
            TaskDialog.Show("Scout",count+" sheets indexed locally. Link files in Scout. Save and sync monitoring is active for this Revit session.");
            return Result.Succeeded;
        } catch(Exception ex) { message=ex.Message; return Result.Failed; }
    }
}

