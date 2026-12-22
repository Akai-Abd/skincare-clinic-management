import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { APP_BRAND } from "./brand"

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs))
}

const dateFormatterCache = new Map<string, Intl.DateTimeFormat>()
const timeFormatterCache = new Map<string, Intl.DateTimeFormat>()
const currencyFormatterCache = new Map<string, Intl.NumberFormat>()

function getSafeTimeZone(timeZone?: string): string {
    const candidate = timeZone?.trim() || APP_BRAND.defaultTimeZone
    try {
        Intl.DateTimeFormat(undefined, { timeZone: candidate })
        return candidate
    } catch {
        return APP_BRAND.defaultTimeZone
    }
}

/** Formats a Date as YYYY-MM-DD in the given clinic timezone (avoids UTC day drift). */
export function formatDateInTimeZone(date: Date = new Date(), timeZone?: string): string {
    const tz = getSafeTimeZone(timeZone)
    let fmt = dateFormatterCache.get(tz)
    if (!fmt) {
        fmt = new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        })
        dateFormatterCache.set(tz, fmt)
    }
    return fmt.format(date)
}

/** Formats a Date as localized HH:MM in the given clinic timezone. */
export function formatTimeInTimeZone(
    date: Date = new Date(),
    timeZone?: string,
    locale: string = APP_BRAND.defaultLocale
): string {
    const tz = getSafeTimeZone(timeZone)
    const key = `${locale}|${tz}`
    let fmt = timeFormatterCache.get(key)
    if (!fmt) {
        fmt = new Intl.DateTimeFormat(locale, {
            timeZone: tz,
            hour: '2-digit',
            minute: '2-digit',
        })
        timeFormatterCache.set(key, fmt)
    }
    return fmt.format(date)
}

/** Formats a Date as YYYY-MM-DD in Asia/Kolkata timezone (legacy alias). */
export function formatISTDate(date: Date = new Date()): string {
    return formatDateInTimeZone(date, 'Asia/Kolkata')
}

/** Formats a numeric monetary value using clinic currency & locale (defaults to INR / en-IN). */
export function formatCurrency(
    amount: number,
    currency: string = APP_BRAND.defaultCurrency,
    locale: string = APP_BRAND.defaultLocale
): string {
    const safeAmount = Number.isFinite(amount) ? amount : 0
    const safeCurrency = (currency || APP_BRAND.defaultCurrency).toUpperCase()
    const key = `${locale}|${safeCurrency}`
    let fmt = currencyFormatterCache.get(key)
    if (!fmt) {
        try {
            fmt = new Intl.NumberFormat(locale, {
                style: 'currency',
                currency: safeCurrency,
                maximumFractionDigits: 2,
            })
        } catch {
            fmt = new Intl.NumberFormat(APP_BRAND.defaultLocale, {
                style: 'currency',
                currency: APP_BRAND.defaultCurrency,
                maximumFractionDigits: 2,
            })
        }
        currencyFormatterCache.set(key, fmt)
    }
    return fmt.format(safeAmount)
}

export function getTimeZoneShortLabel(timeZone?: string): string {
    const tz = getSafeTimeZone(timeZone)
    if (tz === 'Asia/Kolkata') return 'IST'
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        timeZoneName: 'short',
    }).formatToParts(new Date())
    return parts.find(p => p.type === 'timeZoneName')?.value || tz
}

export function getInitials(name: string): string {
    return (
        name
            .replace(/^Dr\.?\s+/i, '')
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map(w => w[0]?.toUpperCase())
            .join('') || 'DR'
    )
}
