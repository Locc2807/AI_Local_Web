import { createWorker, type Worker } from 'tesseract.js';

// Worker + lõi WASM + dữ liệu `vie` đều tự host trong public/ (không tải từ CDN).
// Dùng URL tuyệt đối vì worker khởi tạo từ Blob URL không hiểu đường dẫn tương đối.
const ORIGIN = window.location.origin;
const OCR_ASSETS = {
  workerPath: `${ORIGIN}/tesseract/worker.min.js`,
  corePath: `${ORIGIN}/tesseract`,
  langPath: `${ORIGIN}/tessdata`,
};

export const OCR_LANG = 'vie';
const MAX_SIDE = 2000;

export interface OcrResult {
  text: string;
  /** Độ tin cậy trung bình 0..100 do Tesseract báo. */
  confidence: number;
  elapsedMs: number;
}

let workerPromise: Promise<Worker> | null = null;
let onProgress: ((p: number, status: string) => void) | undefined;

function getWorker(): Promise<Worker> {
  workerPromise ??= createWorker(OCR_LANG, 1, {
    ...OCR_ASSETS,
    logger: (m) => onProgress?.(m.progress, m.status),
  }).catch((e: unknown) => {
    workerPromise = null; // cho phép thử lại lần sau
    throw e;
  });
  return workerPromise;
}

/** Thu nhỏ ảnh quá lớn (cạnh dài > 2000px) để OCR nhanh hơn. Ảnh nhỏ giữ nguyên. */
async function downscale(file: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const longest = Math.max(bmp.width, bmp.height);
  if (longest <= MAX_SIDE) {
    bmp.close();
    return file;
  }
  const ratio = MAX_SIDE / longest;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * ratio);
  canvas.height = Math.round(bmp.height * ratio);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không xử lý được ảnh.'))), 'image/png'),
  );
}

/** OCR ảnh (CCCD / thẻ BHYT / giấy tờ) bằng Tesseract `vie` ngay trong trình duyệt. Ảnh chỉ nằm trong bộ nhớ. */
export async function ocrImage(
  file: Blob,
  progress?: (p: number, status: string) => void,
): Promise<OcrResult> {
  const started = performance.now();
  onProgress = progress;
  try {
    const [worker, image] = await Promise.all([getWorker(), downscale(file)]);
    const { data } = await worker.recognize(image);
    return {
      text: data.text.trim(),
      confidence: Math.round(data.confidence),
      elapsedMs: Math.round(performance.now() - started),
    };
  } finally {
    onProgress = undefined;
  }
}

/** Giải phóng worker OCR (gọi khi rời trang nếu cần). */
export async function disposeOcr(): Promise<void> {
  const p = workerPromise;
  workerPromise = null;
  if (p) await (await p).terminate();
}
