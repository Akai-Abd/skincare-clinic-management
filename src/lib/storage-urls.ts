import type { SupabaseClient } from '@supabase/supabase-js'

export type PrivateBucket = 'patient-photos' | 'treatment-photos' | 'documents' | 'clinical-attachments'
export type PublicBucket = 'clinic-assets'

const IMAGE_MIME_TO_EXT: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
}

const DOC_MIME_TO_EXT: Record<string, string> = {
    ...IMAGE_MIME_TO_EXT,
    'application/pdf': 'pdf',
}

export function isSafeStoragePath(path: string, allowedPrefix: string): boolean {
    if (!path || path.includes('..') || path.includes('\\')) return false
    return path.startsWith(`${allowedPrefix}/`)
}

export function extractStoragePath(urlOrPath: string, bucket: string): string | null {
    if (!urlOrPath) return null
    if (!urlOrPath.startsWith('http://') && !urlOrPath.startsWith('https://')) {
        return urlOrPath.includes('..') ? null : urlOrPath
    }
    const marker = `/${bucket}/`
    const idx = urlOrPath.indexOf(marker)
    if (idx === -1) return null
    const raw = urlOrPath.slice(idx + marker.length).split('?')[0]
    try {
        const decoded = decodeURIComponent(raw)
        return decoded.includes('..') ? null : decoded
    } catch {
        return null
    }
}

export function validateUploadFile(
    file: File,
    options: { allowPdf?: boolean; maxBytes?: number } = {}
): { ok: true; ext: string } | { ok: false; error: string } {
    const map = options.allowPdf ? DOC_MIME_TO_EXT : IMAGE_MIME_TO_EXT
    const maxBytes = options.maxBytes ?? (options.allowPdf ? 10 * 1024 * 1024 : 5 * 1024 * 1024)
    const ext = map[file.type]
    if (!ext) {
        return {
            ok: false,
            error: options.allowPdf
                ? 'Only JPEG, PNG, WebP, GIF, and PDF files are allowed'
                : 'Only JPEG, PNG, WebP, and GIF images are allowed',
        }
    }
    if (file.size <= 0 || file.size > maxBytes) {
        return {
            ok: false,
            error: `File must be under ${Math.round(maxBytes / (1024 * 1024))}MB`,
        }
    }
    return { ok: true, ext }
}

/** Generates short-lived signed URLs for private PHI storage objects scoped to allowed prefixes. */
export async function getSignedAssetUrls(
    supabase: SupabaseClient,
    bucket: PrivateBucket,
    paths: string[],
    allowedPrefixes: string[],
    ttlSeconds = 300
): Promise<Map<string, string>> {
    const result = new Map<string, string>()
    const valid = paths.filter(p =>
        allowedPrefixes.some(prefix => isSafeStoragePath(p, prefix))
    )
    if (valid.length === 0) return result

    const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUrls(valid, ttlSeconds)

    if (error || !data) return result

    for (const item of data) {
        if (item.path && item.signedUrl) {
            result.set(item.path, item.signedUrl)
        }
    }
    return result
}
