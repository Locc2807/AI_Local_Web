import { z } from 'zod';

/**
 * JSON Schema 2 luồng đưa cho WebLLM (XGrammar). Mọi trường đều cho phép null (Null-First)
 * và đều nằm trong `required` để model luôn xuất đủ khóa; giá trị thiếu = null.
 */
const nullable = (inner: object) => ({ anyOf: [inner, { type: 'null' }] });
const str = nullable({ type: 'string' });
const num = nullable({ type: 'number' });
const strArr = nullable({ type: 'array', items: { type: 'string' } });
const gender = nullable({ type: 'string', enum: ['MALE', 'FEMALE', 'OTHER'] });

const obj = (properties: Record<string, object>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

export const INTAKE_JSON_SCHEMA = obj({
  administrative: obj({
    full_name: str,
    phone: str,
    date_of_birth: str,
    gender,
    id_number: str,
    address: str,
    province: str,
    health_insurance_number: str,
    life_insurance_code: str,
  }),
  clinical_prescreening: obj({
    chief_complaint: str,
    symptoms: strArr,
    symptom_duration: str,
    allergies: strArr,
    chronic_conditions: strArr,
    current_medications: strArr,
    height_cm: num,
    weight_kg: num,
    suggested_specialization_code: str,
  }),
});

const s = z.string().nullable();
const sArr = z.array(z.string()).nullable();

export const IntakeZ = z.object({
  administrative: z.object({
    full_name: s,
    phone: s,
    date_of_birth: s,
    gender: z.enum(['MALE', 'FEMALE', 'OTHER']).nullable(),
    id_number: s,
    address: s,
    province: s,
    health_insurance_number: s,
    life_insurance_code: s,
  }),
  clinical_prescreening: z.object({
    chief_complaint: s,
    symptoms: sArr,
    symptom_duration: s,
    allergies: sArr,
    chronic_conditions: sArr,
    current_medications: sArr,
    height_cm: z.number().nullable(),
    weight_kg: z.number().nullable(),
    suggested_specialization_code: s,
  }),
});

export type Intake = z.infer<typeof IntakeZ>;

/** Bộ khung rỗng (tất cả null) — dùng làm ví dụ trong prompt và làm giá trị khởi tạo. */
export const EMPTY_INTAKE: Intake = {
  administrative: {
    full_name: null,
    phone: null,
    date_of_birth: null,
    gender: null,
    id_number: null,
    address: null,
    province: null,
    health_insurance_number: null,
    life_insurance_code: null,
  },
  clinical_prescreening: {
    chief_complaint: null,
    symptoms: null,
    symptom_duration: null,
    allergies: null,
    chronic_conditions: null,
    current_medications: null,
    height_cm: null,
    weight_kg: null,
    suggested_specialization_code: null,
  },
};
