using System;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Media.Animation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Reflection;
using System.Diagnostics;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

class Setup : Window {
    static readonly Brush Ink=ColorOf("#16143A"), Blue=ColorOf("#3A33C0"), Canary=ColorOf("#FBE37B"), Paper=Brushes.White;
    static Brush ColorOf(string value){return (Brush)new BrushConverter().ConvertFromString(value);}
    static readonly string[] Years={"2024","2025","2026"};
    static Stream Resource(string id){return Assembly.GetExecutingAssembly().GetManifestResourceStream(id) ?? Missing(id);}
    static Stream Missing(string id){throw new FileNotFoundException("Missing installer component: "+id);}
    static readonly string Local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string Roaming=Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
    static readonly string Home=Path.Combine(Local,"Programs","Scout");
    static readonly string AppPath=Path.Combine(Home,"Scout.exe");
    readonly StackPanel body=new StackPanel{Margin=new Thickness(36,27,36,30)};
    readonly CheckBox[] versions=new CheckBox[3];
    readonly Button[] cards=new Button[3];
    readonly TextBlock[] badges=new TextBlock[3];
    readonly TextBlock notice=Text("",14,false);
    readonly Button install=new Button();
    readonly StackPanel yearBar=new StackPanel{Orientation=Orientation.Horizontal,Margin=new Thickness(0,22,0,14)};
    int selected;
    bool working,finished;
    static TextBlock Text(string s,double size,bool bold){
        return new TextBlock { Text=s,FontSize=size,FontWeight=bold?FontWeights.Bold:FontWeights.Normal,TextWrapping=TextWrapping.Wrap };
    }
    static void StyleButton(Button b){
        b.Cursor=Cursors.Hand;b.BorderBrush=Ink;b.BorderThickness=new Thickness(2);
        b.HorizontalContentAlignment=HorizontalAlignment.Stretch;
        b.Template=(ControlTemplate)System.Windows.Markup.XamlReader.Parse(
        @"<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' TargetType='Button'>
          <Grid><Border Background='#16143A' Margin='5,5,0,0'/>
          <Border Name='face' BorderBrush='#16143A' BorderThickness='2' Background='{TemplateBinding Background}' Margin='0,0,5,5'>
          <ContentPresenter VerticalAlignment='Center' HorizontalAlignment='{TemplateBinding HorizontalContentAlignment}'/></Border></Grid>
          <ControlTemplate.Triggers>
          <Trigger Property='IsMouseOver' Value='True'><Setter TargetName='face' Property='Margin' Value='-2,-2,7,7'/></Trigger>
          <Trigger Property='IsKeyboardFocused' Value='True'><Setter TargetName='face' Property='BorderThickness' Value='4'/></Trigger>
          <Trigger Property='IsPressed' Value='True'><Setter TargetName='face' Property='Margin' Value='4,4,1,1'/></Trigger>
          </ControlTemplate.Triggers></ControlTemplate>");
    }
    Setup(string fontFolder){
        Title="Scout Setup";Background=Canary;Foreground=Ink;FontSize=15;
        FontFamily=new FontFamily(new Uri(fontFolder+Path.DirectorySeparatorChar),"./#Archivo, Segoe UI");
        Width=814;SizeToContent=SizeToContent.Height;WindowStartupLocation=WindowStartupLocation.CenterScreen;
        MaxHeight=SystemParameters.WorkArea.Height;MaxWidth=SystemParameters.WorkArea.Width;
        ResizeMode=ResizeMode.CanMinimize;
        Content=new ScrollViewer{Content=body,VerticalScrollBarVisibility=ScrollBarVisibility.Auto};
        var header=new DockPanel();
        var logo=new BitmapImage();
        using(var s=Resource("logo")){logo.BeginInit();logo.CacheOption=BitmapCacheOption.OnLoad;logo.StreamSource=s;logo.EndInit();}
        header.Children.Add(new Image{Source=logo,Width=154,Height=39,Stretch=Stretch.Uniform});
        var tag=Text("WINDOWS   /   SETUP",13,true);tag.HorizontalAlignment=HorizontalAlignment.Right;tag.VerticalAlignment=VerticalAlignment.Center;
        header.Children.Add(tag);
        body.Children.Add(new Border{Child=header,BorderBrush=Ink,BorderThickness=new Thickness(0,0,0,2),Padding=new Thickness(0,0,0,16)});
        var title=Text("Choose what to install",38,true);title.Margin=new Thickness(0,24,0,6);body.Children.Add(title);
        body.Children.Add(Text("Install for this Windows user. Your projects and saved versions stay in place.",15,false));
        var grid=new System.Windows.Controls.Primitives.UniformGrid{Columns=3,Margin=new Thickness(-6,27,-6,0)};
        string[] names={"Scout + Revit","Scout only","Revit only"};
        string[] info={"Track project files and update linked sheets from Revit.","Manage sets, review PDFs and compare drawing versions.","Add the Scout ribbon to Revit without installing the desktop app."};
        for(int i=0;i<3;i++){
            int slot=i;
            var b=cards[i]=new Button{Margin=new Thickness(6,0,6,0),Height=192};
            StyleButton(b);
            var panel=new StackPanel{Margin=new Thickness(15,8,15,8)};
            badges[i]=Text("",12,true);panel.Children.Add(badges[i]);
            var caption=Text(names[i],22,true);caption.Margin=new Thickness(0,15,0,9);
            panel.Children.Add(caption);
            panel.Children.Add(new Border{BorderBrush=Ink,BorderThickness=new Thickness(0,1,0,0),Padding=new Thickness(0,10,0,0),Child=Text(info[i],14,false)});
            b.Content=panel;b.Click+=delegate{Choose(slot);};grid.Children.Add(b);
            if(SystemParameters.ClientAreaAnimation){
                b.RenderTransform=new TranslateTransform();
                b.RenderTransform.BeginAnimation(TranslateTransform.YProperty,new DoubleAnimation(-15,0,TimeSpan.FromMilliseconds(350)){BeginTime=TimeSpan.FromMilliseconds(55*i),EasingFunction=new CubicEase{EasingMode=EasingMode.EaseOut}});
            }
        }
        body.Children.Add(grid);
        yearBar.Children.Add(Text("Revit versions",16,true));
        for(int i=0;i<3;i++){
            var year=Years[i];
            var detected=File.Exists(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"Autodesk","Revit "+year,"Revit.exe"));
            versions[i]=new CheckBox{Content=year,FontSize=16,IsChecked=detected,Margin=new Thickness(26,0,0,0),VerticalContentAlignment=VerticalAlignment.Center};
            yearBar.Children.Add(versions[i]);
        }
        body.Children.Add(yearBar);
        var footer=new DockPanel{Margin=new Thickness(0,8,0,0)};
        StyleButton(install);install.Background=Blue;install.Foreground=Paper;install.Width=211;install.Height=55;
        install.HorizontalContentAlignment=HorizontalAlignment.Center;install.FontSize=17;install.FontWeight=FontWeights.Bold;
        install.Click+=async delegate{await RunInstall();};
        DockPanel.SetDock(install,Dock.Right);footer.Children.Add(install);
        notice.Margin=new Thickness(0,0,18,0);notice.VerticalAlignment=VerticalAlignment.Center;footer.Children.Add(notice);
        body.Children.Add(footer);
        Closing+=(s,e)=>e.Cancel=working;
        Choose(0);
    }
    void Choose(int n){
        selected=n;
        for(int i=0;i<3;i++){
            cards[i].Background=i==n?Blue:Paper;cards[i].Foreground=i==n?Paper:Ink;
            badges[i].Foreground=i==n?Canary:Blue;
            badges[i].Text=(i==n?"●  ":"○  ")+(i==0?"RECOMMENDED":i==1?"DESKTOP":"ADD-IN");
        }
        yearBar.Visibility=n==1?Visibility.Hidden:Visibility.Visible;
        install.Content=new[]{"Install both","Install Scout","Install add-in"}[n];
        notice.Text=n==1?"Close Scout before updating it.":n==0?"Close Scout and Revit before installing.":"Close Revit before installing the add-in.";
    }
    async Task RunInstall(){
        if(finished){Close();return;}
        var years=Years.Where((y,i)=>selected!=1 && versions[i].IsChecked==true).ToArray();
        if(selected!=1 && years.Length==0){notice.Text="Select at least one Revit version.";return;}
        if(years.Length>0 && Process.GetProcessesByName("Revit").Length>0){notice.Text="Close Revit, then click Install again.";return;}
        if(selected!=2 && Process.GetProcessesByName("Scout").Length>0){notice.Text="Close Scout, then click Install again.";return;}
        working=true;body.IsEnabled=false;notice.Text="Installing…";
        try{
            await Task.Run(()=>Install(selected!=2,years));
            finished=true;install.Content="Finish";yearBar.IsEnabled=false;
            foreach(var b in cards)b.IsEnabled=false;
            notice.Text="Installed. "+(selected!=2?"Open Scout from the Start menu. ":"")+(years.Length>0?"The Scout tab loads when you start Revit.":"");
        }catch(Exception ex){notice.Text="Installation stopped. "+ex.Message;}
        finally{working=false;body.IsEnabled=true;}
    }
    static void ReplaceInstalledFile(string source,string target,string backup){
        var attributes=File.GetAttributes(target);
        if((attributes & FileAttributes.ReparsePoint)!=0)
            throw new IOException("Cannot update a redirected file: "+target);
        bool readOnly=(attributes & FileAttributes.ReadOnly)!=0;
        if(readOnly) File.SetAttributes(target,attributes & ~FileAttributes.ReadOnly);
        try{File.Replace(source,target,backup);}
        catch{
            if(readOnly && File.Exists(target)) File.SetAttributes(target,attributes);
            throw;
        }
    }
    static void Install(bool desktop,string[] years){
        var undo=new Stack<Action>();
        var cleanup=new List<string>();
        var backups=new List<string>();
        string revision=Guid.NewGuid().ToString("N");
        string destination=Home;
        Action<string,string> put=(id,dst)=>{
            destination=dst;
            Directory.CreateDirectory(Path.GetDirectoryName(dst));
            string stage=dst+"."+Guid.NewGuid().ToString("N")+".tmp",backup=stage+".bak";
            cleanup.Add(stage);
            using(var output=File.Create(stage))using(var input=Resource(id)){
                if(id=="manifest"){
                    using(var reader=new StreamReader(input))using(var writer=new StreamWriter(output))
                        writer.Write(reader.ReadToEnd().Replace(@"Scout\Scout.Revit.dll",@"Scout\"+revision+@"\Scout.Revit.dll"));
                }else input.CopyTo(output);
            }
            if(File.Exists(dst)){
                var previous=File.GetAttributes(dst);
                ReplaceInstalledFile(stage,dst,backup);
                undo.Push(()=>{
                    ReplaceInstalledFile(backup,dst,null);
                    File.SetAttributes(dst,previous);
                });
                backups.Add(backup);
            }else{File.Move(stage,dst);undo.Push(()=>File.Delete(dst));}
        };
        try{
            if(desktop){put("desktop",AppPath);put("license",Path.Combine(Home,"LICENSE"));put("fontlicense",Path.Combine(Home,"Archivo-OFL.txt"));}
            foreach(string year in years){
                string root=Path.Combine(Roaming,"Autodesk","Revit","Addins",year);
                put("addin"+year,Path.Combine(root,"Scout",revision,"Scout.Revit.dll"));
                put("json"+year,Path.Combine(root,"Scout",revision,"Newtonsoft.Json.dll"));
                put("license",Path.Combine(root,"Scout",revision,"LICENSE"));
                put("manifest",Path.Combine(root,"Scout.addin"));
            }
            if(desktop){
                dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
                string programs=Environment.GetFolderPath(Environment.SpecialFolder.Programs);
                destination=Path.Combine(programs,"Scout.lnk");
                dynamic link=shell.CreateShortcut(destination);
                link.TargetPath=AppPath;link.WorkingDirectory=Home;link.IconLocation=AppPath+",0";link.Save();
            }
            cleanup.AddRange(backups);
        }catch(Exception error){
            var failures=new List<string>();
            while(undo.Count>0){
                try{undo.Pop()();}catch(Exception ex){failures.Add(ex.Message);}
            }
            throw new IOException(destination+" — "+error.Message+
                (failures.Count==0?"":" Could not restore: "+string.Join("; ",failures)),error);
        }finally{
            foreach(var path in cleanup)try{File.Delete(path);}catch(IOException){}catch(UnauthorizedAccessException){}
        }
    }
    [STAThread] static void Main(string[] args){
        if(args.Length==2 && args[0]=="--update"){
          try{
            try{using(var parent=Process.GetProcessById(int.Parse(args[1])))if(!parent.WaitForExit(30000))throw new IOException("Close Scout and retry.");}catch(ArgumentException){}
            Install(true,Years.Where(y=>File.Exists(Path.Combine(Roaming,"Autodesk","Revit","Addins",y,"Scout.addin"))).ToArray());
            Process.Start(AppPath);
          }catch(Exception ex){MessageBox.Show(ex.Message,"Scout update");}
          return;
        }
        string folder=Path.Combine(Path.GetTempPath(),"ScoutSetup-"+Guid.NewGuid().ToString("N"));
        try{
            Directory.CreateDirectory(folder);
            using(var f=File.Create(Path.Combine(folder,"Archivo.ttf")))using(var s=Resource("font"))s.CopyTo(f);
            new Application().Run(new Setup(folder));
        }catch(Exception ex){MessageBox.Show(ex.Message,"Scout Setup");}
        finally{try{File.Delete(Path.Combine(folder,"Archivo.ttf"));Directory.Delete(folder);}catch{}}
    }
}

