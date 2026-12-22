import type { Metadata } from 'next'
import Link from 'next/link'
import { InfoSectionCard, PublicInfoShell } from '@/components/public/PublicInfoShell'
import { APP_BRAND, APP_LEGAL } from '@/lib/brand'

export const metadata: Metadata = {
    title: 'Terms & Conditions',
    description:
        'Terms and conditions governing hospital, practitioner, and staff use of Doctor\'s Pro under Indian law.',
}

const SECTIONS = [
    { id: 'acceptance', title: 'Acceptance & Eligibility' },
    { id: 'hospital-compliance', title: 'Hospital & Practitioner Compliance' },
    { id: 'accounts-rbac', title: 'Accounts, Security & Staff Roles' },
    { id: 'acceptable-use', title: 'Acceptable Use' },
    { id: 'data-ownership', title: 'Data Ownership & Clinical Integrity' },
    { id: 'availability', title: 'Service Availability & Updates' },
    { id: 'ip', title: 'Intellectual Property' },
    { id: 'warranties', title: 'Disclaimers & Warranties' },
    { id: 'liability', title: 'Limitation of Liability & Indemnity' },
    { id: 'termination', title: 'Suspension, Termination & Export' },
    { id: 'governing-law', title: 'Governing Law & Jurisdiction' },
    { id: 'changes', title: 'Updates & Contact' },
] as const

