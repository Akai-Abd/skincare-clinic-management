import { ALL_SPECIALTY_PACKS } from './specialties/registry.ts'
import { PRIMARY_SPECIALTY_PACKS } from './specialties/packs-primary.ts'
import type { SpecialtyWidgetKey } from './specialties/types.ts'
import {
    CLINIC_ROLES,
    PERMISSION_KEYS,
    ROLE_LABELS,
    ROLE_PERMISSIONS,
    type ClinicRole,
    type PermissionKey,
} from './auth/permissions.ts'
import { SUPPORTED_CURRENCIES } from './brand.ts'

export type SpecialtyTier = 'primary' | 'specialist'

export interface SpecialtySummary {
    key: string
    label: string
    shortLabel: string
    description: string
    iconName: string
    accentColor: string
    tier: SpecialtyTier
    widgetLabels: string[]
}

export interface RoleSummary {
    role: ClinicRole
    label: string
    permissionCount: number
    totalPermissions: number
    summary: string
    domains: string[]
}

export interface TrustMetric {
    value: string
    label: string
    detail: string
}

export interface WorkflowItem {
    id: string
    title: string
    route: string
    badge: string
    description: string
    highlights: string[]
    iconName: string
    accent: 'teal' | 'blue' | 'purple' | 'amber'
}

export interface PatientFlowStep {
    step: string
    title: string
    routeLabel: string
    description: string
    iconName: string
    href?: string
}

export interface SecurityPillar {
    title: string
    description: string
    iconName: string
}

export const WIDGET_LABELS: Record<SpecialtyWidgetKey, string> = {
    dermatology_body_map: 'Interactive Body Map',
    dental_odontogram: 'FDI 32-Tooth Odontogram',
    pediatrics_growth_chart: 'Growth Chart',
    pediatrics_immunizations: 'Immunization Tracker',
    obgyn_antenatal_tracker: 'LMP → EDD / GA Tracker',
    ophthalmology_refraction: 'OD/OS Refraction Grid',
    cardiology_risk_card: 'Cardiology Risk Card',
    mental_health_scales: 'Auto-Scored PHQ-9 & GAD-7',
    joint_rom_map: 'Joint ROM Map',
    pulmonology_pft: 'Pulmonary Function (PFT)',
    nutrition_macro_card: 'BMI & Macro Calculator',
    oncology_staging_card: 'TNM & ECOG Staging',
}

const PRIMARY_KEY_SET = new Set<string>(PRIMARY_SPECIALTY_PACKS.map(pack => pack.key))

const PERMISSION_DOMAIN_LABELS: Record<string, string> = {
    clinic: 'Hospital Settings',
    staff: 'Staff & Invites',
    patients: 'Patients',
    appointments: 'Appointments',
    queue: 'OP Queue',
    encounters: 'SOAP Encounters',
    vitals: 'Vitals',
    prescriptions: 'Prescriptions',
    orders: 'Lab & Imaging Orders',
    treatments: 'Procedures',
    inventory: 'Pharmacy Inventory',
    consents: 'Consent Forms',
    billing: 'Billing & Invoices',
    analytics: 'Analytics',
    audit: 'Audit Logs',
    catalog: 'Service Catalog',
    templates: 'Rx Templates',
    custom_forms: 'Custom Forms',
    portal: 'Patient Portal',
}

const ROLE_SUMMARIES: Record<ClinicRole, string> = {
    clinic_owner:
        'Full governance across hospital settings, branches, staff invitations, clinical care, billing, analytics, and audit logs.',
    clinic_admin:
        'Runs day-to-day operations, staff scheduling, catalogs, inventory, billing, analytics, and compliance reviews.',
    doctor:
        'Leads consultations, signs immutable SOAP encounters, manages confidential notes, issues atomic prescriptions, and orders diagnostics.',
    nurse:
        'Handles triage vitals, queue flow, procedure assistance, medication coordination, and clinical consent workflows.',
    medical_assistant:
        'Prepares patients, records vitals, updates intake details, and supports outpatient scheduling and room readiness.',
    receptionist:
        'Manages front-desk bookings, check-in tokens, patient registration, digital consents, and routine billing collection.',
    pharmacist:
        'Views issued prescriptions, verifies medicine dispensing safety, and manages pharmacy stock and low-stock alerts.',
    lab_tech:
        'Receives diagnostic orders, records structured lab or imaging results, and coordinates turnaround for providers.',
    accountant:
        'Tracks invoices, GST tax summaries, collections, receivables, and role-gated financial analytics without clinical clutter.',
}

