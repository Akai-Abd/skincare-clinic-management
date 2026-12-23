export type Json =
    | string
    | number
    | boolean
    | null
    | { [key: string]: Json | undefined }
    | Json[]

export interface Clinic {
    id: string
    name: string
    slug?: string | null
    logo_url?: string | null
    address?: string | null
    city?: string | null
    state?: string | null
    postal_code?: string | null
    country_code: string
    phone?: string | null
    email?: string | null
    website?: string | null
    timezone: string
    locale: string
    currency: string
    default_dial_code: string
    tax_label: string
    tax_number?: string | null
    default_tax_percent: number
    enabled_specialties: string[]
    print_settings?: Json
    booking_settings?: Json
    feature_flags?: Json
    created_at?: string
    updated_at?: string
}

export interface ClinicMembership {
    id: string
    clinic_id: string
    user_id: string
    role: string
    is_provider: boolean
    specialty_keys: string[]
    status: 'invited' | 'active' | 'suspended'
    slot_duration_minutes?: number
    consultation_fee?: number
    working_hours?: Json
    created_at?: string
}

export interface Patient {
    id: string
    clinic_id?: string
    created_at?: string
    updated_at?: string
    full_name: string
    patient_code: string
    age?: number | string
    date_of_birth?: string
    gender?: string
    phone?: string
    email?: string
    address?: string
    address_street?: string
    address_city?: string
    profile_photo_url?: string
    status?: string
    blood_group?: string
    emergency_contact_name?: string
    emergency_contact_phone?: string
    skin_type?: string // Legacy dermatology field retained for backward compatibility
    specialty_profile?: Record<string, Json>
    medical_history?: string
    allergies?: string[] | string
}

export interface Medicine {
    id: string
    clinic_id?: string
    name: string
    generic_name?: string
    brand_name?: string
    description?: string
    category?: string
    form?: string
    strength?: string
    sku?: string
    batch_number?: string
    expiry_date?: string
    stock?: number
    unit_price?: number
    tax_rate?: number
    supplier?: string
    min_stock_alert?: number
    created_at?: string
}

export interface Appointment {
    id: string
    clinic_id?: string
    location_id?: string
    created_at?: string
    updated_at?: string
    appointment_date: string
    appointment_time: string
    type?: string
    status: string
    patient_id: string
    duration?: number
    notes?: string
    doctor_id?: string
    token_number?: number
    room_label?: string
    is_telehealth?: boolean
    meeting_url?: string
    patients?: Patient
}

export interface Encounter {
    id: string
    clinic_id: string
    patient_id: string
    doctor_id?: string
    appointment_id?: string
    specialty_key: string
    visit_type: string
    encounter_date: string
    chief_complaint?: string
    history_of_present_illness?: string
    subjective?: string
    objective?: string
    assessment?: string
    plan?: string
    confidential_notes?: string
    specialty_data?: Record<string, Json>
    status: 'draft' | 'in_progress' | 'signed' | 'amended' | 'cancelled'
    signed_at?: string
    follow_up_date?: string
    follow_up_instructions?: string
    created_at?: string
    patients?: Patient
}

export interface PatientVital {
    id: string
    clinic_id: string
    patient_id: string
    encounter_id?: string
    recorded_at: string
    systolic_bp?: number | null
    diastolic_bp?: number | null
    heart_rate?: number | null
    temperature_c?: number | null
    respiratory_rate?: number | null
    spo2?: number | null
    height_cm?: number | null
    weight_kg?: number | null
    bmi?: number | null
    blood_glucose_mg_dl?: number | null
    pain_score?: number | null
    head_circumference_cm?: number | null
    custom_metrics?: Record<string, Json>
}

export interface PatientAllergy {
    id: string
    clinic_id: string
    patient_id: string
    allergen: string
    category: 'drug' | 'food' | 'environmental' | 'latex' | 'other'
    severity: 'mild' | 'moderate' | 'severe' | 'life_threatening'
    reaction?: string
    status: 'active' | 'resolved' | 'entered_in_error'
}

export interface PatientCondition {
    id: string
    clinic_id: string
    patient_id: string
    code_system: 'ICD-10' | 'ICD-11' | 'SNOMED' | 'custom'
    code?: string
    label: string
    clinical_status: 'active' | 'remission' | 'resolved'
    is_chronic: boolean
    onset_date?: string
    notes?: string
}

