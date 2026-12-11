import dayjs from 'dayjs';
import type { Intake } from '../../shared/ai/schemas';
import type { PatientFormValues } from './PatientDrawer';

export interface IntakePatch {
  /** Giá trị sẽ đặt vào form (chỉ những ô AI có dữ liệu và đang trống). */
  patch: Partial<PatientFormValues>;
  /** Tên các ô được AI điền → gắn nhãn "AI". */
  aiFields: Array<keyof PatientFormValues>;
  /** Ô AI có dữ liệu nhưng bị bỏ qua vì người dùng đã nhập. */
  skipped: Array<keyof PatientFormValues>;
}

const blank = (v: unknown): boolean =>
  v === null || v === undefined || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

/**
 * Chuyển kết quả bóc tách thành patch cho form. Quy tắc:
 * - AI chỉ đề xuất: không ghi đè ô người dùng đã nhập;
 * - `null` từ AI = bỏ qua (Null-First), không điền mặc định;
 * - `allergies: []` (AI thấy văn bản nói rõ "không dị ứng") → tích "Đã xác nhận không dị ứng".
 */
export function intakeToFormPatch(intake: Intake, current: PatientFormValues): IntakePatch {
  const patch: Partial<PatientFormValues> = {};
  const aiFields: IntakePatch['aiFields'] = [];
  const skipped: IntakePatch['skipped'] = [];

  const put = <K extends keyof PatientFormValues>(key: K, value: PatientFormValues[K] | null | undefined) => {
    if (value === null || value === undefined || blank(value)) return;
    if (!blank(current[key]) && current[key] !== false) {
      skipped.push(key);
      return;
    }
    patch[key] = value;
    aiFields.push(key);
  };

  const a = intake.administrative;
  const c = intake.clinical_prescreening;
  put('full_name', a.full_name);
  put('phone', a.phone);
  if (a.date_of_birth) {
    const d = dayjs(a.date_of_birth, 'YYYY-MM-DD', true);
    if (d.isValid() && !d.isAfter(dayjs())) put('date_of_birth', d);
  }
  put('gender', a.gender);
  put('id_number', a.id_number);
  put('address', a.address);
  put('province', a.province);
  put('health_insurance_number', a.health_insurance_number);
  put('life_insurance_code', a.life_insurance_code);
  put('height_cm', c.height_cm !== null && c.height_cm > 0 ? c.height_cm : null);
  put('weight_kg', c.weight_kg !== null && c.weight_kg > 0 ? c.weight_kg : null);
  put('chief_complaint', c.chief_complaint);
  put('chronic_conditions', c.chronic_conditions);

  if (c.allergies !== null) {
    const hasInput = !blank(current.allergies) || current.no_allergy;
    if (hasInput) skipped.push('allergies');
    else if (c.allergies.length === 0) {
      patch.no_allergy = true;
      patch.allergies = [];
      aiFields.push('allergies');
    } else {
      patch.allergies = c.allergies;
      aiFields.push('allergies');
    }
  }
  return { patch, aiFields, skipped };
}

/** Phần lâm sàng không có ô trong form: chỉ hiển thị như gợi ý sơ bộ. */
export interface ClinicalNote {
  symptoms: string[] | null;
  symptom_duration: string | null;
  current_medications: string[] | null;
  suggested_specialization_code: string | null;
}

export function clinicalNoteOf(intake: Intake): ClinicalNote | null {
  const c = intake.clinical_prescreening;
  const note: ClinicalNote = {
    symptoms: c.symptoms,
    symptom_duration: c.symptom_duration,
    current_medications: c.current_medications,
    suggested_specialization_code: c.suggested_specialization_code,
  };
  const any = note.symptoms?.length || note.symptom_duration || note.current_medications?.length || note.suggested_specialization_code;
  return any ? note : null;
}