function getPermissionDomains(permissions: ReadonlySet<PermissionKey>): string[] {
    const domains = new Set<string>()
    for (const permission of permissions) {
        const prefix = permission.split(':')[0]
        const label = PERMISSION_DOMAIN_LABELS[prefix]
        if (label) domains.add(label)
    }
    return Array.from(domains)
}

export function getSerializedSpecialtySummaries(): SpecialtySummary[] {
    return ALL_SPECIALTY_PACKS.map(pack => ({
        key: pack.key,
        label: pack.label,
        shortLabel: pack.shortLabel,
        description: pack.description,
        iconName: pack.iconName,
        accentColor: pack.accentColor,
        tier: PRIMARY_KEY_SET.has(pack.key) ? 'primary' : 'specialist',
        widgetLabels: pack.widgetKeys.map(key => WIDGET_LABELS[key]),
    }))
}

export function getRoleSummaries(): RoleSummary[] {
    return CLINIC_ROLES.map(role => {
        const perms = ROLE_PERMISSIONS[role]
        return {
            role,
            label: ROLE_LABELS[role],
            permissionCount: perms.size,
            totalPermissions: PERMISSION_KEYS.length,
            summary: ROLE_SUMMARIES[role],
            domains: getPermissionDomains(perms),
        }
    })
}

export const TRUST_METRICS: readonly TrustMetric[] = [
    {
        value: String(ALL_SPECIALTY_PACKS.length),
        label: 'Specialty Packs',
        detail: 'Primary care to specialist workflows',
    },
    {
        value: String(CLINIC_ROLES.length),
        label: 'Granular Staff Roles',
        detail: 'Hospital Owner to Accountant',
    },
    {
        value: String(PERMISSION_KEYS.length),
        label: 'RBAC Permissions',
        detail: 'Enforced in Server Actions & RLS',
    },
    {
        value: '45',
        label: 'RLS-Protected Tables',
        detail: 'Strict multi-tenant hospital isolation',
    },
    {
        value: String(SUPPORTED_CURRENCIES.length),
        label: 'Supported Currencies',
        detail: 'India / INR & GST default, globally ready',
    },
] as const