export interface DiagnosticOrder {
    id: string
    clinic_id: string
    patient_id: string
    encounter_id?: string
    order_type: 'lab' | 'imaging' | 'pathology' | 'cardiology' | 'other'
    panel_name: string
    code?: string
    priority: 'routine' | 'urgent' | 'stat'
    status: 'ordered' | 'sample_collected' | 'resulted' | 'reviewed' | 'cancelled'
    notes?: string
    ordered_at: string
    patients?: Patient
}

export interface FollowUpRecall {
    id: string
    clinic_id: string
    patient_id: string
    doctor_id?: string
    reason: string
    due_date: string
    status: 'pending' | 'reminded' | 'booked' | 'completed' | 'dismissed'
    notes?: string
    patients?: Patient
}

export interface Invoice {
    id: string
    clinic_id?: string
    created_at: string
    invoice_number: string
    patient_id: string
    total: number
    subtotal?: number
    discount_percent?: number
    discount_amount?: number
    tax_percent?: number
    tax_amount?: number
    amount_paid?: number
    currency?: string
    status: string
    payment_status?: string
    payment_method?: string
    items?: InvoiceItem[] | Json
    patient?: Patient
}

export interface Treatment {
    id: string
    clinic_id?: string
    treatment_date: string
    treatment_name: string
    specialty_key?: string
    skin_concern?: string
    status: string
    patient_id: string
    notes?: string
    cost?: number
    session_number?: number
    current_session?: number
    total_sessions?: number
    patients?: Patient
}

export interface Doctor {
    id: string
    full_name: string
    specialization: string
    clinic_name: string
    clinic_address: string
    phone?: string
    email?: string
    clinic_logo_url?: string
    profile_photo_url?: string
    license_number?: string
    licensing_body?: string
    qualifications?: string
    primary_specialty?: string
    secondary_specialties?: string[]
    signature_url?: string
    default_clinic_id?: string
    print_settings?: Json
}

export interface AppointmentWithPatient extends Appointment {
    patients: Patient
}

export interface TreatmentWithPatient extends Treatment {
    patients: Patient
}

export interface InvoiceWithPatient extends Invoice {
    patient: Patient
}

export interface InvoiceItem {
    id: string
    invoice_id: string
    description: string
    code?: string
    quantity: number
    unit_price: number
    tax_rate?: number
    total: number
}

export interface Prescription {
    id: string
    clinic_id?: string
    created_at: string
    appointment_id?: string
    encounter_id?: string
    patient_id: string
    doctor_id: string
    notes?: string
    diagnosis_summary?: string
    follow_up_date?: string
    verification_code?: string
    medicines?: Medicine[] | Json
}

export interface PrescriptionTemplate {
    id: string
    clinic_id?: string
    doctor_id?: string
    specialty_key?: string
    template_name?: string
    skin_concern?: string
    concern?: string
    medicines?: Json
    created_at?: string
}

export interface TreatmentCatalogItem {
    id: string
    clinic_id?: string
    doctor_id?: string
    specialty_key?: string
    code?: string
    name?: string
    description?: string
    default_cost?: number
    tax_rate?: number
    duration_minutes?: number
    category?: string
    created_at?: string
}

export interface CommunicationLog {
    id: string
    clinic_id?: string
    patient_id?: string
    doctor_id?: string
    type?: string
    note?: string
    log_date?: string
    created_at?: string
    patients?: Patient
}

export interface TreatmentMedicine {
    id: string
    treatment_id?: string
    patient_id?: string
    medicine_name: string
    medicine_type?: string
    dosage?: string
    frequency?: string
    duration?: string
    timing?: string[]
    special_instructions?: string
    quantity?: string
    created_at?: string
}

export interface ConsentForm {
    id: string
    clinic_id?: string
    doctor_id?: string
    patient_id?: string
    treatment_id?: string
    form_type: string
    title: string
    content?: string
    status: string
    signed_at?: string
    signature_data?: string
    signature_storage_path?: string | null
    signature_url?: string | null
    signed_by_name?: string
    expires_at?: string
    created_at?: string
    patients?: Patient
    treatments?: Treatment
}
