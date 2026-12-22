import type { Metadata } from 'next'
import Link from 'next/link'
import { InfoSectionCard, PublicInfoShell } from '@/components/public/PublicInfoShell'
import { APP_BRAND, APP_LEGAL } from '@/lib/brand'
import { PUBLIC_INFO_PAGES } from '@/lib/public-pages'

export const metadata: Metadata = {
    title: 'Support & Contact',
    description:
        'Contact details, grievance redressal, hospital onboarding checklist, password-reset help, and FAQs for Doctor\'s Pro.',
}

const SECTIONS = [
    { id: 'contact', title: 'Direct Support & Grievance Contact' },
    { id: 'onboarding-checklist', title: 'Hospital Onboarding Checklist' },
    { id: 'account-help', title: 'Login & Password Help' },
    { id: 'data-requests', title: 'Data Export & Deletion Requests' },
    { id: 'faq', title: 'Frequently Asked Questions' },
    { id: 'resources', title: 'Legal & Documentation Links' },
] as const

export default function SupportPage() {
    return (
        <PublicInfoShell
            currentPath="/support"
            badge="Help · Support"
            title="Support & Contact"
            subtitle={`Need help setting up your hospital, resetting access, or submitting a privacy or data request? Reach ${APP_LEGAL.operatorName} directly using the details below.`}
            sections={SECTIONS}
        >
            <InfoSectionCard id="contact" title="1. Direct Support & Grievance Contact">
                <div className="rounded-xl border border-teal-400/30 bg-teal-500/10 p-4 sm:p-5 space-y-1.5 text-sm">
                    <p>
                        <strong className="text-white">Platform Operator &amp; Grievance Officer:</strong>{' '}
                        {APP_LEGAL.operatorName}
                    </p>
                    <p>
                        <strong className="text-white">Email:</strong>{' '}
                        <a
                            href={`mailto:${APP_LEGAL.contactEmail}`}
                            className="text-teal-300 hover:underline font-medium"
                        >
                            {APP_LEGAL.contactEmail}
                        </a>
                    </p>
                    <p>
                        <strong className="text-white">Jurisdiction:</strong>{' '}
                        {APP_LEGAL.jurisdiction}
                    </p>
                    <p className="text-xs text-gray-300 pt-1">
                        For privacy/grievance inquiries under the DPDP Act, 2023, we aim to
                        acknowledge within 72 hours and resolve within 30 days.
                    </p>
                </div>
            </InfoSectionCard>

            <InfoSectionCard id="onboarding-checklist" title="2. Hospital Onboarding Checklist">
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>Register your owner account at <Link href="/signup" className="text-teal-300 hover:underline">/signup</Link> and confirm your email address.</li>
                    <li>Select all medical specialties practiced by your hospital during the 4-step setup wizard.</li>
                    <li>Verify regional settings (country, timezone, currency, dial code, and GST/tax label).</li>
                    <li>Configure working hours and service catalog items under <code className="text-teal-300">/settings</code>.</li>
                    <li>Invite doctors and staff under <code className="text-teal-300">/team</code> with the least-privileged role for each colleague.</li>
                    <li>Review our <Link href="/terms" className="text-teal-300 hover:underline">Terms &amp; Conditions</Link>, <Link href="/privacy" className="text-teal-300 hover:underline">Privacy Policy</Link>, and <Link href="/disclaimer" className="text-teal-300 hover:underline">Medical Disclaimer</Link>.</li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="account-help" title="3. Login & Password Help">
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Forgot password?</strong> Visit{' '}
                        <Link href="/forgot-password" className="text-teal-300 hover:underline">
                            /forgot-password
                        </Link>{' '}
                        to send a secure password reset link to your registered email.
                    </li>
                    <li>
                        <strong>Email not confirmed?</strong> Check your inbox and spam folder for
                        the verification link sent during signup before signing in.
                    </li>
                    <li>
                        <strong>Staff invite expired?</strong> Ask your Hospital Owner or Admin to
                        issue a fresh invitation link from <code className="text-teal-300">/team</code>.
                    </li>
                    <li>
                        <strong>Patient Portal access?</strong> Patients sign in using a magic link
                        at <Link href="/portal" className="text-teal-300 hover:underline">/portal</Link>{' '}
                        only after the treating hospital links their email address to their patient
                        record.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="data-requests" title="4. Data Export & Deletion Requests">
                <p>
                    Hospital owners may request permanent deletion of a hospital workspace or owner
                    account, or submit DPDP Act 2023 data-access/correction/erasure requests, by
                    emailing{' '}
                    <a
                        href={`mailto:${APP_LEGAL.contactEmail}?subject=Data%20Request%20-%20Doctor's%20Pro`}
                        className="text-teal-300 hover:underline"
                    >
                        {APP_LEGAL.contactEmail}
                    </a>{' '}
                    from the registered account email.
                </p>
                <p className="text-xs text-gray-400">
                    For security, we verify ownership before performing account or hospital
                    deletion. Patients seeking copies or corrections of clinical records should
                    contact their treating hospital directly.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="faq" title="5. Frequently Asked Questions">
                <div className="space-y-4">
                    <div>
                        <h3 className="font-medium text-white">
                            Can one doctor work across multiple hospitals?
                        </h3>
                        <p className="text-gray-300 text-sm">
                            Yes. Visiting doctors can hold memberships in multiple hospitals and
                            switch between workspaces from the header without mixing patient data.
                        </p>
                    </div>
                    <div>
                        <h3 className="font-medium text-white">
                            Can patients book appointments or verify prescriptions without logging in?
                        </h3>
                        <p className="text-gray-300 text-sm">
                            Yes. Public booking links (<code className="text-teal-300">/book/[hospitalSlug]</code>),
                            remote consent links (<code className="text-teal-300">/consent/[token]</code>),
                            and zero-PHI prescription verification (<code className="text-teal-300">/rx/verify/[code]</code>)
                            work without requiring an account.
                        </p>
                    </div>
                    <div>
                        <h3 className="font-medium text-white">
                            Is revenue visible on the main hospital dashboard?
                        </h3>
                        <p className="text-gray-300 text-sm">
                            No. The main <code className="text-teal-300">/dashboard</code> focuses
                            on operational workflow; financial analytics live under{' '}
                            <code className="text-teal-300">/analytics</code> and are restricted to
                            authorized owner, admin, and accountant roles.
                        </p>
                    </div>
                    <div>
                        <h3 className="font-medium text-white">
                            Who do I contact in a medical emergency?
                        </h3>
                        <p className="text-gray-300 text-sm">
                            {APP_BRAND.name} is not an emergency service. Call{' '}
                            <strong>112</strong> or <strong>108</strong> (in{' '}
                            {APP_LEGAL.jurisdiction}) or visit the nearest hospital emergency
                            department immediately.
                        </p>
                    </div>
                </div>
            </InfoSectionCard>

            <InfoSectionCard id="resources" title="6. Legal & Documentation Links">
                <ul className="grid gap-2.5 sm:grid-cols-2">
                    {PUBLIC_INFO_PAGES.filter(page => page.href !== '/support').map(page => (
                        <li key={page.href}>
                            <Link
                                href={page.href}
                                className="block rounded-xl border border-white/10 bg-black/30 px-4 py-3 hover:border-teal-400/40 hover:bg-white/[0.04] transition-colors"
                            >
                                <p className="text-sm font-medium text-teal-300">{page.label}</p>
                                <p className="text-xs text-gray-400 mt-0.5">{page.description}</p>
                            </Link>
                        </li>
                    ))}
                </ul>
            </InfoSectionCard>
        </PublicInfoShell>
    )
}
