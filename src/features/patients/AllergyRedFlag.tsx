import { Alert } from 'antd';
import { WarningFilled } from '@ant-design/icons';
import { allergyRedFlag } from './red-flags';

/** Cờ đỏ dị ứng: luôn hiện khi có dị ứng, không có nút đóng, không tự tắt. */
export function AllergyRedFlag({ allergies }: { allergies: string[] | null | undefined }) {
  const list = allergyRedFlag(allergies);
  if (!list) return null;
  return (
    // Ghim đầu vùng cuộn của Drawer (body có padding 24) để cờ không trôi khỏi màn hình.
    <div style={{ position: 'sticky', top: -24, zIndex: 5, background: '#fff', margin: '-24px -24px 16px', padding: '24px 24px 0' }}>
      <Alert
        type="error"
        showIcon
        icon={<WarningFilled />}
        data-testid="allergy-red-flag"
        style={{ marginBottom: 8, border: '2px solid #ff4d4f', fontWeight: 600 }}
        title={`CỜ ĐỎ DỊ ỨNG: ${list.join(', ')}`}
        description="Kiểm tra kỹ trước khi kê đơn hoặc chỉ định thuốc."
      />
    </div>
  );
}
