import { useMemo, useState } from 'react';
import { Badge, Button, Input, Space } from 'antd';
import { FilterFilled, FilterOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import type { Patient } from '../../shared/api/types';
import { PatientDrawer } from './PatientDrawer';
import { useDebouncedValue } from '../../shared/useDebouncedValue';
import { EmptyState } from '../../shared/ui/EmptyState';
import { FilterDrawer, DEFAULT_FILTERS, countFilters } from './FilterDrawer';
import type { PatientFilters } from './FilterDrawer';
import { PatientTable } from './PatientTable';
import { usePatientList, useSites } from './hooks';

const SEARCH_DEBOUNCE_MS = 800;

export function PatientsPage() {
  const [searchText, setSearchText] = useState('');
  const search = useDebouncedValue(searchText.trim(), SEARCH_DEBOUNCE_MS);
  const [filters, setFilters] = useState<PatientFilters>(DEFAULT_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  // `null` = đóng; `{patient: null}` = Thêm; `{patient}` = Sửa.
  const [editing, setEditing] = useState<{ patient: Patient | null } | null>(null);
  const [paging, setPaging] = useState({ page: 1, pageSize: 10 });

  const params = useMemo(
    () => ({ ...paging, search: search || undefined, ...filters }),
    [paging, search, filters],
  );
  const list = usePatientList(params);
  const sites = useSites();
  const activeFilters = countFilters(filters);

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <div style={{ flex: 1 }} />
        <Input
          allowClear
          style={{ width: 320 }}
          prefix={<SearchOutlined />}
          placeholder="Tìm theo họ tên, SĐT hoặc CCCD"
          value={searchText}
          onChange={(e) => {
            setSearchText(e.target.value);
            setPaging((p) => ({ ...p, page: 1 }));
          }}
          data-testid="search-input"
        />
        <Space>
          <Badge count={activeFilters} size="small">
            <Button
              icon={activeFilters > 0 ? <FilterFilled /> : <FilterOutlined />}
              type={activeFilters > 0 ? 'primary' : 'default'}
              onClick={() => setFilterOpen(true)}
              data-testid="filter-button"
            >
              Bộ lọc
            </Button>
          </Badge>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing({ patient: null })} data-testid="add-patient">
            Thêm hồ sơ
          </Button>
        </Space>
      </div>

      {list.isError ? (
        <EmptyState
          kind="error"
          title="Không tải được danh sách hồ sơ"
          hint="Kiểm tra dữ liệu mẫu trong public/mock rồi tải lại trang."
        />
      ) : (
        <PatientTable
          rows={list.data?.rows ?? []}
          total={list.data?.total ?? 0}
          page={paging.page}
          pageSize={paging.pageSize}
          loading={list.isFetching}
          sites={sites.data ?? []}
          onPageChange={(page, pageSize) => setPaging({ page, pageSize })}
          onRowClick={(p) => setEditing({ patient: p })}
        />
      )}

      <PatientDrawer
        open={editing !== null}
        patient={editing?.patient ?? null}
        onClose={() => setEditing(null)}
      />

      <FilterDrawer
        open={filterOpen}
        value={filters}
        sites={sites.data ?? []}
        onApply={(next) => {
          setFilters(next);
          setPaging((p) => ({ ...p, page: 1 }));
        }}
        onClose={() => setFilterOpen(false)}
      />
    </div>
  );
}
