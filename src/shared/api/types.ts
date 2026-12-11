export type Gender = 'MALE' | 'FEMALE' | 'OTHER';

/** Hồ sơ cá nhân. Giá trị thiếu luôn là `null`, không dùng chuỗi rỗng. */
export interface Patient {
  code: string;
  full_name: string;
  phone: string;
  date_of_birth: string | null; // YYYY-MM-DD
  gender: Gender | null;
  id_number: string | null; // CCCD
  address: string | null;
  province: string | null;
  health_insurance_number: string | null; // mã thẻ BHYT
  life_insurance_code: string | null;
  site_code: string | null;
  branch_code: string | null;
  height_cm: number | null;
  weight_kg: number | null;
  bmi: number | null;
  /** `null` = chưa ghi nhận; `[]` = đã xác nhận không dị ứng. */
  allergies: string[] | null;
  chronic_conditions: string[] | null;
  chief_complaint: string | null;
  is_main: boolean;
  active: boolean;
  created_at: string;
}

/** Dữ liệu tạo mới: `code`, `created_at` do hệ thống sinh; BMI tự tính. */
export type PatientInput = Omit<Patient, 'code' | 'created_at' | 'bmi' | 'active' | 'is_main'> &
  Partial<Pick<Patient, 'active' | 'is_main'>>;

export interface Branch {
  code: string;
  name: string;
  is_main: boolean;
}

export interface Site {
  code: string;
  name: string;
  site_type: 'HOSPITAL' | 'CLINIC' | 'INSURANCE';
  province: string;
  branches: Branch[];
}

export interface Specialization {
  code: string;
  name_vi: string;
}

export interface LifeInsurance {
  code: string;
  name: string;
  provider: string;
  type: string;
}

export interface ListParams {
  page: number;
  pageSize: number;
  /** Tìm theo họ tên, SĐT hoặc CCCD (không phân biệt dấu/hoa thường). */
  search?: string;
  site_code?: string;
  branch_code?: string;
  gender?: Gender;
  active?: boolean;
  has_insurance?: boolean;
  /** `true` = chỉ hồ sơ có ghi nhận dị ứng (mảng không rỗng). */
  has_allergy?: boolean;
}

export interface ListResult<T> {
  rows: T[];
  /** Tổng số bản ghi sau lọc, trước phân trang. */
  total: number;
}
