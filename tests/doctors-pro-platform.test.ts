import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { APP_BRAND } from '../src/lib/brand.ts'
import {
    CLINIC_ROLES,
    ROLE_LABELS,
    getDefaultRouteForRole,
    hasPermission,
    resolvePermissions,
} from '../src/lib/auth/permissions.ts'
import {
    ALL_SPECIALTY_PACKS,
    getMergedSpecialtyConfig,
    getSpecialtyPack,
    validateDynamicFieldValues,
} from '../src/lib/specialties/registry.ts'
import { SPECIALTY_KEYS } from '../src/lib/specialties/types.ts'
import {
    calculateBMI,
    calculatePregnancyDates,
    checkAllergyConflicts,
    findOverlappingAppointment,
    scoreGAD7,
    scorePHQ9,
} from '../src/lib/clinical/safety.ts'
import {
    buildWhatsAppLink,
    getPostCareMessage,
    sanitizePhoneNumber,
} from '../src/lib/whatsapp.ts'
import { isSafeStoragePath, extractStoragePath } from '../src/lib/storage-urls.ts'
import { checkRateLimit } from '../src/lib/rate-limit.ts'
import { scrubPhi, sentryBeforeSendPhiScrubber } from '../src/lib/observability/phi-scrub.ts'

describe("Doctor's Pro brand & defaults", () => {
    it("should default to Doctor's Pro with India/INR regional configuration", () => {
        assert.equal(APP_BRAND.name, "Doctor's Pro")
        assert.equal(APP_BRAND.defaultCountryCode, 'IN')
        assert.equal(APP_BRAND.defaultCurrency, 'INR')
        assert.equal(APP_BRAND.defaultTimeZone, 'Asia/Kolkata')
        assert.equal(APP_BRAND.defaultDialCode, '91')
        assert.equal(APP_BRAND.defaultTaxLabel, 'GST')
    })
})

describe('multi-tenant RBAC permissions', () => {
    it('should define all 9 hospital roles with Hospital labels', () => {
        assert.equal(CLINIC_ROLES.length, 9)
        assert.equal(ROLE_LABELS.clinic_owner, 'Hospital Owner')
        assert.equal(ROLE_LABELS.clinic_admin, 'Hospital Admin')
    })

    it('should apply multi-doctor hospital defaults for doctor, nurse, and accountant', () => {
        assert.equal(hasPermission('doctor', 'billing:read'), true)
        assert.equal(hasPermission('doctor', 'billing:write'), false)
        assert.equal(hasPermission('doctor', 'analytics:read'), false)
        assert.equal(hasPermission('doctor', 'catalog:manage'), false)
        assert.equal(hasPermission('clinic_admin', 'treatments:write'), false)
        assert.equal(hasPermission('nurse', 'appointments:write'), true)
        assert.equal(hasPermission('accountant', 'inventory:read'), true)
    })

    it('should map each role to its default post-login workspace route', () => {
        assert.equal(getDefaultRouteForRole('clinic_owner'), '/dashboard')
        assert.equal(getDefaultRouteForRole('clinic_admin'), '/dashboard')
        assert.equal(getDefaultRouteForRole('doctor'), '/dashboard')
        assert.equal(getDefaultRouteForRole('nurse'), '/queue')
        assert.equal(getDefaultRouteForRole('medical_assistant'), '/queue')
        assert.equal(getDefaultRouteForRole('receptionist'), '/appointments')
        assert.equal(getDefaultRouteForRole('pharmacist'), '/medicines')
        assert.equal(getDefaultRouteForRole('lab_tech'), '/orders')
        assert.equal(getDefaultRouteForRole('accountant'), '/billing')
    })

    it('should restrict receptionist from clinical secrets, signing, Rx, and audit logs', () => {
        assert.equal(hasPermission('receptionist', 'appointments:write'), true)
        assert.equal(hasPermission('receptionist', 'billing:write'), true)
        assert.equal(hasPermission('receptionist', 'encounters:confidential'), false)
        assert.equal(hasPermission('receptionist', 'encounters:sign'), false)
        assert.equal(hasPermission('receptionist', 'prescriptions:issue'), false)
        assert.equal(hasPermission('receptionist', 'audit:read'), false)
    })

    it('should restrict accountant to finance and analytics only', () => {
        assert.equal(hasPermission('accountant', 'billing:read'), true)
        assert.equal(hasPermission('accountant', 'analytics:read'), true)
        assert.equal(hasPermission('accountant', 'encounters:read'), false)
        assert.equal(hasPermission('accountant', 'prescriptions:issue'), false)
    })

    it('should grant clinic_owner full access and support explicit overrides', () => {
        assert.equal(hasPermission('clinic_owner', 'audit:read'), true)
        assert.equal(hasPermission('clinic_owner', 'staff:manage'), true)
        const overridden = resolvePermissions('doctor', { 'audit:read': true, 'billing:read': false })
        assert.equal(overridden.has('audit:read'), true)
        assert.equal(overridden.has('billing:read'), false)
    })
})

