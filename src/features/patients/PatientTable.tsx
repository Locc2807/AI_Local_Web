import { Table, Tag, Tooltip } from 'antd';
import type { TableProps } from 'antd';
import dayjs from 'dayjs';
import type { Gender, Patient, Site } from '../../shared/api/types';
import { fmtBodyMetric, fmtEmpty } from '../../shared/format';
import { EmptyState } from '../../shared/ui/EmptyState';

const GENDER_LABEL: Record<Gender, string> = { MALE: 'Nam', FEMALE: 'Nữ', OTHER: 'Khác' };

interface Props {
  rows: Patient[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  sites: Site[];
  onPageChange: (page: number, pageSize: number) => void;
  onRowClick: (p: Patient) => void;
}

// Không dùng scroll.x: cột chữ dài co lại bằng ellipsis để vừa 1440px.
export function PatientTable({
  rows,
  total,
  page,
  pageSize,
  loading,
  sites,
  onPageChange,
  onRowClick,
}: Props) {
  const siteName = (code: string | null) => sites.find((s) => s.code === code)?.name ?? null;
  const branchName = (p: Patient) =>
    sites.find((s) => s.code === p.site_code)?.branches.find((b) => b.code === p.branch_code)?.name ??
    null;

  const ellipsis = (text: string | null) => {
    const v = fmtEmpty(text);
    return (
      <Tooltip title={text ?? undefined}>
        <span>{v}</span>
      </Tooltip>
    );
  };

  const columns: TableProps<Patient>['columns'] = [
    { title: 'Mã', dataIndex: 'code', width: 80 },
    {
      title: 'Họ tên',
      dataIndex: 'full_name',
      width: 190,
      // Tên một dòng (ellipsis); thẻ nằm dòng dưới để không bị cắt mất.
      render: (_: string, p) => (
        <div>
          <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.full_name}>
            {p.full_name}
          </div>
          {(p.is_main || (p.allergies && p.allergies.length > 0)) && (
            <div style={{ marginTop: 2 }}>
              {p.is_main && <Tag color="blue">Chính</Tag>}
              {p.allergies && p.allergies.length > 0 && (
                <Tooltip title={`Dị ứng: ${p.allergies.join(', ')}`}>
                  <Tag color="red" data-testid="allergy-tag">
                    Dị ứng
                  </Tag>
                </Tooltip>
              )}
            </div>
          )}
        </div>
      ),
    },
    { title: 'SĐT', dataIndex: 'phone', width: 110 },
    {
      title: 'Ngày sinh',
      dataIndex: 'date_of_birth',
      width: 100,
      render: (v: string | null) => (v ? dayjs(v).format('DD/MM/YYYY') : '—'),
    },
    {
      title: 'Giới tính',
      dataIndex: 'gender',
      width: 80,
      render: (v: Gender | null) => fmtEmpty(v ? GENDER_LABEL[v] : null),
    },
    { title: 'CSYT', ellipsis: true, render: (_: unknown, p) => ellipsis(siteName(p.site_code)) },
    { title: 'Chi nhánh', ellipsis: true, render: (_: unknown, p) => ellipsis(branchName(p)) },
    {
      title: 'Cao',
      dataIndex: 'height_cm',
      width: 78,
      render: (v: number | null) => fmtBodyMetric(v, 'cm'),
    },
    {
      title: 'Nặng',
      dataIndex: 'weight_kg',
      width: 78,
      render: (v: number | null) => fmtBodyMetric(v, 'kg'),
    },
    { title: 'BMI', dataIndex: 'bmi', width: 60, render: (v: number | null) => fmtBodyMetric(v) },
    {
      title: 'Trạng thái',
      dataIndex: 'active',
      width: 130,
      render: (v: boolean) =>
        v ? <Tag color="green">Đang hoạt động</Tag> : <Tag>Ngừng hoạt động</Tag>,
    },
  ];

  return (
    <Table<Patient>
      rowKey="code"
      size="middle"
      tableLayout="fixed"
      columns={columns}
      dataSource={rows}
      loading={loading}
      locale={{
        emptyText: (
          <EmptyState
            kind="empty"
            title="Không có hồ sơ phù hợp"
            hint="Thử đổi từ khóa tìm kiếm hoặc nới bộ lọc."
          />
        ),
      }}
      onRow={(p) => ({ onClick: () => onRowClick(p), style: { cursor: 'pointer' } })}
      pagination={{
        current: page,
        pageSize,
        total,
        showSizeChanger: true,
        pageSizeOptions: [10, 20, 50],
        showTotal: (t) => `Tổng ${t} hồ sơ`,
        onChange: onPageChange,
      }}
    />
  );
}
