import { useEffect, useState } from 'react';
import { App, Button, Checkbox, Collapse, DatePicker, Divider, Drawer, Form, Input, InputNumber, Select, Space } from 'antd';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import type { Gender, Patient, PatientInput } from '../../shared/api/types';
import { normalizePhone } from '../../shared/ai/phone';
import { useCreatePatient, useLifeInsurances, useSites, useSpecializations, useUpdatePatient } from './hooks';
import { AllergyRedFlag } from './AllergyRedFlag';
import { DuplicatePhoneAlert } from './DuplicatePhoneAlert';
import { FieldLabel } from './AiFieldTag';
import { IntakePanel } from './IntakePanel';
import { GhostTextArea } from '../../shared/ui/GhostTextArea';
import type { IntakePatch } from './intake-apply';

export interface PatientFormValues {
  full_name: string;
  phone: string;
  date_of_birth: Dayjs | null;
  gender: Gender | null;
  id_number: string;
  address: string;
  province: string;
  health_insurance_number: string;
  life_insurance_code: string | null;
  site_code: string | null;
  branch_code: string | null;
  height_cm: number | null;
  weight_kg: number | null;
  allergies: string[];
  /** Tích = đã xác nhận "không dị ứng" → lưu `[]` (khác `null` = chưa ghi nhận). */
  no_allergy: boolean;
  chronic_conditions: string[];
  chief_complaint: string;
  active: boolean;
}

export const EMPTY_FORM: PatientFormValues = {
  full_name: '',
  phone: '',
  date_of_birth: null,
  gender: null,
  id_number: '',
  address: '',
  province: '',
  health_insurance_number: '',
  life_insurance_code: null,
  site_code: null,
  branch_code: null,
  height_cm: null,
  weight_kg: null,
  allergies: [],
  no_allergy: false,
  chronic_conditions: [],
  chief_complaint: '',
  active: true,
};

export function patientToForm(p: Patient): PatientFormValues {
  return {
    full_name: p.full_name,
    phone: p.phone,
    date_of_birth: p.date_of_birth ? dayjs(p.date_of_birth) : null,
    gender: p.gender,
    id_number: p.id_number ?? '',
    address: p.address ?? '',
    province: p.province ?? '',
    health_insurance_number: p.health_insurance_number ?? '',
    life_insurance_code: p.life_insurance_code,
    site_code: p.site_code,
    branch_code: p.branch_code,
    height_cm: p.height_cm,
    weight_kg: p.weight_kg,
    allergies: p.allergies ?? [],
    no_allergy: Array.isArray(p.allergies) && p.allergies.length === 0,
    chronic_conditions: p.chronic_conditions ?? [],
    chief_complaint: p.chief_complaint ?? '',
    active: p.active,
  };
}

const orNull = (s: string): string | null => (s.trim() === '' ? null : s.trim());
const listOrNull = (a: string[]): string[] | null => {
  const clean = a.map((x) => x.trim()).filter(Boolean);
  return clean.length ? clean : null;
};

/** Form → dữ liệu lưu: chuỗi rỗng thành `null` (Null-First). */
export function formToInput(v: PatientFormValues): PatientInput {
  return {
    full_name: v.full_name.trim(),
    phone: normalizePhone(v.phone) ?? v.phone.trim(),
    date_of_birth: v.date_of_birth ? v.date_of_birth.format('YYYY-MM-DD') : null,
    gender: v.gender,
    id_number: orNull(v.id_number),
    address: orNull(v.address),
    province: orNull(v.province),
    health_insurance_number: orNull(v.health_insurance_number),
    life_insurance_code: v.life_insurance_code,
    site_code: v.site_code,
    branch_code: v.site_code ? v.branch_code : null,
    height_cm: v.height_cm,
    weight_kg: v.weight_kg,
    allergies: v.no_allergy ? [] : listOrNull(v.allergies),
    chronic_conditions: listOrNull(v.chronic_conditions),
    chief_complaint: orNull(v.chief_complaint),
    active: v.active,
  };
}

interface Props {
  open: boolean;
  /** `null` = Thêm hồ sơ; có giá trị = Sửa hồ sơ. */
  patient: Patient | null;
  onClose: () => void;
}

