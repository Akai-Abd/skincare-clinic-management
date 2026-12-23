import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function readRepoFile(relPath: string): string {
    return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8')
}

describe('Image compression helper', () => {
    it('should define expected compression presets for patient, treatment, and clinical images', async () => {
        const mod = await import('../src/lib/image-compression.ts')
        assert.deepEqual(mod.IMAGE_COMPRESSION_PRESETS.patientPhoto, {
            maxDimension: 512,
            quality: 0.75,
        })
        assert.deepEqual(mod.IMAGE_COMPRESSION_PRESETS.treatmentPhoto, {
            maxDimension: 1600,
            quality: 0.8,
        })
        assert.deepEqual(mod.IMAGE_COMPRESSION_PRESETS.clinicalDocument, {
            maxDimension: 1800,
            quality: 0.85,
        })
    })

    it('should constrain dimensions proportionally without upscaling', async () => {
        const { computeConstrainedSize } = await import('../src/lib/image-compression.ts')
        assert.deepEqual(computeConstrainedSize(4000, 3000, 1600), { width: 1600, height: 1200 })
        assert.deepEqual(computeConstrainedSize(3000, 4000, 1600), { width: 1200, height: 1600 })
        assert.deepEqual(computeConstrainedSize(1024, 1024, 512), { width: 512, height: 512 })
        assert.deepEqual(computeConstrainedSize(400, 300, 512), { width: 400, height: 300 })
        assert.deepEqual(computeConstrainedSize(0, 300, 512), { width: 0, height: 300 })
    })

    it('should leave PDFs, GIFs, and non-browser calls unchanged', async () => {
        const { compressImageFile, IMAGE_COMPRESSION_PRESETS } = await import('../src/lib/image-compression.ts')
        const pdf = new File([new Uint8Array([1, 2, 3])], 'report.pdf', { type: 'application/pdf' })
        const gif = new File([new Uint8Array([1, 2, 3])], 'anim.gif', { type: 'image/gif' })
        const jpeg = new File([new Uint8Array([1, 2, 3])], 'photo.jpg', { type: 'image/jpeg' })

        assert.equal(await compressImageFile(pdf, IMAGE_COMPRESSION_PRESETS.clinicalDocument), pdf)
        assert.equal(await compressImageFile(gif, IMAGE_COMPRESSION_PRESETS.patientPhoto), gif)
        assert.equal(await compressImageFile(jpeg, IMAGE_COMPRESSION_PRESETS.patientPhoto), jpeg)
    })
})

describe('Storage limits, orphan cleanup, and upload wiring', () => {
    it('should tighten bucket file_size_limit values and fix clinical_attachments default category', () => {
        const sql = readRepoFile(
            'supabase/migrations/20261247_tighten_storage_limits_and_fix_attachment_default.sql'
        )
        assert.match(sql, /SET\s+file_size_limit\s*=\s*1048576[^\n]*\nWHERE\s+id\s*=\s*'patient-photos'/i)
        assert.match(sql, /SET\s+file_size_limit\s*=\s*2097152[^\n]*\nWHERE\s+id\s*=\s*'treatment-photos'/i)
        assert.match(sql, /SET\s+file_size_limit\s*=\s*5242880[^\n]*\nWHERE\s+id\s*=\s*'clinical-attachments'/i)
        assert.match(
            sql,
            /ALTER TABLE public\.clinical_attachments[\s\S]*?ALTER COLUMN category SET DEFAULT 'other'/i
        )
    })

    it('should enforce tightened maxBytes in storage-signed.ts', () => {
        const src = readRepoFile('src/actions/storage-signed.ts')
        assert.match(src, /validateUploadFile\(file,\s*\{\s*maxBytes:\s*1\s*\*\s*1024\s*\*\s*1024\s*\}\)/)
        assert.match(src, /validateUploadFile\(file,\s*\{\s*maxBytes:\s*2\s*\*\s*1024\s*\*\s*1024\s*\}\)/)
    })

    it('should compress images in PatientForm, TreatmentPhotos, and treatments/new', () => {
        const patientForm = readRepoFile('src/components/patients/PatientForm.tsx')
        const treatmentPhotos = readRepoFile('src/components/treatments/TreatmentPhotos.tsx')
        const newTreatment = readRepoFile('src/app/(dashboard)/treatments/new/page.tsx')

        assert.match(patientForm, /compressImageFile\(/)
        assert.match(patientForm, /IMAGE_COMPRESSION_PRESETS\.patientPhoto/)
        assert.match(treatmentPhotos, /compressImageFile\(/)
        assert.match(treatmentPhotos, /IMAGE_COMPRESSION_PRESETS\.treatmentPhoto/)
        assert.match(newTreatment, /compressImageFile\(/)
        assert.match(newTreatment, /IMAGE_COMPRESSION_PRESETS\.treatmentPhoto/)
    })

    it('should remove replaced or deleted patient photos and replaced clinic logos safely after DB update', () => {
        const patients = readRepoFile('src/actions/patients.ts')
        const clinic = readRepoFile('src/actions/clinic.ts')

        assert.match(patients, /\.from\('patient-photos'\)[\s\S]*?\.remove\(\[/)
        assert.match(patients, /isSafeStoragePath\(/)
        assert.match(clinic, /\.from\('clinic-assets'\)[\s\S]*?\.remove\(\[/)
        assert.match(clinic, /isSafeStoragePath\(/)
    })
})