describe('20-category specialty registry', () => {
    it('should register all 20 unique specialty packs with valid metadata', () => {
        assert.equal(ALL_SPECIALTY_PACKS.length, 20)
        assert.equal(ALL_SPECIALTY_PACKS.length, SPECIALTY_KEYS.length)
        const keys = new Set(ALL_SPECIALTY_PACKS.map(p => p.key))
        assert.equal(keys.size, 20)
        for (const pack of ALL_SPECIALTY_PACKS) {
            assert.ok(pack.label.length > 2, `Missing label for ${pack.key}`)
            assert.ok(pack.terminology.treatment.length > 1)
            assert.ok(pack.defaultConsentTypes.length >= 1)
            assert.ok(pack.aftercareTemplate.includes('{{patient_name}}'))
        }
    })

    it('should merge multi-specialty clinic packs without duplicate fields', () => {
        const merged = getMergedSpecialtyConfig(['dermatology', 'dentistry', 'pediatrics'])
        assert.equal(merged.keys.length, 3)
        assert.ok(merged.enabledNavModules.has('gallery'))
        assert.ok(merged.widgetKeys.includes('dermatology_body_map'))
        assert.ok(merged.widgetKeys.includes('dental_odontogram'))
        assert.ok(merged.widgetKeys.includes('pediatrics_immunizations'))
        const intakeKeys = merged.patientIntakeFields.map(f => f.key)
        assert.equal(intakeKeys.length, new Set(intakeKeys).size)
    })

    it('should validate dynamic specialty field values accurately', () => {
        const peds = getSpecialtyPack('pediatrics')
        const missingReq = validateDynamicFieldValues(peds.patientIntakeFields, {})
        assert.equal(missingReq.valid, false)
        assert.ok(missingReq.errors.guardian_name)

        const badRange = validateDynamicFieldValues(peds.patientIntakeFields, {
            guardian_name: 'Anita',
            birth_weight_kg: 15,
        })
        assert.equal(badRange.valid, false)
        assert.ok(badRange.errors.birth_weight_kg)

        const ok = validateDynamicFieldValues(peds.patientIntakeFields, {
            guardian_name: 'Anita',
            birth_weight_kg: 3.1,
            delivery_type: 'Normal Vaginal',
        })
        assert.equal(ok.valid, true)
    })
})

describe('clinical safety engine', () => {
    it('should detect direct and cross-reactive drug allergies while ignoring resolved ones', () => {
        const conflicts = checkAllergyConflicts(
            [
                { allergen: 'Penicillin', severity: 'severe', status: 'active' },
                { allergen: 'Sulfa', severity: 'mild', status: 'resolved' },
                { allergen: 'Aspirin', severity: 'moderate', status: 'active' },
            ],
            ['Amoxicillin 500mg', 'Co-trimoxazole', 'Ibuprofen 400mg', 'Paracetamol 500mg']
        )
        assert.equal(conflicts.length, 2)
        assert.equal(conflicts[0].medicineName, 'Amoxicillin 500mg')
        assert.equal(conflicts[0].severity, 'severe')
        assert.equal(conflicts[1].medicineName, 'Ibuprofen 400mg')
    })

    it('should prevent overlapping appointments while allowing adjacent and cancelled slots', () => {
        const existing = [
            { id: '1', appointment_time: '10:00', duration: 30, status: 'scheduled' },
            { id: '2', appointment_time: '11:00', duration: 30, status: 'cancelled' },
        ]
        assert.ok(findOverlappingAppointment(existing, '10:15', 30))
        assert.equal(findOverlappingAppointment(existing, '10:30', 30), null)
        assert.equal(findOverlappingAppointment(existing, '11:00', 30), null)
        assert.equal(findOverlappingAppointment(existing, '10:00', 30, '1'), null)
    })

    it('should compute BMI, pregnancy dates, PHQ-9, and GAD-7 accurately', () => {
        assert.equal(calculateBMI(170, 68), 23.53)
        const preg = calculatePregnancyDates('2026-01-01', new Date('2026-03-12T00:00:00Z'))
        assert.ok(preg)
        assert.equal(preg.edd, '2026-10-08')
        assert.equal(preg.gestationalWeeks, 10)
        assert.equal(preg.trimester, 1)

        assert.deepEqual(scorePHQ9([2, 2, 2, 1, 1, 1, 1, 0, 0]), {
            total: 10,
            severity: 'Moderate',
            selfHarmAlert: false,
            isComplete: true,
        })
        assert.deepEqual(scorePHQ9([0, 0, 0, 0, 0, 0, 0, 0, 1]), {
            total: 1,
            severity: 'Minimal',
            selfHarmAlert: true,
            isComplete: true,
        })
        assert.deepEqual(scoreGAD7([3, 3, 2, 2, 2, 2, 2]), {
            total: 16,
            severity: 'Severe',
            isComplete: true,
        })
    })
})

