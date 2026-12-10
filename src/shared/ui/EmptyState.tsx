import type { ReactNode } from 'react';
import { Button, Result } from 'antd';
import { useNavigate } from '@tanstack/react-router';

interface EmptyStateProps {
  /** Loại ngõ cụt: trống, lỗi hoặc không tìm thấy. */
  kind?: 'empty' | 'error' | '404';
  /** Câu báo chính. */
  title: string;
  /** Bước tiếp theo người dùng nên làm. */
  hint?: ReactNode;
}

const ICON: Record<NonNullable<EmptyStateProps['kind']>, 'info' | 'error' | '404'> = {
  empty: 'info',
  error: 'error',
  '404': '404',
};

/** Khối ngõ cụt dùng chung (trống / lỗi / 404): icon, câu báo, bước tiếp, "Về trang chủ". */
export function EmptyState({ kind = 'empty', title, hint }: EmptyStateProps) {
  const navigate = useNavigate();
  return (
    <Result
      status={ICON[kind]}
      title={title}
      subTitle={hint}
      extra={
        <Button type="primary" onClick={() => navigate({ to: '/' })}>
          Về trang chủ
        </Button>
      }
    />
  );
}
