import type { Metadata } from 'next'
import Link from 'next/link'
import { InfoSectionCard, PublicInfoShell } from '@/components/public/PublicInfoShell'
import { CLINIC_ROLES, ROLE_LABELS, getDefaultRouteForRole } from '@/lib/auth/permissions'
import { APP_BRAND, APP_LEGAL } from '@/lib/brand'
import { ALL_SPECIALTY_PACKS } from '@/lib/specialties/registry'

export const metadata: Metadata = {
    title: 'User Guide',
    description:
        'Complete user guide for Doctor\'s Pro: hospital onboarding, 9 staff roles, 20 specialty packs, OP queue, SOAP encounters, Rx verification, billing, and patient portal.',
}

const SECTIONS = [
    { id: 'getting-started', title: 'Getting Started & Hospital Onboarding' },
    { id: 'roles-and-team', title: 'Roles, Permissions & Staff Invites' },
    { id: 'specialties', title: '20 Specialty Packs' },
    { id: 'patients-and-queue', title: 'Patients, Appointments & OP Queue' },
    { id: 'encounters', title: 'Clinical Encounters & Signing' },
    { id: 'safety-and-rx', title: 'Safety Checks & Prescriptions' },
    { id: 'billing-and-analytics', title: 'Billing, GST & Analytics' },
    { id: 'public-flows', title: 'Booking, Consents, Portal & WhatsApp' },
    { id: 'tips', title: 'Printing, Troubleshooting & Help' },
] as const

