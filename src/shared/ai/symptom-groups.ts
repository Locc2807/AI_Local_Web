import { findPhrases } from './extract';

/**
 * Ghost Text theo "nhóm triệu chứng đi kèm" (quy tắc, không dùng AI sinh chữ).
 * Chỉ gợi ý TRIỆU CHỨNG hay đi cùng nhau để nhân viên nhập nhanh; tuyệt đối không nêu tên bệnh / chẩn đoán.
 * Danh sách dựa trên kiến thức phổ thông, không phải khuyến cáo y khoa: nhân viên y tế phải xác nhận.
 */
interface Symptom {
  /** Tên chuẩn sẽ được chèn vào ô. */
  name: string;
  /** Cách gõ khác cùng nghĩa (để nhận ra triệu chứng đã có, tránh gợi ý trùng). */
  aliases?: string[];
}
const s = (name: string, ...aliases: string[]): Symptom => ({ name, aliases });

// Thứ tự trong nhóm = mức độ hay gặp (gợi ý lấy từ đầu danh sách).
const SOT = s('sốt', 'sốt cao', 'sốt nhẹ');
const HO = s('ho', 'ho khan');
const DAU_HONG = s('đau họng', 'rát họng');
const NGHET_MUI = s('nghẹt mũi', 'ngạt mũi');
const CHAY_MUI = s('chảy mũi', 'sổ mũi');
const DAU_DAU = s('đau đầu', 'nhức đầu');
const MET = s('mệt mỏi');
const DAU_CO = s('đau cơ');
const BUON_NON = s('buồn nôn');
const NON = s('nôn');
const CHONG_MAT = s('chóng mặt');
const KHO_THO = s('khó thở');
const TUC_NGUC = s('tức ngực', 'đau ngực');
const DAU_BUNG = s('đau bụng', 'đau bụng dưới', 'đau bụng trên');
const TIEU_CHAY = s('tiêu chảy');
const CHAN_AN = s('chán ăn');
const NGUA = s('ngứa');

export const SYMPTOM_GROUPS: readonly { id: string; symptoms: readonly Symptom[] }[] = [
  { id: 'hô hấp trên', symptoms: [SOT, HO, DAU_HONG, NGHET_MUI, CHAY_MUI, DAU_DAU, MET, DAU_CO] },
  { id: 'hô hấp dưới', symptoms: [HO, s('ho có đờm', 'ho đờm'), SOT, KHO_THO, TUC_NGUC, MET] },
  { id: 'tiêu hóa cấp', symptoms: [DAU_BUNG, BUON_NON, NON, TIEU_CHAY, SOT, CHAN_AN] },
  { id: 'dạ dày', symptoms: [s('đau thượng vị', 'đau dạ dày'), s('ợ chua', 'ợ nóng'), s('đầy bụng'), s('khó tiêu'), BUON_NON] },
  { id: 'tim mạch', symptoms: [DAU_DAU, CHONG_MAT, s('hồi hộp', 'đánh trống ngực'), TUC_NGUC, KHO_THO] },
  { id: 'đau nửa đầu', symptoms: [s('đau nửa đầu'), BUON_NON, s('sợ ánh sáng'), CHONG_MAT] },
  { id: 'tiết niệu', symptoms: [s('tiểu buốt'), s('tiểu rắt'), s('tiểu nhiều'), s('đau lưng'), SOT] },
  { id: 'cơ xương khớp', symptoms: [s('đau lưng'), s('đau khớp'), s('đau vai gáy', 'đau vai', 'đau cổ'), s('tê tay chân', 'tê tay', 'tê chân'), s('cứng khớp')] },
  { id: 'dị ứng - da', symptoms: [NGUA, s('phát ban', 'nổi mề đay'), s('hắt hơi'), CHAY_MUI, s('ngứa mắt')] },
  { id: 'xoang', symptoms: [NGHET_MUI, CHAY_MUI, s('đau xoang'), DAU_DAU, HO] },
  { id: 'chuyển hóa', symptoms: [s('khát nhiều'), s('tiểu nhiều'), s('sụt cân'), MET] },
  { id: 'sốt kèm đau mỏi', symptoms: [s('sốt cao'), DAU_DAU, DAU_CO, s('phát ban'), BUON_NON] },
];

