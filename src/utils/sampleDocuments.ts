import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import JSZip from 'jszip';

/**
 * Generates a realistic 2-page English PDF in browser memory for quick testing.
 */
export async function createSampleEnglishPdf(): Promise<{ name: string; bytes: Uint8Array }> {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);

  const p1 = doc.addPage([595, 842]);
  p1.drawText('Sanvix Quarterly Operations Summary', {
    x: 64,
    y: 760,
    size: 20,
    font: bold,
    color: rgb(0.06, 0.09, 0.16),
  });
  p1.drawText('Prepared for Document Review and Inline Text Editing', {
    x: 64,
    y: 730,
    size: 12,
    font: regular,
    color: rgb(0.35, 0.4, 0.48),
  });
  p1.drawText('Click any line of text on this page to edit it directly in place.', {
    x: 64,
    y: 684,
    size: 13,
    font: regular,
    color: rgb(0.06, 0.09, 0.16),
  });
  p1.drawText('Document Reference: SVX-2026-041', {
    x: 64,
    y: 656,
    size: 12,
    font: regular,
    color: rgb(0.06, 0.09, 0.16),
  });
  p1.drawText('Status: Draft Pending Approval', {
    x: 64,
    y: 628,
    size: 12,
    font: regular,
    color: rgb(0.06, 0.09, 0.16),
  });

  const p2 = doc.addPage([595, 842]);
  p2.drawText('Page 2 — Appendix & Multi-Page Verification', {
    x: 64,
    y: 760,
    size: 17,
    font: bold,
    color: rgb(0.06, 0.09, 0.16),
  });
  p2.drawText('Use Split, Rotate, Delete, Extract, or Organize tools on multi-page files.', {
    x: 64,
    y: 720,
    size: 12,
    font: regular,
    color: rgb(0.2, 0.25, 0.33),
  });

  const bytes = await doc.save();
  return { name: 'Sanvix-Sample-Document.pdf', bytes };
}

/**
 * Generates a bilingual English + Urdu DOCX using the docx package.
 */
export async function createSampleBilingualDocx(): Promise<{ name: string; bytes: Uint8Array }> {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            children: [
              new TextRun({
                text: 'Sanvix Bilingual Document Sample',
                bold: true,
                size: 34,
              }),
            ],
          }),
          new Paragraph({
            bidirectional: true,
            children: [
              new TextRun({
                text: 'یہ اردو زبان اور نستعلیق رسم الخط کا ایک نمونہ دستاویز ہے۔',
                rightToLeft: true,
                font: 'Jameel Noori Nastaleeq',
                size: 30,
              }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'Mixed Urdu and English paragraphs preserve right-to-left alignment and Nastaleeq shaping.',
                size: 24,
              }),
            ],
          }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const buf = await blob.arrayBuffer();
  return { name: 'Sanvix-Urdu-English-Sample.docx', bytes: new Uint8Array(buf) };
}

/**
 * Generates a valid multi-sheet sample .xlsx workbook cleanly via JSZip OOXML.
 */
export async function createSampleExcelWorkbook(): Promise<{ name: string; bytes: Uint8Array }> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Quarterly Sales" sheetId="1" r:id="rId1"/>
    <sheet name="Urdu Summary" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`
  );
  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border/>
    <border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>
  </cellXfs>
</styleSheet>`
  );
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols><col min="1" max="1" width="24"/><col min="2" max="2" width="14"/><col min="3" max="3" width="16"/></cols>
  <sheetData>
    <row r="1"><c r="A1" s="1" t="inlineStr"><is><t>Department</t></is></c><c r="B1" s="1" t="inlineStr"><is><t>Units</t></is></c><c r="C1" s="1" t="inlineStr"><is><t>Revenue (PKR)</t></is></c></row>
    <row r="2"><c r="A2" s="0" t="inlineStr"><is><t>Publishing</t></is></c><c r="B2" s="0"><v>140</v></c><c r="C2" s="0"><v>280000</v></c></row>
    <row r="3"><c r="A3" s="0" t="inlineStr"><is><t>Archival Services</t></is></c><c r="B3" s="0"><v>85</v></c><c r="C3" s="0"><v>195000</v></c></row>
  </sheetData>
