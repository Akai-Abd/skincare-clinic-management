import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
    buildOnboardingCheckInMessage,
    buildOnboardingRadar,
    buildRenewalsQueue,
    buildRenewalWhatsAppMessage,
    classifyRenewalBucket,
    DAY_MS,
    evaluateOnboardingSignals,
    getRecommendedReminderBucket,
    markRenewalReminderSchema,
    type OnboardingClinicInput,
    type RenewalCandidateInput,
} from '../src/lib/licensing/admin-renewals-schema.ts'

const root = path.resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8')

const NOW_ISO = '2026-12-23T12:00:00.000Z'
const NOW_MS = Date.parse(NOW_ISO)
const isoOffset = (ms: number) => new Date(NOW_MS + ms).toISOString()

describe('Task 4 renewal bucket classification & queue sorting', () => {
    it('should classify every bucket boundary accurately', () => {
        // d1: > 0 and <= 24h
        assert.equal(classifyRenewalBucket('active', isoOffset(1_000), NOW_MS)?.bucket, 'd1')
        assert.equal(classifyRenewalBucket('active', isoOffset(DAY_MS), NOW_MS)?.bucket, 'd1')
        assert.equal(classifyRenewalBucket('trial', isoOffset(DAY_MS), NOW_MS)?.daysRemaining, 1)

        // d3: > 1d and <= 3d
        assert.equal(classifyRenewalBucket('active', isoOffset(DAY_MS + 1), NOW_MS)?.bucket, 'd3')
        assert.equal(classifyRenewalBucket('active', isoOffset(3 * DAY_MS), NOW_MS)?.bucket, 'd3')
        assert.equal(classifyRenewalBucket('active', isoOffset(3 * DAY_MS), NOW_MS)?.daysRemaining, 3)

        // d7: > 3d and <= 7d
        assert.equal(classifyRenewalBucket('active', isoOffset(3 * DAY_MS + 1), NOW_MS)?.bucket, 'd7')
        assert.equal(classifyRenewalBucket('active', isoOffset(7 * DAY_MS), NOW_MS)?.bucket, 'd7')

        // d14: > 7d and <= 14d
        assert.equal(classifyRenewalBucket('active', isoOffset(7 * DAY_MS + 1), NOW_MS)?.bucket, 'd14')
        assert.equal(classifyRenewalBucket('active', isoOffset(14 * DAY_MS), NOW_MS)?.bucket, 'd14')

        // > 14d excluded
        assert.equal(classifyRenewalBucket('active', isoOffset(14 * DAY_MS + 1), NOW_MS), null)

        // grace_read_only: 0 to 7d past expiry (drift detected when stored active/trial)
        const graceAtExpiry = classifyRenewalBucket('active', isoOffset(0), NOW_MS)
        assert.equal(graceAtExpiry?.bucket, 'grace_read_only')
        assert.equal(graceAtExpiry?.statusDrifted, true)
        assert.equal(graceAtExpiry?.daysRemaining, 0)

        const graceEnd = classifyRenewalBucket('trial', isoOffset(-7 * DAY_MS), NOW_MS)
        assert.equal(graceEnd?.bucket, 'grace_read_only')
        assert.equal(graceEnd?.statusDrifted, true)

        // Stored grace_read_only with future expiry stays in grace_read_only with positive daysRemaining
        const explicitGrace = classifyRenewalBucket('grace_read_only', isoOffset(2 * DAY_MS), NOW_MS)
        assert.equal(explicitGrace?.bucket, 'grace_read_only')
        assert.equal(explicitGrace?.statusDrifted, false)
        assert.equal(explicitGrace?.daysRemaining, 2)

        // expired: > 7d past expiry or explicitly stored expired
        const driftedExpired = classifyRenewalBucket('active', isoOffset(-7 * DAY_MS - 1), NOW_MS)
        assert.equal(driftedExpired?.bucket, 'expired')
        assert.equal(driftedExpired?.statusDrifted, true)
        assert.equal(driftedExpired?.daysRemaining, 0)

        const storedExpired = classifyRenewalBucket('expired', isoOffset(-2 * DAY_MS), NOW_MS)
        assert.equal(storedExpired?.bucket, 'expired')
        assert.equal(storedExpired?.statusDrifted, false)

        // Excluded states
        assert.equal(classifyRenewalBucket('suspended', isoOffset(2 * DAY_MS), NOW_MS), null)
        assert.equal(classifyRenewalBucket('active', null, NOW_MS), null)
        assert.equal(classifyRenewalBucket('unknown_status', isoOffset(2 * DAY_MS), NOW_MS), null)
        assert.equal(classifyRenewalBucket('active', isoOffset(2 * DAY_MS), Number.NaN), null)
    })

    it('should sort renewals by urgency bucket, earliest expiry, then clinic name', () => {
        const makeCandidate = (
            overrides: Partial<RenewalCandidateInput> & { clinicId: string; clinicName: string },
        ): RenewalCandidateInput => ({
            clinicSlug: null,
            planName: 'Growth 6-Month',
            storedStatus: 'active',
            expiresAt: isoOffset(5 * DAY_MS),
            installationId: 'inst_1234567890abcdef',
            lastRemindedBucket: null,
            lastRemindedAt: null,
            contactPhone: '9876543210',
            defaultDialCode: '91',
            contactEmail: 'owner@clinic.example',
            lastActivityAt: null,
            ...overrides,
        })

        const queue = buildRenewalsQueue(
            [
                makeCandidate({ clinicId: 'c14', clinicName: 'Far Future', expiresAt: isoOffset(12 * DAY_MS) }),
                makeCandidate({ clinicId: 'c30', clinicName: 'Too Far', expiresAt: isoOffset(30 * DAY_MS) }),
                makeCandidate({ clinicId: 'c-susp', clinicName: 'Suspended', storedStatus: 'suspended', expiresAt: isoOffset(DAY_MS) }),
                makeCandidate({ clinicId: 'c7b', clinicName: 'Beta 7d', expiresAt: isoOffset(6 * DAY_MS) }),
                makeCandidate({ clinicId: 'c7a', clinicName: 'Alpha 7d', expiresAt: isoOffset(6 * DAY_MS) }),
                makeCandidate({ clinicId: 'c1', clinicName: 'Tomorrow', expiresAt: isoOffset(12 * 3_600_000) }),
                makeCandidate({ clinicId: 'cexp', clinicName: 'Lapsed', expiresAt: isoOffset(-10 * DAY_MS) }),
                makeCandidate({ clinicId: 'cgrace', clinicName: 'Graceful', expiresAt: isoOffset(-2 * DAY_MS) }),
                makeCandidate({ clinicId: 'c3', clinicName: 'Three Days', expiresAt: isoOffset(2.5 * DAY_MS) }),
            ],
            NOW_MS,
        )

        assert.deepEqual(
            queue.map((item) => item.clinicId),
            ['cgrace', 'cexp', 'c1', 'c3', 'c7a', 'c7b', 'c14'],
        )
    })

    it('should sort finite expiresAt values strictly before null/invalid values transitively', () => {
        const makeExpired = (
            clinicId: string,
            clinicName: string,
            expiresAt: string | null,
        ): RenewalCandidateInput => ({
            clinicId,
            clinicName,
            clinicSlug: null,
            planName: 'Starter Monthly',
            storedStatus: 'expired',
            expiresAt,
            installationId: `inst_${clinicId}`,
            lastRemindedBucket: null,
            lastRemindedAt: null,
            contactPhone: null,
            defaultDialCode: '91',
            contactEmail: null,
            lastActivityAt: null,
        })

        const items = [
            makeExpired('null-b', 'Zeta Null', null),
            makeExpired('valid-late', 'Alpha Late', isoOffset(-2 * DAY_MS)),
            makeExpired('invalid', 'Beta Invalid', 'not-a-date'),
            makeExpired('valid-early', 'Omega Early', isoOffset(-10 * DAY_MS)),
            makeExpired('null-a', 'Gamma Null', null),
        ]

        // Verify order is identical across input permutations (transitive comparator)
        const expected = ['valid-early', 'valid-late', 'invalid', 'null-a', 'null-b']
        assert.deepEqual(
            buildRenewalsQueue(items, NOW_MS).map((item) => item.clinicId),
            expected,
        )
        assert.deepEqual(
            buildRenewalsQueue([...items].reverse(), NOW_MS).map((item) => item.clinicId),
            expected,
        )
    })

    it('should map renewal buckets to recommended reminder bucket values', () => {
        assert.equal(getRecommendedReminderBucket('grace_read_only'), 1)
        assert.equal(getRecommendedReminderBucket('expired'), 1)
        assert.equal(getRecommendedReminderBucket('d1'), 1)
        assert.equal(getRecommendedReminderBucket('d3'), 3)
        assert.equal(getRecommendedReminderBucket('d7'), 7)
        assert.equal(getRecommendedReminderBucket('d14'), 14)
    })
})

