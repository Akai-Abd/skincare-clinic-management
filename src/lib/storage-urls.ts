import type { SupabaseClient } from '@supabase/supabase-js'

export type PrivateBucket = 'patient-photos' | 'treatment-photos' | 'documents' | 'clinical-attachments' | 'consent-signatures'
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

function hasTraversalOrEncodedBypass(input: string): boolean {
    if (!input || input.includes('\0') || input.includes('..') || input.includes('\\')) return true
    if (/%2e/i.test(input) || /%2f/i.test(input) || /%5c/i.test(input) || /%00/i.test(input) || /%25/i.test(input)) {
        return true
    }
    let decoded = input
    for (let i = 0; i < 6; i++) {
        try {
            const next = decodeURIComponent(decoded)
            if (next === decoded) break
            decoded = next
        } catch {
            return true
        }
        if (decoded.includes('\0') || decoded.includes('..') || decoded.includes('\\')) return true
        if (i === 5) return true
    }
    return false
}

export function isSafeStoragePath(path: string, allowedPrefix: string): boolean {
    if (!path || !allowedPrefix) return false
    if (hasTraversalOrEncodedBypass(path) || hasTraversalOrEncodedBypass(allowedPrefix)) return false
    return path.startsWith(`${allowedPrefix}/`)
}

export function extractStoragePath(urlOrPath: string, bucket: string): string | null {
    if (!urlOrPath) return null
    if (!urlOrPath.startsWith('http://') && !urlOrPath.startsWith('https://')) {
        if (hasTraversalOrEncodedBypass(urlOrPath)) return null
        return urlOrPath
    }
    const marker = `/${bucket}/`
    const idx = urlOrPath.indexOf(marker)
    if (idx === -1) return null
    const raw = urlOrPath.slice(idx + marker.length).split('?')[0]
    if (/%25/i.test(raw)) return null
    try {
        let decoded = raw
        let stable = false
        for (let i = 0; i < 6; i++) {
            const next = decodeURIComponent(decoded)
            if (next === decoded) {
                stable = true
                break
            }
            decoded = next
        }
        if (!stable || decoded.includes('\0') || decoded.includes('..') || decoded.includes('\\')) return null
        return decoded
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
