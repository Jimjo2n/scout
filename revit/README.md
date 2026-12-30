# Scout for Revit

Exports a set of sheets to PDF and DWG, records it for Scout and tells whether the files still match the model. It is not finished: there is no ribbon, window or installer yet, and it has not run inside Revit.

| Where | Contents |
| --- | --- |
| `Scout.Revit/Core` | File names, shared files and the freshness rule. No Revit API |
| `Scout.Revit/ModelReader.cs` | Reads sheets, parameters, versions and links from the open model |
| `Scout.Revit/Exporter.cs` | Plans, exports and records |
| `Scout.Revit/FreshnessCheck.cs` | Compares the last export with the model |

```
dotnet build Scout.Revit
dotnet test Scout.Revit.Tests
```

It builds without Revit installed. `net48` is for Revit 2024 and `net8.0-windows` for Revit 2025 and 2026.
