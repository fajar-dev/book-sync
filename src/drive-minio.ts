import axios from 'axios'
import * as Minio from 'minio'
import { config } from './config'

const minio = new Minio.Client({
  endPoint: config.minio.endpoint,
  port: config.minio.port,
  useSSL: config.minio.useSSL,
  accessKey: config.minio.accessKey,
  secretKey: config.minio.secretKey,
})

function extractDriveFileId(url: string): string | null {
  // https://drive.google.com/file/d/{ID}/view
  const matchFile = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/)
  if (matchFile) return matchFile[1]

  // https://drive.google.com/open?id={ID}
  const matchOpen = url.match(/[?&]id=([a-zA-Z0-9_-]+)/)
  if (matchOpen) return matchOpen[1]

  return null
}

function extFromContentType(contentType: string): string {
  if (contentType.includes('jpeg') || contentType.includes('jpg')) return 'jpg'
  if (contentType.includes('png')) return 'png'
  if (contentType.includes('pdf')) return 'pdf'
  if (contentType.includes('webp')) return 'webp'
  return 'bin'
}

async function downloadFromDrive(fileId: string): Promise<{ data: Buffer; contentType: string }> {
  const url = `https://drive.google.com/uc?export=download&id=${fileId}`

  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    maxRedirects: 5,
    headers: { 'User-Agent': 'Mozilla/5.0' },
  })

  const contentType: string = res.headers['content-type'] ?? 'application/octet-stream'

  // Google kadang mengembalikan HTML warning untuk file besar
  if (contentType.includes('text/html')) {
    const html = Buffer.from(res.data).toString('utf-8')
    const confirmMatch = html.match(/confirm=([a-zA-Z0-9_-]+)/)
    if (!confirmMatch) throw new Error(`Google Drive returned HTML, no confirm token found for ${fileId}`)

    const confirm = confirmMatch[1]
    const res2 = await axios.get(`${url}&confirm=${confirm}`, {
      responseType: 'arraybuffer',
      maxRedirects: 5,
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })

    return {
      data: Buffer.from(res2.data),
      contentType: res2.headers['content-type'] ?? 'application/octet-stream',
    }
  }

  return { data: Buffer.from(res.data), contentType }
}

// Cek apakah object sudah ada di MinIO (untuk skip re-upload)
async function existsInMinio(objectPath: string): Promise<boolean> {
  try {
    await minio.statObject(config.minio.bucketName, objectPath)
    return true
  } catch {
    return false
  }
}

/**
 * Download file dari Google Drive URL lalu upload ke MinIO.
 * Path MinIO: asset-holders/{fileId}.{ext}
 * Return path MinIO, atau string kosong jika URL kosong.
 */
export async function migratePhoto(driveUrl: string): Promise<string> {
  if (!driveUrl) return ''

  const fileId = extractDriveFileId(driveUrl)
  if (!fileId) {
    console.warn(`  ⚠ URL tidak dikenali: ${driveUrl}`)
    return ''
  }

  // Cek apakah sudah pernah diupload (coba semua ekstensi umum)
  for (const ext of ['jpg', 'png', 'pdf', 'webp', 'bin']) {
    const candidate = `asset-holder/${fileId}.${ext}`
    if (await existsInMinio(candidate)) {
      console.log(`  ↩ skip (sudah ada): ${candidate}`)
      return candidate
    }
  }

  const { data, contentType } = await downloadFromDrive(fileId)
  const ext = extFromContentType(contentType)
  const fullPath = `asset-holder/${fileId}.${ext}`

  await minio.putObject(config.minio.bucketName, fullPath, data, data.length, {
    'Content-Type': contentType,
  })

  return fullPath
}
