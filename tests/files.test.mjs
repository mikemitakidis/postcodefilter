import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import {readFile} from "../src/files.js";
test("CSV preserves quoted commas, UTF-8 text and leading zeroes",async()=>{
 const parsed=await readFile(new File(['Postal Code,Name,Phone\n"M1 3WB","Example, Test",07123456789\n'], "synthetic.csv"));
 assert.deepEqual(parsed.headers,["Postal Code","Name","Phone"]);
 assert.deepEqual(parsed.rows,[["M1 3WB","Example, Test","07123456789"]]);
});
test("XLSX preserves strings and simple numeric zero padding",async()=>{
 const w=new ExcelJS.Workbook(),s=w.addWorksheet("Bookings");
 s.addRow(["Postal Code","Phone","ID"]);s.addRow(["M1 3WB","07123456789",7]);s.getCell("C2").numFmt="0000";
 const parsed=await readFile(new File([await w.xlsx.writeBuffer()],"synthetic.xlsx"));
 assert.deepEqual(parsed.rows,[["M1 3WB","07123456789","0007"]]);
});
test("reject multiple nonempty Excel sheets",async()=>{
 const w=new ExcelJS.Workbook();w.addWorksheet("One").addRow(["Postal Code"]);w.addWorksheet("Two").addRow(["Postal Code"]);
 const bytes=await w.xlsx.writeBuffer();await assert.rejects(()=>readFile(new File([bytes],"synthetic.xlsx")),/exactly one/);
});
test("reject unsupported formats and malformed CSV",async()=>{
 await assert.rejects(()=>readFile(new File(["abc"],"sample.txt")),/CSV or XLSX/);
 await assert.rejects(()=>readFile(new File(['Postal Code,Name\n"M1 3WB,broken'], "synthetic.csv")),/parsed/);
});
