// Excel survey import (src/gis/xlsx.ts), matching Landscape Logics for Mac's SurveyWorkbook.swift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { xlsxRows, xlsxSurveyText } from '../../src/gis/xlsx';
import { parseSurveyPoints } from '../../src/gis/survey';

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
function workbook(sheet2: string, shared?: string) {
  const files: Record<string, Uint8Array> = {
    'xl/workbook.xml': strToU8(`<?xml version="1.0"?><workbook ${NS}><sheets><sheet name="Hidden" sheetId="1" state="hidden" r:id="rId1"/><sheet name="Survey" sheetId="2" r:id="rId2"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet ${NS}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>wrong sheet</t></is></c></row></sheetData></worksheet>`),
    'xl/worksheets/sheet2.xml': strToU8(`<worksheet ${NS}><sheetData>${sheet2}</sheetData></worksheet>`),
  };
  if (shared) files['xl/sharedStrings.xml'] = strToU8(`<sst ${NS}>${shared}</sst>`);
  return zipSync({ '[Content_Types].xml': strToU8('<Types/>'), ...files });
}

test('the first visible sheet is read, with shared, inline and formula cells', () => {
  const bytes = workbook(
    [
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>Elev</t></is></c></row>',
      '<row r="2"><c r="A2"><v>10</v></c><c r="B2"><v>20.5</v></c><c r="C2"><f>1+2</f><v>3</v></c></row>',
      '<row r="3"></row>',
      '<row r="4"><c r="A4"><v>11</v></c><c r="C4"><v>4</v></c></row>',
    ].join(''),
    '<si><t>East</t></si><si><r><t>Nor</t></r><r><t>th</t></r><rPh><t>ignored</t></rPh></si>',
  );
  assert.deepEqual(xlsxRows(bytes), [
    ['East', 'North', 'Elev'],
    ['10', '20.5', '3'],
    ['11', '', '4'],
  ]);
});

test('workbook rows import as survey points like a CSV', () => {
  const bytes = workbook('<row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c><c r="B1" t="inlineStr"><is><t>y</t></is></c><c r="C1" t="inlineStr"><is><t>z</t></is></c></row><row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>2</v></c><c r="C2"><v>3</v></c></row>');
  const fromXlsx = parseSurveyPoints(xlsxSurveyText(bytes), 'metric');
  const fromCsv = parseSurveyPoints('x,y,z\n1,2,3', 'metric');
  assert.equal(fromXlsx.points.length, 1);
  assert.deepEqual([fromXlsx.points[0].x, fromXlsx.points[0].y, fromXlsx.points[0].elevation], [fromCsv.points[0].x, fromCsv.points[0].y, fromCsv.points[0].elevation]);
});

test('broken workbooks are refused with a clear message', () => {
  assert.throws(() => xlsxRows(new Uint8Array([1, 2, 3])), /readable Excel workbook/);
  assert.throws(() => xlsxRows(workbook('<row r="1"><c r="A1" t="s"><v>5</v></c></row>', '<si><t>only one</t></si>')), /invalid shared string/);
});
