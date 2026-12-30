global using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Newtonsoft.Json.Linq;
using Scout.Revit.Core;

namespace Scout.Revit;
internal static class Picker {
 public static ImageSource Icon(bool update){
  var group=new DrawingGroup();
  var blue=new SolidColorBrush(Color.FromRgb(58,51,192));
  var yellow=new SolidColorBrush(Color.FromRgb(251,227,123));
  var ink=new Pen(new SolidColorBrush(Color.FromRgb(22,20,58)),1.6);
  using(var dc=group.Open()){
    dc.DrawRectangle(blue,ink,new Rect(1,1,30,30));
    foreach(int x in new[]{11,21}){
      dc.DrawEllipse(Brushes.White,null,new Point(x,10),5,5);
      dc.DrawEllipse(ink.Brush,null,new Point(x+1,11),2,2);
    }
    dc.DrawRectangle(yellow,ink,new Rect(4,15,24,13));
    dc.DrawGeometry(null,new Pen(blue,2),Geometry.Parse(update?"M9,24 L16,18 23,24 M16,18 L16,27":"M8,20 L15,20 15,24 8,24 Z M17,20 L24,20 24,24 17,24 Z M12,22 L20,22"));
  }
  var image=new DrawingImage(group);image.Freeze();return image;
 }
 public static string[] Choose(string title,string[] names,bool multi){
  var win=new Window{Title="Scout",Width=570,Height=530,WindowStartupLocation=WindowStartupLocation.CenterScreen,
    Background=new SolidColorBrush(Color.FromRgb(251,227,123))};
  var panel=new DockPanel{Margin=new Thickness(20)};win.Content=panel;
  var header=new TextBlock{Text=title,FontSize=21,FontWeight=FontWeights.Bold,TextWrapping=TextWrapping.Wrap};
  DockPanel.SetDock(header,Dock.Top);panel.Children.Add(header);
  var filter=new TextBox{Margin=new Thickness(0,12,0,12),Padding=new Thickness(6)};
  DockPanel.SetDock(filter,Dock.Top);panel.Children.Add(filter);
  var ok=new Button{Content="Continue",Height=38,Background=new SolidColorBrush(Color.FromRgb(58,51,192)),Foreground=Brushes.White};
  DockPanel.SetDock(ok,Dock.Bottom);panel.Children.Add(ok);
  var list=new ListBox{SelectionMode=multi?SelectionMode.Multiple:SelectionMode.Single};
  panel.Children.Add(list);
  for(int i=0;i<names.Length;i++)list.Items.Add(new ListBoxItem{Content=names[i],Tag=i,Padding=new Thickness(7)});
  filter.TextChanged+=(_,__)=>{foreach(ListBoxItem row in list.Items) row.Visibility=row.Content.ToString()!.IndexOf(filter.Text,StringComparison.OrdinalIgnoreCase)>=0?Visibility.Visible:Visibility.Collapsed;};
  list.SelectionChanged+=(_,__)=>ok.Content="Continue ("+list.SelectedItems.Count+")";
  ok.Click+=(_,__)=>{if(list.SelectedItems.Count>0)win.DialogResult=true;};
  return win.ShowDialog()==true?list.SelectedItems.Cast<ListBoxItem>().Select(i=>i.Tag.ToString()!).ToArray():Array.Empty<string>();
 }
 public static JObject[] Projects(){
  var path=Path.Combine(Store.LocalFolder,"Coordinator","projects.json");
  if(!File.Exists(path))throw new InvalidOperationException("Open Scout and create a project first.");
  return JArray.Parse(File.ReadAllText(path)).OfType<JObject>().Where(p=>!p.Value<bool>("hidden")&&Guid.TryParse((string?)p["id"],out _)).ToArray();
 }
 public static string Label(JObject p)=>p["name"]+"   /   "+p["roots"]?.First+"   ["+p["id"]+"]";
}
