import type { Metadata } from 'next'
import Link from 'next/link'
import { InfoSectionCard, PublicInfoShell } from '@/components/public/PublicInfoShell'
import { APP_BRAND, APP_LEGAL } from '@/lib/brand'

export const metadata: Metadata = {
    title: 'Privacy Policy',
    description:
        'How Doctor\'s Pro collects, stores, protects, and processes hospital and patient personal data under Indian law (DPDP Act 2023 & IT Rules).',
}

const SECTIONS = [
    { id: 'overview', title: 'Overview & Applicable Law' },
    { id: 'roles', title: 'Hospital vs Platform Roles' },
    { id: 'data-collected', title: 'Data We Collect' },
    { id: 'purpose', title: 'Purpose & Lawful Basis' },
    { id: 'storage-security', title: 'Storage, Access & Security' },
    { id: 'sub-processors', title: 'Service Providers (Sub-Processors)' },
    { id: 'public-flows', title: 'Public Tokenized Flows & Patient Portal' },
    { id: 'retention', title: 'Data Retention & Deletion' },
    { id: 'rights', title: 'Rights of Data Principals (DPDP Act)' },
    { id: 'children', title: 'Children\'s Data' },
    { id: 'cross-border', title: 'Cross-Border Transfers & Compliance Note' },
    { id: 'grievance', title: 'Grievance Officer & Contact' },
] as const

