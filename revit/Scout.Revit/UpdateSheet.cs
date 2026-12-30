using Autodesk.Revit.Attributes;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;
using Newtonsoft.Json.Linq;
using Scout.Revit.Core;

namespace Scout.Revit;

[Transaction(TransactionMode.Manual)]
public sealed class UpdateSheet : IExternalCommand
{
    public Result Execute(ExternalCommandData data, ref string message, ElementSet elements)
    {
        var doc = data.Application.ActiveUIDocument?.Document;
        if (doc?.ActiveView is not ViewSheet sheet || !sheet.CanBePrinted)
        {
            TaskDialog.Show("Scout", "Open a printable sheet first.");
            return Result.Cancelled;
        }
        try
        {
            var id = ScoutApplication.ModelId(doc);
            var local = Path.Combine(Store.LocalFolder,"Coordinator");
            var workspace = Path.Combine(local,"projects.json");
            if (!File.Exists(workspace)) throw new InvalidOperationException("Create a project in Scout first.");
            var targets = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var candidates=Picker.Projects().Where(p=>p["files"]!.Any(f=>(string?)f["revit"]?["model"]==id && (string?)f["revit"]?["sheet"]==sheet.UniqueId)).ToArray();
            if(candidates.Length>1){
                var choice=Picker.Choose("Choose destination project",candidates.Select(Picker.Label).ToArray(),false);
                if(choice.Length==0)return Result.Cancelled;
                candidates=new[]{candidates[int.Parse(choice[0])]};
            }
            foreach (var p in candidates)
            {
                if (p.Value<bool>("hidden")) continue;
                var index=Path.Combine(local,"revit",id+"-"+p["id"]+".json");
                if(!File.Exists(index)||!JObject.Parse(File.ReadAllText(index))["sheets"]!.Any(s=>(string?)s["id"]==sheet.UniqueId)) continue;
                var active = new HashSet<string>(p["sets"]!.SelectMany(s=>s["paths"]!).Select(t=>t.ToString()));
                foreach (var f in p["files"]!.OfType<JObject>())
                {
                    var path = f["path"]!.ToString();
                    if (!active.Contains(path) || (string?)f["revit"]?["model"]!=id ||
                        (string?)f["revit"]?["sheet"]!=sheet.UniqueId) continue;
                    var ext=Path.GetExtension(path).ToLowerInvariant();
                    if ((ext==".pdf" || ext==".dwg") && Path.IsPathRooted(path)) targets.Add(path);
                }
            }
            if (targets.Count==0)
            {
                TaskDialog.Show("Scout","Use Link to Scout, then link a PDF or DWG to this sheet in Scout.");
                return Result.Cancelled;
            }
            var formats=targets.Select(t=>Path.GetExtension(t).TrimStart('.').ToUpperInvariant()).Distinct().ToArray();
            if(formats.Length>1){
                var select=Picker.Choose(sheet.SheetNumber+" · Export format",new[]{"PDF + DWG","PDF","DWG"},false);
                if(select.Length==0)return Result.Cancelled;
                if(select[0]!="0")targets.RemoveWhere(t=>!t.EndsWith(select[0]=="1"?".pdf":".dwg",StringComparison.OrdinalIgnoreCase));
            }
            int updated=0;
            foreach (var target in targets)
            {
                if (!File.Exists(target)) throw new IOException("File unavailable: "+target);
                var info = new FileInfo(target);
                var date=info.LastWriteTimeUtc;
                var length=info.Length;
                var prompt=new TaskDialog("Scout") {
                    MainInstruction="Replace this file with "+sheet.SheetNumber+"?",
                    MainContent=target+"\n\nScout will keep a local backup before replacing it.",
                    CommonButtons=TaskDialogCommonButtons.Yes|TaskDialogCommonButtons.No|TaskDialogCommonButtons.Cancel,
                    DefaultButton=TaskDialogResult.No
                };
                var answer=prompt.Show();
                if(answer==TaskDialogResult.Cancel) break;
                if(answer!=TaskDialogResult.Yes) continue;
                var temp=Path.Combine(Path.GetTempPath(),"Scout-"+Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(temp);
                try
                {
                    var ids=new List<ElementId>{sheet.Id};
                    var pdf=Path.GetExtension(target).Equals(".pdf",StringComparison.OrdinalIgnoreCase);
                    var ok=pdf ? doc.Export(temp,ids,Exporter.Pdf(new JObject())) :
                        doc.Export(temp,"sheet",ids,new DWGExportOptions{MergedViews=true});
                    var output=Directory.GetFiles(temp,pdf?"*.pdf":"*.dwg");
                    if(!ok||output.Length!=1||new FileInfo(output[0]).Length==0)
                        throw new IOException("Export failed. Original file retained.");
                    var backup=Path.Combine(local,"backups",Guid.NewGuid().ToString("N"));
                    Directory.CreateDirectory(backup);
                    File.Copy(target,Path.Combine(backup,Path.GetFileName(target)));
                    info.Refresh();
                    if(!info.Exists||info.LastWriteTimeUtc!=date||info.Length!=length)
                        throw new IOException("File changed during export. Refresh Scout before trying again.");
                    Store.Place(output[0],target);
                    updated++;
                }
                finally { Directory.Delete(temp,true); }
            }
            TaskDialog.Show("Scout",updated+" files updated. Refresh the set in Scout.");
            return Result.Succeeded;
        }
        catch(Exception ex) { message=ex.Message; return Result.Failed; }
    }
}