export default function UserGuidePage() {
    return (
        <PublicInfoShell
            currentPath="/guide"
            badge="Documentation · User Guide"
            title={`${APP_BRAND.name} User Guide`}
            subtitle="Everything hospital owners, doctors, nurses, receptionists, pharmacists, lab staff, accountants, and patients need to use the platform effectively."
            sections={SECTIONS}
        >
            <InfoSectionCard id="getting-started" title="1. Getting Started & Hospital Onboarding">
                <ol className="list-decimal pl-5 space-y-2">
                    <li>
                        <strong>Create your account:</strong> Go to{' '}
                        <Link href="/signup" className="text-teal-300 hover:underline">
                            /signup
                        </Link>{' '}
                        and register with your full name, email address, and a password (at least 8
                        characters). Confirm your email if verification is enabled.
                    </li>
                    <li>
                        <strong>Complete 4-step hospital onboarding:</strong> After signing in, you
                        are guided through setting up your hospital name, branch details, one or
                        more medical specialties, and regional defaults (India / INR /{' '}
                        <code className="text-teal-300">en-IN</code> /{' '}
                        <code className="text-teal-300">Asia/Kolkata</code> /{' '}
                        <code className="text-teal-300">+91</code> / GST — or customize for your
                        region and country dial code).
                    </li>
                    <li>
                        <strong>Auto-seeded starters:</strong> Onboarding seeds starter service
                        catalogs, prescription templates, and consent templates tailored to your
                        chosen specialties so your hospital is ready immediately.
                    </li>
                    <li>
                        <strong>Sign in anytime:</strong> Returning users sign in at{' '}
                        <Link href="/login" className="text-teal-300 hover:underline">
                            /login
                        </Link>{' '}
                        and land directly on their role&apos;s default workspace.
                    </li>
                </ol>
            </InfoSectionCard>

            <InfoSectionCard id="roles-and-team" title="2. Roles, Permissions & Staff Invites">
                <p>
                    Hospital Owners and Hospital Admins manage team access under{' '}
                    <code className="text-teal-300">/team</code>. Invite colleagues using expiring,
                    single-use invitation links (<code className="text-teal-300">/invite/[token]</code>).
                    Visiting doctors who belong to multiple hospitals can switch active hospitals
                    directly from the header.
                </p>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-sm border-collapse">
                        <thead>
                            <tr className="border-b border-white/15 text-gray-200">
                                <th className="py-2 pr-4 font-semibold">Role</th>
                                <th className="py-2 pr-4 font-semibold">Key</th>
                                <th className="py-2 font-semibold">Default Workspace</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/10">
                            {CLINIC_ROLES.map(role => (
                                <tr key={role}>
                                    <td className="py-2 pr-4 font-medium text-white">
                                        {ROLE_LABELS[role]}
                                    </td>
                                    <td className="py-2 pr-4 text-gray-400">
                                        <code className="text-teal-300">{role}</code>
                                    </td>
                                    <td className="py-2 text-gray-300">
                                        <code>{getDefaultRouteForRole(role)}</code>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </InfoSectionCard>

            <InfoSectionCard id="specialties" title="3. 20 Specialty Packs">
                <p>
                    Each hospital can enable one or multiple specialties simultaneously. Intake
                    forms, encounter charts, vitals, interactive widgets, and templates adapt
                    automatically to the active packs ({ALL_SPECIALTY_PACKS.length} registered):
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                    {ALL_SPECIALTY_PACKS.map(pack => (
                        <div
                            key={pack.key}
                            className="rounded-xl border border-white/10 bg-black/30 px-3.5 py-2.5"
                        >
                            <p className="text-sm font-medium text-white">{pack.label}</p>
                            <p className="text-xs text-gray-400">
                                Key: <code className="text-teal-300">{pack.key}</code>
                                {pack.widgetKeys.length > 0
                                    ? ` · ${pack.widgetKeys.length} specialized widget${pack.widgetKeys.length > 1 ? 's' : ''}`
                                    : ''}
                            </p>
                        </div>
                    ))}
                </div>
            </InfoSectionCard>

            <InfoSectionCard id="patients-and-queue" title="4. Patients, Appointments & OP Queue">
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Patients (</strong>
                        <code className="text-teal-300">/patients</code>
                        <strong>):</strong> Register patients with auto-generated per-hospital
                        patient codes, demographics, allergies, vitals, and private clinical photo
                        uploads.
                    </li>
                    <li>
                        <strong>Appointments (</strong>
                        <code className="text-teal-300">/appointments</code>
                        <strong>):</strong> Schedule and reschedule visits with automatic
                        double-booking overlap detection and working-hours validation.
                    </li>
                    <li>
                        <strong>Live OP Waiting Queue (</strong>
                        <code className="text-teal-300">/queue</code>
                        <strong>):</strong> Track patients cleanly across Scheduled → Checked In /
                        Waiting → In Consultation → Completed tokens.
                    </li>
                    <li>
                        <strong>Orders &amp; Recalls (</strong>
                        <code className="text-teal-300">/orders</code>,{' '}
                        <code className="text-teal-300">/recalls</code>
                        <strong>):</strong> Coordinate diagnostic orders/results and follow-up
                        reminders.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="encounters" title="5. Clinical Encounters & Signing">
                <p>
                    Authorized clinical staff document visits in{' '}
                    <code className="text-teal-300">/encounters</code>:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        Write structured <strong>SOAP notes</strong> (Subjective, Objective,
                        Assessment, Plan) alongside specialty-specific dynamic fields and widgets
                        (such as Dermatology Body Map, Dental FDI 32-tooth Odontogram, OB/GYN
                        LMP/EDD calculator, or PHQ-9/GAD-7).
                    </li>
                    <li>
                        Record <strong>confidential provider notes</strong> that stay hidden from
                        non-clinical staff roles.
                    </li>
                    <li>
                        <strong>Sign encounters</strong> to lock the clinical record permanently.
                        If an update is needed after signing, add a timestamped{' '}
                        <strong>addendum</strong> — original signed content is preserved for
                        medico-legal integrity.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="safety-and-rx" title="6. Safety Checks & Prescriptions">
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Fail-Closed Allergy Checks:</strong> When issuing prescriptions or
                        adding treatment medicines, the platform checks active patient allergies
                        (including cross-reactivity across common drug classes). If allergy data
                        cannot be loaded, saving is blocked safely rather than skipped.
                    </li>
                    <li>
                        <strong>Atomic Prescriptions (</strong>
                        <code className="text-teal-300">/prescriptions</code>
                        <strong>):</strong> Prescription headers and medicine lines save
                        transactionally with reusable templates (
                        <code className="text-teal-300">/prescription-templates</code>).
                    </li>
                    <li>
                        <strong>Zero-PHI Rx Verification (</strong>
                        <code className="text-teal-300">/rx/verify/[code]</code>
                        <strong>):</strong> Anyone with a prescription verification code can check
                        authenticity without exposing private patient information.
                    </li>
                    <li>
                        <strong>Inventory (</strong>
                        <code className="text-teal-300">/medicines</code>
                        <strong>):</strong> Track medicine stock levels and low-stock alerts.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="billing-and-analytics" title="7. Billing, GST & Analytics">
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Invoicing (</strong>
                        <code className="text-teal-300">/billing</code>
                        <strong>):</strong> Create currency- and GST/tax-aware invoices, print clean
                        receipts, and record payment status transitions atomically (preventing
                        accidental marking of cancelled/void/refunded invoices as paid).
                    </li>
                    <li>
                        <strong>Role-Gated Analytics (</strong>
                        <code className="text-teal-300">/analytics</code>
                        <strong>):</strong> Accessible only to authorized leadership/finance roles
                        (Hospital Owner, Hospital Admin, Accountant) — keeping revenue figures out
                        of the clean operational dashboard (<code className="text-teal-300">/dashboard</code>).
                    </li>
                    <li>
                        <strong>CSV Exports:</strong> Export operational lists safely with formula
                        injection protection.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="public-flows" title="8. Booking, Consents, Portal & WhatsApp">
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Online Booking (</strong>
                        <code className="text-teal-300">/book/[hospitalSlug]</code>
                        <strong>):</strong> Share your hospital&apos;s public link so patients can
                        request open slots without creating an account.
                    </li>
                    <li>
                        <strong>Remote Consent Signing (</strong>
                        <code className="text-teal-300">/consent/[token]</code>
                        <strong>):</strong> Send tokenized links so patients can review and sign
                        consent forms remotely with a digital signature pad.
                    </li>
                    <li>
                        <strong>Patient Portal (</strong>
                        <code className="text-teal-300">/portal</code>
                        <strong>):</strong> Linked patients sign in via passwordless magic link to
                        view their own Appointments, Prescriptions, Labs, and Invoices (read-only).
                    </li>
                    <li>
                        <strong>WhatsApp Reminders:</strong> One-click WhatsApp links open pre-filled
                        appointment/aftercare messages using your hospital&apos;s configured country
                        dial code.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="tips" title="9. Printing, Troubleshooting & Help">
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Printing:</strong> Use your browser&apos;s Print action (
                        <code className="text-teal-300">Ctrl+P</code> /{' '}
                        <code className="text-teal-300">Cmd+P</code>) on prescriptions, invoices,
                        and these documentation pages for clean print formatting.
                    </li>
                    <li>
                        <strong>Forgot Password:</strong> Request a reset link at{' '}
                        <Link href="/forgot-password" className="text-teal-300 hover:underline">
                            /forgot-password
                        </Link>
                        .
                    </li>
                    <li>
                        <strong>Missing Menu Items:</strong> Navigation dynamically adapts to your
                        assigned role and enabled hospital specialties. Ask your Hospital Owner or
                        Admin to review your role permissions under{' '}
                        <code className="text-teal-300">/team</code>.
                    </li>
                    <li>
                        <strong>Need Assistance?</strong> Visit{' '}
                        <Link href="/support" className="text-teal-300 hover:underline">
                            Support &amp; Contact
                        </Link>{' '}
                        or email{' '}
                        <a
                            href={`mailto:${APP_LEGAL.contactEmail}`}
                            className="text-teal-300 hover:underline"
                        >
                            {APP_LEGAL.contactEmail}
                        </a>
                        .
                    </li>
                </ul>
            </InfoSectionCard>
        </PublicInfoShell>
    )
}