describe('Task 4 onboarding radar signals & sorting', () => {
    const healthyClinic: OnboardingClinicInput = {
        clinicId: 'healthy',
        clinicName: 'Healthy Clinic',
        clinicSlug: 'healthy-clinic',
        createdAt: isoOffset(-20 * DAY_MS),
        enabledSpecialties: ['general_medicine'],
        hasSubscription: true,
        nonOwnerStaffCount: 2,
        staleInviteCount: 0,
        zeroPatients: false,
        contactPhone: '9876543210',
        defaultDialCode: '91',
        contactEmail: 'owner@healthy.example',
        lastActivityAt: isoOffset(-3_600_000),
    }

    it('should flag every onboarding signal strictly on its threshold', () => {
        assert.deepEqual(evaluateOnboardingSignals(healthyClinic, NOW_MS), [])

        assert.deepEqual(
            evaluateOnboardingSignals({ ...healthyClinic, hasSubscription: false }, NOW_MS),
            ['no_subscription'],
        )
        // Truncated/unknown subscriptions suppress false no_subscription flags
        assert.deepEqual(
            evaluateOnboardingSignals({ ...healthyClinic, hasSubscription: null }, NOW_MS),
            [],
        )
        assert.deepEqual(
            evaluateOnboardingSignals({ ...healthyClinic, enabledSpecialties: [] }, NOW_MS),
            ['no_specialty'],
        )
        assert.deepEqual(
            evaluateOnboardingSignals({ ...healthyClinic, staleInviteCount: 1 }, NOW_MS),
            ['unaccepted_invites'],
        )
        // Unavailable/truncated invitations (-1) suppress false unaccepted_invites flags
        assert.deepEqual(
            evaluateOnboardingSignals({ ...healthyClinic, staleInviteCount: -1 }, NOW_MS),
            [],
        )

        // Solo clinic boundary: <= 3d not flagged, > 3d flagged, unavailable (-1) not flagged
        assert.deepEqual(
            evaluateOnboardingSignals(
                { ...healthyClinic, createdAt: isoOffset(-3 * DAY_MS), nonOwnerStaffCount: 0 },
                NOW_MS,
            ),
            [],
        )
        assert.deepEqual(
            evaluateOnboardingSignals(
                { ...healthyClinic, createdAt: isoOffset(-3 * DAY_MS - 1), nonOwnerStaffCount: 0 },
                NOW_MS,
            ),
            ['zero_staff_besides_owner'],
        )
        assert.deepEqual(
            evaluateOnboardingSignals(
                { ...healthyClinic, createdAt: isoOffset(-10 * DAY_MS), nonOwnerStaffCount: -1 },
                NOW_MS,
            ),
            [],
        )

        // Zero patients boundary: <= 7d not flagged, > 7d with null not flagged, > 7d with true flagged
        assert.deepEqual(
            evaluateOnboardingSignals(
                { ...healthyClinic, createdAt: isoOffset(-7 * DAY_MS), zeroPatients: true },
                NOW_MS,
            ),
            [],
        )
        assert.deepEqual(
            evaluateOnboardingSignals(
                { ...healthyClinic, createdAt: isoOffset(-7 * DAY_MS - 1), zeroPatients: null },
                NOW_MS,
            ),
            [],
        )
        assert.deepEqual(
            evaluateOnboardingSignals(
                { ...healthyClinic, createdAt: isoOffset(-7 * DAY_MS - 1), zeroPatients: true },
                NOW_MS,
            ),
            ['zero_patients'],
        )
    })

    it('should exclude healthy clinics and sort radar by signal count desc then age desc', () => {
        const radar = buildOnboardingRadar(
            [
                healthyClinic,
                {
                    ...healthyClinic,
                    clinicId: 'one-new',
                    clinicName: 'One New',
                    createdAt: isoOffset(-4 * DAY_MS),
                    nonOwnerStaffCount: 0,
                },
                {
                    ...healthyClinic,
                    clinicId: 'one-old',
                    clinicName: 'One Old',
                    createdAt: isoOffset(-15 * DAY_MS),
                    nonOwnerStaffCount: 0,
                },
                {
                    ...healthyClinic,
                    clinicId: 'multi',
                    clinicName: 'Multi Issue',
                    createdAt: isoOffset(-10 * DAY_MS),
                    hasSubscription: false,
                    enabledSpecialties: [],
                    zeroPatients: true,
                },
            ],
            NOW_MS,
        )

        assert.deepEqual(
            radar.map((item) => item.clinicId),
            ['multi', 'one-old', 'one-new'],
        )
        assert.equal(radar[0]?.signals.length, 3)
    })
})

