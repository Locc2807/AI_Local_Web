import { Alert } from 'antd';
import { useDebouncedValue } from '../../shared/useDebouncedValue';
import { useSamePhone } from './hooks';

/** Cảnh báo SĐT trùng: chỉ báo, không chặn lưu (một tài khoản có thể có nhiều hồ sơ). */
export function DuplicatePhoneAlert({ phone, excludeCode }: { phone: string; excludeCode?: string }) {
  const debounced = useDebouncedValue(phone, 500);
  const { data } = useSamePhone(debounced);
  const others = (data ?? []).filter((p) => p.code !== excludeCode);
  if (debounced !== phone || others.length === 0) return null;
  return (
    <Alert
      type="warning"
      showIcon
      data-testid="duplicate-phone"
      style={{ marginBottom: 16 }}
      title={`Số điện thoại này đã có ${others.length} hồ sơ`}
      description={
        <>
          {others.map((p) => `${p.code} – ${p.full_name}`).join('; ')}. Một tài khoản có thể có nhiều hồ sơ nên bạn
          vẫn lưu được; hãy chắc chắn đây là hồ sơ của người khác trong cùng tài khoản.
        </>
      }
    />
  );
}
