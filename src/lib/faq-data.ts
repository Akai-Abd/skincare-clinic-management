export interface FaqItem {
    question: string
    answer: string
}

export interface FaqCategory {
    id: string
    title: string
    items: readonly FaqItem[]
}

export const FAQ_CATEGORIES: readonly FaqCategory[] = [
    {
        id: 'getting-started',
        title: 'Getting Started',
        items: [
            {
                question: 'How do I set up a new hospital or clinic workspace?',
                answer: 'Create an owner account at /signup, verify your email, and complete the 4-step onboarding wizard. During setup you choose your medical specialties, configure country, timezone, currency, dial code, and GST/tax settings, and auto-seed starter catalogs, prescription templates, and consent forms.',
            },
            {
                question: 'How many specialties and staff roles are included?',
                answer: 'Doctor\'s Pro includes 20 configurable specialty packs and 9 role-based access control (RBAC) roles spanning owners, admins, doctors, nurses, receptionists, pharmacists, lab technicians, accountants, and billing staff. Each plan sets specific provider, staff, location, and specialty limits.',
            },
            {
                question: 'Can solo practitioners use Doctor\'s Pro as well as multi-specialty hospitals?',
                answer: 'Yes. You can start with a single location and one specialty, then enable additional specialty packs, locations, and staff seats as your practice grows without migrating data to a different system.',
            },
        ],
    },
    {
        id: 'plans-and-upi-payments',
        title: 'Plans & UPI Payments',
        items: [
            {
                question: 'What billing intervals are available?',
                answer: 'Subscriptions are offered in Monthly (30 days), 6-Month (183 days), and Yearly (365 days) plans. Visit /pricing to compare base prices, quotas, features, and total payable amounts across intervals.',
            },
            {
                question: 'Is GST included in the displayed base price?',
                answer: 'No. Base plan prices are shown transparently excluding GST, and the applicable 18% GST breakdown is calculated and displayed separately on every pricing card and inside the checkout summary modal before you subscribe.',
            },
            {
                question: 'How do coupon codes work?',
                answer: 'Enter a valid promo code on the pricing page or during subscription checkout. Coupons are validated and enforced server-side against expiry dates, minimum base amounts, and redemption limits—client-side prices cannot be tampered with.',
            },
            {
                question: 'How do I pay using UPI and submit my UTR?',
                answer: 'After signing in and creating a subscription order under /settings/subscription, transfer the exact GST-inclusive total via direct UPI and submit your Unique Transaction Reference (UTR) number. Duplicate UTR numbers are automatically rejected to prevent replay errors.',
            },
        ],
    },
    {
        id: 'subscription-activation-and-transfers',
        title: 'Subscription Activation & Transfers',
        items: [
            {
                question: 'How quickly is my subscription activated after submitting a UTR?',
                answer: 'Orders move to pending verification once a UTR is submitted. After operator confirmation of the bank receipt, your order is approved atomically, your expiry date is extended, and an ECDSA P-256 signed license key is issued to your workspace.',
            },
            {
                question: 'What happens if I renew before my current plan expires?',
                answer: 'Renewals stack automatically on top of your existing future expiry timestamp rather than resetting from the approval date, so you never lose remaining paid days when renewing early.',
            },
            {
                question: 'What happens if a subscription expires? Will we lose access to patient records?',
                answer: 'Never. An expired workspace enters a 7-day read-only grace period and then read-only mode so existing clinical records remain viewable and CSV exports stay accessible for continuity of care and medico-legal retention. Creating or modifying records resumes as soon as the subscription is renewed.',
            },
            {
                question: 'Can I transfer a license to a new Subscription ID?',
                answer: 'Yes. Each plan includes a defined license transfer allowance. Hospital owners can request a transfer from /settings/subscription, and once verified by the operator, a new Subscription ID-bound signed license key is issued.',
            },
        ],
    },
    {
        id: 'clinical-ehr-and-specialties',
        title: 'Clinical EHR & Specialties',
        items: [
            {
                question: 'What clinical workflows are built into the core EHR?',
                answer: 'Core modules include a live outpatient (OP) queue, immutable signed SOAP encounters, ICD/code catalog lookup, allergy safety checks, atomic prescriptions with QR verification (/rx/verify), referrals, medical certificates, dental charts, immunizations, pregnancy and ANC tracking, and customizable encounter forms.',
            },
            {
                question: 'Does Doctor\'s Pro handle billing, packages, claims, and inventory?',
                answer: 'Yes. Billing supports GST-aware invoices, atomic split payments, patient treatment packages with session consumption limits, and insurance claim tracking. The medicines module includes an append-only inventory movement ledger designed to prevent negative stock races.',
            },
            {
                question: 'Who is allowed to modify billing payments or approve financial records?',
                answer: 'Role permissions follow least privilege: doctors have read-only billing visibility (billing:read) and cannot record payments or mutate financial records. Invoice and payment mutations are restricted to authorized billing/admin roles and enforced by both Server Actions and PostgreSQL Row Level Security.',
            },
        ],
    },
    {
        id: 'security-and-data-privacy',
        title: 'Security & Data Privacy',
        items: [
            {
                question: 'How is hospital data isolated between tenants?',
                answer: 'Every tenant table is protected by PostgreSQL Row Level Security (RLS) scoped to clinic membership and role checks. Private files and documents are served through short-lived signed URLs rather than public buckets, and sensitive actions are recorded in immutable audit_logs.',
            },
            {
                question: 'Can a hospital owner approve their own subscription order or forge a license key?',
                answer: 'No. Subscription approvals, coupon redemptions, and license issuance are restricted strictly to server-side service role operations guarded by platform operator authorization. License tokens are cryptographically signed using ECDSA P-256 with SHA-256 so tampered payloads fail verification.',
            },
            {
                question: 'How does Doctor\'s Pro approach Indian privacy compliance?',
                answer: 'Doctor\'s Pro is built with security controls aligned with the Digital Personal Data Protection (DPDP) Act, 2023—including tenant isolation, least-privilege access, audit trails, and PHI-scrubbed telemetry. Formal regulatory compliance depends on your hospital\'s own operational policies and legal review rather than software alone. See /security and /privacy for full details.',
            },
        ],
    },
    {
        id: 'patient-portal-and-support',
        title: 'Patient Portal & Support',
        items: [
            {
                question: 'Do patients need to download an app or remember a password?',
                answer: 'No. Patients can book appointments at /book/[clinicSlug], sign remote consent forms via scoped links (/consent/[token]), verify prescriptions via QR code (/rx/verify), and access the Patient Portal (/portal) using passwordless magic links once their email is linked to their record.',
            },
            {
                question: 'How do WhatsApp reminders work?',
                answer: 'Doctor\'s Pro generates zero-dependency WhatsApp Click-to-Chat deep links with hospital-configurable country dial codes for appointment reminders, recall notices, and post-care instructions.',
            },
            {
                question: 'How can I contact support or submit a data request?',
                answer: 'Visit /support for direct operator and grievance redressal contact details, onboarding checklists, password-reset help (/forgot-password), and DPDP Act 2023 data access, correction, or deletion instructions.',
            },
        ],
    },
] as const

export interface FaqJsonLd {
    '@context': 'https://schema.org'
    '@type': 'FAQPage'
    mainEntity: Array<{
        '@type': 'Question'
        name: string
        acceptedAnswer: {
            '@type': 'Answer'
            text: string
        }
    }>
}

export function buildFaqJsonLd(): FaqJsonLd {
    return {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: FAQ_CATEGORIES.flatMap(category =>
            category.items.map(item => ({
                '@type': 'Question' as const,
                name: item.question,
                acceptedAnswer: {
                    '@type': 'Answer' as const,
                    text: item.answer,
                },
            })),
        ),
    }
}

export function serializeJsonLd(data: unknown): string {
    return JSON.stringify(data).replaceAll('<', '\\u003c')
}
