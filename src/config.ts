/**
 * Global Application Configuration
 * All environment variables are centralized here
 */
export const config = {
    minio: {
        endpoint: process.env.MINIO_STORAGE_ENDPOINT || '',
        port: Number(process.env.MINIO_STORAGE_PORT) || 9000,
        useSSL: process.env.MINIO_STORAGE_SSL === 'true',
        accessKey: process.env.MINIO_STORAGE_KEY || '',
        secretKey: process.env.MINIO_STORAGE_SECRET || '',
        bucketName: process.env.MINIO_STORAGE_BUCKET || '',
    },
    nusawork: {
        apiUrl: process.env.NUSAWORK_API_URL || '',
        clientId: process.env.NUSAWORK_CLIENT_ID || '',
        clientSecret: process.env.NUSAWORK_CLIENT_SECRET || '',
    }
}