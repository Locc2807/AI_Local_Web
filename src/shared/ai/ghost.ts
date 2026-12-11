import { errorText, gpuLock, isGpuLostError, isModelReady, markEngineFailed, requireEngine } from './engine';

/** Dưới ngưỡng này chưa đủ ngữ cảnh để gợi ý. */
export const GHOST_MIN_CHARS = 6;
// Model 0.5B trên GPU tích hợp chỉ ổn với prompt rất ngắn: cắt ngữ cảnh và giữ câu lệnh gọn.
const MAX_CONTEXT_CHARS = 120;
// Ghost Text chỉ nối câu cho nhân viên: tuyệt đối không chẩn đoán / kê đơn.
const FORBIDDEN = /chẩn đoán|kê đơn|uống thuốc|\d+\s?(mg|ml|viên)\b/i;

/** Làm sạch đầu ra của model thành một đoạn nối tiếp ngắn, một dòng; `null` nếu không dùng được. */
export function cleanSuggestion(raw: string, prefix: string): string | null {
  let s = raw.replace(/^["'“”`]+|["'“”`]+$/g, '').replace(/\s*\n+\s*/g, ' ');
  s = s.split(/\s[-–]\s/)[0] ?? ''; // đuôi kiểu "- Bệnh viện …" là mẫu văn bản web, không phải nội dung khám
  const tail = prefix.trimEnd();
  if (tail && s.trimStart().startsWith(tail)) s = s.trimStart().slice(tail.length); // model lặp lại câu cũ
  const head = prefix.trim().slice(0, 12);
  if (head.length >= 8 && s.trimStart().startsWith(head)) return null; // viết lại câu từ đầu, không phải viết tiếp
  if (/\s$/.test(prefix)) s = s.trimStart();
  s = s.slice(0, 80).trimEnd();
  if (!s.trim() || FORBIDDEN.test(s)) return null;
  return s;
}

/**
 * Gợi ý đoạn viết tiếp bằng model 0.5B. Không bao giờ tự tải model, không ném lỗi:
 * mọi sự cố (chưa tải, đang bóc tách, bị hủy, GPU lỗi) trả về `null` để ô nhập vẫn gõ bình thường.
 */
export async function suggestContinuation(prefix: string, signal: AbortSignal): Promise<string | null> {
  if (!isModelReady('ghost') || gpuLock.extracting > 0 || signal.aborted) return null;
  const engine = requireEngine('ghost');
  const interrupt = () => void engine.interruptGenerate();
  gpuLock.cancelGhost = interrupt;
  signal.addEventListener('abort', interrupt, { once: true });
  try {
    await engine.resetChat();
    // Dùng completions (không qua khuôn chat): model 0.5B nối tiếp văn bản tự nhiên hơn là trả lời lại cả câu.
    const res = await engine.completions.create({
      prompt: prefix.slice(-MAX_CONTEXT_CHARS),
      temperature: 0.3,
      max_tokens: 14,
      stop: ['\n', ' - ', ' – ', '.', ';'],
    });
    if (signal.aborted) return null;
    return cleanSuggestion(res.choices[0]?.text ?? '', prefix);
  } catch (e) {
    const msg = errorText(e);
    if (isGpuLostError(msg)) {
      markEngineFailed('ghost', 'GPU bị mất khi gợi ý Ghost Text. Vào Cài đặt AI để nạp lại model.');
    }
    return null;
  } finally {
    signal.removeEventListener('abort', interrupt);
    if (gpuLock.cancelGhost === interrupt) gpuLock.cancelGhost = null;
  }
}
