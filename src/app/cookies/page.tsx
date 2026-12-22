import type { Metadata } from 'next'
import Link from 'next/link'
import { InfoSectionCard, PublicInfoShell } from '@/components/public/PublicInfoShell'
import { APP_BRAND, APP_LEGAL } from '@/lib/brand'

export const metadata: Metadata = {
    title: 'Cookie Policy',
    description:
        'Information about strictly necessary authentication cookies, theme preferences, and telemetry used by Doctor\'s Pro.',
}

const SECTIONS = [
    { id: 'what-are-cookies', title: 'What Cookies Are' },
    { id: 'cookies-we-use', title: 'Cookies & Local Storage We Use' },
    { id: 'no-ads', title: 'No Advertising or Cross-Site Tracking' },
    { id: 'telemetry', title: 'Performance Telemetry' },
    { id: 'managing', title: 'Managing Cookies in Your Browser' },
    { id: 'contact', title: 'Updates & Contact' },
] as const

export default function CookiePolicyPage() {
    return (
        <PublicInfoShell
            currentPath="/cookies"
            badge="Legal · Cookies"
            title="Cookie Policy"
            subtitle={`This Cookie Policy explains how ${APP_BRAND.name} uses strictly necessary cookies and local browser storage to keep your hospital session secure and usable.`}
            sections={SECTIONS}
            showLegalNotice
        >
            <InfoSectionCard id="what-are-cookies" title="1. What Cookies Are">
                <p>
                    Cookies are small text files stored in your browser by websites you visit.
                    Local storage is a similar browser mechanism used to remember lightweight UI
                    preferences (such as light or dark mode) on your device without sending them on
                    every server request.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="cookies-we-use" title="2. Cookies & Local Storage We Use">
                <p>
                    {APP_BRAND.name} uses only <strong>strictly necessary</strong> authentication
                    cookies and basic interface preferences:
                </p>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-sm border-collapse">
                        <thead>
                            <tr className="border-b border-white/15 text-gray-200">
                                <th className="py-2 pr-4 font-semibold">Category</th>
                                <th className="py-2 pr-4 font-semibold">Provider / Key</th>
                                <th className="py-2 pr-4 font-semibold">Purpose</th>
                                <th className="py-2 font-semibold">Type</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/10">
                            <tr>
                                <td className="py-2.5 pr-4 font-medium text-white">
                                    Authentication Session
                                </td>
                                <td className="py-2.5 pr-4">
                                    Supabase SSR (<code className="text-teal-300">sb-*-auth-token</code>)
                                </td>
                                <td className="py-2.5 pr-4">
                                    Keeps authenticated hospital staff and Patient Portal users
                                    signed in securely across page loads and refreshes expired
                                    session tokens.
                                </td>
                                <td className="py-2.5">Strictly Necessary</td>
                            </tr>
                            <tr>
                                <td className="py-2.5 pr-4 font-medium text-white">
                                    Active Workspace Preference
                                </td>
                                <td className="py-2.5 pr-4">
                                    <code className="text-teal-300">dp_active_clinic_id</code>{' '}
                                    cookie
                                </td>
                                <td className="py-2.5 pr-4">
                                    Remembers the selected hospital workspace for visiting doctors
                                    belonging to multiple hospitals.
                                </td>
                                <td className="py-2.5">Functional</td>
                            </tr>
                            <tr>
                                <td className="py-2.5 pr-4 font-medium text-white">
                                    Theme Preference
                                </td>
                                <td className="py-2.5 pr-4">
                                    <code className="text-teal-300">theme</code> (localStorage via
                                    next-themes)
                                </td>
                                <td className="py-2.5 pr-4">
                                    Remembers your chosen appearance (light, dark, or system theme).
                                </td>
                                <td className="py-2.5">Functional</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </InfoSectionCard>

            <InfoSectionCard id="no-ads" title="3. No Advertising or Cross-Site Tracking">
                <p>
                    {APP_BRAND.name} does <strong>not</strong> use third-party advertising cookies,
                    retargeting pixels, behavioral profiling cookies, or social media tracking
                    beacons. We do not sell cookie or browsing data to any third party.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="telemetry" title="4. Performance Telemetry">
                <p>
                    The application includes Vercel Speed Insights to measure anonymized page-load
                    and Core Web Vitals performance so we can keep hospital workflows fast. Speed
                    Insights does not store patient health information or clinical form contents.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="managing" title="5. Managing Cookies in Your Browser">
                <p>
                    You can inspect, block, or delete cookies at any time using your browser&apos;s
                    privacy settings. Please note that disabling strictly necessary Supabase
                    authentication cookies will prevent you from signing in to your hospital
                    dashboard or the Patient Portal.
                </p>
                <p>
                    Public information pages (including Privacy Policy, Terms &amp; Conditions,
                    User Guide, Security, Medical Disclaimer, and Support) as well as public
                    booking/verification pages remain readable without signing in.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="contact" title="6. Updates & Contact">
                <p>
                    We may update this Cookie Policy if our authentication or telemetry technologies
                    change. For questions, review our{' '}
                    <Link href="/privacy" className="text-teal-300 hover:underline">
                        Privacy Policy
                    </Link>{' '}
                    or email{' '}
                    <a
                        href={`mailto:${APP_LEGAL.contactEmail}`}
                        className="text-teal-300 hover:underline"
                    >
                        {APP_LEGAL.contactEmail}
                    </a>
                    .
                </p>
            </InfoSectionCard>
        </PublicInfoShell>
    )
}
