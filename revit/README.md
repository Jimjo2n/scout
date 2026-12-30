# Scout for Revit • Windows preview

The package contains separate builds for Revit 2024, 2025 and 2026. Close Revit, extract the ZIP and run the included PowerShell script from the extracted folder with the matching year, for example:

    .\Install-Scout.ps1 -Year 2025

The script installs the unsigned preview for the current Windows user. Only run it if you trust this build. To remove it, close Revit and remove Scout.addin and the Scout subdirectory from the matching user add-ins directory.

## Test on disposable data first

1. Open a saved test model. On the Scout tab, click **Link to Scout**. This writes the sheet index to the local user profile. Repeat on each new Revit session.
2. In Scout, add test PDFs and DWGs to a set. For each file choose **Link to Revit**, then select a sheet. The same sheet can have multiple outputs.
3. Successful saves and synchronizations observed in this Revit session update a local timestamp. Scout indicates when an export needs checking. That timestamp alone cannot establish which sheets changed.
4. In Revit open the sheet and choose **Update Sheet**. Check each proposed destination. Only Yes replaces that file. PDF uses sheet size and DWG uses merged views. Each replacement keeps a local backup in %LOCALAPPDATA%\Scout\Coordinator\backups. A report of failure may follow earlier successful replacements.
5. Refresh the set in Scout. Check the exports visually. The plug-in never triggers a model save or synchronization.

The buttons read the local Scout project list. Legacy shared-folder export classes are not invoked by these commands. Build with dotnet build revit/Scout.Revit -c Release -p:RevitVersion=2025. Run core tests with dotnet test revit/Scout.Revit.Tests.
