import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { findOverlappingAppointment } from '../src/lib/clinical/safety.ts'
import { scrubPhi } from '../src/lib/observability/phi-scrub.ts'
import { isValidDialCode, normalizeDialCode } from '../src/lib/whatsapp.ts'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

describe('safety: parseTimeToMinutes validation', () => {
    it('should reject invalid out-of-range and malformed times', () => {
        const validSlot = [{ id: '1', appointment_time: '09:00', duration: 30, status: 'scheduled' }]
        for (const bad of ['25:99', '24:00', '12:60', '-1:00', '10:30:99', '10', 'ab:cd', '10.5:30']) {
            assert.equal(findOverlappingAppointment(validSlot, bad, 30), null, `Expected ${bad} to be rejected`)
        }
        assert.equal(
            findOverlappingAppointment([{ id: '1', appointment_time: '25:99', duration: 30, status: 'scheduled' }], '25:99', 30),
            null
        )
    })

    it('should accept valid 24-hour HH:MM and HH:MM:SS times', () => {
        const slots = [
            { id: '1', appointment_time: '00:00', duration: 30, status: 'scheduled' },
            { id: '2', appointment_time: '09:30:15', duration: 30, status: 'scheduled' },
            { id: '3', appointment_time: '23:59', duration: 30, status: 'scheduled' },
        ]
        assert.equal(findOverlappingAppointment(slots, '00:15', 15)?.id, '1')
        assert.equal(findOverlappingAppointment(slots, '09:45', 15)?.id, '2')
        assert.equal(findOverlappingAppointment(slots, '23:59', 15)?.id, '3')
    })

    it('should not treat invalid proposed or existing times as overlapping', () => {
        const existing = [{ id: '1', appointment_time: '25:99', duration: 30, status: 'scheduled' }]
        assert.equal(findOverlappingAppointment(existing, '09:00', 30), null)
        assert.equal(findOverlappingAppointment([{ id: '1', appointment_time: '09:00', duration: 30 }], '25:99', 30), null)
    })
})

describe('phi-scrub: extended keys and Error serialization', () => {
    it('should redact newly added sensitive clinical and identity keys', () => {
        const scrubbed = scrubPhi({
            note: 'Patient reports chest pain',
            body: 'Sick leave certificate text',
            reason: 'Follow up for diabetes',
            content: 'Signed consent body',
            patient_code: 'PT-1234ABCD',
            allergen: 'Penicillin',
            reaction: 'Anaphylaxis',
            license_number: 'MCI-99999',
            tax_number: '27ABCDE1234F1Z5',
            medicine_name: 'Amoxicillin 500mg',
            ok_field: 'visible',
        })
        for (const key of [
            'note',
            'body',
            'reason',
            'content',
            'patient_code',
            'allergen',
            'reaction',
            'license_number',
            'tax_number',
            'medicine_name',
        ] as const) {
            assert.equal(scrubbed[key], '[REDACTED]', `Expected ${key} to be redacted`)
        }
        assert.equal(scrubbed.ok_field, 'visible')
    })

    it('should preserve and scrub non-enumerable Error name, message, and stack', () => {
        const err = new Error('Lookup failed for alice@clinic.org phone +91 98765 43210')
        const scrubbed = scrubPhi(err) as unknown as { name: string; message: string; stack?: string }
        assert.equal(scrubbed.name, 'Error')
        assert.ok(scrubbed.message.includes('[REDACTED_EMAIL]'))
        assert.ok(scrubbed.message.includes('[REDACTED_PHONE]'))
        assert.ok(!scrubbed.message.includes('alice@clinic.org'))
        assert.ok(typeof scrubbed.stack === 'string' && scrubbed.stack.length > 0)
    })
})

describe('rate-limit comment accuracy', () => {
    it('should describe the implementation as fixed-window rather than sliding-window', () => {
        const src = readRepoFile('src/lib/rate-limit.ts')
        assert.match(src, /fixed-window/i)
        assert.doesNotMatch(src, /sliding-window/i)
    })
})

describe('middleware path matching and security headers', () => {
    it('should match exact path or path prefix boundary and set CSP and HSTS', () => {
        const src = readRepoFile('src/lib/supabase/middleware.ts')
        assert.match(src, /pathname === path \|\| pathname\.startsWith\(`\$\{path\}\/`\)/)
        assert.match(src, /Content-Security-Policy/)
        assert.match(src, /Strict-Transport-Security/)
    })
})

