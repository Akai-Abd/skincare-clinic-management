import type { Metadata } from 'next'
import Link from 'next/link'
import { InfoSectionCard, PublicInfoShell } from '@/components/public/PublicInfoShell'
import { APP_BRAND, APP_LEGAL } from '@/lib/brand'

export const metadata: Metadata = {
    title: 'Medical Disclaimer',
    description:
        'Important clinical responsibility disclaimer, decision-support limitations, and non-emergency notice for Doctor\'s Pro.',
}

const SECTIONS = [
    { id: 'not-medical-advice', title: 'Not Medical Advice' },
    { id: 'practitioner-duty', title: 'Practitioner Responsibility' },
    { id: 'decision-support', title: 'Limits of Safety Checks & Calculators' },
    { id: 'emergencies', title: 'Not for Medical Emergencies' },
    { id: 'rx-verification', title: 'Prescription Verification & Patient Portal' },
    { id: 'external-tools', title: 'External Communication Links' },
    { id: 'contact', title: 'Questions & Reporting Issues' },
] as const

export default function MedicalDisclaimerPage() {
    return (
        <PublicInfoShell
            currentPath="/disclaimer"
            badge="Legal · Clinical Safety"
            title="Medical Disclaimer"
            subtitle={`Read this disclaimer carefully before using ${APP_BRAND.name} for clinical documentation, patient scheduling, or decision-support workflows in ${APP_LEGAL.jurisdiction}.`}
            sections={SECTIONS}
            showLegalNotice
        >
            <InfoSectionCard id="not-medical-advice" title="1. Not Medical Advice">
                <p>
                    {APP_BRAND.name} is{' '}
                    <strong>practice management and electronic health record software</strong>. It is{' '}
                    <strong>not medical advice</strong>, does not practice medicine, does not
                    diagnose or treat any condition, and does not create a doctor–patient
                    relationship between {APP_LEGAL.operatorName} and any patient.
                </p>
                <p>
                    All templates, specialty pack fields, consent examples, and aftercare messages
                    provided by the platform are generic starting templates only and must be
                    reviewed and adapted by a qualified practitioner before clinical use.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="practitioner-duty" title="2. Practitioner Responsibility">
                <p>
                    All clinical decisions — including history taking, physical examination,
                    differential diagnosis, medication selection, dosing, drug-interaction review,
                    procedure consent, referral timing, and follow-up instructions — remain the
                    sole legal and ethical responsibility of the treating, licensed healthcare
                    professional registered under applicable Indian law (e.g., NMC, DCI, or State
                    Medical Council regulations).
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="decision-support" title="3. Limits of Safety Checks & Calculators">
                <p>
                    {APP_BRAND.name} includes built-in safety and calculation aids designed to
                    support clinician workflows. You must independently verify every output:
                </p>
                <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                        <strong>Drug-Allergy Cross-Reactivity Checks:</strong> Automated allergy
                        checks cover selected common drug classes (such as Penicillin, Sulfa,
                        NSAIDs, Cephalosporins, Fluoroquinolones, Macrolides, Aspirin, and
                        Paracetamol) based solely on active allergies recorded in the patient&apos;s
                        chart. They are <strong>not exhaustive</strong> and do not replace full
                        pharmacological, renal/hepatic dosing, pregnancy, or drug–drug interaction
                        checks.
                    </li>
                    <li>
                        <strong>Clinical Calculators:</strong> Built-in calculators such as BMI,
                        Naegele&apos;s Rule (LMP to EDD/gestational age), and PHQ-9 / GAD-7 scoring
                        are informational aids only. Screening scores (including safety flags on
                        PHQ-9 Question 9) require immediate human clinical evaluation and must never
                        be treated as standalone diagnoses.
                    </li>
                    <li>
                        <strong>Double-Booking Checks:</strong> Scheduling overlap detection relies
                        on recorded appointment durations and statuses and does not guarantee
                        clinical staffing or room readiness.
                    </li>
                </ul>
            </InfoSectionCard>

            <InfoSectionCard id="emergencies" title="4. Not for Medical Emergencies">
                <p>
                    {APP_BRAND.name} — including online booking, remote consent forms, and the
                    Patient Portal — is <strong>not designed for medical emergencies</strong> or
                    real-time critical care monitoring. If you or a patient is experiencing a
                    life-threatening emergency in {APP_LEGAL.jurisdiction}, call local emergency
                    services immediately (dial <strong>112</strong> or <strong>108</strong>) or go
                    to the nearest hospital emergency department.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="rx-verification" title="5. Prescription Verification & Patient Portal">
                <p>
                    Public prescription verification (
                    <code className="text-teal-300">/rx/verify/[code]</code>) confirms whether a
                    prescription code exists in the platform without exposing private patient
                    details. Pharmacists and patients must still verify the printed or signed
                    prescription directly with the issuing hospital or doctor if anything appears
                    inconsistent or tampered with.
                </p>
                <p>
                    The Patient Portal provides read-only convenience copies of records shared by
                    the treating hospital. Contact the treating hospital directly for questions
                    about test results, medications, or care plans.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="external-tools" title="6. External Communication Links">
                <p>
                    WhatsApp click-to-chat reminder links open third-party software outside{' '}
                    {APP_BRAND.name}&apos;s control. Staff are responsible for verifying the
                    recipient&apos;s phone number, dial code, and message content before sending,
                    and for avoiding disclosure of unnecessary sensitive health information over
                    external messaging channels.
                </p>
            </InfoSectionCard>

            <InfoSectionCard id="contact" title="7. Questions & Reporting Issues">
                <p>
                    If you discover a bug affecting clinical calculation accuracy, allergy checks,
                    or record display, please report it immediately to{' '}
                    <a
                        href={`mailto:${APP_LEGAL.contactEmail}`}
                        className="text-teal-300 hover:underline"
                    >
                        {APP_LEGAL.contactEmail}
                    </a>
                    . For general platform usage guidance, see the{' '}
                    <Link href="/guide" className="text-teal-300 hover:underline">
                        User Guide
                    </Link>
                    .
                </p>
            </InfoSectionCard>
        </PublicInfoShell>
    )
}
