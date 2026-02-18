'use client'

import { Bell, Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ModeToggle } from "@/components/ui/mode-toggle"

import { MobileSidebar } from './MobileSidebar'

export function Header() {
    return (
        <header className="flex items-center justify-between h-16 px-4 md:px-6 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 sticky top-0 z-50">
            <div className="flex items-center gap-4 w-full md:w-auto">
                <MobileSidebar />
                <div className="relative w-full md:w-96">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        type="search"
                        placeholder="Search patients..."
                        className="w-full pl-9 bg-muted/50 border-none focus-visible:ring-1"
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                const target = e.target as HTMLInputElement;
                                if (target.value) {
                                    window.location.href = `/patients?q=${encodeURIComponent(target.value)}`;
                                }
                            }
                        }}
                    />
                </div>
            </div>
            <div className="flex items-center gap-2 md:gap-4 ml-auto md:ml-0">
                <ModeToggle />
                <Button variant="ghost" size="icon" className="relative">
                    <Bell className="w-5 h-5" />
                    <span className="absolute top-2 right-2 w-2 h-2 bg-red-500 rounded-full" />
                </Button>
                <div className="flex items-center gap-3 pl-4 border-l">
                    <div className="text-right hidden md:block">
                        <p className="text-sm font-medium">Dr. RIYAZ</p>
                        <p className="text-xs text-muted-foreground">Dermatologist</p>
                    </div>
                    <Avatar className="h-8 w-8 md:h-12 md:w-12">
                        <AvatarImage src="/Dr.png" className="p-1 object-cover" />
                        <AvatarFallback>DR</AvatarFallback>
                    </Avatar>
                </div>
            </div>
        </header>
    )
}
