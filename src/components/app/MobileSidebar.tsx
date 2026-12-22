'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useRouter } from 'next/navigation'
import { cn } from '@/lib/utils'
import {
    Sheet,
    SheetContent,
    SheetTrigger,
    SheetHeader,
    SheetTitle,
    SheetDescription
} from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Menu, LogOut } from 'lucide-react'
import { sidebarItems } from './Sidebar'
import { getDefaultRouteForRole, isClinicRole } from '@/lib/auth/permissions'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import { VisuallyHidden } from 'radix-ui'

interface MobileSidebarProps {
    clinicName?: string
    clinicLogoUrl?: string | null
    role?: string
    enabledModules?: string[]
    permissions?: string[]
}

export function MobileSidebar({
    clinicName = "Doctor's Pro",
    clinicLogoUrl,
    role,
    enabledModules,
    permissions,
}: MobileSidebarProps) {
    const pathname = usePathname()
    const [open, setOpen] = useState(false)
    const router = useRouter()
    const supabase = createClient()
    const allowedModules = enabledModules ? new Set(enabledModules) : null
    const allowedPerms = permissions ? new Set(permissions) : null
    const canViewDashboard = !role || !isClinicRole(role) || getDefaultRouteForRole(role) === '/dashboard'
    const visibleItems = sidebarItems.filter(item => {
        if (item.href === '/dashboard' && !canViewDashboard) {
            return false
        }
        if (item.moduleKey && allowedModules && !allowedModules.has(item.moduleKey)) {
            return false
        }
        if (item.requiredPermission && allowedPerms && !allowedPerms.has(item.requiredPermission)) {
            return false
        }
        return true
    })

    const handleLogout = async () => {
        const { error } = await supabase.auth.signOut()
        if (error) {
            toast.error(error.message)
        } else {
            setOpen(false)
            router.push('/login')
        }
    }

    return (
        <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="md:hidden">
                    <Menu className="w-5 h-5" />
                    <span className="sr-only">Toggle menu</span>
                </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[300px] sm:w-[400px] p-0 flex flex-col">
                <SheetHeader className="p-6 border-b text-left">
                    <SheetTitle>
                        <VisuallyHidden.Root>{clinicName}</VisuallyHidden.Root>
                        <div className="flex items-center gap-3">
                            <div className="flex items-center justify-center w-10 h-10 rounded-lg overflow-hidden shadow-sm bg-white">
                                {clinicLogoUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={clinicLogoUrl} alt={`${clinicName} Logo`} className="w-10 h-10 object-contain" />
                                ) : (
                                    <Image
                                        src="/logo.png"
                                        alt={`${clinicName} Logo`}
                                        width={40}
                                        height={40}
                                        className="object-contain"
                                        priority
                                    />
                                )}
                            </div>
                            <div className="min-w-0">
                                <div className="text-xl font-bold bg-gradient-to-r from-teal-400 to-blue-500 bg-clip-text text-transparent leading-none truncate">
                                    {clinicName}
                                </div>
                                <p className="text-[10px] text-muted-foreground font-medium tracking-wider uppercase mt-1">
                                    Hospital Management
                                </p>
                            </div>
                        </div>
                    </SheetTitle>
                    <SheetDescription>
                        <VisuallyHidden.Root>Hospital Management System Navigation</VisuallyHidden.Root>
                    </SheetDescription>
                </SheetHeader>
                <nav className="flex-1 overflow-y-auto py-4">
                    <div className="flex flex-col space-y-1 px-2">
                        {visibleItems.map((item) => {
                            const Icon = item.icon
                            const isActive = pathname.startsWith(item.href)
                            return (
                                <Link
                                    key={item.href}
                                    href={item.href}
                                    onClick={() => setOpen(false)}
                                    className={cn(
                                        "flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors",
                                        isActive
                                            ? "bg-primary/10 text-primary"
                                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                    )}
                                >
                                    <Icon className="w-5 h-5" />
                                    {item.label}
                                </Link>
                            )
                        })}
                    </div>
                </nav>
                <div className="p-4 border-t mt-auto">
                    <Button
                        variant="ghost"
                        className="w-full justify-start text-red-500 hover:text-red-600 hover:bg-red-500/10"
                        onClick={handleLogout}
                    >
                        <LogOut className="w-5 h-5 mr-3" />
                        Logout
                    </Button>
                </div>
            </SheetContent>
        </Sheet>
    )
}
