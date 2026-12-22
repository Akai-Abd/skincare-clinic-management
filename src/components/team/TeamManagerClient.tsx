'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import { CLINIC_ROLES, ROLE_LABELS } from '@/lib/auth/permissions'
import { inviteTeamMember, revokeInvitation, updateMemberRole } from '@/actions/team'
import { toast } from 'sonner'
import { Copy, Loader2, Trash2, UserPlus } from 'lucide-react'

interface MemberItem {
    id: string
    user_id: string
    role: string
    is_provider: boolean
    status: string
    specialty_keys: string[]
    doctorName?: string
    doctorEmail?: string
}

interface InviteItem {
    id: string
    email: string
    role: string
    expires_at: string
}

export function TeamManagerClient({
    members,
    invitations,
    currentUserRole,
    currentUserId,
}: {
    members: MemberItem[]
    invitations: InviteItem[]
    currentUserRole?: string
    currentUserId?: string
}) {
    const router = useRouter()
    const [email, setEmail] = useState('')
    const [role, setRole] = useState('doctor')
    const [loading, setLoading] = useState(false)
    const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(null)
    const [lastInviteLink, setLastInviteLink] = useState<string | null>(null)
    const isOwner = currentUserRole === 'clinic_owner'

    async function handleUpdateMember(
        member: MemberItem,
        nextRole: string,
        nextStatus: 'active' | 'suspended'
    ) {
        setUpdatingMemberId(member.id)
        try {
            const nextIsProvider =
                nextRole === 'doctor'
                    ? true
                    : nextRole === 'clinic_owner'
                      ? member.is_provider
                      : false
            const res = await updateMemberRole(
                member.id,
                nextRole,
                nextIsProvider,
                nextStatus
            )
            if (!res.success) {
                toast.error(res.error || 'Could not update member')
                return
            }
            toast.success('Team member updated')
            router.refresh()
        } finally {
            setUpdatingMemberId(null)
        }
    }

    async function handleInvite(e: React.FormEvent) {
        e.preventDefault()
        setLoading(true)
        try {
            const res = await inviteTeamMember({
                email,
                role: role as Exclude<(typeof CLINIC_ROLES)[number], 'clinic_owner'>,
                is_provider: role === 'doctor',
                specialty_keys: [],
            })
            if (!res.success) {
                toast.error(res.error || 'Could not create invite')
                return
            }
            const fullUrl =
                typeof window !== 'undefined' && res.invitePath
                    ? `${window.location.origin}${res.invitePath}`
                    : res.invitePath || ''
            setLastInviteLink(fullUrl)
            setEmail('')
            toast.success('Invitation link created!')
            router.refresh()
        } finally {
            setLoading(false)
        }
    }

    async function handleRevoke(id: string) {
        const res = await revokeInvitation(id)
        if (!res.success) toast.error(res.error || 'Failed to revoke')
        else {
            toast.success('Invitation revoked')
            router.refresh()
        }
    }

    return (
        <div className="space-y-6">
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-lg">
                        <UserPlus className="w-5 h-5 text-teal-400" /> Invite Staff or Visiting Doctor
                    </CardTitle>
                    <CardDescription>
                        Generate a single-use, 7-day expiring link scoped strictly to this hospital.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <form onSubmit={handleInvite} className="grid gap-3 md:grid-cols-[1fr_200px_auto] items-end">
                        <div className="space-y-1.5">
                            <Label htmlFor="invite-email">Email Address</Label>
                            <Input
                                id="invite-email"
                                type="email"
                                required
                                placeholder="colleague@hospital.com"
                                value={email}
                                onChange={e => setEmail(e.target.value)}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label>Role</Label>
                            <Select value={role} onValueChange={setRole}>
                                <SelectTrigger><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    {CLINIC_ROLES.filter(r => r !== 'clinic_owner').map(r => (
                                        <SelectItem key={r} value={r}>
                                            {ROLE_LABELS[r]}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <Button type="submit" disabled={loading}>
                            {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                            Create Invite Link
                        </Button>
                    </form>
                    {lastInviteLink && (
                        <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-teal-500/40 bg-teal-500/5 text-xs">
                            <span className="truncate font-mono">{lastInviteLink}</span>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={async () => {
                                    try {
                                        await navigator.clipboard.writeText(lastInviteLink)
                                        toast.success('Copied invite link')
                                    } catch {
                                        toast.error('Could not copy link — copy it manually')
                                    }
                                }}
                            >
                                <Copy className="w-3.5 h-3.5 mr-1" /> Copy
                            </Button>
                        </div>
                    )}
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle className="text-lg">Active Team ({members.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                    {members.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No additional team members yet.</p>
                    ) : (
                        members.map(m => (
                            <div key={m.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 rounded-lg border">
                                <div className="min-w-0">
                                    <p className="font-medium text-sm break-words">{m.doctorName || m.doctorEmail || m.user_id.slice(0, 8)}</p>
                                    <p className="text-xs text-muted-foreground break-words">
                                        {m.doctorEmail || 'Hospital Member'} • {m.is_provider ? 'Consulting Provider' : 'Support Staff'}
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                    {(isOwner || m.role !== 'clinic_owner') && m.user_id !== currentUserId ? (
                                        <>
                                            <Select
                                                value={m.role}
                                                disabled={updatingMemberId === m.id}
                                                onValueChange={nextRole =>
                                                    handleUpdateMember(
                                                        m,
                                                        nextRole,
                                                        m.status === 'suspended' ? 'suspended' : 'active'
                                                    )
                                                }
                                            >
                                                <SelectTrigger className="h-8 w-full sm:w-[150px] text-xs">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {CLINIC_ROLES.filter(r => isOwner || r !== 'clinic_owner').map(r => (
                                                        <SelectItem key={r} value={r}>
                                                            {ROLE_LABELS[r]}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-8 text-xs"
                                                disabled={updatingMemberId === m.id}
                                                onClick={() =>
                                                    handleUpdateMember(
                                                        m,
                                                        m.role,
                                                        m.status === 'active' ? 'suspended' : 'active'
                                                    )
                                                }
                                            >
                                                {m.status === 'active' ? 'Suspend' : 'Activate'}
                                            </Button>
                                        </>
                                    ) : (
                                        <Badge variant="secondary">
                                            {ROLE_LABELS[m.role as keyof typeof ROLE_LABELS] || m.role}
                                        </Badge>
                                    )}
                                    <Badge variant={m.status === 'active' ? 'default' : 'outline'}>
                                        {m.status}
                                    </Badge>
                                </div>
                            </div>
                        ))
                    )}
                </CardContent>
            </Card>

            {invitations.length > 0 && (
                <Card>
                    <CardHeader>
                        <CardTitle className="text-lg">Pending Invitations</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                        {invitations.map(inv => (
                            <div key={inv.id} className="flex items-center justify-between p-3 rounded-lg border">
                                <div>
                                    <p className="text-sm font-medium">{inv.email}</p>
                                    <p className="text-xs text-muted-foreground">
                                        Role: {ROLE_LABELS[inv.role as keyof typeof ROLE_LABELS] || inv.role} • Expires{' '}
                                        {new Date(inv.expires_at).toLocaleDateString()}
                                    </p>
                                </div>
                                <Button variant="ghost" size="icon" onClick={() => handleRevoke(inv.id)}>
                                    <Trash2 className="w-4 h-4 text-rose-500" />
                                </Button>
                            </div>
                        ))}
                    </CardContent>
                </Card>
            )}
        </div>
    )
}
