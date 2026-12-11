import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Input } from 'antd';
import type { TextAreaRef } from 'antd/es/input/TextArea';
import { useAiSettings } from '../ai/ai-settings';
import { useModelStatus } from '../ai/engine';
import { GHOST_MIN_CHARS, suggestContinuation } from '../ai/ghost';
import { suggestCompanions } from '../ai/symptom-groups';

const DEBOUNCE_MS = 400;
const PAD = { padding: '4px 11px', fontSize: 14, lineHeight: 1.5714, fontFamily: 'inherit' } as const;

interface Props {
  value?: string;
  onChange?: (value: string) => void;
  rows?: number;
  id?: string;
}

/**
 * Ô nhập nhiều dòng có gợi ý viết tiếp (Ghost Text) bằng model 0.5B chạy trong trình duyệt.
 * Debounce 400ms, hủy yêu cầu cũ khi gõ tiếp; Tab = nhận, Esc / gõ tiếp / click = bỏ.
 * Chỉ chạy khi bật ở Cài đặt AI và model đã được tải; thiếu điều kiện thì là ô nhập thường.
 */
export function GhostTextArea({ value = '', onChange, rows = 2, id }: Props) {
  const { ghostEnabled } = useAiSettings();
  const ready = useModelStatus('ghost').state === 'ready';
  // Gợi ý theo nhóm triệu chứng là quy tắc (không cần model); nối câu tự do mới cần model 0.5B.
  const active = ghostEnabled;

  const ref = useRef<TextAreaRef>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const [suggestion, setSuggestion] = useState('');
  const [kind, setKind] = useState<'symptoms' | 'text'>('text');

  // Mỗi lần nội dung đổi: bỏ gợi ý cũ, hủy yêu cầu cũ (cleanup), hẹn gợi ý mới sau 400ms.
  useEffect(() => {
    setSuggestion('');
    if (!active || composing.current || value.trim().length < GHOST_MIN_CHARS) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const el = ref.current?.resizableTextArea?.textArea;
      // Chỉ gợi ý khi con trỏ ở cuối nội dung (đang viết tiếp).
      if (!el || document.activeElement !== el || el.selectionStart !== value.length) return;
      const companions = suggestCompanions(value);
      if (companions) {
        setKind('symptoms');
        setSuggestion(companions);
        return;
      }
      if (!ready) return;
      const s = await suggestContinuation(value, controller.signal);
      if (s && !controller.signal.aborted) {
        setKind('text');
        setSuggestion(s);
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, active, ready]);

  const accept = () => {
    onChange?.(value + suggestion);
    setSuggestion('');
    // Đưa con trỏ về cuối sau khi React cập nhật giá trị.
    setTimeout(() => {
      const el = ref.current?.resizableTextArea?.textArea;
      if (el) el.setSelectionRange(el.value.length, el.value.length);
    }, 0);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!suggestion) return;
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      accept();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // không đóng Drawer khi chỉ muốn bỏ gợi ý
      setSuggestion('');
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
      setSuggestion('');
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      {/* Lớp phản chiếu: chữ đã gõ trong suốt để gợi ý xám nằm đúng sau con trỏ. */}
      <div
        ref={mirror}
        aria-hidden
        data-testid="ghost-mirror"
        style={{
          position: 'absolute',
          inset: 1,
          ...PAD,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          overflow: 'hidden',
          pointerEvents: 'none',
          color: 'transparent',
        }}
      >
        {value}
        <span style={{ color: '#9aa0a6' }} data-testid="ghost-suggestion">
          {suggestion}
        </span>
      </div>
      <Input.TextArea
        ref={ref}
        id={id}
        rows={rows}
        value={value}
        style={{ background: 'transparent', ...PAD, position: 'relative' }}
        onChange={(e) => onChange?.(e.target.value)}
        onKeyDown={onKeyDown}
        onClick={() => setSuggestion('')}
        onBlur={() => setSuggestion('')}
        onScroll={(e) => {
          if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop;
        }}
        onCompositionStart={() => (composing.current = true)}
        onCompositionEnd={() => (composing.current = false)}
      />
      {suggestion && (
        <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 2 }} data-testid="ghost-hint">
          {kind === 'symptoms'
            ? 'Gợi ý triệu chứng thường đi kèm (không phải chẩn đoán, cần nhân viên y tế xác nhận): Tab để nhận, Esc để bỏ.'
            : 'Gợi ý AI: nhấn Tab để nhận, Esc để bỏ.'}
        </div>
      )}
      {/* Báo rõ vì sao chưa có gợi ý, để người dùng không tưởng tính năng hỏng. */}
      {!ghostEnabled && (
        <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 2 }} data-testid="ghost-off">
          Gợi ý chữ mờ đang tắt (bật ở Cài đặt AI).
        </div>
      )}
      {ghostEnabled && !ready && (
        <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 2 }} data-testid="ghost-off">
          Đang gợi ý theo nhóm triệu chứng. Nối câu bằng AI cần nạp model 0.5B ở Cài đặt AI.
        </div>
      )}
    </div>
  );
}
