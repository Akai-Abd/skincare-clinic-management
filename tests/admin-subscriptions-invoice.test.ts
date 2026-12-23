import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'
import { maskUtrLast4, normalizeUtr } from '../src/lib/licensing/subscription-schema.ts'
import { calculateOrderPricing } from '../src/lib/licensing/subscription-policy.ts'

const root = resolve(import.meta.dirname, '..')
const readRepoFile = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

describe('Task 5: /admin/subscriptions fixes, duplicate UTR, order details & GST invoice', () => {
    it('normalizes and masks UTR references safely without revealing raw values', () => {
        assert.equal(normalizeUtr('  4123abcd5678  '), '4123ABCD5678')
        assert.equal(maskUtrLast4('  4123abcd5678  '), '****5678')
        assert.equal(maskUtrLast4('1234'), '****')
        assert.equal(maskUtrLast4('ab'), '****')
    })

    it('keeps GST pricing and CGST/SGST splits balanced to the paisa', () => {
        const pricing = calculateOrderPricing(999, 18, { discountType: 'percent', discountValue: 10 })
        assert.equal(pricing.gstAmount, 161.84)
        const cgst = Math.round((pricing.gstAmount / 2) * 100) / 100
        const sgst = Math.round((pricing.gstAmount - cgst) * 100) / 100
        assert.equal(Math.round((cgst + sgst) * 100) / 100, pricing.gstAmount)

        // Odd-paise check: 161.83 -> 80.92 + 80.91 = 161.83
        const oddGst = 161.83
        const oddCgst = Math.round((oddGst / 2) * 100) / 100
        const oddSgst = Math.round((oddGst - oddCgst) * 100) / 100
        assert.equal(Math.round((oddCgst + oddSgst) * 100) / 100, oddGst)
    })

    it('hardens src/actions/platform-admin.ts with pagination, revalidation, duplicate-UTR check, cancel, and invoice', () => {
        const actions = readRepoFile('src/actions/platform-admin.ts')

        // Server-action contract
        assert.match(actions, /^'use server'/m)
        assert.doesNotMatch(actions, /export function /)
        assert.doesNotMatch(actions, /export const /)

        // Queue limit & truncation flags
        assert.match(actions, /const QUEUE_LIMIT = 250/)
        assert.match(actions, /count:\s*'exact'/)
        assert.match(actions, /hasMoreOrders:\s*boolean/)
        assert.match(actions, /hasMoreLicenses:\s*boolean/)

        // Extended order DTO fields
        for (const field of [
            'baseAmount',
            'discountAmount',
            'taxableAmount',
            'gstPercent',
            'gstAmount',
            'billingAddress',
            'couponCode',
            'utrDuplicateCount',
        ]) {
            assert.match(actions, new RegExp(`\\b${field}:`), `Expected ${field} on order DTO`)
        }

        // Cross-order normalized UTR check without logging raw UTRs
        assert.match(actions, /fetchAllRows<\{\s*id:\s*string;\s*utr_number:\s*string \| null\s*\}>/)
        assert.match(actions, /normalizeUtr\(/)
        assert.doesNotMatch(actions, /console\.(?:log|error|warn)\([^)]*utr_number/i)

        // Full revalidation helper called across all 6 mutations
        for (const path of [
            '/admin',
            '/admin/subscriptions',
            '/admin/clinics',
            '/admin/renewals',
            '/admin/analytics',
            '/admin/audit',
            '/settings/subscription',
        ]) {
            assert.match(actions, new RegExp(`revalidatePath\\('${path}'\\)`), `Missing revalidatePath(${path})`)
        }
        const revalCalls = actions.match(/revalidateAdminSubscriptionPaths\([^)]*\)/g) ?? []
        assert.ok(revalCalls.length >= 6, `Expected >= 6 revalidateAdminSubscriptionPaths(...) calls, got ${revalCalls.length}`)
        assert.match(actions, /revalidatePath\(`\/admin\/clinics\/\$\{clinicId\}`\)/)

        // transferClinicLicense uses keyring verifier and detects both error and 0-row subscription sync
        assert.match(actions, /loadKeyringVerifier\(/)
        assert.match(actions, /subscriptionWarning:\s*string \| null/)
        assert.match(actions, /\.eq\('clinic_id',\s*clinicId\)\s*\.select\('id'\)\s*\.maybeSingle\(\)/)
        assert.match(actions, /const subscriptionSyncFailed = hasSubscriptionSyncFailure\(subUpdateError,\s*updatedSub\)/)
        assert.match(actions, /if \(subscriptionSyncFailed\)[\s\S]*?subscriptionWarning =/)
        assert.match(actions, /subscription_sync_failed:\s*subscriptionSyncFailed/)

        // utrCheckIncomplete flag exposed on queue data
        assert.match(actions, /utrCheckIncomplete\?:\s*boolean/)
        assert.match(actions, /const utrCheckIncomplete = Boolean\(allUtrsRes\.error \|\| allUtrsRes\.truncated\)/)

        // cancelPendingSubscriptionOrder with optimistic pending_payment guard & safe audit log
        const cancelFnStart = actions.indexOf('export async function cancelPendingSubscriptionOrder(')
        assert.notEqual(cancelFnStart, -1, 'Missing cancelPendingSubscriptionOrder')
        const cancelFnEnd = actions.indexOf('export async function getAdminOrderInvoice(')
        assert.notEqual(cancelFnEnd, -1, 'Missing getAdminOrderInvoice')
        const cancelBody = actions.slice(cancelFnStart, cancelFnEnd)
        assert.match(cancelBody, /status:\s*'cancelled'/)
        assert.match(cancelBody, /\.eq\('status',\s*'pending_payment'\)/)
        assert.match(cancelBody, /reason_length:\s*parsedReason\.data\.length/)
        assert.match(cancelBody, /logAuditEvent\(/)
        assert.match(cancelBody, /revalidateAdminSubscriptionPaths\(String\(updated\.clinic_id\)\)/)

        // getAdminOrderInvoice guard, approved-only check, GSTIN, masked UTR, server sellerName
        const invoiceBody = actions.slice(cancelFnEnd, actions.indexOf('export async function revokeClinicLicense('))
        assert.match(invoiceBody, /requirePlatformAdminAction\('subscriptions:read'\)/)
        assert.match(invoiceBody, /order\.status !== 'approved'/)
        assert.match(invoiceBody, /select\('id, name, tax_number'\)/)
        assert.match(invoiceBody, /maskUtrLast4\(/)
        assert.match(invoiceBody, /cgstAmount/)
        assert.match(invoiceBody, /sgstAmount/)
        assert.match(invoiceBody, /SAAS_UPI_PAYEE_NAME/)
        assert.match(invoiceBody, /APP_BRAND\.name/)
        assert.doesNotMatch(invoiceBody, /utrNumber:/)
    })

    it('guards /admin/subscriptions/orders/[id]/invoice and provides print-ready invoice client', () => {
        const page = readRepoFile('src/app/admin/subscriptions/orders/[id]/invoice/page.tsx')
        assert.match(page, /export const dynamic = ['"]force-dynamic['"]/)
        assert.match(page, /requirePlatformAdminPage\(\)/)
        assert.match(page, /resolveAdminRolePermission\(admin\.role,\s*'subscriptions:read'\)/)
        assert.match(page, /notFound\(\)/)
        assert.match(page, /getAdminOrderInvoice\(/)
        assert.match(page, /backHref="\/admin\/subscriptions"/)
        assert.match(page, /backLabel="Back to Subscriptions"/)
        assert.match(page, /SubscriptionTaxInvoiceClient/)

        const client = readRepoFile('src/components/admin/SubscriptionTaxInvoiceClient.tsx')
        assert.match(client, /'use client'/)
        assert.match(client, /window\.print\(\)/)
        assert.match(client, /print:hidden/)
        assert.match(client, /print:overflow-visible/)
        assert.match(client, /scope="col"/)
        assert.match(client, /shouldShowClinicNameSubline/)
        assert.match(client, /backHref/)
        assert.match(client, /backLabel/)
        assert.match(client, /utrMasked/)
        assert.match(client, /CGST/)
        assert.match(client, /SGST/)
        assert.match(client, /IGST/)
        assert.match(client, /timeZone:\s*'Asia\/Kolkata'/)
        assert.doesNotMatch(
            client,
            /LICENSE_SIGNING_PRIVATE_KEY_PEM|SUPABASE_SERVICE_ROLE_KEY|PLATFORM_ADMIN_EMAILS|process\.env\./,
        )
        assert.doesNotMatch(client, /Installation ID/i)
    })

    it('wires Order Details, GST breakdown, Tax Invoice link, Cancel flow, Duplicate UTR badge, and transfer warning', () => {
        const adminClient = readRepoFile('src/components/admin/SubscriptionAdminClient.tsx')
        assert.match(adminClient, /cancelPendingSubscriptionOrder/)
        assert.match(adminClient, /utrDuplicateCount/)
        assert.match(adminClient, /Duplicate UTR/)
        assert.match(adminClient, /GST Pricing Breakdown/)
        assert.match(adminClient, /\/admin\/subscriptions\/orders\/\$\{[\w.]+\}\/invoice/)
        assert.match(adminClient, /Tax Invoice/)
        assert.match(adminClient, /Cancel Pending Order/)
        assert.match(adminClient, /subscriptionWarning/)
        assert.match(adminClient, /hasMoreOrders/)
        assert.match(adminClient, /hasMoreLicenses/)
        assert.match(adminClient, /utrCheckIncomplete/)
        assert.match(adminClient, /Cross-order duplicate UTR checking is temporarily incomplete/)
        assert.doesNotMatch(adminClient, /process\.env\./)

        const transferTab = readRepoFile('src/components/admin/TransferLicenseTab.tsx')
        assert.match(transferTab, /res\.subscriptionWarning/)
        assert.match(transferTab, /toast\.warning\(/)
        assert.doesNotMatch(transferTab, /process\.env\./)
    })

    it('detects both error and 0-row subscription sync failures behaviorally', async () => {
        const { hasSubscriptionSyncFailure } = await import('../src/lib/licensing/admin-issuer-schema.ts')
        assert.equal(hasSubscriptionSyncFailure(null, { id: 'sub-1' }), false)
        assert.equal(hasSubscriptionSyncFailure(null, null), true)
        assert.equal(hasSubscriptionSyncFailure(null, undefined), true)
        assert.equal(hasSubscriptionSyncFailure({ code: '42501' }, { id: 'sub-1' }), true)
        assert.equal(hasSubscriptionSyncFailure({ code: '42501' }, null), true)
    })
})