export const CORE_WORKFLOWS: readonly WorkflowItem[] = [
    {
        id: 'queue',
        title: 'Live OP Waiting Queue',
        route: '/queue',
        badge: 'Real-Time Operations',
        description:
            'Track every walk-in and booked patient across Scheduled, Checked In, In Consultation, and Completed with token-first flow control.',
        highlights: ['Zero double-booking overlap checks', 'Multi-doctor & branch switching'],
        iconName: 'ListOrdered',
        accent: 'teal',
    },
    {
        id: 'encounters',
        title: 'SOAP Encounters & Signed Records',
        route: '/encounters',
        badge: 'Immutable EHR',
        description:
            'Document structured Subjective, Objective, Assessment, and Plan notes with specialty widgets, hidden confidential notes, and tamper-resistant signed addenda.',
        highlights: ['Role-gated confidential provider notes', 'Timestamped addendum trail'],
        iconName: 'ClipboardCheck',
        accent: 'blue',
    },
    {
        id: 'safety',
        title: 'Fail-Closed Allergy Safety Engine',
        route: '/prescriptions/new',
        badge: 'Clinical Safety',
        description:
            'Automatic cross-reactivity checks across Penicillin, Sulfa, NSAID, Cephalosporin, Macrolide, Aspirin, and more before prescriptions or procedures are finalized.',
        highlights: ['Mandatory documented override reason', 'Atomic Rx issuance transaction'],
        iconName: 'ShieldAlert',
        accent: 'amber',
    },
    {
        id: 'billing',
        title: 'GST-Aware Billing & Analytics',
        route: '/billing',
        badge: 'Multi-Currency Finance',
        description:
            'Issue structured invoices with configurable GST or local taxes, track split payment readiness, and surface revenue insights strictly inside role-gated analytics.',
        highlights: ['Clean dashboard free of financial clutter', 'Formula-safe CSV exports'],
        iconName: 'Receipt',
        accent: 'purple',
    },
    {
        id: 'analytics',
        title: 'Role-Gated Executive Analytics',
        route: '/analytics',
        badge: 'Hospital Intelligence',
        description:
            'Give Hospital Owners, Admins, and Accountants clear visibility into collections, receivables, appointment completion, and no-show rates.',
        highlights: ['Hidden from non-financial staff roles', 'Built on tenant-scoped queries'],
        iconName: 'BarChart3',
        accent: 'blue',
    },
    {
        id: 'multi-hospital',
        title: 'Multi-Hospital Switching & Orders',
        route: '/orders',
        badge: 'Visiting Consultants',
        description:
            'Switch between multiple hospitals or branches in one click while keeping diagnostic orders, follow-up recalls, and patient photos strictly isolated per tenant.',
        highlights: ['4-step self-serve hospital onboarding', 'Private signed URL photo storage'],
        iconName: 'Building2',
        accent: 'teal',
    },
] as const

export const PATIENT_FLOW_STEPS: readonly PatientFlowStep[] = [
    {
        step: '01',
        title: 'Online Booking',
        routeLabel: '/book/[clinicSlug]',
        description:
            'Patients reserve verified slots online with timezone awareness, working-hours rules, and advisory locks that prevent double-booking.',
        iconName: 'CalendarCheck2',
    },
    {
        step: '02',
        title: 'Remote Digital Consent',
        routeLabel: '/consent/[token]',
        description:
            'Send single-use expiring signing links so patients review and digitally sign procedure consents before arriving at the hospital.',
        iconName: 'FileSignature',
    },
    {
        step: '03',
        title: 'Zero-PHI Rx Verification',
        routeLabel: '/rx/verify/[code]',
        description:
            'Pharmacies and patients confirm prescription authenticity using a verification code without exposing sensitive personal health details.',
        iconName: 'QrCode',
    },
    {
        step: '04',
        title: 'Passwordless Patient Portal',
        routeLabel: '/portal',
        description:
            'Read-only magic-link portal giving patients secure access to their appointments, prescriptions, lab results, and invoices.',
        iconName: 'UserCheck',
        href: '/portal',
    },
    {
        step: '05',
        title: 'WhatsApp Follow-Up Links',
        routeLabel: 'Click-to-Chat',
        description:
            'Zero-dependency aftercare and recall messages with validated country dial codes and specialty-neutral templates.',
        iconName: 'MessageCircle',
    },
] as const

export const SECURITY_PILLARS: readonly SecurityPillar[] = [
    {
        title: 'Multi-Tenant PostgreSQL RLS',
        description:
            'Strict Row Level Security isolates patients, encounters, invoices, and orders across 45 tables with cross-tenant foreign-key guards.',
        iconName: 'Database',
    },
    {
        title: 'Private PHI Storage & Signed URLs',
        description:
            'Patient photos, procedure media, and attachments live in private buckets served only through short-lived audited signed URLs.',
        iconName: 'Lock',
    },
    {
        title: 'Immutable Audit Trail',
        description:
            'Append-only audit_logs capture sensitive reads, uploads, signatures, and role updates with strict server-side authorization checks.',
        iconName: 'FileLock2',
    },
    {
        title: 'Honest Compliance Readiness',
        description:
            'Designed with Indian DPDP Act 2023 and IT Act 2000 safeguards, CSP/HSTS headers, and rate limiting. Formal regulatory certification depends on hospital-level legal review and vendor DPAs or BAAs.',
        iconName: 'ShieldCheck',
    },
] as const
