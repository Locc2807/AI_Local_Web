// Copy worker + lõi WASM của tesseract.js vào public/tesseract/ để OCR chạy offline (không tải từ CDN).
// Chạy tự động trước `npm run dev` và `npm run build`. Thư mục đích nằm trong .gitignore.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dest = join(root, 'public', 'tesseract');
mkdirSync(dest, { recursive: true });

// tesseract.js dùng chế độ LSTM-only nên chỉ cần các lõi *-lstm.wasm.js (3 biến thể SIMD).
const files = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'],
];

for (const [from, to] of files) {
  const src = join(root, from);
  if (!existsSync(src)) {
    console.error(`Thiếu ${from}. Hãy chạy "npm install" trước.`);
    process.exit(1);
  }
  copyFileSync(src, join(dest, to));
}
console.log(`Đã copy ${files.length} file OCR vào public/tesseract/`);
