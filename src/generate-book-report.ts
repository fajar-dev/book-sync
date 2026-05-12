import * as XLSX from 'xlsx'
import XLSXStyle from 'xlsx-js-style'
import { NusaworkService } from './nusawork'
import { SimasService } from './simas'
import { migratePhoto } from './drive-minio'

const DATE_FMT = 'DD/MM/YYYY'
const YELLOW_FILL = { patternType: 'solid', fgColor: { rgb: 'FFFF00' } }

const wb = XLSX.readFile('test-sync.xlsx')
const ws = wb.Sheets[wb.SheetNames[0]]
const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1 })

// Header row: Timestamp, Email, Judul Buku, Kategori, Lokasi, Sumber, Aksi, Foto, Link Goodreads, Status Insentif, Durasi, Serial Number
const dataRows = rows.slice(1) as any[][]

type BookRecord = {
  code: string
  id: string
  email: string
  employeeId: string
  tanggalPinjam: number | null
  fotoPinjam: string
  tanggalPengembalian: number | null
  fotoPengembalian: string
  linkGoodread: string
}

const recordMap = new Map<string, BookRecord>()

for (const row of dataRows) {
  const [timestamp, email, , , , , aksi, foto, linkGoodreads, , , serialNumber] = row

  if (!serialNumber || !email) continue

  // Skip data yang ditolak
  if (serialNumber === 'DATA BUKU DITOLAK') continue

  const key = `${serialNumber}::${email}`

  if (!recordMap.has(key)) {
    recordMap.set(key, {
      code: serialNumber,
      id: '',
      email,
      employeeId: '',
      tanggalPinjam: null,
      fotoPinjam: '',
      tanggalPengembalian: null,
      fotoPengembalian: '',
      linkGoodread: '',
    })
  }

  const record = recordMap.get(key)!

  if (aksi === 'Memulai Baca Buku') {
    record.tanggalPinjam = timestamp || null
    record.fotoPinjam = foto || ''
  } else if (aksi === 'Selesai Baca Buku') {
    record.tanggalPengembalian = timestamp || null
    record.fotoPengembalian = foto || ''
    record.linkGoodread = linkGoodreads || ''
  }
}

// Fetch employee_id dari Nusawork untuk setiap email unik
const nusawork = new NusaworkService()
const emailToEmployeeId = new Map<string, string>()

const uniqueEmails = [...new Set([...recordMap.values()].map(r => r.email))]
console.log(`Fetching employee IDs for ${uniqueEmails.length} employees...`)

await Promise.all(
  uniqueEmails.map(async (email) => {
    try {
      const emp = await nusawork.getEmployeeByEmail(email)
      emailToEmployeeId.set(email, emp?.employee_id ?? email)
      console.log(` ✓ ${email} → ${emp?.employee_id}`)
    } catch {
      console.warn(` ✗ ${email} → fallback to email`)
      emailToEmployeeId.set(email, email)
    }
  })
)

for (const record of recordMap.values()) {
  record.employeeId = emailToEmployeeId.get(record.email) ?? record.email
}

// Fetch asset id dari Simas untuk setiap code unik
const simas = new SimasService()
const codeToAssetId = new Map<string, string>()

const uniqueCodes = [...new Set([...recordMap.values()].map(r => r.code))]
console.log(`\nFetching asset IDs for ${uniqueCodes.length} books...`)

await Promise.all(
  uniqueCodes.map(async (code) => {
    try {
      const asset = await simas.getAssetByCode(code)
      codeToAssetId.set(code, asset?.id ? String(asset.id) : code)
      console.log(` ✓ ${code} → ${asset?.id}`)
    } catch {
      console.warn(` ✗ ${code} → fallback to code`)
      codeToAssetId.set(code, code)
    }
  })
)

for (const record of recordMap.values()) {
  record.id = codeToAssetId.get(record.code) ?? record.code
}

// Migrate foto dari Google Drive ke MinIO
console.log('\nMigrating photos to MinIO...')
await Promise.all(
  [...recordMap.values()].map(async (record) => {
    if (!record.tanggalPinjam && !record.fotoPinjam) return
    const [fotoPinjam, fotoPengembalian] = await Promise.all([
      migratePhoto(record.fotoPinjam).catch(() => ''),
      migratePhoto(record.fotoPengembalian).catch(() => ''),
    ])
    console.log(` ✓ ${record.id} / ${record.employeeId}`)
    record.fotoPinjam = fotoPinjam
    record.fotoPengembalian = fotoPengembalian
  })
)

// Build output rows
const output: any[][] = [
  ['Id', 'Employee Id', 'tanggal pinjam', 'foto pinjam', 'tanggal pengembalian', 'foto pengembalian', 'link goodread'],
]

for (const record of recordMap.values()) {
  if (!record.tanggalPinjam && !record.fotoPinjam) continue

  output.push([
    record.id,
    record.employeeId,
    record.tanggalPinjam ?? '',
    record.fotoPinjam,
    record.tanggalPengembalian ?? '',
    record.fotoPengembalian,
    record.linkGoodread,
  ])
}

const newWb = XLSXStyle.utils.book_new()
const newWs = XLSXStyle.utils.aoa_to_sheet(output)

const COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G']

for (let i = 1; i < output.length; i++) {
  const rowNum = i + 1
  const [, , tanggalPinjam, fotoPinjam, tanggalPengembalian, fotoPengembalian, linkGoodread] = output[i]

  const isIncomplete = !tanggalPinjam || !fotoPinjam || !tanggalPengembalian || !fotoPengembalian || !linkGoodread

  for (const col of COLS) {
    const addr = `${col}${rowNum}`
    if (!newWs[addr]) newWs[addr] = { t: 's', v: '' }

    // Format tanggal untuk kolom C dan E
    if ((col === 'C' || col === 'E') && newWs[addr].v) {
      newWs[addr].t = 'n'
      newWs[addr].z = DATE_FMT
    }

    if (isIncomplete) {
      newWs[addr].s = { fill: YELLOW_FILL }
    }
  }
}

newWs['!cols'] = [
  { wch: 10 },  // Id
  { wch: 14 },  // Employee Id
  { wch: 18 },  // tanggal pinjam
  { wch: 60 },  // foto pinjam
  { wch: 20 },  // tanggal pengembalian
  { wch: 60 },  // foto pengembalian
  { wch: 60 },  // link goodread
]

XLSXStyle.utils.book_append_sheet(newWb, newWs, 'Book Report')
XLSXStyle.writeFile(newWb, 'book-report.xlsx')

console.log(`\nDone! Generated ${output.length - 1} records → book-report.xlsx`)