describe('global whatsapp & storage path security', () => {
    it('should support custom country dial codes and neutral templates', () => {
        assert.equal(sanitizePhoneNumber('4155551234', '1'), '14155551234')
        assert.equal(buildWhatsAppLink('9876543210', 'Hi', '91'), 'https://wa.me/919876543210?text=Hi')
        const msg = getPostCareMessage({
            patientName: 'Rohan',
            treatmentName: 'Dental Scaling',
            clinicName: 'Smile Care',
        })
        assert.ok(!msg.toLowerCase().includes('sunscreen'))
        assert.ok(msg.includes('Smile Care'))
    })

    it('should reject path traversal and cross-tenant storage paths', () => {
        assert.equal(isSafeStoragePath('clinic-a/photo.jpg', 'clinic-a'), true)
        assert.equal(isSafeStoragePath('clinic-b/photo.jpg', 'clinic-a'), false)
        assert.equal(isSafeStoragePath('clinic-a/../clinic-b/photo.jpg', 'clinic-a'), false)
        assert.equal(isSafeStoragePath('clinic-a/%2e%2e/clinic-b/photo.jpg', 'clinic-a'), false)
        assert.equal(isSafeStoragePath('clinic-a/photo\0.jpg', 'clinic-a'), false)
        assert.equal(
            extractStoragePath('https://proj.supabase.co/storage/v1/object/sign/patient-photos/c1/a.png?token=xyz', 'patient-photos'),
            'c1/a.png'
        )
        assert.equal(
            extractStoragePath('https://proj.supabase.co/storage/v1/object/sign/patient-photos/c1/%252e%252e/c2/a.png', 'patient-photos'),
            null
        )
    })
})

describe('compliance: rate limiting & PHI scrubbing', () => {
    it('should enforce in-memory fixed-window rate limits cleanly', async () => {
        const key = `unit-test-${Date.now()}`
        const first = await checkRateLimit(key, 2, 60)
        const second = await checkRateLimit(key, 2, 60)
        const third = await checkRateLimit(key, 2, 60)
        assert.equal(first.allowed, true)
        assert.equal(second.allowed, true)
        assert.equal(third.allowed, false)
        assert.equal(third.remaining, 0)
    })

    it('should scrub sensitive PHI/PII keys, emails, phones, and base64 signatures', () => {
        const scrubbed = sentryBeforeSendPhiScrubber({
            message: 'Failed for patient john@example.com phone +91 98765 43210',
            extra: {
                full_name: 'Jane Doe',
                signature_data: 'data:image/png;base64,iVBORw0KGgoAAAANS',
                allergies: 'Penicillin',
                statusCode: 500,
            },
        })
        assert.equal((scrubbed.extra as Record<string, unknown>).full_name, '[REDACTED]')
        assert.equal((scrubbed.extra as Record<string, unknown>).signature_data, '[REDACTED]')
        assert.equal((scrubbed.extra as Record<string, unknown>).allergies, '[REDACTED]')
        assert.equal((scrubbed.extra as Record<string, unknown>).statusCode, 500)
        assert.ok(String(scrubbed.message).includes('[REDACTED_EMAIL]'))
        assert.ok(String(scrubbed.message).includes('[REDACTED_PHONE]'))
        const inline = scrubPhi('img=data:image/png;base64,AAAA1111==')
        assert.equal(inline, 'img=[REDACTED_IMAGE]')
    })
})