describe('hardening regression checks for UI, actions, and migration', () => {
    it('should handle rateLimited state and avoid hardcoded en-IN in rx verify page', () => {
        const src = readRepoFile('src/app/rx/verify/[code]/page.tsx')
        assert.match(src, /rateLimited/)
        assert.doesNotMatch(src, /'en-IN'/)
    })

    it('should set ACTIVE_CLINIC_COOKIE on invitation accept', () => {
        const src = readRepoFile('src/actions/public-flows.ts')
        assert.match(src, /ACTIVE_CLINIC_COOKIE/)
    })

    it('should verify patient clinic ownership and audit log uploads in storage-signed.ts', () => {
        const src = readRepoFile('src/actions/storage-signed.ts')
        assert.match(src, /logAuditEvent/)
        assert.match(src, /\.from\('patients'\)/)
        assert.match(src, /upsert:\s*false/)
    })

    it('should filter expired invitations on team page', () => {
        const src = readRepoFile('src/app/(dashboard)/team/page.tsx')
        assert.match(src, /\.gt\('expires_at'/)
    })

    it('should validate encounter UUID before querying in encounters/[id]/page.tsx', () => {
        const src = readRepoFile('src/app/(dashboard)/encounters/[id]/page.tsx')
        assert.match(src, /notFound\(\)/)
        assert.match(src, /\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}/i)
    })

    it('should not use title.includes Nutrition or no-op Synced button in SpecialtyWidgets.tsx', () => {
        const src = readRepoFile('src/components/specialties/widgets/SpecialtyWidgets.tsx')
        assert.doesNotMatch(src, /title\.includes\('Nutrition'\)/)
        assert.doesNotMatch(src, /<Button[^>]*>\s*Synced to Encounter\s*<\/Button>/)
        assert.match(src, /showBmi/)
        assert.match(src, /GAD7_LABELS/)
        assert.match(src, /self-harm|safety|crisis|988|helpline/i)
    })

    it('should log audit events in clinical.ts and appointments.ts mutations', () => {
        const clinical = readRepoFile('src/actions/clinical.ts')
        assert.ok((clinical.match(/logAuditEvent/g) ?? []).length >= 8)
        const appts = readRepoFile('src/actions/appointments.ts')
        assert.ok((appts.match(/logAuditEvent/g) ?? []).length >= 3)
    })

    it('should not return raw DB error.message in any src/actions file', () => {
        const actionsDir = resolve(root, 'src/actions')
        const files = readdirSync(actionsDir).filter(f => f.endsWith('.ts'))
        for (const file of files) {
            const src = readRepoFile(`src/actions/${file}`)
            assert.doesNotMatch(src, /error\??\.message/i, `Raw error.message leaked in src/actions/${file}`)
        }
    })

    it('should include colleague status, empty Rx code, booking_settings, advisory lock, TZ, verified portal link, and append-only triggers across hardening migrations', () => {
        const sql = [
            readRepoFile('supabase/migrations/20261230_security_hardening.sql'),
            readRepoFile('supabase/migrations/20261231_important_hardening.sql'),
        ].join('\n')
        assert.match(sql, /them\.status = 'active'/)
        assert.match(sql, /verify_prescription_code/)
        assert.match(sql, /v_code = ''/)
        assert.match(sql, /booking_settings/)
        assert.match(sql, /pg_advisory_xact_lock/)
        assert.match(sql, /AT TIME ZONE/)
        assert.match(sql, /link_patient_portal_user/)
        assert.match(sql, /email_confirmed_at/)
        assert.match(sql, /trg_encounter_addenda_immutable/)
        assert.match(sql, /trg_inventory_movements_immutable/)
    })

    it('should allow only FK ON DELETE SET NULL anonymization on audit_logs.actor_user_id', () => {
        const sql = readRepoFile('supabase/migrations/20261236_allow_audit_log_actor_null_on_user_delete.sql')
        assert.match(sql, /SECURITY DEFINER/)
        assert.match(sql, /SET search_path = public/)
        assert.match(sql, /OLD\.actor_user_id IS NOT NULL/)
        assert.match(sql, /NEW\.actor_user_id IS NULL/)
        assert.match(sql, /to_jsonb\(NEW\) - 'actor_user_id'/)
        assert.match(sql, /NOT EXISTS/)
        assert.match(sql, /FROM auth\.users/)
        assert.match(sql, /REVOKE EXECUTE ON FUNCTION public\.prevent_audit_log_mutation\(\)/)
    })

    it('should restrict admin_delete_clinic_and_owner to service_role and fail closed on patients', () => {
        const sql = readRepoFile('supabase/migrations/20261237_add_delete_test_clinic_and_owner_rpc.sql')
        assert.match(sql, /SECURITY DEFINER/)
        assert.match(sql, /SET search_path = public/)
        assert.match(sql, /p_allow_with_patients BOOLEAN DEFAULT false/)
        assert.match(sql, /REVOKE EXECUTE ON FUNCTION public\.admin_delete_clinic_and_owner\(UUID, BOOLEAN\) FROM PUBLIC, anon, authenticated/)
        assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.admin_delete_clinic_and_owner\(UUID, BOOLEAN\) TO service_role/)
    })
})

describe('clinic onboarding: default_dial_code normalization and validation', () => {
    it('should normalize formatted dial codes and reject non-dial values', () => {
        assert.equal(normalizeDialCode(' +91 '), '91')
        assert.equal(normalizeDialCode('+1-242'), '1242')
        assert.equal(normalizeDialCode('+1 876'), '1876')

        assert.equal(isValidDialCode('91'), true)
        assert.equal(isValidDialCode('+1-242'), true)
        assert.equal(isValidDialCode('+1 876'), true)

        assert.equal(isValidDialCode(''), false)
        assert.equal(isValidDialCode('India'), false)
        assert.equal(isValidDialCode('+91 9876543210'), false)
        assert.equal(isValidDialCode('919876543210'), false)
    })
})

describe('server actions: Zod input validation contracts', () => {
    it('should validate communication log create and delete inputs with Zod', () => {
        const src = readRepoFile('src/actions/communication-logs.ts')
        assert.match(src, /from\s+["']zod["']/)
        assert.match(src, /createLogSchema\.safeParse/)
        assert.match(src, /uuidSchema\.safeParse\(id\)/)
        assert.match(src, /uuidSchema\.safeParse\(patientId\)/)
    })

    it('should validate prescription template inputs with Zod', () => {
        const src = readRepoFile('src/actions/prescription-templates.ts')
        assert.match(src, /templateSchema\.safeParse/)
        assert.match(src, /medicineItemSchema/)
    })

    it('should validate treatment catalog text inputs with Zod', () => {
        const src = readRepoFile('src/actions/treatment-catalog.ts')
        assert.match(src, /catalogItemSchema\.safeParse/)
    })
})
