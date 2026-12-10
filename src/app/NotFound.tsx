import { EmptyState } from '../shared/ui/EmptyState';

export function NotFound() {
  return (
    <EmptyState
      kind="404"
      title="Không tìm thấy trang"
      hint="Đường dẫn không tồn tại. Hãy quay về trang chủ hoặc chọn mục ở menu bên trái."
    />
  );
}