describe('Task 4 reminder schema & WhatsApp message builders', () => {
    it('should validate reminder payload strictly', () => {
        const clinicId = '11111111-1111-4111-8111-111111111111'
        for (const bucket of [1, 3, 7, 14]) {
            for (const channel of ['whatsapp', 'email', 'phone', 'manual']) {
                assert.equal(
                    markRenewalReminderSchema.safeParse({ clinicId, bucket, channel }).success,
                    true,
                )
            }
        }

        assert.equal(markRenewalReminderSchema.safeParse({ clinicId: 'bad', bucket: 7, channel: 'whatsapp' }).success, false)
        assert.equal(markRenewalReminderSchema.safeParse({ clinicId, bucket: 5, channel: 'whatsapp' }).success, false)
        assert.equal(markRenewalReminderSchema.safeParse({ clinicId, bucket: 0, channel: 'whatsapp' }).success, false)
        assert.equal(markRenewalReminderSchema.safeParse({ clinicId, bucket: 3.5, channel: 'whatsapp' }).success, false)
        assert.equal(markRenewalReminderSchema.safeParse({ clinicId, bucket: 7, channel: 'sms' }).success, false)
    })

    it('should build pre-filled renewal and onboarding WhatsApp messages', () => {
        const renewalMsg = buildRenewalWhatsAppMessage({
            clinicName: 'Apex Clinic',
            planName: 'Hospital Annual',
            bucket: 'd3',
            expiryLabel: '26 Dec 2026',
            renewalUrl: 'https://app.example.com/settings/subscription',
        })
        assert.match(renewalMsg, /Apex Clinic/)
        assert.match(renewalMsg, /Hospital Annual/)
        assert.match(renewalMsg, /26 Dec 2026/)
        assert.match(renewalMsg, /\/settings\/subscription/)

        const onboardingMsg = buildOnboardingCheckInMessage({
            clinicName: 'Sunrise Care',
            signals: ['no_specialty', 'unaccepted_invites'],
        })
        assert.match(onboardingMsg, /Sunrise Care/)
        assert.match(onboardingMsg, /specialty setup/)
        assert.match(onboardingMsg, /pending staff invitations/)
    })
})

