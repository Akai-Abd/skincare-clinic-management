'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import { ALL_SPECIALTY_PACKS } from '@/lib/specialties/registry'
import {
    APP_BRAND,
    SUPPORTED_CURRENCIES,
    SUPPORTED_DIAL_CODES,
    SUPPORTED_LOCALES,
    SUPPORTED_TIMEZONES,
} from '@/lib/brand'
import { createClinicAndOnboard } from '@/actions/clinic'
import { isValidDialCode, normalizeDialCode } from '@/lib/whatsapp'
import { toast } from 'sonner'
import { ArrowLeft, ArrowRight, Check, Loader2, Stethoscope } from 'lucide-react'
import { cn } from '@/lib/utils'

const CURRENCY_TO_COUNTRY: Record<string, string> = {
    INR: 'IN',
    USD: 'US',
    EUR: 'IE',
    GBP: 'GB',
    AED: 'AE',
    SGD: 'SG',
    AUD: 'AU',
    CAD: 'CA',
}

const CUSTOM_DIAL_CODE_OPTION = '__other__'

const STEPS = [
    'Profile & Credentials',
    'Select Specialties',
    'Hospital & Region',
    'Review & Launch',
]

export default function OnboardingPage() {
    const router = useRouter()
    const [step, setStep] = useState(0)
    const [loading, setLoading] = useState(false)
    const [subscriptionQuery, setSubscriptionQuery] = useState('')

    useEffect(() => {
        const params = new URLSearchParams(window.location.search)
        const plan = params.get('plan')?.trim() || ''
        const coupon = params.get('coupon')?.trim() || ''
        const nextParams = new URLSearchParams()
        if (plan) nextParams.set('plan', plan)
        if (coupon) nextParams.set('coupon', coupon)
        const qs = nextParams.toString()
        if (qs) setSubscriptionQuery(`?${qs}`)
    }, [])

    const [fullName, setFullName] = useState('')
    const [qualifications, setQualifications] = useState('')
    const [licenseNumber, setLicenseNumber] = useState('')
    const [licensingBody, setLicensingBody] = useState('')

    const [selectedSpecialties, setSelectedSpecialties] = useState<string[]>(['general_medicine'])

    const [clinicName, setClinicName] = useState('')
    const [clinicAddress, setClinicAddress] = useState('')
    const [phone, setPhone] = useState('')
    const [currency, setCurrency] = useState<string>(APP_BRAND.defaultCurrency)
    const [timezone, setTimezone] = useState<string>(APP_BRAND.defaultTimeZone)
    const [locale, setLocale] = useState<string>(APP_BRAND.defaultLocale)
    const [dialCode, setDialCode] = useState<string>(APP_BRAND.defaultDialCode)
    const [isCustomDialCode, setIsCustomDialCode] = useState(false)
    const [taxLabel, setTaxLabel] = useState<string>(APP_BRAND.defaultTaxLabel)
    const [taxNumber, setTaxNumber] = useState('')
    const [seedStarterData, setSeedStarterData] = useState(true)

    function toggleSpecialty(key: string) {
        setSelectedSpecialties(prev => {
            if (prev.includes(key)) {
                return prev.length > 1 ? prev.filter(k => k !== key) : prev
            }
            return [...prev, key]
        })
    }

    async function handleLaunch() {
        setLoading(true)
        try {
            const res = await createClinicAndOnboard({
                full_name: fullName.trim() || 'Doctor',
                qualifications: qualifications.trim() || undefined,
                license_number: licenseNumber.trim() || undefined,
                licensing_body: licensingBody.trim() || undefined,
                clinic_name: clinicName.trim() || `${fullName.trim() || 'My'} Hospital`,
                clinic_address: clinicAddress.trim() || undefined,
                phone: phone.trim() || undefined,
                country_code: CURRENCY_TO_COUNTRY[currency] || APP_BRAND.defaultCountryCode,
                timezone,
                locale,
                currency,
                default_dial_code: dialCode,
                tax_label: taxLabel,
                tax_number: taxNumber.trim() || undefined,
                enabled_specialties: selectedSpecialties,
                seed_starter_data: seedStarterData,
            })
            if (!res.success) {
                toast.error(res.error || 'Setup failed')
                return
            }
            toast.success(`Welcome to ${APP_BRAND.name}! Your hospital workspace is ready.`)
            router.push(subscriptionQuery ? `/settings/subscription${subscriptionQuery}` : '/dashboard')
            router.refresh()
        } catch {
            toast.error('Unexpected error during setup')
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="min-h-dvh bg-background py-6 sm:py-10 px-3 sm:px-4">
            <div className="max-w-4xl mx-auto space-y-6">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-blue-600 flex items-center justify-center text-white">
                        <Stethoscope className="w-5 h-5" />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight">{APP_BRAND.name} Setup</h1>
                        <p className="text-sm text-muted-foreground">
                            Configure your specialty-tailored workspace in under 2 minutes.
                        </p>
                    </div>
                </div>

                {/* Progress Stepper */}
                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-4 gap-2">
                    {STEPS.map((label, idx) => (
                        <button
                            key={label}
                            type="button"
                            onClick={() => idx < step && setStep(idx)}
                            className={cn(
                                'flex items-center gap-2 p-2.5 rounded-lg border text-xs font-medium transition-colors text-left',
                                idx === step
                                    ? 'border-teal-500 bg-teal-500/10 text-teal-400'
                                    : idx < step
                                        ? 'border-emerald-500/40 bg-emerald-500/5 text-foreground'
                                        : 'border-border text-muted-foreground'
                            )}
                        >
                            <span
                                className={cn(
                                    'w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0',
                                    idx < step
                                        ? 'bg-emerald-500 text-white'
                                        : idx === step
                                            ? 'bg-teal-500 text-black'
                                            : 'bg-muted'
                                )}
                            >
                                {idx < step ? <Check className="w-3 h-3" /> : idx + 1}
                            </span>
                            <span className="truncate">{label}</span>
                        </button>
                    ))}
                </div>

                <Card>
                    <CardHeader>
                        <CardTitle>{STEPS[step]}</CardTitle>
                        <CardDescription>
                            {step === 0 && 'Add your professional details for prescriptions and certificates.'}
                            {step === 1 && 'Select one or more specialties. Multi-specialty hospitals can enable several packs together.'}
                            {step === 2 && 'Defaults are set for India / INR (IST, GST, +91) and can be customized for any country.'}
                            {step === 3 && 'Confirm your setup and optionally seed ready-to-use templates.'}
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-6">
                        {step === 0 && (
                            <div className="grid gap-4 md:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="onb-name">Full Name *</Label>
                                    <Input
                                        id="onb-name"
                                        placeholder="Dr. Aarav Mehta"
                                        value={fullName}
                                        onChange={e => setFullName(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="onb-qual">Qualifications</Label>
                                    <Input
                                        id="onb-qual"
                                        placeholder="MBBS, MD / BDS / MS"
                                        value={qualifications}
                                        onChange={e => setQualifications(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="onb-lic">Registration / License No.</Label>
                                    <Input
                                        id="onb-lic"
                                        placeholder="e.g. NMC-123456"
                                        value={licenseNumber}
                                        onChange={e => setLicenseNumber(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="onb-body">Medical Council / Licensing Body</Label>
                                    <Input
                                        id="onb-body"
                                        placeholder="e.g. Maharashtra Medical Council"
                                        value={licensingBody}
                                        onChange={e => setLicensingBody(e.target.value)}
                                    />
                                </div>
                            </div>
                        )}

                        {step === 1 && (
                            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                {ALL_SPECIALTY_PACKS.map(pack => {
                                    const active = selectedSpecialties.includes(pack.key)
                                    return (
                                        <button
                                            key={pack.key}
                                            type="button"
                                            onClick={() => toggleSpecialty(pack.key)}
                                            className={cn(
                                                'p-3.5 rounded-xl border text-left transition-all flex flex-col gap-1.5',
                                                active
                                                    ? 'border-teal-500 bg-teal-500/10 ring-1 ring-teal-500/40'
                                                    : 'border-border hover:border-teal-500/40'
                                            )}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="font-semibold text-sm">{pack.shortLabel}</span>
                                                {active && <Check className="w-4 h-4 text-teal-400 shrink-0" />}
                                            </div>
                                            <p className="text-xs text-muted-foreground line-clamp-2">
                                                {pack.description}
                                            </p>
                                            {pack.widgetKeys.length > 0 && (
                                                <Badge variant="secondary" className="w-fit text-[10px] mt-1">
                                                    Interactive Chart
                                                </Badge>
                                            )}
                                        </button>
                                    )
                                })}
                            </div>
                        )}

                        {step === 2 && (
                            <div className="grid gap-4 md:grid-cols-2">
                                <div className="space-y-2 md:col-span-2">
                                    <Label htmlFor="onb-clinic">Hospital / Practice Name *</Label>
                                    <Input
                                        id="onb-clinic"
                                        placeholder="City Health Polyclinic"
                                        value={clinicName}
                                        onChange={e => setClinicName(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-2 md:col-span-2">
                                    <Label htmlFor="onb-addr">Address</Label>
                                    <Textarea
                                        id="onb-addr"
                                        placeholder="Hospital street, city, PIN code"
                                        value={clinicAddress}
                                        onChange={e => setClinicAddress(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="onb-phone">Hospital Phone</Label>
                                    <Input
                                        id="onb-phone"
                                        placeholder="+91 98765 43210"
                                        value={phone}
                                        onChange={e => setPhone(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="onb-dial">Default Country Code</Label>
                                    <Select
                                        value={isCustomDialCode ? CUSTOM_DIAL_CODE_OPTION : dialCode}
                                        onValueChange={val => {
                                            if (val === CUSTOM_DIAL_CODE_OPTION) {
                                                setIsCustomDialCode(true)
                                                setDialCode('')
                                            } else {
                                                setIsCustomDialCode(false)
                                                setDialCode(val)
                                            }
                                        }}
                                    >
                                        <SelectTrigger id={isCustomDialCode ? undefined : 'onb-dial'}>
                                            <SelectValue placeholder="Select country code" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {SUPPORTED_DIAL_CODES.map(d => (
                                                <SelectItem key={d.code} value={d.code}>{d.label}</SelectItem>
                                            ))}
                                            <SelectItem value={CUSTOM_DIAL_CODE_OPTION}>Other country code…</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    {isCustomDialCode && (
                                        <Input
                                            id="onb-dial"
                                            inputMode="numeric"
                                            autoComplete="tel-country-code"
                                            maxLength={5}
                                            placeholder="e.g. 60"
                                            value={dialCode}
                                            onChange={e => setDialCode(e.target.value)}
                                        />
                                    )}
                                    <p className="text-xs text-muted-foreground">
                                        Prefix used for 10-digit patient WhatsApp numbers (not your hospital phone).
                                    </p>
                                </div>
                                <div className="space-y-2">
                                    <Label>Currency</Label>
                                    <Select value={currency} onValueChange={setCurrency}>
                                        <SelectTrigger><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            {SUPPORTED_CURRENCIES.map(c => (
                                                <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2">
                                    <Label>Timezone</Label>
                                    <Select value={timezone} onValueChange={setTimezone}>
                                        <SelectTrigger><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            {SUPPORTED_TIMEZONES.map(tz => (
                                                <SelectItem key={tz.value} value={tz.value}>{tz.label}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-2">
                                    <Label>Locale</Label>
                                    <Select value={locale} onValueChange={setLocale}>
                                        <SelectTrigger><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            {SUPPORTED_LOCALES.map(l => (
                                                <SelectItem key={l.code} value={l.code}>{l.label}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                    <div className="space-y-2">
                                        <Label htmlFor="onb-tax">Tax Label</Label>
                                        <Input
                                            id="onb-tax"
                                            value={taxLabel}
                                            onChange={e => setTaxLabel(e.target.value)}
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="onb-taxno">GST / Tax ID</Label>
                                        <Input
                                            id="onb-taxno"
                                            placeholder="Optional"
                                            value={taxNumber}
                                            onChange={e => setTaxNumber(e.target.value)}
                                        />
                                    </div>
                                </div>
                            </div>
                        )}

                        {step === 3 && (
                            <div className="space-y-5">
                                <div className="rounded-xl border p-4 space-y-2 text-sm">
                                    <p><span className="text-muted-foreground">Doctor:</span> <strong>{fullName || 'Doctor'}</strong> {qualifications && `(${qualifications})`}</p>
                                    <p><span className="text-muted-foreground">Hospital:</span> <strong>{clinicName || 'My Hospital'}</strong></p>
                                    <p><span className="text-muted-foreground">Region:</span> {currency} • {timezone} • +{normalizeDialCode(dialCode) || APP_BRAND.defaultDialCode} • {taxLabel}</p>
                                    <div className="flex flex-wrap gap-1.5 pt-1">
                                        {selectedSpecialties.map(k => (
                                            <Badge key={k} variant="outline">
                                                {ALL_SPECIALTY_PACKS.find(p => p.key === k)?.shortLabel || k}
                                            </Badge>
                                        ))}
                                    </div>
                                </div>
                                <div className="flex items-center justify-between rounded-xl border p-4">
                                    <div>
                                        <p className="font-medium text-sm">Seed Starter Templates & Catalog</p>
                                        <p className="text-xs text-muted-foreground">
                                            Pre-fill consultation services, Rx templates, and consent forms for your selected specialties.
                                        </p>
                                    </div>
                                    <Switch checked={seedStarterData} onCheckedChange={setSeedStarterData} />
                                </div>
                            </div>
                        )}

                        <div className="flex justify-between pt-4 border-t">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setStep(s => Math.max(0, s - 1))}
                                disabled={step === 0 || loading}
                            >
                                <ArrowLeft className="w-4 h-4 mr-2" /> Back
                            </Button>
                            {step < STEPS.length - 1 ? (
                                <Button
                                    type="button"
                                    onClick={() => {
                                        if (step === 0 && fullName.trim().length < 2) {
                                            toast.error('Please enter your full name')
                                            return
                                        }
                                        if (step === 2) {
                                            if (clinicName.trim().length < 2) {
                                                toast.error('Please enter your hospital name')
                                                return
                                            }
                                            if (!isValidDialCode(dialCode)) {
                                                toast.error('Please enter a valid country dial code (1–5 digits, e.g. 91)')
                                                return
                                            }
                                        }
                                        setStep(s => s + 1)
                                    }}
                                >
                                    Next <ArrowRight className="w-4 h-4 ml-2" />
                                </Button>
                            ) : (
                                <Button type="button" onClick={handleLaunch} disabled={loading}>
                                    {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                                    Launch My Hospital
                                </Button>
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    )
}