</worksheet>`
  );
  zip.file(
    'xl/worksheets/sheet2.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0" rightToLeft="1"/></sheetViews>
  <cols><col min="1" max="1" width="26"/><col min="2" max="2" width="18"/></cols>
  <sheetData>
    <row r="1"><c r="A1" s="1" t="inlineStr"><is><t>شعبہ</t></is></c><c r="B1" s="1" t="inlineStr"><is><t>کل رقم</t></is></c></row>
    <row r="2"><c r="A2" s="0" t="inlineStr"><is><t>کتب خانہ لاہور</t></is></c><c r="B2" s="0"><v>125000</v></c></row>
  </sheetData>
</worksheet>`
  );

  const bytes = await zip.generateAsync({ type: 'uint8array' });
  return { name: 'Sanvix-Sales-Report.xlsx', bytes };
}

/**
 * Generates a clean 2-slide sample .pptx presentation cleanly via JSZip OOXML.
 */
export async function createSamplePptxDeck(): Promise<{ name: string; bytes: Uint8Array }> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
  <Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
</Relationships>`
  );
  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>
    <p:sldId id="256" r:id="rId1"/>
    <p:sldId id="257" r:id="rId2"/>
  </p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
</p:presentation>`
  );
  zip.file(
    'ppt/slides/slide1.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="F8FAFC"/></a:solidFill></p:bgPr></p:bg>
    <p:spTree>
      <p:sp>
        <p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="10363200" cy="1143000"/></a:xfrm></p:spPr>
        <p:txBody><a:p><a:r><a:rPr sz="3200" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>Sanvix Annual Document Review</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:spPr><a:xfrm><a:off x="914400" y="2300000"/><a:ext cx="10363200" cy="914400"/></a:xfrm><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></p:spPr>
        <p:txBody><a:p><a:pPr rtl="1" algn="r"/><a:r><a:rPr sz="2200"><a:solidFill><a:srgbClr val="BE123C"/></a:solidFill></a:rPr><a:t>اردو اور انگریزی سلائیڈز کا پی ڈی ایف نمونہ</a:t></a:r></a:p></p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`
  );
  zip.file(
    'ppt/slides/slide2.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="10363200" cy="914400"/></a:xfrm></p:spPr>
        <p:txBody><a:p><a:r><a:rPr sz="2600" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>Slide 2 — Table Summary</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:graphicFrame>
        <a:xfrm><a:off x="914400" y="2200000"/><a:ext cx="10363200" cy="2400000"/></a:xfrm>
        <a:graphic><a:graphicData><a:tbl>
          <a:tr><a:tc><a:txBody><a:p><a:r><a:t>Metric</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>Value</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
          <a:tr><a:tc><a:txBody><a:p><a:r><a:t>Conversion Accuracy</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>Preserved</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
        </a:tbl></a:graphicData></a:graphic>
      </p:graphicFrame>
    </p:spTree>
  </p:cSld>
</p:sld>`
  );

  const bytes = await zip.generateAsync({ type: 'uint8array' });
  return { name: 'Sanvix-Presentation-Sample.pptx', bytes };
}

/**
 * Draws a crisp portrait/studio sample raster image cleanly in browser canvas (PNG or JPG).
 */
export async function createSampleImageFile(
  format: 'png' | 'jpg' = 'png',
  transparentBg = false
): Promise<{ name: string; file: File }> {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 1100;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  if (!transparentBg || format === 'jpg') {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  // Studio backdrop arch + silhouette figure for passport crop & image testing
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(450, 410, 155, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.ellipse(450, 880, 290, 260, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  // Registration marks / text
  ctx.fillStyle = '#be123c';
  ctx.fillRect(40, 40, 24, 6);
  ctx.fillRect(40, 40, 6, 24);
  ctx.fillRect(836, 40, 24, 6);
  ctx.fillRect(854, 40, 6, 24);

  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to generate sample image.'))),
      mime,
      0.92
    );
  });
  const ext = format === 'png' ? 'png' : 'jpg';
  const name = `Sanvix-Sample-Portrait.${ext}`;
  return {
    name,
    file: new File([blob], name, { type: mime }),
  };
}