const STRICT = new Set(['sốt', 'ho', 'nôn', 'ngứa']); // từ ngắn phải khớp đúng dấu
const forms = (x: Symptom) => [x.name, ...(x.aliases ?? [])];
const entries = (list: readonly Symptom[]) => list.flatMap(forms).map((p) => ({ p, strict: STRICT.has(p) }));

const ALL_SYMPTOMS = [...new Map(SYMPTOM_GROUPS.flatMap((g) => g.symptoms).map((x) => [x.name, x])).values()];
const ALL_ENTRIES = entries(ALL_SYMPTOMS);
const canonicalOf = new Map(ALL_SYMPTOMS.flatMap((x) => forms(x).map((f) => [f, x.name] as const)));

const fold = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .toLowerCase();
const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Triệu chứng đã được nhắc trong văn bản dù ở dạng phủ định ("không sốt" cũng không gợi ý lại "sốt"). */
function mentioned(text: string, sym: Symptom): boolean {
  const nfc = text.normalize('NFC').toLowerCase();
  const folded = fold(nfc);
  return forms(sym).some((f) => {
    const strict = STRICT.has(f);
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(strict ? f : fold(f))}(?![\\p{L}\\p{N}])`, 'u');
    return re.test(strict ? nfc : folded);
  });
}

/**
 * Gợi ý tối đa 3 triệu chứng đi kèm khi câu đang kết thúc bằng một triệu chứng.
 * Trả về đoạn nối vào cuối (vd. ", ho, nghẹt mũi") hoặc `null` nếu không đủ chắc.
 */
export function suggestCompanions(text: string): string | null {
  const present = findPhrases(text, ALL_ENTRIES);
  if (!present.length) return null;

  // Chỉ gợi ý khi triệu chứng vừa gõ nằm ngay cuối câu (không giữa câu, không sau khi đã gõ thêm chữ khác).
  const body = text.replace(/[\s,;]+$/, '');
  const foldedBody = fold(body.normalize('NFC').toLowerCase());
  const endsWithSymptom = present.some((p) => {
    const f = fold(p);
    return foldedBody.endsWith(f) && !/[\p{L}\p{N}]/u.test(foldedBody.charAt(foldedBody.length - f.length - 1));
  });
  if (!endsWithSymptom) return null;
  // "sốt " (dấu cách, chưa có dấu phẩy) → chưa rõ người dùng định nối gì: không gợi ý.
  const tail = text.slice(body.length);
  if (tail && !tail.includes(',') && !tail.includes(';')) return null;

  const have = new Set(present.map((p) => canonicalOf.get(p) ?? p));
  // Chọn nhóm khớp nhiều triệu chứng nhất (hòa thì lấy nhóm đứng trước). Nhóm đã đủ thì thôi, không nhảy sang nhóm khác.
  let best: (typeof SYMPTOM_GROUPS)[number] | null = null;
  let bestScore = 0;
  let tie = false;
  for (const g of SYMPTOM_GROUPS) {
    const score = g.symptoms.filter((x) => have.has(x.name)).length;
    if (score > bestScore) {
      best = g;
      bestScore = score;
      tie = false;
    } else if (score && score === bestScore) {
      tie = true;
    }
  }
  if (!best || (bestScore === 1 && tie)) return null; // 1 triệu chứng thuộc nhiều nhóm: quá mơ hồ
  const missing = best.symptoms.filter((x) => !mentioned(text, x));
  if (!missing.length) return null;

  const items = missing.slice(0, 3).map((x) => x.name).join(', ');
  return tail ? (/\s$/.test(tail) ? items : ' ' + items) : `, ${items}`;
}
