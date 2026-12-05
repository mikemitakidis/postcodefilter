import Papa from "papaparse";import {safeCsvCell} from "./filter.mjs";
const MAX_ROWS=50000,MAX_COLS=200;
function validate(matrix){
 if(!matrix.length)throw Error("Empty file");const [headers,...rows]=matrix;
 if(headers.length>MAX_COLS||rows.length>MAX_ROWS||rows.some(r=>r.length>headers.length))throw Error("File exceeds limits or has inconsistent columns");
 return {headers:headers.map(String),rows:rows.filter(r=>r.some(c=>String(c??"").trim())).map(r=>headers.map((_,i)=>String(r[i]??"")))};
}
export async function readFile(file){
 if(file.size>20*1024*1024)throw Error("Maximum file size is 20 MB");
 if(/\.csv$/i.test(file.name)){const text=await file.text();if(text.includes("\uFFFD"))throw Error("Please save as UTF-8 CSV");const p=Papa.parse(text,{skipEmptyLines:"greedy",dynamicTyping:false});if(p.errors.length)throw Error("CSV could not be parsed");return validate(p.data)}
 if(!/\.xlsx$/i.test(file.name))throw Error("Choose CSV or XLSX");
 const {default:ExcelJS}=await import("exceljs");const w=new ExcelJS.Workbook();await w.xlsx.load(await file.arrayBuffer());
 const sheets=w.worksheets.filter(s=>s.actualRowCount>0);if(sheets.length!==1)throw Error("Use exactly one non-empty worksheet");
 const s=sheets[0];if(s.rowCount>MAX_ROWS+1||s.columnCount>MAX_COLS)throw Error("Worksheet exceeds limits");
 const matrix=[];for(let i=1;i<=s.rowCount;i++){const row=s.getRow(i);matrix.push(Array.from({length:s.columnCount},(_,j)=>{const c=row.getCell(j+1);if(typeof c.value==="number"&&/^0+$/.test(c.numFmt||""))return String(c.value).padStart(c.numFmt.length,"0");if(c.value instanceof Date)return c.value.toISOString();return c.text}))}return validate(matrix);
}
function save(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)}
export function downloadCsv(h,rows){save(new Blob(["\uFEFF",Papa.unparse([h,...rows].map(r=>r.map(safeCsvCell)))],{type:"text/csv;charset=utf-8"}),"Filtered_Bookings.csv")}
export async function downloadXlsx(h,rows){const {default:ExcelJS}=await import("exceljs");const w=new ExcelJS.Workbook(),s=w.addWorksheet("Filtered bookings");s.addRow(h.map(String));rows.forEach(r=>s.addRow(r.map(String)));save(new Blob([await w.xlsx.writeBuffer()],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),"Filtered_Bookings.xlsx")}
