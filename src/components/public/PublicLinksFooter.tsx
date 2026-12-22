import Link from 'next/link'
import { APP_BRAND, APP_LEGAL } from '@/lib/brand'
import { PUBLIC_INFO_PAGES } from '@/lib/public-pages'
import { cn } from '@/lib/utils'

interface PublicLinksFooterProps {
    className?: string
}

export function PublicLinksFooter({ className }: PublicLinksFooterProps) {
    return (
        <footer className={cn('text-center space-y-2 px-2', className)}>
            <nav aria-label="Legal, security, and user guide links">
                <ul className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-xs text-gray-400">
                    {PUBLIC_INFO_PAGES.map((page, index) => (
                        <li key={page.href} className="inline-flex items-center gap-3">
                            {index > 0 && (
                                <span aria-hidden="true" className="text-gray-700">
                                    ·
                                </span>
                            )}
                            <Link
                                href={page.href}
                                className="hover:text-teal-300 transition-colors underline-offset-4 hover:underline"
                            >
                                {page.shortLabel}
                            </Link>
                        </li>
                    ))}
                </ul>
            </nav>
            <p className="text-[11px] text-gray-500">
                © {APP_LEGAL.effectiveDate.slice(0, 4)} {APP_BRAND.name} · {APP_LEGAL.operatorName}{' '}
                · {APP_LEGAL.jurisdiction}
            </p>
        </footer>
    )
}