export default function PrivacyPolicyPage() {
    return (
        <PublicInfoShell
            currentPath="/privacy"
            badge="Legal · Privacy"
            title="Privacy Policy"
            subtitle={`This Privacy Policy explains how ${APP_BRAND.name}, operated by ${APP_LEGAL.operatorName}, collects, uses, stores, and protects personal and sensitive health data for hospitals, healthcare professionals, staff, and patients in ${APP_LEGAL.jurisdiction}.`}
            sections={SECTIONS}
            showLegalNotice
        >
            <InfoSectionCard id="overview" title="1. Overview & Applicable Law">
                <p>
                    {APP_BRAND.name} is a multi-tenant, multi-specialty hospital and practice
                    management platform designed with India-first defaults (INR, GST,{' '}
                    <code className="text-teal-300">Asia/Kolkata</code>, and{' '}
                    <code className="text-teal-300">+91</code>). This policy is structured in
                    accordance with applicable Indian laws governing digital personal data and
                    electronic health records, including:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        The <strong>Digital Personal Data Protection Act, 2023 (DPDP Act)</strong>{' '}
                        and rules framed thereunder.
                    </li>
                    <li>
                        The <strong>Information Technology Act, 2000</strong> and the{' '}
                        <strong>
                            Information Technology (Reasonable Security Practices and Procedures and
                            Sensitive Personal Data or Information) Rules, 2011 (SPDI Rules)
                        </strong>
                        .
                    </li>
                    <li>
                        Applicable provisions of the{' '}
                        <strong>Electronic Health Record (EHR) Standards for India</strong> and
                        clinical documentation guidelines issued by the Ministry of Health &amp;
                        Family Welfare (MoHFW) and the National Medical Commission (NMC).
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="roles" title="2. Hospital vs Platform Roles">
                <p>
                    Understanding who controls health data is central to privacy protection for
                    hospitals:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Hospital as Data Fiduciary:</strong> Each registered hospital or
                        independent practitioner determines why and how patient medical records,
                        appointments, prescriptions, consents, and invoices are collected and
                        retained. The hospital is responsible for obtaining patient consent and
                        honoring statutory clinical record retention rules.
                    </li>
                    <li>
                        <strong>{APP_BRAND.name} as Data Processor:</strong> For patient health
                        data entered by a hospital, {APP_BRAND.name} acts strictly as a Data
                        Processor providing software infrastructure on the hospital&apos;s
                        documented instructions.
                    </li>
                    <li>
                        <strong>Account &amp; Operational Data:</strong> For hospital owner/staff
                        account registration details, authentication records, support requests, and
                        platform security logs, {APP_LEGAL.operatorName} determines processing
                        purposes solely to operate, secure, and support the service.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="data-collected" title="3. Data We Collect">
                <p>Depending on how you use {APP_BRAND.name}, the platform may process:</p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Account &amp; Staff Data:</strong> Full name, email address,
                        encrypted authentication credentials managed by Supabase Auth, assigned
                        hospital role (e.g., Hospital Owner, Admin, Doctor, Nurse, Receptionist,
                        Pharmacist, Lab Technician, Accountant), and invitation status.
                    </li>
                    <li>
                        <strong>Hospital Configuration Data:</strong> Hospital name, branch
                        locations, selected medical specialties, regional settings (country,
                        timezone, locale, currency, dial code, tax/GST configuration), working
                        hours, and service catalogs.
                    </li>
                    <li>
                        <strong>Patient &amp; Sensitive Personal Data (Health Records):</strong>{' '}
                        Entered by the hospital or submitted by patients through booking/consent
                        forms — including names, contact numbers, demographic details, allergies,
                        vitals, conditions, SOAP encounter notes, confidential provider notes,
                        specialty observations (such as dental charts, immunizations, pregnancy
                        logs, or mental health screening scores), diagnostic orders/results,
                        prescriptions, signed consent forms and signature images, and clinical
                        photos/attachments.
                    </li>
                    <li>
                        <strong>Billing &amp; Inventory Data:</strong> Invoice line items, tax/GST
                        amounts, payment statuses, medicine catalog stock quantities, and CSV
                        exports initiated by authorized staff.
                    </li>
                    <li>
                        <strong>Technical &amp; Audit Data:</strong> Strictly necessary session
                        cookies, rate-limiting counters, and append-only{' '}
                        <code className="text-teal-300">audit_logs</code> capturing security and
                        record-modification events (actor ID, hospital ID, action, timestamp).
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="purpose" title="4. Purpose & Lawful Basis">
                <p>Personal data is processed only for specified, legitimate purposes:</p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        Authenticating users, enforcing multi-tenant hospital isolation, and
                        applying role-based access permissions.
                    </li>
                    <li>
                        Enabling clinical care delivery, OP queue management, encounters, drug-allergy
                        safety checks, prescription issuance, diagnostic orders, consent signing,
                        and billing.
                    </li>
                    <li>
                        Providing passwordless Patient Portal access when a hospital links a
                        patient&apos;s verified email address.
                    </li>
                    <li>
                        Protecting platform integrity through abuse prevention, rate limiting,
                        append-only audit trails, and security monitoring.
                    </li>
                    <li>
                        Fulfilling legal, tax, regulatory, and grievance-redressal obligations in{' '}
                        {APP_LEGAL.jurisdiction}.
                    </li>
                </ul>
                <p>
                    {APP_BRAND.name} does <strong>not</strong> sell personal or health data, does{' '}
                    <strong>not</strong> serve behavioral advertising, and does <strong>not</strong>{' '}
                    use patient clinical records to train third-party advertising or public AI
                    models.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="storage-security" title="5. Storage, Access & Security">
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Database Region &amp; Isolation:</strong> Application data is
                        hosted on Supabase PostgreSQL in the Mumbai region (
                        <code className="text-teal-300">ap-south-1</code>) with Row Level Security
                        (RLS) enabled across tenant tables so one hospital cannot access another
                        hospital&apos;s records.
                    </li>
                    <li>
                        <strong>Private File Storage:</strong> Patient photos, treatment photos, and
                        clinical attachments are stored in private buckets and served only through
                        short-lived signed URLs after verifying hospital membership and patient
                        ownership.
                    </li>
                    <li>
                        <strong>Confidential &amp; Immutable Records:</strong> Provider
                        confidential notes are restricted from non-clinical staff and fetched via
                        guarded server logic. Signed encounters and signed consent forms are locked
                        against silent alteration; corrections occur only through timestamped
                        addenda.
                    </li>
                    <li>
                        <strong>Edge &amp; Transport Controls:</strong> Traffic is served over HTTPS
                        with security headers (Content Security Policy, HSTS in production,{' '}
                        <code className="text-teal-300">X-Frame-Options: DENY</code>,{' '}
                        <code className="text-teal-300">nosniff</code>).
                    </li>
                </ul>
                <p>
                    For technical details, read our{' '}
                    <Link href="/security" className="text-teal-300 hover:underline">
                        Security &amp; Data Protection
                    </Link>{' '}
                    page.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="sub-processors" title="6. Service Providers (Sub-Processors)">
                <p>
                    To deliver and safeguard the platform, limited categories of data are processed
                    by trusted infrastructure providers under their respective security terms:
                </p>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-sm border-collapse">
                        <thead>
                            <tr className="border-b border-white/15 text-gray-200">
                                <th className="py-2 pr-4 font-semibold">Provider</th>
                                <th className="py-2 pr-4 font-semibold">Role</th>
                                <th className="py-2 font-semibold">Data Scope</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/10">
                            <tr>
                                <td className="py-2.5 pr-4 font-medium text-white">Supabase</td>
                                <td className="py-2.5 pr-4">
                                    Database, Authentication &amp; Private Storage
                                </td>
                                <td className="py-2.5">
                                    Account auth, hospital/patient records, private clinical files (
                                    <code className="text-teal-300">ap-south-1</code>)
                                </td>
                            </tr>
                            <tr>
                                <td className="py-2.5 pr-4 font-medium text-white">Vercel</td>
                                <td className="py-2.5 pr-4">
                                    Application Hosting &amp; Performance Insights
                                </td>
                                <td className="py-2.5">
                                    HTTP requests, edge security, optional anonymized performance
                                    metrics
                                </td>
                            </tr>
                            <tr>
                                <td className="py-2.5 pr-4 font-medium text-white">
                                    Upstash Redis (Optional)
                                </td>
                                <td className="py-2.5 pr-4">Distributed Rate Limiting</td>
                                <td className="py-2.5">
                                    Short-lived hashed/keyed request counters on public endpoints
                                </td>
                            </tr>
                            <tr>
                                <td className="py-2.5 pr-4 font-medium text-white">
                                    Sentry (Optional)
                                </td>
                                <td className="py-2.5 pr-4">Error Tracking (when configured)</td>
                                <td className="py-2.5">
                                    Diagnostic error metadata scrubbed by{' '}
                                    <code className="text-teal-300">
                                        sentryBeforeSendPhiScrubber
                                    </code>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <p className="text-xs text-gray-400">
                    When staff click a WhatsApp reminder link, their device opens WhatsApp
                    directly; WhatsApp&apos;s own privacy policy applies to messages sent there.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="public-flows" title="7. Public Tokenized Flows & Patient Portal">
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Online Booking (</strong>
                        <code className="text-teal-300">/book/[hospitalSlug]</code>
                        <strong>):</strong> Displays only public hospital booking details and slot
                        availability — never other patients&apos; names or records.
                    </li>
                    <li>
                        <strong>Remote Consent Signing (</strong>
                        <code className="text-teal-300">/consent/[token]</code>
                        <strong>):</strong> Protected by single-purpose, expiring tokens and rate
                        limits.
                    </li>
                    <li>
                        <strong>Prescription Verification (</strong>
                        <code className="text-teal-300">/rx/verify/[code]</code>
                        <strong>):</strong> Designed for zero-PHI verification — confirms whether a
                        prescription code is valid without exposing patient clinical details.
                    </li>
                    <li>
                        <strong>Patient Portal (</strong>
                        <code className="text-teal-300">/portal</code>
                        <strong>):</strong> Passwordless magic-link authentication grants a linked
                        patient read-only access solely to their own appointments, prescriptions,
                        lab results, and invoices.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="retention" title="8. Data Retention & Deletion">
                <p>
                    Hospital clinical records are retained for as long as the hospital maintains an
                    active account and as required under applicable Indian medical record retention
                    laws and NMC guidelines.
                </p>
                <p>
                    Hospital owners may request export or permanent deletion of a hospital account
                    and its associated records by emailing{' '}
                    <a
                        href={`mailto:${APP_LEGAL.contactEmail}`}
                        className="text-teal-300 hover:underline"
                    >
                        {APP_LEGAL.contactEmail}
                    </a>{' '}
                    from the registered owner email address. When an authentication user account is
                    deleted, append-only audit log entries preserve integrity by anonymizing the
                    actor user reference rather than deleting the security trail.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="rights" title="9. Rights of Data Principals (DPDP Act 2023)">
                <p>
                    Subject to applicable law and legitimate medical-record retention requirements,
                    individuals in {APP_LEGAL.jurisdiction} have the right to:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Access Information:</strong> Request a summary of personal data
                        processed and the identities of processors/fiduciaries sharing it.
                    </li>
                    <li>
                        <strong>Correction &amp; Erasure:</strong> Request correction of inaccurate
                        or outdated personal data, and erasure where retention is no longer legally
                        required.
                    </li>
                    <li>
                        <strong>Withdraw Consent:</strong> Withdraw consent given for voluntary
                        processing (note that clinical records already required by law may remain
                        archived by the treating hospital).
                    </li>
                    <li>
                        <strong>Grievance Redressal:</strong> Submit privacy complaints to our
                        Grievance Officer listed below, and escalate unresolved complaints to the
                        Data Protection Board of India once operational under the DPDP Act.
                    </li>
                    <li>
                        <strong>Nominate:</strong> Nominate another individual to exercise rights
                        in the event of death or incapacity, in accordance with DPDP rules.
                    </li>
                </ul>
                <p className="text-xs text-gray-400">
                    Patients seeking access, correction, or deletion of medical records created by a
                    hospital should contact that treating hospital directly, as the hospital is the
                    Data Fiduciary for clinical records.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="children" title="10. Children's Data">
                <p>
                    Account registration for {APP_BRAND.name} is intended exclusively for authorized
                    adult healthcare professionals and hospital staff (18 years and older). Where
                    pediatric patient records are entered into a hospital workspace, the treating
                    hospital is responsible for obtaining verifiable consent from a parent or
                    lawful guardian as required by the DPDP Act, 2023.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="cross-border" title="11. Cross-Border Transfers & Compliance Note">
                <p>
                    Primary database and file storage reside in India (
                    <code className="text-teal-300">ap-south-1</code>). Global edge delivery and
                    optional third-party services may route encrypted requests outside India subject
                    to Indian government notifications restricting transfers to notified countries.
                </p>
                <p>
                    Hospitals seeking formal compliance under the DPDP Act 2023, EU GDPR, or US
                    HIPAA must execute appropriate Data Processing Agreements (DPAs) or Business
                    Associate Agreements (BAAs) with their infrastructure vendors and select paid
                    hosting tiers offering required backups, audit retention, and security controls.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="grievance" title="12. Grievance Officer & Contact">
                <p>
                    In accordance with the Information Technology Act, 2000, the SPDI Rules, 2011,
                    and the Digital Personal Data Protection Act, 2023, you may contact the
                    Grievance Officer for privacy inquiries, data requests, or complaints:
                </p>
                <div className="rounded-xl border border-white/10 bg-black/40 p-4 space-y-1 text-sm">
                    <p>
                        <strong className="text-white">Name:</strong>{' '}
                        {APP_LEGAL.grievanceOfficerName}
                    </p>
                    <p>
                        <strong className="text-white">Email:</strong>{' '}
                        <a
                            href={`mailto:${APP_LEGAL.grievanceOfficerEmail}`}
                            className="text-teal-300 hover:underline"
                        >
                            {APP_LEGAL.grievanceOfficerEmail}
                        </a>
                    </p>
                    <p>
                        <strong className="text-white">Jurisdiction:</strong>{' '}
                        {APP_LEGAL.jurisdiction}
                    </p>
                    <p className="text-xs text-gray-400 pt-1">
                        Response target: acknowledgment within 72 hours and resolution within 30
                        days of receiving a complete request.
                    </p>
                </div>
            </InfoSectionCard>
        </PublicInfoShell>
    )
}
