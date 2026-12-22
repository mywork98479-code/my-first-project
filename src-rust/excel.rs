use crate::automation::safe_workspace_path;
use calamine::{open_workbook_auto, Data, Reader};
use serde_json::{json, Value};
use std::path::Path;

pub const MAX_EXCEL_BYTES: usize = 15 * 1024 * 1024;
pub const MAX_EXCEL_ROWS: usize = 50_000;

pub fn save_uploaded_excel(
    workspace_dir: &Path,
    raw: &[u8],
    filename: &str,
) -> Result<Value, String> {
    if raw.is_empty() {
        return Err("Empty Excel/CSV file".to_string());
    }
    if raw.len() > MAX_EXCEL_BYTES {
        return Err("Excel file exceeds 15 MB limit".to_string());
    }
    let clean_name: String = Path::new(filename)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("sheet.xlsx")
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '_' })
        .collect();
    let lower = clean_name.to_lowercase();
    if !(lower.ends_with(".xlsx") || lower.ends_with(".xls") || lower.ends_with(".csv")) {
        return Err("Only .xlsx, .xls, and .csv files are supported".to_string());
    }
    if lower.ends_with(".xlsx") && (raw.len() < 4 || &raw[..2] != b"PK") {
        return Err("Invalid .xlsx file header (expected ZIP/PK signature)".to_string());
    }

    let rel_path = format!("excel/{clean_name}");
    let target = safe_workspace_path(workspace_dir, &rel_path)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&target, raw).map_err(|e| e.to_string())?;

    let sheets = list_sheets(&target, &lower);
    Ok(json!({
        "ok": true,
        "path": rel_path,
        "bytes": raw.len(),
        "sheets": sheets
    }))
}

fn list_sheets(path: &Path, lower_name: &str) -> Vec<String> {
    if lower_name.ends_with(".csv") {
        return vec!["CSV".to_string()];
    }
    open_workbook_auto(path)
        .map(|wb| wb.sheet_names().to_vec())
        .unwrap_or_default()
}

pub fn summarize_excel(
    workspace_dir: &Path,
    rel_path: &str,
    sheet_name: &str,
) -> Result<Value, String> {
    let target = safe_workspace_path(workspace_dir, rel_path)?;
    if !target.exists() {
        return Err("Spreadsheet file not found".to_string());
    }
    let lower = rel_path.to_lowercase();
    if lower.ends_with(".csv") {
        let text = std::fs::read_to_string(&target).map_err(|e| e.to_string())?;
        let mut lines = text.lines();
        let header_line = lines.next().unwrap_or("");
        let headers: Vec<String> = header_line.split(',').map(|s| s.trim().to_string()).collect();
        let mut row_count = 0usize;
        for _ in lines {
            row_count += 1;
            if row_count >= MAX_EXCEL_ROWS {
                break;
            }
        }
        let summary = format!(
            "CSV file '{}' has {} rows and {} columns ({}).",
            rel_path,
            row_count,
            headers.len(),
            headers.join(", ")
        );
        return Ok(json!({
            "ok": true,
            "path": rel_path,
            "sheet": "CSV",
            "sheets": ["CSV"],
            "rows": row_count,
            "columns": headers,
            "natural_summary": summary
        }));
    }

    let mut wb = open_workbook_auto(&target).map_err(|e| e.to_string())?;
    let sheets = wb.sheet_names().to_vec();
    let chosen_sheet = if !sheet_name.trim().is_empty() && sheets.iter().any(|s| s == sheet_name) {
        sheet_name.to_string()
    } else {
        sheets.first().cloned().ok_or_else(|| "No sheets found".to_string())?
    };

    let range = wb
        .worksheet_range(&chosen_sheet)
        .map_err(|e| e.to_string())?;

    let mut rows_iter = range.rows();
    let headers: Vec<String> = rows_iter
        .next()
        .map(|r| r.iter().map(cell_to_string).collect())
        .unwrap_or_default();

    let mut row_count = 0usize;
    let mut numeric_totals: Vec<f64> = vec![0.0; headers.len()];
    let mut numeric_counts: Vec<usize> = vec![0; headers.len()];
    let mut missing_cells = 0usize;

    for row in rows_iter {
        if row_count >= MAX_EXCEL_ROWS {
            break;
        }
        row_count += 1;
        for (idx, cell) in row.iter().enumerate() {
            if idx >= headers.len() {
                break;
            }
            match cell {
                Data::Empty => missing_cells += 1,
                Data::Float(v) => {
                    numeric_totals[idx] += v;
                    numeric_counts[idx] += 1;
                }
                Data::Int(v) => {
                    numeric_totals[idx] += *v as f64;
                    numeric_counts[idx] += 1;
                }
                _ => {}
            }
        }
    }

    let mut totals_obj = serde_json::Map::new();
    for (idx, col) in headers.iter().enumerate() {
        if numeric_counts[idx] > 0 {
            totals_obj.insert(col.clone(), json!(numeric_totals[idx]));
        }
    }

    let natural_summary = format!(
        "Sheet '{}' in '{}' has {} rows, {} columns, and {} empty cells.",
        chosen_sheet,
        rel_path,
        row_count,
        headers.len(),
        missing_cells
    );

    Ok(json!({
        "ok": true,
        "path": rel_path,
        "sheet": chosen_sheet,
        "sheets": sheets,
        "rows": row_count,
        "columns": headers,
        "missing_cells": missing_cells,
        "totals": Value::Object(totals_obj),
        "natural_summary": natural_summary
    }))
}

fn cell_to_string(c: &Data) -> String {
    match c {
        Data::String(s) => s.clone(),
        Data::Float(f) => f.to_string(),
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => b.to_string(),
        _ => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_rejects_bad_xlsx_magic_bytes() {
        let dir = tempdir().unwrap();
        let res = save_uploaded_excel(dir.path(), b"not-a-zip-xlsx", "bad.xlsx");
        assert!(res.is_err());
    }

    #[test]
    fn test_csv_upload_and_summarize() {
        let dir = tempdir().unwrap();
        let csv = b"name,amount\nA,10\nB,20\n";
        let up = save_uploaded_excel(dir.path(), csv, "sales.csv").unwrap();
        assert_eq!(up["ok"], true);
        let sum = summarize_excel(dir.path(), "excel/sales.csv", "").unwrap();
        assert_eq!(sum["rows"], 2);
        assert!(sum["natural_summary"].as_str().unwrap().contains("sales.csv"));
    }
}
