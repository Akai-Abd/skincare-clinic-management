export const APP_BRAND = {
    name: process.env.NEXT_PUBLIC_APP_NAME || "Doctor's Pro",
    tagline: 'Global Multi-Specialty Clinical Platform',
    description:
        'Multi-specialty hospital and practice management system built for every doctor category.',
    defaultCountryCode: 'IN',
    defaultLocale: 'en-IN',
    defaultTimeZone: 'Asia/Kolkata',
    defaultCurrency: 'INR',
    defaultDialCode: '91',
    defaultTaxLabel: 'GST',
    defaultTaxPercent: 0,
} as const

export const APP_LEGAL = {
    operatorName: 'Abdurrahman',
    contactEmail: '313.abdurrahman@gmail.com',
    grievanceOfficerName: 'Abdurrahman',
    grievanceOfficerEmail: '313.abdurrahman@gmail.com',
    jurisdiction: 'India',
    effectiveDate: '2026-12-23',
    version: '1.0',
} as const

export const SUPPORTED_CURRENCIES = [
    { code: 'INR', label: 'INR (₹)', locale: 'en-IN' },
    { code: 'USD', label: 'USD ($)', locale: 'en-US' },
    { code: 'EUR', label: 'EUR (€)', locale: 'en-IE' },
    { code: 'GBP', label: 'GBP (£)', locale: 'en-GB' },
    { code: 'AED', label: 'AED', locale: 'en-AE' },
    { code: 'SGD', label: 'SGD (S$)', locale: 'en-SG' },
    { code: 'AUD', label: 'AUD (A$)', locale: 'en-AU' },
    { code: 'CAD', label: 'CAD (C$)', locale: 'en-CA' },
] as const

export const SUPPORTED_TIMEZONES = [
    { value: 'Asia/Kolkata', label: 'IST (Asia/Kolkata)' },
    { value: 'UTC', label: 'UTC' },
    { value: 'Asia/Dubai', label: 'GST (Asia/Dubai)' },
    { value: 'Asia/Singapore', label: 'SGT (Asia/Singapore)' },
    { value: 'Europe/London', label: 'GMT/BST (Europe/London)' },
    { value: 'Europe/Berlin', label: 'CET (Europe/Berlin)' },
    { value: 'America/New_York', label: 'EST/EDT (America/New_York)' },
    { value: 'America/Chicago', label: 'CST/CDT (America/Chicago)' },
    { value: 'America/Los_Angeles', label: 'PST/PDT (America/Los_Angeles)' },
    { value: 'Australia/Sydney', label: 'AEST (Australia/Sydney)' },
] as const

export const SUPPORTED_LOCALES = [
    { code: 'en-IN', label: 'English (India)', dir: 'ltr' },
    { code: 'en-US', label: 'English (US)', dir: 'ltr' },
    { code: 'en-GB', label: 'English (UK)', dir: 'ltr' },
    { code: 'hi-IN', label: 'हिन्दी (Hindi)', dir: 'ltr' },
    { code: 'es-ES', label: 'Español', dir: 'ltr' },
    { code: 'ar-AE', label: 'العربية (Arabic)', dir: 'rtl' },
] as const

export const SUPPORTED_DIAL_CODES = [
    { code: '91', label: '+91 (India)' },
    { code: '1', label: '+1 (US / Canada)' },
    { code: '44', label: '+44 (UK)' },
    { code: '971', label: '+971 (UAE)' },
    { code: '65', label: '+65 (Singapore)' },
    { code: '61', label: '+61 (Australia)' },
    { code: '49', label: '+49 (Germany)' },
    { code: '353', label: '+353 (Ireland)' },
    { code: '34', label: '+34 (Spain)' },
    { code: '966', label: '+966 (Saudi Arabia)' },
] as const
