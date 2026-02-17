export type Json =
    | string
    | number
    | boolean
    | null
    | { [key: string]: Json | undefined }
    | Json[]

export interface Patient {
    id: string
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
    status?: string // 'Active', etc.
    skin_type?: string
    medical_history?: string
    allergies?: string[] | string // Can be array or comma separated string depending on implementation
}

export interface Medicine {
    id: string
    name: string
    description?: string
    category?: string
    stock?: number
    unit_price?: number
    created_at?: string
}

export interface Appointment {
    id: string
    created_at?: string
    updated_at?: string
    appointment_date: string
    appointment_time: string
    type?: string
    status: string // 'scheduled', 'completed', 'cancelled', 'no-show'
    patient_id: string
    duration?: number
    notes?: string
    doctor_id?: string
    patients?: Patient // Joined relations
}

export interface Invoice {
    id: string
    created_at: string
    invoice_number: string
    patient_id: string
    total: number
    status: string // 'paid', 'pending', 'cancelled'
    payment_status?: string
    payment_method?: string
    items?: InvoiceItem[] | Json // JSON or related table
    patient?: Patient // Joined relation
}

export interface Treatment {
    id: string
    treatment_date: string
    treatment_name: string
    skin_concern?: string
    status: string // 'Completed', 'Scheduled'
    patient_id: string
    notes?: string
    cost?: number
    patients?: Patient // Joined relation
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
    print_settings?: Json
}

// Helper types for Supabase join results if needed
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
    quantity: number
    unit_price: number
    total: number
}

export interface Prescription {
    id: string
    created_at: string
    appointment_id?: string
    patient_id: string
    doctor_id: string
    notes?: string
    medicines?: Medicine[] | Json // JSON or related table
}
