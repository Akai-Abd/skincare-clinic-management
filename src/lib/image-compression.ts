export interface ImageCompressionOptions {
    maxDimension: number
    quality: number
}

export const IMAGE_COMPRESSION_PRESETS = {
    patientPhoto: { maxDimension: 512, quality: 0.75 },
    treatmentPhoto: { maxDimension: 1600, quality: 0.8 },
    clinicalDocument: { maxDimension: 1800, quality: 0.85 },
} as const satisfies Record<string, ImageCompressionOptions>

/** Scales dimensions proportionally to fit within `maxDimension` without upscaling. */
export function computeConstrainedSize(
    width: number,
    height: number,
    maxDimension: number
): { width: number; height: number } {
    if (width <= 0 || height <= 0 || maxDimension <= 0) {
        return { width, height }
    }
    const longest = Math.max(width, height)
    if (longest <= maxDimension) {
        return { width: Math.round(width), height: Math.round(height) }
    }
    const scale = maxDimension / longest
    return {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    }
}

function replaceExtension(filename: string, ext: string): string {
    const base = filename.replace(/\.[^.]+$/, '')
    return `${base || 'image'}.${ext}`
}

function encodeCanvas(
    canvas: HTMLCanvasElement,
    mimeType: 'image/webp' | 'image/jpeg',
    quality: number
): Promise<Blob | null> {
    return new Promise(resolve => {
        canvas.toBlob(blob => resolve(blob), mimeType, quality)
    })
}

/**
 * Compresses raster images client-side to WebP (JPEG fallback if unsupported).
 * Re-encoding via canvas also strips EXIF metadata such as GPS coordinates.
 * Leaves non-images, GIFs, already-smaller files, and non-browser calls untouched.
 */
export async function compressImageFile(
    file: File,
    options: ImageCompressionOptions
): Promise<File> {
    if (
        !file.type.startsWith('image/') ||
        file.type === 'image/gif' ||
        typeof document === 'undefined' ||
        typeof createImageBitmap !== 'function'
    ) {
        return file
    }

    let bitmap: ImageBitmap | null = null
    try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
        const { width, height } = computeConstrainedSize(
            bitmap.width,
            bitmap.height,
            options.maxDimension
        )
        if (width <= 0 || height <= 0) return file

        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) return file

        ctx.drawImage(bitmap, 0, 0, width, height)

        let blob = await encodeCanvas(canvas, 'image/webp', options.quality)
        let ext = 'webp'

        if (!blob || blob.type !== 'image/webp') {
            blob = await encodeCanvas(canvas, 'image/jpeg', options.quality)
            ext = 'jpg'
        }

        if (!blob || blob.size >= file.size) {
            return file
        }

        return new File([blob], replaceExtension(file.name, ext), {
            type: blob.type,
            lastModified: file.lastModified,
        })
    } catch {
        return file
    } finally {
        bitmap?.close()
    }
}
