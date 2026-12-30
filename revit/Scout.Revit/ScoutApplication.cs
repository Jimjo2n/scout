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
    internal static readonly Dictionary<string,Dictionary<string,HashSet<string>>> Watched = new();
    public Result OnStartup(UIControlledApplication app)
    {
        try {
        try { app.CreateRibbonTab("Scout"); } catch (Autodesk.Revit.Exceptions.ArgumentException) { }
        var panel = app.CreateRibbonPanel("Scout","Coordination");
        panel.AddItem(new PushButtonData("ScoutLink", "Link to\nScout", typeof(LinkCommand).Assembly.Location,
            typeof(LinkCommand).FullName!) {LargeImage=Picker.Icon(false),Image=Picker.Icon(false),ToolTip="Share the sheet index with Scout locally. Monitor saves and syncs during this session."});
        panel.AddItem(new PushButtonData("ScoutUpdate","Update\nSheet",typeof(UpdateSheet).Assembly.Location,typeof(UpdateSheet).FullName!)
            {LargeImage=Picker.Icon(true),Image=Picker.Icon(true),ToolTip="Preview PDF and DWG destinations for the active sheet before replacing any file."});
        app.ControlledApplication.DocumentSaved += Saved;
        app.ControlledApplication.DocumentSynchronizedWithCentral += Synced;
        } catch (Exception ex) { System.Diagnostics.Trace.WriteLine(ex); }
        return Result.Succeeded;
    }
    public Result OnShutdown(UIControlledApplication app)
    {
        try {
        app.ControlledApplication.DocumentSaved -= Saved;
        app.ControlledApplication.DocumentSynchronizedWithCentral -= Synced;
        } catch (Exception ex) { System.Diagnostics.Trace.WriteLine(ex); }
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
    internal static string ModelId(Document doc)
    {
        var model=ModelReader.Reference(doc);
        var identity=model.CloudModel.Length>0 ? model.CloudProject+"/"+model.CloudModel : model.Path;
        if(string.IsNullOrEmpty(identity)) throw new InvalidOperationException("Save the project before linking.");
        using var hash=SHA256.Create();
        return BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(identity.ToUpperInvariant()))).Replace("-","");
    }
    internal static int Publish(Document doc,string kind,bool start)
    {
        var id=ModelId(doc);
        if (!start && !Watched.ContainsKey(id)) return 0;
        var model=ModelReader.Reference(doc);
        var dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Scout","Coordinator","revit");
        Directory.CreateDirectory(dir);

        var all=new FilteredElementCollector(doc).OfClass(typeof(ViewSheet)).Cast<ViewSheet>()
            .Where(s=>!s.IsPlaceholder).OrderBy(s=>s.SheetNumber)
            .Select(s=>new {id=s.UniqueId,number=s.SheetNumber,name=s.Name}).ToArray();
        if(start){
            var projects=Picker.Projects();
            if(projects.Length==0)throw new InvalidOperationException("Open Scout and save your project first.");
            var chosen=Picker.Choose(model.Name+" → Select Scout project",projects.Select(Picker.Label).ToArray(),false);
            if(chosen.Length==0)return -1;
            var pr=projects[int.Parse(chosen[0])];
            var selected=Picker.Choose(model.Name+" → "+pr["name"]+" · Select sheets",all.Select(s=>s.number+" · "+s.name).ToArray(),true);
            if(selected.Length==0)return -1;
            if(!Watched.ContainsKey(id))Watched[id]=new();
            Watched[id][pr["id"]!.ToString()]=new HashSet<string>(selected.Select(i=>all[int.Parse(i)].id));
        }
        var total=0;
        foreach(var watch in Watched[id]){
        var project=watch.Key;
        var sheets=all.Where(s=>watch.Value.Contains(s.id)).ToArray();
        total+=sheets.Length;
        var path=Path.Combine(dir,id+"-"+project+".json");
        var now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        long? at=start ? null : now;
        if(start && File.Exists(path)) at=Newtonsoft.Json.Linq.JObject.Parse(File.ReadAllText(path)).Value<long?>("at");
        var tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        File.WriteAllText(tmp,JsonConvert.SerializeObject(new {id,project,name=model.Name,kind,at,indexed=now,sheets}));
        if(File.Exists(path)) File.Replace(tmp,path,null); else File.Move(tmp,path);
         }
        return total;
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
            if(count<0)return Result.Cancelled;
            TaskDialog.Show("Scout",count+" sheets indexed locally. Link files in Scout. Save and sync monitoring is active for this Revit session.");
            return Result.Succeeded;
        } catch(Exception ex) { message=ex.Message; return Result.Failed; }
    }
}



