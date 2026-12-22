'use client'

import { useEffect, useRef, useState } from 'react'
import { Bell, Calendar, Syringe, X, Check, ChevronRight, Pill } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { format, parseISO, isToday, isTomorrow, formatDistanceToNow } from 'date-fns'
import Link from 'next/link'

interface Notification {
    id: string
    type: 'appointment' | 'treatment' | 'billing' | 'inventory'
    title: string
    subtitle: string
    time: string
    href: string
    read: boolean
    color: string
    icon: 'calendar' | 'syringe' | 'billing' | 'pill'
}

function NotificationIcon({ icon, color }: { icon: Notification['icon']; color: string }) {
    const cls = 'w-4 h-4'
    if (icon === 'calendar') return <Calendar className={cls} style={{ color }} />
    if (icon === 'syringe') return <Syringe className={cls} style={{ color }} />
    if (icon === 'pill') return <Pill className={cls} style={{ color }} />
    return <Bell className={cls} style={{ color }} />
}

export function NotificationDropdown() {
    const [open, setOpen] = useState(false)
    const [notifications, setNotifications] = useState<Notification[]>([])
    const [loading, setLoading] = useState(false)
    const [readIds, setReadIds] = useState<Set<string>>(new Set())
    const panelRef = useRef<HTMLDivElement>(null)
    const btnRef = useRef<HTMLButtonElement>(null)

    // Close on outside click and Escape key
    useEffect(() => {
        const handleClick = (e: MouseEvent) => {
            if (
                panelRef.current && !panelRef.current.contains(e.target as Node) &&
                btnRef.current && !btnRef.current.contains(e.target as Node)
            ) {
                setOpen(false)
            }
        }
        const handleKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setOpen(false)
        }
        document.addEventListener('mousedown', handleClick)
        document.addEventListener('keydown', handleKey)
        return () => {
            document.removeEventListener('mousedown', handleClick)
            document.removeEventListener('keydown', handleKey)
        }
    }, [])

    // Fetch notifications when opening
    useEffect(() => {
        if (!open) return
        const supabase = createClient()

        const today = new Date()
        const todayStr = format(today, 'yyyy-MM-dd')
        const tomorrowDate = new Date(today)
        tomorrowDate.setDate(today.getDate() + 1)
        const tomorrowStr = format(tomorrowDate, 'yyyy-MM-dd')

        Promise.all([
            // Upcoming appointments (today + tomorrow)
            supabase
                .from('appointments')
                .select('id, appointment_date, appointment_time, type, status, patients(full_name)')
                .in('appointment_date', [todayStr, tomorrowStr])
                .order('appointment_date', { ascending: true })
                .order('appointment_time', { ascending: true })
                .limit(4),
            // Recent treatments (last 3)
            supabase
                .from('treatments')
                .select('id, treatment_date, treatment_name, cost, patient:patients(full_name)')
                .order('treatment_date', { ascending: false })
                .limit(3),
            // Low stock medicines
            supabase
                .from('medicine_catalog')
                .select('id, name, stock, min_stock_alert')
                .limit(50),
        ]).then(([{ data: apts, error: aptErr }, { data: txs, error: txErr }, { data: meds, error: medErr }]) => {
            if (aptErr) console.error('Notification appointments fetch error:', aptErr)
            if (txErr) console.error('Notification treatments fetch error:', txErr)
            if (medErr) console.error('Notification medicines fetch error:', medErr)
            const items: Notification[] = []

            // Low-stock alerts first
            ;(meds || []).forEach(med => {
                const threshold = med.min_stock_alert ?? 10
                if ((med.stock ?? 0) <= threshold) {
                    items.push({
                        id: `med-${med.id}`,
                        type: 'inventory',
                        title: `Low Stock: ${med.name}`,
                        subtitle: `Only ${med.stock ?? 0} remaining in inventory (Threshold: ${threshold})`,
                        time: 'Low Stock',
                        href: '/medicines',
                        read: false,
                        color: '#f43f5e',
                        icon: 'pill',
                    })
                }
            })

            ;(apts || []).forEach(apt => {
                const dateStr = apt.appointment_date
                const when = isToday(parseISO(dateStr))
                    ? `Today ${apt.appointment_time ? apt.appointment_time.substring(0, 5) : ''}`
                    : isTomorrow(parseISO(dateStr))
                        ? `Tomorrow ${apt.appointment_time ? apt.appointment_time.substring(0, 5) : ''}`
                        : format(parseISO(dateStr), 'dd MMM')

                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const patientName = (apt as any).patients?.full_name || 'Patient'
                items.push({
                    id: `apt-${apt.id}`,
                    type: 'appointment',
                    title: `${patientName}`,
                    subtitle: `${apt.type || 'Appointment'} — ${when}`,
                    time: isToday(parseISO(dateStr)) ? 'Today' : 'Tomorrow',
                    href: '/appointments',
                    read: false,
                    color: '#3b82f6',
                    icon: 'calendar',
                })
            })

            ;(txs || []).forEach(tx => {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const patientName = (tx as any).patient?.full_name || 'Patient'
                items.push({
                    id: `tx-${tx.id}`,
                    type: 'treatment',
                    title: `${tx.treatment_name || 'Treatment'} recorded`,
                    subtitle: `${patientName} · ₹${(tx.cost || 0).toLocaleString('en-IN')}`,
                    time: tx.treatment_date ? formatDistanceToNow(parseISO(tx.treatment_date), { addSuffix: true }) : '',
                    href: '/treatments',
                    read: false,
                    color: '#8b5cf6',
                    icon: 'syringe',
                })
            })

            setNotifications(items)
            setLoading(false)
        })
    }, [open])

    const unreadCount = notifications.filter(n => !readIds.has(n.id)).length
    const displayCount = loading ? 0 : unreadCount

    const markAllRead = () => {
        setReadIds(new Set(notifications.map(n => n.id)))
    }

    const markRead = (id: string) => {
        setReadIds(prev => new Set([...prev, id]))
    }


    return (
        <div className="relative">
            {/* Bell button */}
            <button
                ref={btnRef}
                id="header-notifications"
                onClick={() => {
                    setOpen(prev => {
                        if (!prev) setLoading(true)
                        return !prev
                    })
                }}
                className="relative flex items-center justify-center w-9 h-9 rounded-xl bg-white/5 border border-white/8 hover:bg-white/10 hover:border-white/15 transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                aria-label="Notifications"
                aria-expanded={open}
                aria-haspopup="true"
            >
                <Bell className="w-4 h-4 text-muted-foreground" />
                {displayCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-rose-500 rounded-full text-[9px] font-bold text-white flex items-center justify-center shadow-[0_0_8px_rgba(244,63,94,0.7)] animate-[pulse-glow_2s_ease-in-out_infinite]">
                        {displayCount > 9 ? '9+' : displayCount}
                    </span>
                )}
            </button>

            {/* Dropdown panel */}
            {open && (
                <div
                    ref={panelRef}
                    role="menu"
                    aria-label="Notifications"
                    className="absolute right-0 top-[calc(100%+10px)] w-80 z-[200] rounded-2xl overflow-hidden shadow-2xl animate-scale-in"
                    style={{
                        background: 'rgba(10, 15, 35, 0.97)',
                        border: '1px solid rgba(255,255,255,0.10)',
                        backdropFilter: 'blur(24px)',
                        boxShadow: '0 24px 64px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.05)',
                    }}
                >
                    {/* Header */}
                    <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/8">
                        <div className="flex items-center gap-2">
                            <Bell className="w-4 h-4 text-teal-400" />
                            <span className="text-sm font-semibold text-foreground">Notifications</span>
                            {displayCount > 0 && (
                                <span className="text-[10px] font-bold bg-rose-500/20 text-rose-400 px-1.5 py-0.5 rounded-full">
                                    {displayCount} new
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-1">
                            {unreadCount > 0 && (
                                <button
                                    onClick={markAllRead}
                                    className="text-[10px] text-teal-400 hover:text-teal-300 flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-teal-500/10 transition-colors"
                                >
                                    <Check className="w-3 h-3" /> Mark all read
                                </button>
                            )}
                            <button
                                onClick={() => setOpen(false)}
                                className="w-6 h-6 flex items-center justify-center rounded-lg hover:bg-white/8 transition-colors text-muted-foreground hover:text-foreground"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </div>

                    {/* Body */}
                    <div className="max-h-[360px] overflow-y-auto">
                        {loading ? (
                            <div className="space-y-1 p-2">
                                {[1, 2, 3].map(i => (
                                    <div key={i} className="flex items-start gap-3 p-3 rounded-xl">
                                        <div className="w-8 h-8 rounded-lg bg-white/8 animate-pulse shrink-0" />
                                        <div className="flex-1 space-y-2">
                                            <div className="h-3 bg-white/8 rounded animate-pulse w-3/4" />
                                            <div className="h-2.5 bg-white/5 rounded animate-pulse w-1/2" />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : notifications.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
                                <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center mb-3">
                                    <Bell className="w-5 h-5 text-muted-foreground/40" />
                                </div>
                                <p className="text-sm font-medium text-muted-foreground">All caught up!</p>
                                <p className="text-xs text-muted-foreground/60 mt-1">No new notifications</p>
                            </div>
                        ) : (
                            <div className="p-2 space-y-0.5">
                                {notifications.map(notif => {
                                    const isRead = readIds.has(notif.id)
                                    return (
                                        <Link
                                            key={notif.id}
                                            href={notif.href}
                                            onClick={() => { markRead(notif.id); setOpen(false) }}
                                            className={`flex items-start gap-3 p-3 rounded-xl transition-all duration-150 group ${isRead ? 'opacity-50' : 'hover:bg-white/5'}`}
                                        >
                                            {/* Icon */}
                                            <div
                                                className="flex items-center justify-center w-8 h-8 rounded-lg shrink-0 mt-0.5"
                                                style={{ background: `${notif.color}18`, boxShadow: `0 0 0 1px ${notif.color}30` }}
                                            >
                                                <NotificationIcon icon={notif.icon} color={notif.color} />
                                            </div>

                                            {/* Text */}
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-start justify-between gap-2">
                                                    <p className="text-xs font-semibold text-foreground leading-snug truncate group-hover:text-teal-400 transition-colors">
                                                        {notif.title}
                                                    </p>
                                                    <span className="text-[10px] text-muted-foreground shrink-0 mt-0.5">{notif.time}</span>
                                                </div>
                                                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{notif.subtitle}</p>
                                            </div>

                                            {/* Unread dot */}
                                            {!isRead && (
                                                <span className="w-1.5 h-1.5 rounded-full bg-teal-400 shrink-0 mt-2 shadow-[0_0_4px_rgba(45,212,191,0.8)]" />
                                            )}
                                        </Link>
                                    )
                                })}
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    {notifications.length > 0 && (
                        <div className="border-t border-white/8 px-4 py-2.5">
                            <Link
                                href="/appointments"
                                onClick={() => setOpen(false)}
                                className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground hover:text-teal-400 transition-colors group"
                            >
                                View all appointments
                                <ChevronRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                            </Link>
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