export function PatientDrawer({ open, patient, onClose }: Props) {
  const { message } = App.useApp();
  const [form] = Form.useForm<PatientFormValues>();
  const sites = useSites();
  const insurances = useLifeInsurances();
  const specs = useSpecializations();
  const create = useCreatePatient();
  const update = useUpdatePatient();
  const saving = create.isPending || update.isPending;
  const isEdit = patient !== null;

  useEffect(() => {
    if (open) form.setFieldsValue(patient ? patientToForm(patient) : EMPTY_FORM);
  }, [open, patient, form]);

  // Ô do AI điền (còn nhãn "AI" tới khi người dùng sửa tay). Reset mỗi lần mở Drawer.
  const [aiFields, setAiFields] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (open) setAiFields(new Set());
  }, [open, patient]);
  const lbl = (name: keyof PatientFormValues, text: string) => (
    <FieldLabel text={text} name={name} ai={aiFields.has(name)} />
  );

  const applyIntake = (r: IntakePatch) => {
    form.setFieldsValue(r.patch);
    setAiFields((prev) => new Set([...prev, ...r.aiFields]));
  };

  const siteCode = Form.useWatch('site_code', form);
  const noAllergy = Form.useWatch('no_allergy', form);
  const allergies = Form.useWatch('allergies', form);
  const phone = Form.useWatch('phone', form) ?? '';
  const branches = sites.data?.find((s) => s.code === siteCode)?.branches ?? [];

  const save = async () => {
    let values: PatientFormValues;
    try {
      values = await form.validateFields();
    } catch {
      return; // antd đã hiện lỗi dưới từng ô
    }
    const input = formToInput(values);
    try {
      if (patient) {
        const { active, ...rest } = input;
        await update.mutateAsync({ code: patient.code, patch: { ...rest, active: active ?? patient.active } });
        message.success('Đã lưu hồ sơ');
      } else {
        await create.mutateAsync(input);
        message.success('Đã thêm hồ sơ');
      }
      onClose();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Không lưu được hồ sơ');
    }
  };

  return (
    <Drawer
      title={isEdit ? 'Sửa hồ sơ' : 'Thêm hồ sơ'}
      open={open}
      onClose={onClose}
      size={640}
      footer={null}
      destroyOnHidden
      maskClosable={!saving}
      extra={
        <Space>
          <Button onClick={onClose} disabled={saving}>
            Hủy
          </Button>
          <Button type="primary" loading={saving} onClick={save} data-testid="save-patient">
            Lưu
          </Button>
        </Space>
      }
    >
      <AllergyRedFlag allergies={noAllergy ? [] : allergies} />
      <Collapse
        size="small"
        style={{ marginBottom: 16 }}
        defaultActiveKey={isEdit ? [] : ['ai']}
        items={[
          {
            key: 'ai',
            label: 'AI Nhập liệu nhanh',
            children: (
              <IntakePanel
                ctx={
                  specs.data && insurances.data
                    ? { insurances: insurances.data, specializations: specs.data }
                    : null
                }
                getValues={() => form.getFieldsValue(true) as PatientFormValues}
                onApply={applyIntake}
              />
            ),
          },
        ]}
      />
      <Form<PatientFormValues>
        form={form}
        layout="vertical"
        initialValues={EMPTY_FORM}
        requiredMark
        onValuesChange={(changed) =>
          setAiFields((prev) => {
            const keys = Object.keys(changed).map((k) => (k === 'no_allergy' ? 'allergies' : k)).filter((k) => prev.has(k));
            if (!keys.length) return prev;
            const next = new Set(prev);
            keys.forEach((k) => next.delete(k));
            return next;
          })
        }
      >
        <Divider titlePlacement="start" plain>
          Hành chính
        </Divider>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16 }}>
          <Form.Item name="full_name" label={lbl('full_name', 'Họ tên')} rules={[{ required: true, whitespace: true, message: 'Nhập họ tên' }]}>
            <Input />
          </Form.Item>
          <Form.Item
            name="phone"
            label={lbl('phone', 'Số điện thoại')}
            rules={[
              { required: true, message: 'Nhập số điện thoại' },
              {
                validator: (_, v: string) =>
                  !v || normalizePhone(v) ? Promise.resolve() : Promise.reject(new Error('Số điện thoại không hợp lệ (10 số, bắt đầu bằng 0)')),
              },
            ]}
          >
            <Input inputMode="tel" />
          </Form.Item>
          <Form.Item name="date_of_birth" label={lbl('date_of_birth', 'Ngày sinh')}>
            <DatePicker
              style={{ width: '100%' }}
              format="DD/MM/YYYY"
              placeholder="dd/mm/yyyy"
              disabledDate={(d) => d.isAfter(dayjs())}
            />
          </Form.Item>
          <Form.Item name="gender" label={lbl('gender', 'Giới tính')}>
            <Select
              allowClear
              placeholder="—"
              options={[
                { value: 'MALE', label: 'Nam' },
                { value: 'FEMALE', label: 'Nữ' },
                { value: 'OTHER', label: 'Khác' },
              ]}
            />
          </Form.Item>
          <Form.Item name="id_number" label={lbl('id_number', 'CCCD')}>
            <Input />
          </Form.Item>
          <Form.Item name="province" label={lbl('province', 'Tỉnh/Thành phố')}>
            <Input />
          </Form.Item>
        </div>
        <DuplicatePhoneAlert phone={phone} excludeCode={patient?.code} />
        <Form.Item name="address" label={lbl('address', 'Địa chỉ')}>
          <Input />
        </Form.Item>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16 }}>
          <Form.Item name="health_insurance_number" label={lbl('health_insurance_number', 'Mã thẻ BHYT')}>
            <Input />
          </Form.Item>
          <Form.Item name="life_insurance_code" label={lbl('life_insurance_code', 'Bảo hiểm nhân thọ')}>
            <Select
              allowClear
              placeholder="—"
              options={(insurances.data ?? []).map((i) => ({ value: i.code, label: i.name }))}
            />
          </Form.Item>
          <Form.Item name="site_code" label="CSYT">
            <Select
              allowClear
              placeholder="—"
              options={(sites.data ?? []).map((s) => ({ value: s.code, label: s.name }))}
              onChange={() => form.setFieldValue('branch_code', null)}
            />
          </Form.Item>
          <Form.Item name="branch_code" label="Chi nhánh">
            <Select
              allowClear
              placeholder={siteCode ? '—' : 'Chọn CSYT trước'}
              disabled={!siteCode}
              options={branches.map((b) => ({ value: b.code, label: b.name }))}
            />
          </Form.Item>
        </div>

        <Divider titlePlacement="start" plain>
          Sơ bộ lâm sàng
        </Divider>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16 }}>
          <Form.Item name="height_cm" label={lbl('height_cm', 'Chiều cao (cm)')}>
            <InputNumber style={{ width: '100%' }} min={1} max={300} placeholder="—" />
          </Form.Item>
          <Form.Item name="weight_kg" label={lbl('weight_kg', 'Cân nặng (kg)')}>
            <InputNumber style={{ width: '100%' }} min={1} max={500} placeholder="—" />
          </Form.Item>
        </div>
        <Form.Item name="chief_complaint" label={lbl('chief_complaint', 'Lý do khám')}>
          <GhostTextArea rows={2} />
        </Form.Item>
        <Form.Item label={lbl('allergies', 'Dị ứng')} style={{ marginBottom: 0 }}>
          <Form.Item name="allergies">
            <Select mode="tags" open={false} tokenSeparators={[',']} disabled={noAllergy} placeholder="Nhập rồi Enter (để trống = chưa ghi nhận)" />
          </Form.Item>
          <Form.Item name="no_allergy" valuePropName="checked">
            <Checkbox onChange={(e) => e.target.checked && form.setFieldValue('allergies', [])}>
              Đã xác nhận không dị ứng
            </Checkbox>
          </Form.Item>
        </Form.Item>
        <Form.Item name="chronic_conditions" label={lbl('chronic_conditions', 'Bệnh mạn tính')}>
          <Select mode="tags" open={false} tokenSeparators={[',']} placeholder="Nhập rồi Enter" />
        </Form.Item>
        {isEdit && (
          <Form.Item name="active" label="Trạng thái">
            <Select
              options={[
                { value: true, label: 'Đang hoạt động' },
                { value: false, label: 'Ngừng hoạt động' },
              ]}
            />
          </Form.Item>
        )}
      </Form>
    </Drawer>
  );
}
