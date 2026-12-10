/**
 * Multi-Format Document Export Engine (PDF, Excel, CSV, JSON)
 * Works 100% client-side without external popups (iframe-safe)
 */

export interface ExportColumn {
  header: string;
  key: string;
  width?: number; // relative width weight (default 1)
  align?: 'left' | 'center' | 'right';
  isCurrency?: boolean;
}

export interface ExportSummaryItem {
  label: string;
  value: string;
}

export interface ExportDocumentOptions {
  filename: string;
  title: string;
  subtitle?: string;
  tenantName?: string;
  outletName?: string;
  generatedBy?: string;
  summaryItems?: ExportSummaryItem[];
  columns: ExportColumn[];
  rows: Record<string, any>[];
  footerNote?: string;
  logoJpeg?: {
    bytes: Uint8Array;
    width: number;
    height: number;
  } | null;
}

function sanitizeFilename(name: string): string {
  return name
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}

function triggerBlobDownload(blob: Blob, fullFilename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fullFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function escapePdfText(input: string): string {
  // Normalize unicode characters to ASCII-safe equivalents for standard Type1 Helvetica PDF font
  const ascii = String(input ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function truncateText(text: string, maxChars: number): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  if (maxChars <= 3) return clean.slice(0, maxChars);
  return clean.slice(0, maxChars - 2) + '..';
}

/**
 * Generates a real, multi-page A4 Landscape/Portrait PDF 1.4 file with branded header,
 * summary KPI boxes, formatted table, and official footer.
 */
export function exportToPDF(options: ExportDocumentOptions): void {
  const {
    filename,
    title,
    subtitle,
    tenantName = 'KHAEFLOW POS',
    outletName,
    generatedBy,
    summaryItems = [],
    columns,
    rows,
    footerNote = 'Dokumen resmi diterbitkan otomatis oleh Sistem KHAEFLOW Cloud POS.',
    logoJpeg = null
  } = options;

  // Use A4 Landscape (841.89 x 595.28 pt) if > 5 columns, else A4 Portrait (595.28 x 841.89 pt)
  const isLandscape = columns.length > 5;
  const pageWidth = isLandscape ? 841.89 : 595.28;
  const pageHeight = isLandscape ? 595.28 : 841.89;
  const marginX = 36;
  const usableWidth = pageWidth - marginX * 2;
  const hasLogo = Boolean(logoJpeg && logoJpeg.bytes.length > 0 && logoJpeg.width > 0 && logoJpeg.height > 0);

  const totalWeight = columns.reduce((sum, col) => sum + (col.width || 1), 0);
  const colPositions: { x: number; w: number; maxChars: number; col: ExportColumn }[] = [];
  let cursorX = marginX;
  for (const col of columns) {
    const w = ((col.width || 1) / totalWeight) * usableWidth;
    const maxChars = Math.max(6, Math.floor(w / 4.8));
    colPositions.push({ x: cursorX, w, maxChars, col });
    cursorX += w;
  }

  const nowStr = new Date().toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });

  const pagesContent: string[] = [];
  let currentCommands: string[] = [];
  let cursorY = pageHeight - 40;

  const startNewPage = (isFirstPage: boolean) => {
    if (currentCommands.length > 0) {
      pagesContent.push(currentCommands.join('\n'));
    }
    currentCommands = [];
    cursorY = pageHeight - 38;

    // Top Brand Header Banner (#2C1B12 dark coffee brown -> RGB 0.173, 0.106, 0.071)
    const bannerH = isFirstPage ? (hasLogo ? 66 : 58) : 38;
    currentCommands.push(`0.173 0.106 0.071 rg`);
    currentCommands.push(`${marginX} ${cursorY - bannerH} ${usableWidth} ${bannerH} re f`);

    // Gold accent line (#D6A35D -> RGB 0.839, 0.639, 0.365)
    currentCommands.push(`0.839 0.639 0.365 rg`);
    currentCommands.push(`${marginX} ${cursorY - bannerH} ${usableWidth} 3 re f`);

    let textStartX = marginX + 14;
    if (isFirstPage && hasLogo && logoJpeg) {
      const boxSize = 48;
      const boxX = marginX + 12;
      const boxY = cursorY - bannerH + 10;
      // Clean white badge frame behind outlet logo
      currentCommands.push(`1 1 1 rg`);
      currentCommands.push(`${boxX} ${boxY} ${boxSize} ${boxSize} re f`);
      const innerMax = boxSize - 6;
      const scale = Math.min(innerMax / logoJpeg.width, innerMax / logoJpeg.height);
      const drawW = Math.max(8, logoJpeg.width * scale);
      const drawH = Math.max(8, logoJpeg.height * scale);
      const drawX = boxX + (boxSize - drawW) / 2;
      const drawY = boxY + (boxSize - drawH) / 2;
      currentCommands.push(
        `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm /Im1 Do Q`
      );
      textStartX = boxX + boxSize + 12;
    }

    // Header Title inside Banner
    currentCommands.push(`1 1 1 rg`);
    currentCommands.push(
      `BT /F2 ${isFirstPage ? 14 : 11} Tf ${textStartX} ${cursorY - 22} Td (${escapePdfText(
        title.toUpperCase()
      )}) Tj ET`
    );

    const metaLine = [
      tenantName,
      outletName ? `Outlet: ${outletName}` : null,
      `Dicetak: ${nowStr}`,
      generatedBy ? `Oleh: ${generatedBy}` : null
    ]
      .filter(Boolean)
      .join('  |  ');

    currentCommands.push(`0.94 0.89 0.82 rg`);
    currentCommands.push(
      `BT /F1 8.5 Tf ${textStartX} ${cursorY - (isFirstPage ? 38 : 32)} Td (${escapePdfText(
        metaLine
      )}) Tj ET`
    );

    if (isFirstPage && subtitle) {
      currentCommands.push(`0.839 0.639 0.365 rg`);
      currentCommands.push(
        `BT /F1 8 Tf ${textStartX} ${cursorY - 52} Td (${escapePdfText(subtitle)}) Tj ET`
      );
    }

    cursorY -= bannerH + 14;

    // Summary KPI Cards on first page
    if (isFirstPage && summaryItems.length > 0) {
      const boxCount = Math.min(summaryItems.length, 4);
      const gap = 8;
      const boxW = (usableWidth - gap * (boxCount - 1)) / boxCount;
      const boxH = 38;

      for (let i = 0; i < boxCount; i++) {
        const item = summaryItems[i];
        const bx = marginX + i * (boxW + gap);
        const by = cursorY - boxH;

        // Cream background (#FAF7F2 -> 0.98, 0.968, 0.949)
        currentCommands.push(`0.98 0.968 0.949 rg`);
        currentCommands.push(`${bx} ${by} ${boxW} ${boxH} re f`);

        // Border
        currentCommands.push(`0.85 0.82 0.78 RG 0.7 w`);
        currentCommands.push(`${bx} ${by} ${boxW} ${boxH} re S`);

        // Label
        if (!item) continue;
        currentCommands.push(`0.435 0.306 0.216 rg`);
        currentCommands.push(
          `BT /F2 7.5 Tf ${bx + 8} ${by + 24} Td (${escapePdfText(
            truncateText(item.label.toUpperCase(), 32)
          )}) Tj ET`
        );

        // Value
        currentCommands.push(`0.173 0.106 0.071 rg`);
        currentCommands.push(
          `BT /F2 10.5 Tf ${bx + 8} ${by + 9} Td (${escapePdfText(
            truncateText(item.value, 28)
          )}) Tj ET`
        );
      }
      cursorY -= boxH + 14;
    }

    // Draw Table Header Row
    const headerH = 22;
    currentCommands.push(`0.25 0.17 0.12 rg`);
    currentCommands.push(`${marginX} ${cursorY - headerH} ${usableWidth} ${headerH} re f`);

    currentCommands.push(`0.96 0.92 0.86 rg`);
    for (const pos of colPositions) {
      const hdrText = truncateText(pos.col.header.toUpperCase(), pos.maxChars);
      currentCommands.push(
        `BT /F2 8 Tf ${pos.x + 6} ${cursorY - 14} Td (${escapePdfText(hdrText)}) Tj ET`
      );
    }
    cursorY -= headerH;
  };

  startNewPage(true);

  const rowH = 19;
  const bottomLimit = 52;

  if (rows.length === 0) {
    currentCommands.push(`0.98 0.98 0.98 rg`);
    currentCommands.push(`${marginX} ${cursorY - 30} ${usableWidth} 30 re f`);
    currentCommands.push(`0.45 0.45 0.45 rg`);
    currentCommands.push(
      `BT /F1 9 Tf ${marginX + 14} ${cursorY - 19} Td (Tidak ada data pada periode/filter ini.) Tj ET`
    );
    cursorY -= 30;
  } else {
    rows.forEach((row, idx) => {
      if (cursorY - rowH < bottomLimit) {
        startNewPage(false);
      }

      const rowBottom = cursorY - rowH;
      // Alternating Zebra striping
      if (idx % 2 === 0) {
        currentCommands.push(`1 1 1 rg`);
      } else {
        currentCommands.push(`0.98 0.968 0.949 rg`);
      }
      currentCommands.push(`${marginX} ${rowBottom} ${usableWidth} ${rowH} re f`);

      // Subtle bottom row border
      currentCommands.push(`0.90 0.88 0.85 RG 0.4 w`);
      currentCommands.push(`${marginX} ${rowBottom} m ${marginX + usableWidth} ${rowBottom} l S`);

      // Row cells
      currentCommands.push(`0.15 0.15 0.15 rg`);
      for (const pos of colPositions) {
        const rawVal = row[pos.col.key];
        const formatted =
          rawVal === null || rawVal === undefined || rawVal === '' ? '-' : String(rawVal);
        const cellText = truncateText(formatted, pos.maxChars);
        const fontRef = pos.col.isCurrency ? '/F2' : '/F1';
        currentCommands.push(
          `BT ${fontRef} 8 Tf ${pos.x + 6} ${rowBottom + 6} Td (${escapePdfText(cellText)}) Tj ET`
        );
      }

      cursorY -= rowH;
    });
  }

  pagesContent.push(currentCommands.join('\n'));

  // Add footer with page numbers to each page
  const totalPages = pagesContent.length;
  const finalizedPages = pagesContent.map((content, idx) => {
    const footerCommands = [
      `0.85 0.82 0.78 RG 0.6 w`,
      `${marginX} 36 m ${marginX + usableWidth} 36 l S`,
      `0.45 0.45 0.45 rg`,
      `BT /F1 7.5 Tf ${marginX} 24 Td (${escapePdfText(footerNote)}) Tj ET`,
      `BT /F2 7.5 Tf ${marginX + usableWidth - 95} 24 Td (Halaman ${idx + 1} dari ${totalPages}) Tj ET`
    ].join('\n');
    return `${content}\n${footerCommands}`;
  });

  // Build valid binary-safe PDF 1.4 structure (supports optional JPEG XObject logo)
  const encoder = new TextEncoder();
  const toBytes = (str: string) => encoder.encode(str);
  const concatBytes = (parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
    const total = parts.reduce((acc, p) => acc + p.length, 0);
    const out = new Uint8Array(new ArrayBuffer(total));
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.length;
    }
    return out;
  };

  const objectBodies: Uint8Array[] = [];
  // Obj 1: Catalog
  objectBodies.push(toBytes(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj`));

  const imageObjId = hasLogo ? 5 : null;
  let nextObjId = hasLogo ? 6 : 5; // 3 = Font Regular, 4 = Font Bold, optional 5 = JPEG Logo XObject

  const pageObjIds: number[] = [];
  const pageAndStreamObjects: Uint8Array[] = [];
  for (let i = 0; i < finalizedPages.length; i++) {
    const pageObjId = nextObjId++;
    const streamObjId = nextObjId++;
    pageObjIds.push(pageObjId);

    const streamBytes = toBytes(finalizedPages[i] ?? '');
    const xObjectRes =
      i === 0 && imageObjId ? ` /XObject << /Im1 ${imageObjId} 0 R >>` : '';
    pageAndStreamObjects.push(
      toBytes(
        `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth.toFixed(
          2
        )} ${pageHeight.toFixed(
          2
        )}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xObjectRes} >> /Contents ${streamObjId} 0 R >>\nendobj`
      )
    );
    pageAndStreamObjects.push(
      concatBytes([
        toBytes(`${streamObjId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`),
        streamBytes,
        toBytes(`\nendstream\nendobj`)
      ])
    );
  }

  const kidsRef = pageObjIds.map((id) => `${id} 0 R`).join(' ');
  // Obj 2: Pages
  objectBodies.push(
    toBytes(`2 0 obj\n<< /Type /Pages /Kids [${kidsRef}] /Count ${pageObjIds.length} >>\nendobj`)
  );
  // Obj 3 & 4: Fonts
  objectBodies.push(
    toBytes(
      `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj`
    )
  );
  objectBodies.push(
    toBytes(
      `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj`
    )
  );
  // Optional Obj 5: Embedded Outlet Logo JPEG XObject
  if (hasLogo && logoJpeg && imageObjId) {
    objectBodies.push(
      concatBytes([
        toBytes(
          `${imageObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${logoJpeg.width} /Height ${logoJpeg.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoJpeg.bytes.length} >>\nstream\n`
        ),
        logoJpeg.bytes,
        toBytes(`\nendstream\nendobj`)
      ])
    );
  }
  objectBodies.push(...pageAndStreamObjects);

  const chunks: Uint8Array[] = [];
  const headerBytes = toBytes(`%PDF-1.4\n%\xE2\xE3\xCF\xD3\n`);
  chunks.push(headerBytes);
  let byteCursor = headerBytes.length;

  const offsets: number[] = [0];
  const nlBytes = toBytes(`\n`);
  for (const objBytes of objectBodies) {
    offsets.push(byteCursor);
    chunks.push(objBytes, nlBytes);
    byteCursor += objBytes.length + nlBytes.length;
  }

  const xrefStart = byteCursor;
  let xrefStr = `xref\n0 ${objectBodies.length + 1}\n`;
  xrefStr += `0000000000 65535 f \n`;
  for (let i = 1; i <= objectBodies.length; i++) {
    const offStr = String(offsets[i]).padStart(10, '0');
    xrefStr += `${offStr} 00000 n \n`;
  }
  xrefStr += `trailer\n<< /Size ${objectBodies.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  chunks.push(toBytes(xrefStr));

  const pdfBytes = concatBytes(chunks);
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  triggerBlobDownload(blob, `${sanitizeFilename(filename)}.pdf`);
}

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates a styled Microsoft Excel Workbook (.xls SpreadsheetML XML)
 * with brand styling, KPI summary block, and properly formatted columns.
 */
export function exportToExcel(options: ExportDocumentOptions): void {
  const {
    filename,
    title,
    subtitle,
    tenantName = 'KHAEFLOW POS',
    outletName,
    generatedBy,
    summaryItems = [],
    columns,
    rows,
    footerNote = 'Dokumen resmi diterbitkan otomatis oleh Sistem KHAEFLOW Cloud POS.'
  } = options;

  const nowStr = new Date().toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });

  const colSpan = Math.max(1, columns.length);

  let xmlRows = '';

  // Title Row
  xmlRows += `<Row ss:Height="26">
    <Cell ss:MergeAcross="${colSpan - 1}" ss:StyleID="TitleStyle">
      <Data ss:Type="String">${escapeXml(title.toUpperCase())}</Data>
    </Cell>
  </Row>\n`;

  // Metadata Row
  const metaText = [
    tenantName,
    outletName ? `Outlet: ${outletName}` : null,
    subtitle || null,
    `Dicetak: ${nowStr}`,
    generatedBy ? `Oleh: ${generatedBy}` : null
  ]
    .filter(Boolean)
    .join('  •  ');

  xmlRows += `<Row ss:Height="18">
    <Cell ss:MergeAcross="${colSpan - 1}" ss:StyleID="SubtitleStyle">
      <Data ss:Type="String">${escapeXml(metaText)}</Data>
    </Cell>
  </Row>\n`;

  // Blank separator
  xmlRows += `<Row ss:Height="10"></Row>\n`;

  // Summary KPI Rows if present
  if (summaryItems.length > 0) {
    xmlRows += `<Row ss:Height="20">`;
    summaryItems.forEach((item) => {
      xmlRows += `<Cell ss:StyleID="SummaryLabel"><Data ss:Type="String">${escapeXml(
        `${item.label}: ${item.value}`
      )}</Data></Cell>`;
    });
    xmlRows += `</Row>\n`;
    xmlRows += `<Row ss:Height="10"></Row>\n`;
  }

  // Table Header Row
  xmlRows += `<Row ss:Height="24">`;
  for (const col of columns) {
    xmlRows += `<Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">${escapeXml(
      col.header
    )}</Data></Cell>`;
  }
  xmlRows += `</Row>\n`;

  // Data Rows
  if (rows.length === 0) {
    xmlRows += `<Row ss:Height="20">
      <Cell ss:MergeAcross="${colSpan - 1}" ss:StyleID="CellLeft">
        <Data ss:Type="String">Tidak ada data untuk ditampilkan.</Data>
      </Cell>
    </Row>\n`;
  } else {
    for (const row of rows) {
      xmlRows += `<Row ss:Height="20">`;
      for (const col of columns) {
        const rawVal = row[col.key];
        const styleId =
          col.align === 'right' || col.isCurrency
            ? 'CellRight'
            : col.align === 'center'
            ? 'CellCenter'
            : 'CellLeft';
        const valStr =
          rawVal === null || rawVal === undefined || rawVal === '' ? '-' : String(rawVal);
        xmlRows += `<Cell ss:StyleID="${styleId}"><Data ss:Type="String">${escapeXml(
          valStr
        )}</Data></Cell>`;
      }
      xmlRows += `</Row>\n`;
    }
  }

  // Footer Row
  xmlRows += `<Row ss:Height="10"></Row>\n`;
  xmlRows += `<Row ss:Height="16">
    <Cell ss:MergeAcross="${colSpan - 1}" ss:StyleID="FooterStyle">
      <Data ss:Type="String">${escapeXml(footerNote)}</Data>
    </Cell>
  </Row>\n`;

  const colDefs = columns
    .map((c) => {
      const pxWidth = Math.max(95, Math.round((c.width || 1) * 115));
      return `<Column ss:AutoFitWidth="1" ss:Width="${pxWidth}"/>`;
    })
    .join('\n');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#1F2937"/>
  </Style>
  <Style ss:ID="TitleStyle">
   <Alignment ss:Vertical="Center" ss:Horizontal="Left"/>
   <Font ss:FontName="Calibri" ss:Size="13" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#2C1B12" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="SubtitleStyle">
   <Alignment ss:Vertical="Center" ss:Horizontal="Left"/>
   <Font ss:FontName="Calibri" ss:Size="9" ss:Bold="1" ss:Color="#6F4E37"/>
   <Interior ss:Color="#FAF7F2" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="SummaryLabel">
   <Alignment ss:Vertical="Center" ss:Horizontal="Left"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#2C1B12"/>
   <Interior ss:Color="#F5EBDD" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D6A35D"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D6A35D"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D6A35D"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D6A35D"/>
   </Borders>
  </Style>
  <Style ss:ID="HeaderStyle">
   <Alignment ss:Vertical="Center" ss:Horizontal="Left"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#F5EBDD"/>
   <Interior ss:Color="#3E2723" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#D6A35D"/>
   </Borders>
  </Style>
  <Style ss:ID="CellLeft">
   <Alignment ss:Vertical="Center" ss:Horizontal="Left"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E5E7EB"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E5E7EB"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E5E7EB"/>
   </Borders>
  </Style>
  <Style ss:ID="CellCenter">
   <Alignment ss:Vertical="Center" ss:Horizontal="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E5E7EB"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E5E7EB"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E5E7EB"/>
   </Borders>
  </Style>
  <Style ss:ID="CellRight">
   <Alignment ss:Vertical="Center" ss:Horizontal="Right"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#111827"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E5E7EB"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E5E7EB"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E5E7EB"/>
   </Borders>
  </Style>
  <Style ss:ID="FooterStyle">
   <Alignment ss:Vertical="Center" ss:Horizontal="Left"/>
   <Font ss:FontName="Calibri" ss:Size="8" ss:Italic="1" ss:Color="#6B7280"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="Laporan Resmi">
  <Table>
   ${colDefs}
   ${xmlRows}
  </Table>
 </Worksheet>
</Workbook>`;

  const blob = new Blob([workbookXml], {
    type: 'application/vnd.ms-excel;charset=utf-8;'
  });
  triggerBlobDownload(blob, `${sanitizeFilename(filename)}.xls`);
}

/**
 * Generates a UTF-8 BOM CSV file compatible with Excel, Google Sheets, Accurate & Jurnal.id
 */
export function exportToCSV(options: ExportDocumentOptions): void {
  const { filename, columns, rows } = options;

  const escapeCsvCell = (val: any): string => {
    const str = val === null || val === undefined ? '' : String(val);
    if (str.includes('"') || str.includes(',') || str.includes(';') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(',');
  const dataLines = rows.map((row) =>
    columns.map((c) => escapeCsvCell(row[c.key])).join(',')
  );

  const csvContent = '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, `${sanitizeFilename(filename)}.csv`);
}

/**
 * Generates a structured JSON archive file for backup / API / audit trails
 */
export function exportToJSON(options: ExportDocumentOptions): void {
  const {
    filename,
    title,
    subtitle,
    tenantName,
    outletName,
    generatedBy,
    summaryItems,
    rows
  } = options;

  const payload = {
    documentTitle: title,
    subtitle: subtitle || null,
    tenantName: tenantName || 'KHAEFLOW POS',
    outletName: outletName || null,
    generatedBy: generatedBy || null,
    exportedAt: new Date().toISOString(),
    summary: summaryItems || [],
    totalRecords: rows.length,
    records: rows
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;'
  });
  triggerBlobDownload(blob, `${sanitizeFilename(filename)}.json`);
}
