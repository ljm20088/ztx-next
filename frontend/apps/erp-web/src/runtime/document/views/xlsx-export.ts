const encoder = new TextEncoder()

type ZipEntry = { name: string; content: Uint8Array }

function xmlEscape(value: string): string {
  const validXmlText = [...value].filter(character => {
    const code = character.charCodeAt(0)
    return code >= 0x20 || code === 0x09 || code === 0x0a || code === 0x0d
  }).join('')
  return validXmlText
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}
function columnName(index: number): string {
  let value = index + 1
  let name = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    name = String.fromCharCode(65 + remainder) + name
    value = Math.floor((value - 1) / 26)
  }
  return name
}

function cellXml(reference: string, value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${reference}"><v>${value}</v></c>`
  }
  if (typeof value === 'boolean') {
    return `<c r="${reference}" t="b"><v>${value ? 1 : 0}</v></c>`
  }
  const text = value instanceof Date
    ? value.toISOString()
    : value == null
      ? ''
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value)
  return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function writeU16(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value, true)
}

function writeU32(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value >>> 0, true)
}

/** Creates a standards-compliant XLSX workbook using uncompressed OOXML ZIP entries. */
function createZip(entries: ZipEntry[]): Uint8Array {
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let localOffset = 0

  for (const entry of entries) {
    const name = encoder.encode(entry.name)
    const checksum = crc32(entry.content)
    const localHeader = new Uint8Array(30 + name.length)
    const localView = new DataView(localHeader.buffer)
    writeU32(localView, 0, 0x04034b50)
    writeU16(localView, 4, 20)
    writeU16(localView, 6, 0)
    writeU16(localView, 8, 0)
    writeU32(localView, 14, checksum)
    writeU32(localView, 18, entry.content.length)
    writeU32(localView, 22, entry.content.length)
    writeU16(localView, 26, name.length)
    localHeader.set(name, 30)
    localParts.push(localHeader, entry.content)

    const centralHeader = new Uint8Array(46 + name.length)
    const centralView = new DataView(centralHeader.buffer)
    writeU32(centralView, 0, 0x02014b50)
    writeU16(centralView, 4, 20)
    writeU16(centralView, 6, 20)
    writeU16(centralView, 8, 0)
    writeU16(centralView, 10, 0)
    writeU32(centralView, 16, checksum)
    writeU32(centralView, 20, entry.content.length)
    writeU32(centralView, 24, entry.content.length)
    writeU16(centralView, 28, name.length)
    writeU32(centralView, 42, localOffset)
    centralHeader.set(name, 46)
    centralParts.push(centralHeader)
    localOffset += localHeader.length + entry.content.length
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0)
  const end = new Uint8Array(22)
  const endView = new DataView(end.buffer)
  writeU32(endView, 0, 0x06054b50)
  writeU16(endView, 8, entries.length)
  writeU16(endView, 10, entries.length)
  writeU32(endView, 12, centralSize)
  writeU32(endView, 16, localOffset)

  const size = localParts.reduce((sum, part) => sum + part.length, 0) + centralSize + end.length
  const result = new Uint8Array(size)
  let offset = 0
  for (const part of [...localParts, ...centralParts, end]) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

function safeSheetName(name: string): string {
  return (name.replace(/[\\/?*:[\]]/g, ' ').trim() || '数据').slice(0, 31)
}

export function createXlsxWorkbook(
  headers: readonly string[],
  rows: readonly (readonly unknown[])[],
  sheetName = '数据',
): Uint8Array {
  const xmlRows = [headers, ...rows].map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) =>
      cellXml(columnName(columnIndex) + (rowIndex + 1), value),
    ).join('')
    return `<row r="${rowIndex + 1}">${cells}</row>`
  }).join('')
  const worksheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${xmlRows}</sheetData></worksheet>`
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEscape(safeSheetName(sheetName))}" sheetId="1" r:id="rId1"/></sheets></workbook>`
  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
  const rootRelationships = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
  const workbookRelationships = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'

  return createZip([
    { name: '[Content_Types].xml', content: encoder.encode(contentTypes) },
    { name: '_rels/.rels', content: encoder.encode(rootRelationships) },
    { name: 'xl/workbook.xml', content: encoder.encode(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', content: encoder.encode(workbookRelationships) },
    { name: 'xl/worksheets/sheet1.xml', content: encoder.encode(worksheet) },
  ])
}