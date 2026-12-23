export interface PublicInfoPage {
    href: string
    label: string
    shortLabel: string
    description: string
    category: 'legal' | 'trust' | 'docs'
}

export const PUBLIC_INFO_PAGES: readonly PublicInfoPage[] = [
    {
        href: '/privacy',
        label: 'Privacy Policy',
        shortLabel: 'Privacy',
        description:
            'How Doctor\'s Pro collects, protects, stores, and processes hospital and patient personal data under Indian law.',
        category: 'legal',
    },
    {
        href: '/terms',
        label: 'Terms & Conditions',
        shortLabel: 'Terms',
        description:
            'Terms governing hospital, practitioner, and staff use of the Doctor\'s Pro platform under Indian jurisdiction.',
        category: 'legal',
    },
    {
        href: '/disclaimer',
        label: 'Medical Disclaimer',
        shortLabel: 'Disclaimer',
        description:
            'Scope of clinical decision-support tools, practitioner responsibility, and non-emergency usage notice.',
        category: 'legal',
    },
    {
        href: '/security',
        label: 'Security & Data Protection',
        shortLabel: 'Security',
        description:
            'Multi-tenant isolation, role-based access control, private storage, immutable audit logs, and compliance readiness.',
        category: 'trust',
    },
    {
        href: '/cookies',
        label: 'Cookie Policy',
        shortLabel: 'Cookies',
        description:
            'Strictly necessary authentication cookies, local theme preferences, and performance telemetry disclosure.',
        category: 'legal',
    },
    {
        href: '/pricing',
        label: 'Pricing & Plans',
        shortLabel: 'Pricing',
        description:
            'Transparent monthly, 6-month, and annual hospital subscription plans with clear GST breakdown and direct UPI payment support.',
        category: 'docs',
    },
    {
        href: '/faq',
        label: 'Frequently Asked Questions',
        shortLabel: 'FAQ',
        description:
            'Answers about onboarding, plans, UPI payments, subscription activation, license transfers, clinical workflows, and security.',
        category: 'docs',
    },
    {
        href: '/guide',
        label: 'User Guide',
        shortLabel: 'User Guide',
        description:
            'Step-by-step documentation for hospital setup, 9 staff roles, 20 specialty packs, encounters, Rx, billing, and patient flows.',
        category: 'docs',
    },
    {
        href: '/support',
        label: 'Support & Contact',
        shortLabel: 'Support',
        description:
            'Contact details, grievance redressal, password-reset help, onboarding checklist, and frequently asked questions.',
        category: 'docs',
    },
] as const

export const PUBLIC_INFO_PATHS: readonly string[] = PUBLIC_INFO_PAGES.map(page => page.href)

export function isPublicInfoPath(pathname: string): boolean {
    return PUBLIC_INFO_PATHS.some(path => pathname === path || pathname.startsWith(`${path}/`))
}
