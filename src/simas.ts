import mysql from 'mysql2/promise'
import { config } from './config'

const pool = mysql.createPool({
    host: config.database.host,
    port: config.database.port,
    user: config.database.user,
    password: config.database.pass,
    database: config.database.name,
})

export class SimasService {
    /**
     * Mengambil data asset berdasarkan code
     */
    async getAssetByCode(code: string): Promise<any> {
        const [rows] = await pool.query(
            'SELECT id FROM assets WHERE code = ? LIMIT 1',
            [code]
        )
        
        const assets = rows as any[]
        return assets.length > 0 ? assets[0] : null
    }
}