describe('Task 4 server action, page, and UI contracts', () => {
    it('should keep src/actions/admin-renewals.ts server-action compliant, RBAC-gated, PHI-free, and paginated', () => {
        const src = readRepoFile('src/actions/admin-renewals.ts')
        assert.match(src, /^'use server'/m)
        assert.doesNotMatch(src, /export function /)
        assert.doesNotMatch(src, /export const /)

        assert.match(src, /export async function getAdminRenewalsAndRadar\(/)
        assert.match(src, /export async function markRenewalReminderSent\(/)

        assert.match(src, /requirePlatformAdminAction\('renewals:read'\)/)
        assert.match(src, /requirePlatformAdminAction\('clinics:manage'\)/)
        assert.match(src, /fetchAllRows</)
        assert.match(src, /chunkIds\(/)
        assert.match(src, /isMissingRelationError\(/)
        assert.match(src, /logAuditEvent\(/)
        assert.match(src, /last_reminded_bucket/)
        assert.match(src, /last_reminded_at/)
        assert.match(src, /revalidatePath\('\/admin'\)/)
        assert.match(src, /revalidatePath\('\/admin\/renewals'\)/)
        assert.match(src, /revalidatePath\(`\/admin\/clinics\/\$\{clinicId\}`\)/)
        assert.match(src, /patientsCheckTruncated/)
        assert.match(src, /membersIncomplete/)
        assert.match(src, /invitesIncomplete/)
        assert.match(src, /subsRes\.truncated/)
        assert.match(src, /admin_renewals_patient_count_null/)

        // Zero patient PHI selected: strictly head: true exact count on patients
        assert.match(src, /\.from\('patients'\)\s*\.select\('id',\s*\{\s*count:\s*'exact',\s*head:\s*true\s*\}\)/)
        assert.doesNotMatch(
            src,
            /\.from\('patients'\)\s*\.select\(\s*'[^']*(?:full_name|phone|email|date_of_birth|allergies|medical_history)/,
        )
        assert.doesNotMatch(src, /utr_number/)
    })

    it('should gate /admin/renewals/page.tsx with force-dynamic, requirePlatformAdminPage(), and RBAC props', () => {
        const page = readRepoFile('src/app/admin/(console)/renewals/page.tsx')
        assert.match(page, /export const dynamic = 'force-dynamic'/)
        assert.match(page, /await requirePlatformAdminPage\(\)/)
        assert.match(page, /resolveAdminRolePermission\(admin\.role,\s*'renewals:read'\)/)
        assert.match(page, /resolveAdminRolePermission\(admin\.role,\s*'clinics:manage'\)/)
        assert.match(page, /canMarkReminded=\{canMarkReminded\}/)
        assert.match(page, /initialNowIso=\{/)
        assert.match(page, /notFound\(\)/)
    })

    it('should render RenewalsRadarClient without secrets, process.env, or Date.now() in render', () => {
        const client = readRepoFile('src/components/admin/RenewalsRadarClient.tsx')
        assert.match(client, /^'use client'/m)
        assert.doesNotMatch(
            client,
            /process\.env\.|SUPABASE_SERVICE_ROLE_KEY|LICENSE_SIGNING_PRIVATE_KEY_PEM|PLATFORM_ADMIN_EMAILS/,
        )
        assert.doesNotMatch(client, /Date\.now\(\)/)

        assert.match(client, /Renewals &amp; Dunning/)
        assert.match(client, /Onboarding Radar/)
        assert.match(client, /buildWhatsAppLink\(/)
        assert.match(client, /markRenewalReminderSent\(/)
        assert.match(client, /Mark Sent/)
        assert.match(client, /canMarkReminded/)
        assert.match(client, /overflow-x-auto/)
        assert.match(client, /\/admin\/clinics\/\$\{row\.clinicId\}/)
        assert.match(client, /window\.location\.origin/)
        assert.match(client, /\/settings\/subscription/)
        assert.match(client, /bg-card/)
        assert.match(client, /text-foreground/)
        assert.match(client, /row\.staleInviteCount < 0/)
        assert.match(client, /Manually expired/)
    })
})
