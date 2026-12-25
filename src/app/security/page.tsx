import type { Metadata } from 'next'
import Link from 'next/link'
import { InfoSectionCard, PublicInfoShell } from '@/components/public/PublicInfoShell'
import { APP_BRAND, APP_LEGAL } from '@/lib/brand'

export const metadata: Metadata = {
    title: 'Security & Data Protection',
    description:
        'Technical security controls, multi-tenant isolation, private storage, immutable audit logs, and compliance readiness for Doctor\'s Pro.',
}

const SECTIONS = [
    { id: 'architecture', title: 'Security Architecture' },
    { id: 'tenant-isolation', title: 'Multi-Tenant Isolation (RLS)' },
    { id: 'rbac', title: 'Role-Based Access Control' },
    { id: 'private-storage', title: 'Private Clinical Storage' },
    { id: 'immutable-records', title: 'Immutable Records & Audit Logs' },
    { id: 'edge-and-safety', title: 'Edge Headers, Rate Limits & Error Hygiene' },
    { id: 'compliance', title: 'Compliance Readiness Note' },
    { id: 'disclosure', title: 'Responsible Disclosure' },
] as const

export default function SecurityPage() {
    return (
        <PublicInfoShell
            currentPath="/security"
            badge="Trust · Security"
            title="Security & Data Protection"
            subtitle={`A plain-language overview of how ${APP_BRAND.name} protects hospital workspaces, clinical records, and public patient flows using defense-in-depth controls.`}
            sections={SECTIONS}
        >
            <InfoSectionCard id="architecture" title="1. Security Architecture">
                <p>
                    {APP_BRAND.name} runs on a modern, least-privilege stack designed for Indian
                    hospitals:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Application Layer:</strong> Next.js App Router with Server
                        Components and Server Actions deployed on Vercel over HTTPS.
                    </li>
                    <li>
                        <strong>Data &amp; Auth Layer:</strong> Supabase PostgreSQL 17 and Supabase
                        Auth hosted in the Mumbai region (
                        <code className="text-teal-300">ap-south-1</code>).
                    </li>
                    <li>
                        <strong>Zero Direct Client Trust:</strong> Privileged mutations validate
                        authentication, active hospital membership, and role permissions on the
                        server and inside PostgreSQL policies/triggers.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="tenant-isolation" title="2. Multi-Tenant Isolation (RLS)">
                <p>
                    Every hospital operates as an isolated tenant. PostgreSQL{' '}
                    <strong>Row Level Security (RLS)</strong> is enabled across all 55 application
                    tables, scoping clinical, operational, and financial records strictly by{' '}
                    <code className="text-teal-300">clinic_id</code>.
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        Database triggers prevent moving patient records across hospitals and
                        block unauthorized portal account linking on both insert and update.
                    </li>
                    <li>
                        Cross-tenant foreign key triggers ensure child records (such as items,
                        notes, or results) belong to the exact same hospital as their parent
                        record.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="rbac" title="3. Role-Based Access Control">
                <p>
                    Access within each hospital is enforced through <strong>9 granular roles</strong>{' '}
                    and <strong>32 permission keys</strong> in both Server Actions and database
                    policies:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        Non-clinical roles (such as Receptionist or Accountant) cannot read
                        confidential provider notes, sign encounters, or issue prescriptions.
                    </li>
                    <li>
                        Staff invitation tokens are hashed, single-use, and expiring, with database
                        protections against self-promotion to owner/admin roles.
                    </li>
                    <li>
                        Visiting doctors belonging to multiple hospitals switch workspaces cleanly
                        without mixing patient records.
                    </li>
                </ul>
                <p>
                    See the full role breakdown in the{' '}
                    <Link href="/guide#roles-and-team" className="text-teal-300 hover:underline">
                        User Guide
                    </Link>
                    .
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="private-storage" title="4. Private Clinical Storage">
                <p>
                    Uploaded clinical media — <code className="text-teal-300">patient-photos</code>,{' '}
                    <code className="text-teal-300">treatment-photos</code>, and{' '}
                    <code className="text-teal-300">clinical-attachments</code> — live in{' '}
                    <strong>private buckets</strong> rather than public folders.
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>Files are served exclusively via short-lived <strong>signed URLs</strong>.</li>
                    <li>
                        Uploads enforce non-overwriting paths (
                        <code className="text-teal-300">upsert: false</code>), verify patient
                        hospital ownership, and record audit trail entries.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="immutable-records" title="5. Immutable Records & Audit Logs">
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Append-Only Audit Logs:</strong> The{' '}
                        <code className="text-teal-300">audit_logs</code> table blocks updates and
                        deletes via database triggers so sensitive actions leave a tamper-resistant
                        record.
                    </li>
                    <li>
                        <strong>Signed Encounters:</strong> Once signed by a provider, clinical
                        encounters cannot be silently edited or deleted; corrections are recorded
                        solely via timestamped addenda.
                    </li>
                    <li>
                        <strong>Signed Consents &amp; Confidential Notes:</strong> Signed consent
                        forms are immutable, and confidential encounter notes have restricted
                        direct read access served only through guarded database functions.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="edge-and-safety" title="6. Edge Headers, Rate Limits & Error Hygiene">
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Security Headers:</strong> Middleware enforces strict public-path
                        matching alongside <code className="text-teal-300">Content-Security-Policy</code>,
                        production <code className="text-teal-300">Strict-Transport-Security</code>,{' '}
                        <code className="text-teal-300">X-Frame-Options: DENY</code>,{' '}
                        <code className="text-teal-300">X-Content-Type-Options: nosniff</code>,{' '}
                        <code className="text-teal-300">Referrer-Policy</code>, and{' '}
                        <code className="text-teal-300">Permissions-Policy</code>.
                    </li>
                    <li>
                        <strong>Rate Limiting:</strong> Public endpoints (online booking, remote
                        consent, Rx verification) apply fixed-window rate limiting backed by
                        Upstash Redis / KV REST when configured (with an in-memory fallback).
                    </li>
                    <li>
                        <strong>Safe Error Handling &amp; Scrubbing:</strong> Server Actions
                        sanitize error messages so raw database internals do not leak to users.
                        A library-ready PHI scrubber (
                        <code className="text-teal-300">sentryBeforeSendPhiScrubber</code>) is
                        available to redact sensitive fields when external error tracking (Sentry)
                        is enabled.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="compliance" title="7. Compliance Readiness Note">
                <p>
                    {APP_BRAND.name} implements strong engineering safeguards aligned with Indian
                    digital health practices and international security principles. However,{' '}
                    <strong>software architecture alone does not constitute formal certification</strong>.
                </p>
                <p>
                    Hospitals requiring formal compliance under the{' '}
                    <strong>India DPDP Act, 2023</strong>, <strong>EU GDPR</strong>, or{' '}
                    <strong>US HIPAA</strong> should execute appropriate Data Processing Agreements
                    (DPAs) or Business Associate Agreements (BAAs) with infrastructure vendors and
                    select applicable paid backup, point-in-time recovery, and authentication-hardening
                    tiers.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="disclosure" title="8. Responsible Disclosure">
                <p>
                    If you believe you have identified a security vulnerability in {APP_BRAND.name},
                    please do not exploit it or access other hospitals&apos; data. Report the
                    details confidentially to:
                </p>
                <p className="font-medium text-white">
                    {APP_LEGAL.operatorName} —{' '}
                    <a
                        href={`mailto:${APP_LEGAL.contactEmail}?subject=Security%20Report%20-%20Doctor's%20Pro`}
                        className="text-teal-300 hover:underline"
                    >
                        {APP_LEGAL.contactEmail}
                    </a>
                </p>
            </InfoSectionCard>
        </PublicInfoShell>
    )
}
