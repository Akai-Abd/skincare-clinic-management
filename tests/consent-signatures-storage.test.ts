import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function readRepoFile(relPath: string): string {
    return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8')
}

describe('Consent signature storage helper', () => {
    it('should parse valid PNG, JPEG, and WebP data URLs and reject invalid or oversized input', async () => {
        const {
            isSupportedSignatureDataUrl,
            parseSignatureDataUrl,
            buildConsentSignaturePath,
        } = await import('../src/lib/signature-storage.ts')

        const payload = Buffer.from('tiny-image-bytes').toString('base64')
        const pngUrl = `data:image/png;base64,${payload}`
        const webpUrl = `data:image/webp;base64,${payload}`
        const jpegUrl = `data:image/jpeg;base64,${payload}`
        const svgUrl = `data:image/svg+xml;base64,${payload}`

        assert.equal(isSupportedSignatureDataUrl(pngUrl), true)
        assert.equal(isSupportedSignatureDataUrl(webpUrl), true)
        assert.equal(isSupportedSignatureDataUrl(jpegUrl), true)
        assert.equal(isSupportedSignatureDataUrl(svgUrl), false)
        assert.equal(isSupportedSignatureDataUrl('not-a-data-url'), false)

        const parsed = parseSignatureDataUrl(webpUrl)
        assert.equal(parsed.ok, true)
        if (parsed.ok) {
            assert.equal(parsed.contentType, 'image/webp')
            assert.equal(parsed.ext, 'webp')
            assert.equal(parsed.bytes.toString(), 'tiny-image-bytes')
        }

        const rejected = parseSignatureDataUrl(svgUrl)
        assert.equal(rejected.ok, false)

        const storagePath = buildConsentSignaturePath('clinic-1', 'consent-2', 'webp')
        assert.match(storagePath, /^clinic-1\/consent-2-[0-9a-f-]{36}\.webp$/)
    })

    it('should redact signature_storage_path and signature_url in PHI scrubber', async () => {
        const { scrubPhi } = await import('../src/lib/observability/phi-scrub.ts')
        const scrubbed = scrubPhi({
            signature_data: 'data:image/png;base64,abc',
            signature_storage_path: 'clinic-1/consent-1.webp',
            signature_url: 'https://example.supabase.co/storage/v1/object/sign/consent-signatures/a',
        })
        assert.equal(scrubbed.signature_data, '[REDACTED]')
        assert.equal(scrubbed.signature_storage_path, '[REDACTED]')
        assert.equal(scrubbed.signature_url, '[REDACTED]')
    })
})

describe('Consent signatures storage migration and app wiring', () => {
    it('should create immutable private consent-signatures bucket and service-role RPCs', () => {
        const sql = readRepoFile(
            'supabase/migrations/20261248_consent_signatures_to_storage.sql'
        )
        assert.match(sql, /'consent-signatures'/)
        assert.match(sql, /524288/)
        assert.match(sql, /ADD COLUMN IF NOT EXISTS signature_storage_path TEXT/i)
        assert.match(sql, /signature_storage_path[\s\S]*?signature_data/)
        assert.match(sql, /REVOKE EXECUTE ON FUNCTION public\.submit_public_consent_by_token/i)
        assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.submit_public_consent_with_storage_path[\s\S]*?TO service_role/i)
        assert.doesNotMatch(sql, /ON\s+storage\.objects\s+FOR\s+(?:UPDATE|DELETE|ALL)/i)
    })

    it('should fix PostgreSQL chr(0) runtime error in migration 20261249', () => {
        const fixSql = readRepoFile(
            'supabase/migrations/20261249_fix_consent_rpc_chr0.sql'
        )
        const fixSqlNoComments = fixSql.replace(/^--.*$/gm, '')
        assert.match(fixSql, /CREATE OR REPLACE FUNCTION public\.submit_public_consent_with_storage_path/i)
        assert.doesNotMatch(fixSqlNoComments, /chr\(0\)/i)
        assert.match(fixSql, /GRANT EXECUTE ON FUNCTION public\.submit_public_consent_with_storage_path[\s\S]*?TO service_role/i)
    })

    it('should upload consent signatures to storage instead of storing base64 in consent_forms', () => {
        const consentActions = readRepoFile('src/actions/consent-forms.ts')
        const publicFlows = readRepoFile('src/actions/public-flows.ts')
        const detailPage = readRepoFile('src/app/(dashboard)/consent-forms/[id]/page.tsx')
        const viewer = readRepoFile('src/components/consent-forms/ConsentFormViewer.tsx')

        assert.match(consentActions, /from\(CONSENT_SIGNATURES_BUCKET\)/)
        assert.match(consentActions, /signature_storage_path:\s*storagePath/)
        assert.match(consentActions, /signature_data:\s*null/)

        assert.match(publicFlows, /validate_public_consent_token_for_signing/)
        assert.match(publicFlows, /submit_public_consent_with_storage_path/)
        assert.match(publicFlows, /from\(CONSENT_SIGNATURES_BUCKET\)/)

        assert.match(detailPage, /'consent-signatures'/)
        assert.match(viewer, /form\.signature_url\s*\|\|\s*form\.signature_data/)
    })

    it('should clean up orphaned signature uploads when signConsentForm DB update fails or loses a race', () => {
        const consentActions = readRepoFile('src/actions/consent-forms.ts')
        assert.match(consentActions, /getAdminServiceSupabaseClient/)
        assert.match(consentActions, /cleanupOrphanedConsentSignature/)
        assert.match(
            consentActions,
            /if\s*\(error\)\s*\{[\s\S]*?cleanupOrphanedConsentSignature\(storagePath\)/
        )
        assert.match(
            consentActions,
            /if\s*\(!updated\)\s*\{[\s\S]*?cleanupOrphanedConsentSignature\(storagePath\)/
        )
    })
})
