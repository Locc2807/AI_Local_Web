import { useEffect, useState } from 'react';
import { Button, Drawer, Form, Select, Space } from 'antd';
import type { Gender, Site } from '../../shared/api/types';

export interface PatientFilters {
  site_code?: string;
  branch_code?: string;
  gender?: Gender;
  active?: boolean;
  has_insurance?: boolean;
  has_allergy?: boolean;
}

/** Giá trị mặc định cũng là giá trị lọc: mặc định chỉ hiện hồ sơ đang hoạt động. */
export const DEFAULT_FILTERS: PatientFilters = { active: true };

export function countFilters(f: PatientFilters): number {
  return Object.values(f).filter((v) => v !== undefined).length;
}

const GENDER_OPTIONS = [
  { value: 'MALE', label: 'Nam' },
  { value: 'FEMALE', label: 'Nữ' },
  { value: 'OTHER', label: 'Khác' },
];
const ACTIVE_OPTIONS = [
  { value: true, label: 'Đang hoạt động' },
  { value: false, label: 'Ngừng hoạt động' },
];
const YES_NO = (yes: string, no: string) => [
  { value: true, label: yes },
  { value: false, label: no },
];

interface Props {
  open: boolean;
  value: PatientFilters;
  sites: Site[];
  onApply: (next: PatientFilters) => void;
  onClose: () => void;
}

export function FilterDrawer({ open, value, sites, onApply, onClose }: Props) {
  const [draft, setDraft] = useState<PatientFilters>(value);
  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);

  const set = (patch: PatientFilters) => setDraft((d) => ({ ...d, ...patch }));
  const branches = sites.find((s) => s.code === draft.site_code)?.branches ?? [];

  return (
    <Drawer
      title="Bộ lọc"
      open={open}
      onClose={onClose}
      size={380}
      footer={null}
      extra={
        <Space>
          <Button onClick={() => setDraft(DEFAULT_FILTERS)}>Đặt lại</Button>
          <Button
            type="primary"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
          >
            Áp dụng
          </Button>
        </Space>
      }
    >
      <Form layout="vertical">
        <Form.Item label="CSYT">
          <Select
            allowClear
            placeholder="Tất cả CSYT"
            value={draft.site_code}
            options={sites.map((s) => ({ value: s.code, label: s.name }))}
            onChange={(v: string | undefined) => set({ site_code: v, branch_code: undefined })}
          />
        </Form.Item>
        <Form.Item label="Chi nhánh">
          <Select
            allowClear
            placeholder={draft.site_code ? 'Tất cả chi nhánh' : 'Chọn CSYT trước'}
            disabled={!draft.site_code}
            value={draft.branch_code}
            options={branches.map((b) => ({ value: b.code, label: b.name }))}
            onChange={(v: string | undefined) => set({ branch_code: v })}
          />
        </Form.Item>
        <Form.Item label="Trạng thái">
          <Select
            allowClear
            placeholder="Tất cả"
            value={draft.active}
            options={ACTIVE_OPTIONS}
            onChange={(v: boolean | undefined) => set({ active: v })}
          />
        </Form.Item>
        <Form.Item label="Giới tính">
          <Select
            allowClear
            placeholder="Tất cả"
            value={draft.gender}
            options={GENDER_OPTIONS}
            onChange={(v: Gender | undefined) => set({ gender: v })}
          />
        </Form.Item>
        <Form.Item label="Bảo hiểm">
          <Select
            allowClear
            placeholder="Tất cả"
            value={draft.has_insurance}
            options={YES_NO('Có bảo hiểm', 'Chưa có bảo hiểm')}
            onChange={(v: boolean | undefined) => set({ has_insurance: v })}
          />
        </Form.Item>
        <Form.Item label="Dị ứng">
          <Select
            allowClear
            placeholder="Tất cả"
            value={draft.has_allergy}
            options={YES_NO('Có dị ứng', 'Không ghi nhận dị ứng')}
            onChange={(v: boolean | undefined) => set({ has_allergy: v })}
          />
        </Form.Item>
      </Form>
    </Drawer>
  );
}
