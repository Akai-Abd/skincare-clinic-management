import Link from 'next/link'
import { APP_BRAND, APP_LEGAL } from '@/lib/brand'
import { PUBLIC_INFO_PAGES } from '@/lib/public-pages'
import { cn } from '@/lib/utils'

interface PublicLinksFooterProps {
    className?: string
    hrefs?: readonly string[]
    ariaLabel?: string
}

export function PublicLinksFooter({
    className,
    hrefs,
    ariaLabel = 'Legal, security, and user guide links',
}: PublicLinksFooterProps) {
    const pages = hrefs
        ? PUBLIC_INFO_PAGES.filter((page) => hrefs.includes(page.href))
        : PUBLIC_INFO_PAGES

    return (
        <footer className={cn('text-center space-y-2 px-2', className)}>
            <nav aria-label={ariaLabel}>
                <ul className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-gray-400 sm:gap-x-3 sm:gap-y-1.5">
                    {pages.map((page, index) => (
                        <li key={page.href} className="inline-flex items-center sm:gap-3">
                            {index > 0 && (
                                <span aria-hidden="true" className="hidden text-gray-700 sm:inline">
                                    ·
                                </span>
                            )}
                            <Link
                                href={page.href}
                                className="inline-flex min-h-8 items-center px-1.5 py-1 transition-colors underline-offset-4 hover:text-teal-300 hover:underline sm:min-h-0 sm:px-0 sm:py-0"
                            >
                                {page.shortLabel}
                            </Link>
                        </li>
                    ))}
                </ul>
            </nav>
            <p className="text-[11px] leading-relaxed break-words text-gray-500">
                © {APP_LEGAL.effectiveDate.slice(0, 4)} {APP_BRAND.name} · {APP_LEGAL.operatorName}{' '}
                · {APP_LEGAL.jurisdiction}. All rights reserved.
            </p>
        </footer>
    )
}
