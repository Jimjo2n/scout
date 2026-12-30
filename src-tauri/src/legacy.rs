//! Reads the list that Scout 1.0 left in the shared folder. It is never modified: the
//! first time a project is saved, a copy in the current format takes over.

use crate::store::{safe_relative, valid_id, Expectation, Project, DATA_FOLDER};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct OldGroup {
    nombre: String,
    esperadas: Option<Vec<String>>,
    cambio_modelo: Option<DateTime<Utc>>,
    cambio_por: String,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct OldProject {
    id: String,
    numero: String,
    nombre: String,
    cliente: String,
    estado: String,
    responsable: String,
    notas: String,
    carpeta: String,
    conjuntos: Option<BTreeMap<String, OldGroup>>,
    editado: Option<DateTime<Utc>>,
    editado_por: String,
}

pub fn read_projects(root: &Path) -> Vec<Project> {
    let folder = root.join(DATA_FOLDER).join("proyectos");
    let mut out: BTreeMap<String, Project> = BTreeMap::new();
    for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        let Ok(bytes) = std::fs::read(entry.path()) else { continue };
        let Ok(old) = serde_json::from_slice::<OldProject>(&bytes) else { continue };
        let Some(folder) = safe_relative(&old.carpeta) else { continue };
        if !valid_id(&old.id) {
            continue;
        }
        let project = Project {
            number: old.numero,
            name: old.nombre,
            client: old.cliente,
            status: match old.estado.as_str() {
                "En pausa" => "On hold",
                "Entregado" => "Delivered",
                "Archivado" => "Archived",
                _ => "Active",
            }
            .into(),
            owner: old.responsable,
            notes: old.notas,
            folder,
            groups: old
                .conjuntos
                .unwrap_or_default()
                .into_iter()
                .map(|(key, g)| {
                    let expectation = Expectation {
                        name: g.nombre,
                        expected: g.esperadas.unwrap_or_default(),
                        model_changed: g.cambio_modelo.map(|d| d.timestamp_millis()),
                        model_changed_by: g.cambio_por,
                    };
                    (key, expectation)
                })
                .collect(),
            edited: old.editado.map_or(0, |d| d.timestamp_millis()),
            edited_by: old.editado_por,
            version: "1.0".into(),
            id: old.id.clone(),
            ..Default::default()
        };
        if out.get(&old.id).is_none_or(|p| p.edited < project.edited) {
            out.insert(old.id, project);
        }
    }
    out.into_values().collect()
}

/// Shared folder chosen in Scout 1.0 on this computer.
pub fn read_root(folder: &Path) -> Option<String> {
    #[derive(Deserialize)]
    struct Old {
        raiz: String,
    }
    let bytes = std::fs::read(folder.join("ajustes.json")).ok()?;
    serde_json::from_slice::<Old>(&bytes).ok().map(|o| o.raiz).filter(|r| !r.is_empty())
}

#[cfg(test)]
mod tests {
    use crate::store;

    #[test]
    fn takes_over_a_project_from_the_first_version() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join("_SCOUT/proyectos");
        std::fs::create_dir_all(&old).unwrap();
        let json = r#"{"id":"0123456789ab","numero":"101","nombre":"Norte","cliente":"Uno","estado":"En pausa",
            "responsable":"Ana","notas":"","acc":"","jira":"","carpeta":"Uno/101. Norte",
            "conjuntos":{"PLANOS":{"esperadas":["E00"],"cambioModelo":"2026-05-10T12:00:00-06:00"},"B":{"esperadas":null}},
            "editado":"2026-12-30T09:00:00.123456789-06:00","editadoPor":"Ana"}"#;
        std::fs::write(old.join("0123456789ab.json"), json).unwrap();
        let mut project = store::read_projects(dir.path()).remove("0123456789ab").unwrap();
        assert_eq!((project.name.as_str(), project.status.as_str()), ("Norte", "On hold"));
        assert_eq!(project.groups["PLANOS"].model_changed, Some(1_778_436_000_000));
        project.next_step = "Send it".into();
        store::save_project(dir.path(), project, "luis").unwrap();
        let again = &store::read_projects(dir.path())["0123456789ab"];
        assert_eq!((again.next_step.as_str(), again.owner.as_str()), ("Send it", "Ana"));
        assert_eq!(std::fs::read_to_string(old.join("0123456789ab.json")).unwrap(), json);
    }
}
