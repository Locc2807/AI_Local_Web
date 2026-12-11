import type { ReactNode } from 'react';
import { Tag } from 'antd';

/** Nhãn ô: thêm thẻ "AI" khi giá trị do AI điền và người dùng chưa sửa. */
export function FieldLabel({ text, name, ai }: { text: ReactNode; name: string; ai: boolean }) {
  return (
    <span>
      {text}
      {ai && (
        <Tag color="purple" style={{ marginInlineStart: 6 }} data-testid={`ai-tag-${name}`}>
          AI
        </Tag>
      )}
    </span>
  );
}
