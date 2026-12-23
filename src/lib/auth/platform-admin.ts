/**
 * Checks whether the given email matches an entry in a comma-separated
 * `PLATFORM_ADMIN_EMAILS` allowlist. Fails closed when either value is missing or blank.
 */
export function isPlatformAdminEmail(
    email: string | null | undefined,
    allowlistEnv: string | undefined,
): boolean {
    if (typeof email !== 'string' || typeof allowlistEnv !== 'string') {
        return false
    }

    const normalizedEmail = email.trim().toLowerCase()
    if (!normalizedEmail) {
        return false
    }

    const allowedEntries = allowlistEnv
        .split(',')
        .map((entry) => entry.trim().toLowerCase())
        .filter((entry) => entry.length > 0)

    if (allowedEntries.length === 0) {
        return false
    }

    return allowedEntries.includes(normalizedEmail)
}