export default function TermsPage() {
    return (
        <PublicInfoShell
            currentPath="/terms"
            badge="Legal · Terms"
            title="Terms & Conditions"
            subtitle={`These Terms & Conditions govern access to and use of ${APP_BRAND.name}, operated by ${APP_LEGAL.operatorName}, by hospitals, healthcare practitioners, staff members, and authorized patients in ${APP_LEGAL.jurisdiction}.`}
            sections={SECTIONS}
            showLegalNotice
        >
            <InfoSectionCard id="acceptance" title="1. Acceptance & Eligibility">
                <p>
                    By creating an account, accepting a staff invitation, accessing the Patient
                    Portal, or otherwise using {APP_BRAND.name}, you agree to be bound by these
                    Terms &amp; Conditions, our{' '}
                    <Link href="/privacy" className="text-teal-300 hover:underline">
                        Privacy Policy
                    </Link>
                    , our{' '}
                    <Link href="/disclaimer" className="text-teal-300 hover:underline">
                        Medical Disclaimer
                    </Link>
                    , and our{' '}
                    <Link href="/cookies" className="text-teal-300 hover:underline">
                        Cookie Policy
                    </Link>
                    .
                </p>
                <p>
                    Hospital workspaces may be created only by legally capable adults (18+) who are
                    authorized representatives of a hospital, clinic, polyclinic, or independent
                    medical practice.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="hospital-compliance" title="2. Hospital & Practitioner Compliance">
                <p>
                    Each hospital and licensed practitioner using {APP_BRAND.name} remains solely
                    responsible for complying with all applicable laws and regulatory standards in{' '}
                    {APP_LEGAL.jurisdiction}, including:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        The{' '}
                        <strong>Clinical Establishments (Registration and Regulation) Act, 2010</strong>{' '}
                        and applicable State Clinical Establishments Acts.
                    </li>
                    <li>
                        Valid registration and ethical conduct rules of the{' '}
                        <strong>National Medical Commission (NMC)</strong>, Dental Council, Pharmacy
                        Council, or applicable State Medical Council.
                    </li>
                    <li>
                        The <strong>Telemedicine Practice Guidelines</strong> (where remote
                        consultations or digital prescriptions are issued).
                    </li>
                    <li>
                        The <strong>Digital Personal Data Protection Act, 2023</strong> (obtaining
                        valid patient consent, providing notices, and retaining clinical records for
                        mandated statutory durations).
                    </li>
                    <li>
                        Applicable <strong>GST / tax invoicing</strong> and pharmaceutical dispensing
                        regulations.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="accounts-rbac" title="3. Accounts, Security & Staff Roles">
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        You must provide accurate registration details, verify your email address,
                        and keep your password confidential. Shared logins across multiple staff
                        members are prohibited.
                    </li>
                    <li>
                        Hospital Owners and Hospital Admins are responsible for assigning the least
                        privileged role across the 9 platform roles (Hospital Owner, Hospital Admin,
                        Doctor, Nurse, Medical Assistant, Receptionist, Pharmacist, Lab Technician,
                        Accountant) and promptly revoking access when staff leave or change duties.
                    </li>
                    <li>
                        Staff invitation links are expiring, single-use tokens and must be shared
                        only with the intended colleague.
                    </li>
                    <li>
                        Notify{' '}
                        <a
                            href={`mailto:${APP_LEGAL.contactEmail}`}
                            className="text-teal-300 hover:underline"
                        >
                            {APP_LEGAL.contactEmail}
                        </a>{' '}
                        immediately if you suspect unauthorized access to any account.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="acceptable-use" title="4. Acceptable Use">
                <p>You agree not to:</p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        Access, attempt to access, or interfere with another hospital&apos;s data or
                        bypass tenant isolation, Row Level Security, or role permissions.
                    </li>
                    <li>
                        Upload unlawful, fraudulent, defamatory, infringing, or malicious content
                        (including malware or scripts) into patient records or file storage.
                    </li>
                    <li>
                        Scrape, flood, or abuse public endpoints (online booking, consent signing,
                        or Rx verification) or attempt to circumvent rate limits.
                    </li>
                    <li>
                        Issue fraudulent prescriptions, alter clinical facts misleadingly, or
                        impersonate a licensed medical practitioner.
                    </li>
                    <li>
                        Reverse-engineer, resell, or redistribute the platform software except as
                        permitted under its applicable software license or written agreement.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="data-ownership" title="5. Data Ownership & Clinical Integrity">
                <p>
                    Hospitals (and, where applicable under law, patients) retain ownership of all
                    clinical, operational, and financial data entered into their workspace. You
                    grant {APP_BRAND.name} a limited, non-exclusive license to host, store, back up,
                    and process that data strictly to operate and support the platform.
                </p>
                <p>
                    To support medico-legal record integrity, <strong>signed encounters</strong>,{' '}
                    <strong>signed consent forms</strong>, and <strong>audit logs</strong> are
                    immutable/append-only. Clinical corrections after signing must be recorded via
                    timestamped addenda.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="availability" title="6. Service Availability & Updates">
                <p>
                    {APP_BRAND.name} strives to keep the platform reliable and available, but
                    temporary interruptions may occur due to scheduled maintenance, security
                    patches, or upstream cloud/network outages (such as hosting or database
                    providers).
                </p>
                <p>
                    Features may evolve, improve, or be deprecated over time. Hospitals should
                    maintain independent copies of critical tax/statutory documents and essential
                    clinical records where required by local hospital policy.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="ip" title="7. Intellectual Property">
                <p>
                    The {APP_BRAND.name} name, branding, user interface design, specialty pack
                    definitions, documentation, and underlying platform architecture belong to{' '}
                    {APP_LEGAL.operatorName} and contributors, subject to any applicable open-source
                    license notices included with the software repository. Nothing in these Terms
                    transfers ownership of platform trademarks or source rights beyond your
                    authorized use.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="warranties" title="8. Disclaimers & Warranties">
                <p>
                    {APP_BRAND.name} is provided on an &ldquo;as is&rdquo; and &ldquo;as
                    available&rdquo; basis without warranties of any kind, whether express or
                    implied, including merchantability, fitness for a particular clinical purpose,
                    or uninterrupted error-free operation. Automated clinical aids (such as
                    allergy cross-reactivity alerts, BMI, pregnancy dates, or screening scores) are
                    supplementary tools and do not replace professional medical judgment.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="liability" title="9. Limitation of Liability & Indemnity">
                <p>
                    To the maximum extent permitted under applicable laws of{' '}
                    {APP_LEGAL.jurisdiction}, {APP_LEGAL.operatorName} shall not be liable for any
                    indirect, incidental, special, consequential, or punitive damages — including
                    clinical malpractice claims, loss of profits, or business interruption — arising
                    from use of or inability to use the platform.
                </p>
                <p>
                    You agree to indemnify and hold harmless {APP_LEGAL.operatorName} from third-party
                    claims, regulatory penalties, or losses resulting from your clinical decisions,
                    unlawful processing of patient data, breach of these Terms, or misuse of staff
                    credentials within your hospital workspace.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="termination" title="10. Suspension, Termination & Export">
                <p>
                    Access may be suspended or terminated if an account breaches these Terms, poses
                    a security risk to other hospitals, violates Indian law, or is subject to a
                    valid government/court order.
                </p>
                <p>
                    Hospital owners may export operational tables via CSV tools inside the platform
                    or request account closure and data deletion assistance by contacting{' '}
                    <a
                        href={`mailto:${APP_LEGAL.contactEmail}`}
                        className="text-teal-300 hover:underline"
                    >
                        {APP_LEGAL.contactEmail}
                    </a>
                    .
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="governing-law" title="11. Governing Law & Jurisdiction">
                <p>
                    These Terms &amp; Conditions are governed by and construed in accordance with
                    the laws of <strong>{APP_LEGAL.jurisdiction}</strong>, without regard to
                    conflict-of-law principles. Any disputes arising out of or relating to these
                    Terms or use of {APP_BRAND.name} shall be subject to the exclusive jurisdiction
                    of the competent courts in <strong>{APP_LEGAL.jurisdiction}</strong>.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="changes" title="12. Updates & Contact">
                <p>
                    We may revise these Terms periodically to reflect legal, clinical, or product
                    changes. The effective date and version appear at the top of this page.
                    Continued use after updates take effect constitutes acceptance of the revised
                    Terms.
                </p>
                <p>
                    Questions regarding these Terms may be sent to{' '}
                    <strong className="text-white">{APP_LEGAL.operatorName}</strong> at{' '}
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
