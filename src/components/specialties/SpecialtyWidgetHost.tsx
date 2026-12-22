'use client'

import type { SpecialtyWidgetKey } from '@/lib/specialties/types'
import {
    DentalOdontogramWidget,
    DermatologyBodyMapWidget,
    GenericMetricCardWidget,
    MentalHealthScalesWidget,
    ObgynAntenatalWidget,
    OphthalmologyRefractionWidget,
} from './widgets/SpecialtyWidgets'

interface HostProps {
    widgetKeys: SpecialtyWidgetKey[]
    data: Record<string, unknown>
    onChange: (next: Record<string, unknown>) => void
    readOnly?: boolean
}

export function SpecialtyWidgetHost({ widgetKeys, data, onChange, readOnly }: HostProps) {
    if (widgetKeys.length === 0) return null

    return (
        <div className="space-y-4">
            {widgetKeys.map(key => {
                switch (key) {
                    case 'dental_odontogram':
                        return <DentalOdontogramWidget key={key} data={data} onChange={onChange} readOnly={readOnly} />
                    case 'dermatology_body_map':
                        return <DermatologyBodyMapWidget key={key} data={data} onChange={onChange} readOnly={readOnly} />
                    case 'obgyn_antenatal_tracker':
                        return <ObgynAntenatalWidget key={key} data={data} onChange={onChange} readOnly={readOnly} />
                    case 'ophthalmology_refraction':
                        return <OphthalmologyRefractionWidget key={key} data={data} onChange={onChange} readOnly={readOnly} />
                    case 'mental_health_scales':
                        return <MentalHealthScalesWidget key={key} data={data} onChange={onChange} readOnly={readOnly} />
                    case 'cardiology_risk_card':
                        return (
                            <GenericMetricCardWidget
                                key={key}
                                title="Cardiology Echo & Risk Metrics"
                                description="Structured cardiac metrics tracked per visit."
                                data={data}
                                onChange={onChange}
                                readOnly={readOnly}
                                fields={[
                                    { key: 'cardio_ef', label: 'LVEF (%)', placeholder: 'e.g. 55' },
                                    { key: 'cardio_nyha', label: 'NYHA Class', placeholder: 'I - IV' },
                                    { key: 'cardio_rhythm', label: 'Rhythm', placeholder: 'NSR / AFib' },
                                ]}
                            />
                        )
                    case 'pediatrics_growth_chart':
                        return (
                            <GenericMetricCardWidget
                                key={key}
                                title="Pediatrics Growth Metrics"
                                description="Weight, length/height, and head circumference tracking."
                                data={data}
                                onChange={onChange}
                                readOnly={readOnly}
                                fields={[
                                    { key: 'ped_weight_kg', label: 'Weight (kg)', placeholder: 'e.g. 8.4' },
                                    { key: 'ped_height_cm', label: 'Height/Length (cm)', placeholder: 'e.g. 72' },
                                    { key: 'ped_hc_cm', label: 'Head Circ (cm)', placeholder: 'e.g. 44' },
                                ]}
                            />
                        )
                    case 'pediatrics_immunizations':
                        return (
                            <GenericMetricCardWidget
                                key={key}
                                title="Immunization Due Note"
                                description="Quick vaccine tracking for this visit (full log stored in Immunizations)."
                                data={data}
                                onChange={onChange}
                                readOnly={readOnly}
                                fields={[
                                    { key: 'vax_given', label: 'Vaccine(s) Given', placeholder: 'e.g. DPT Booster 1' },
                                    { key: 'vax_batch', label: 'Batch No.', placeholder: 'Optional' },
                                    { key: 'vax_next_due', label: 'Next Due Date', placeholder: 'YYYY-MM-DD' },
                                ]}
                            />
                        )
                    case 'joint_rom_map':
                        return (
                            <GenericMetricCardWidget
                                key={key}
                                title="Joint & Range of Motion (ROM)"
                                description="Orthopedic & Physiotherapy mobility tracking."
                                data={data}
                                onChange={onChange}
                                readOnly={readOnly}
                                fields={[
                                    { key: 'rom_joint', label: 'Joint / Region', placeholder: 'Right Knee' },
                                    { key: 'rom_flexion', label: 'Flexion (°)', placeholder: '120' },
                                    { key: 'rom_extension', label: 'Extension (°)', placeholder: '0' },
                                ]}
                            />
                        )
                    case 'pulmonology_pft':
                        return (
                            <GenericMetricCardWidget
                                key={key}
                                title="Pulmonary Function (PFT / Spirometry)"
                                description="FEV1, FVC, and PEFR longitudinal measurements."
                                data={data}
                                onChange={onChange}
                                readOnly={readOnly}
                                fields={[
                                    { key: 'pft_fev1', label: 'FEV1 (% pred)', placeholder: '80' },
                                    { key: 'pft_ratio', label: 'FEV1/FVC (%)', placeholder: '75' },
                                    { key: 'pft_pefr', label: 'PEFR (L/min)', placeholder: '420' },
                                ]}
                            />
                        )
                    case 'nutrition_macro_card':
                        return (
                            <GenericMetricCardWidget
                                key={key}
                                title="Nutrition Composition & Macros"
                                description="Auto-computes BMI when height & weight are entered."
                                showBmi
                                data={data}
                                onChange={onChange}
                                readOnly={readOnly}
                                fields={[
                                    { key: 'height_cm', label: 'Height (cm)', placeholder: '170' },
                                    { key: 'weight_kg', label: 'Weight (kg)', placeholder: '68' },
                                    { key: 'macro_kcal', label: 'Target kcal/day', placeholder: '1800' },
                                ]}
                            />
                        )
                    case 'oncology_staging_card':
                        return (
                            <GenericMetricCardWidget
                                key={key}
                                title="Oncology Staging & Cycle"
                                description="TNM staging, ECOG status, and regimen cycle."
                                data={data}
                                onChange={onChange}
                                readOnly={readOnly}
                                fields={[
                                    { key: 'onc_tnm', label: 'TNM / Stage', placeholder: 'T2N1M0' },
                                    { key: 'onc_ecog', label: 'ECOG (0-4)', placeholder: '1' },
                                    { key: 'onc_cycle', label: 'Cycle #', placeholder: '3 / 6' },
                                ]}
                            />
                        )
                }
            })}
        </div>
    )
}
