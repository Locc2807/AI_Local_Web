import { useState } from 'react';
import { Alert, Button, Input, Space, Tag, Typography, Upload } from 'antd';
import { InboxOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { Link } from '@tanstack/react-router';
import { useAiSettings } from '../../shared/ai/ai-settings';
import { MODELS, errorText, useModelStatus } from '../../shared/ai/engine';
import { LITE_MAX_CHARS, extractIntake, extractRole, supplementFromText } from '../../shared/ai/extract';
import type { ExtractContext } from '../../shared/ai/extract';
import { ocrImage } from '../../shared/ai/ocr';
import { EMPTY_INTAKE } from '../../shared/ai/schemas';
import type { Intake } from '../../shared/ai/schemas';
import { clinicalNoteOf, intakeToFormPatch } from './intake-apply';
import type { ClinicalNote, IntakePatch } from './intake-apply';
import type { PatientFormValues } from './PatientDrawer';

interface Props {
  ctx: ExtractContext | null;
  getValues: () => PatientFormValues;
  /** Đặt giá trị vào form và gắn nhãn "AI". Không bao giờ lưu. */
  onApply: (result: IntakePatch) => void;
}

interface Outcome {
  filled: number;
  skipped: number;
  warnings: string[];
  note: ClinicalNote | null;
  via: string;
}

export function IntakePanel({ ctx, getValues, onApply }: Props) {
  const { liteMode } = useAiSettings();
  const role = extractRole(liteMode ? 'lite' : 'standard');
  const status = useModelStatus(role);
  const ready = status.state === 'ready';

  const [text, setText] = useState('');
  const [busy, setBusy] = useState<null | 'ocr' | 'ai'>(null);
  const [ocrInfo, setOcrInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const tooLong = liteMode && text.trim().length > LITE_MAX_CHARS;

  const finish = (intake: Intake, warnings: string[], via: string) => {
    const result = intakeToFormPatch(intake, getValues());
    onApply(result);
    setOutcome({
      filled: result.aiFields.length,
      skipped: result.skipped.length,
      warnings,
      note: clinicalNoteOf(intake),
      via,
    });
  };

  const runOcr = async (file: File) => {
    setBusy('ocr');
    setError(null);
    setOcrInfo(null);
    try {
      const r = await ocrImage(file);
      if (!r.text) {
        setError('Không đọc được chữ nào từ ảnh. Thử ảnh rõ nét, thẳng hơn.');
      } else {
        setText((t) => (t.trim() ? `${t.trim()}\n${r.text}` : r.text));
        setOcrInfo(`Đã đọc ảnh (độ tin cậy ${r.confidence}%). OCR có thể sai dấu/số — hãy kiểm tra văn bản trước khi bóc tách.`);
      }
    } catch (e) {
      setError(`OCR lỗi: ${errorText(e)}. Bạn vẫn nhập tay được.`);
    } finally {
      setBusy(null);
    }
  };

  const runAi = async () => {
    if (!ctx) return;
    setBusy('ai');
    setError(null);
    setOutcome(null);
    try {
      const r = await extractIntake(text, ctx);
      finish(r.data, r.warnings, `${r.modelLabel} · ${(r.elapsedMs / 1000).toFixed(1)} giây`);
    } catch (e) {
      setError(`${errorText(e)} — Form vẫn nhập tay được.`);
    } finally {
      setBusy(null);
    }
  };

  // Dự phòng không cần model: chỉ nhận dạng các số bằng regex (SĐT, CCCD, BHYT, ngày sinh).
  const runRegexOnly = () => {
    setError(null);
    const sup = supplementFromText(structuredClone(EMPTY_INTAKE), text.trim());
    finish(sup.data, sup.notes, 'nhận dạng số bằng quy tắc (không dùng AI)');
  };

  const disabledReason = !ready
    ? `Model ${MODELS[role].label} chưa sẵn sàng (${status.state}).`
    : !ctx
      ? 'Đang tải danh mục…'
      : null;

  return (
    <div data-testid="intake-panel">
      <Space style={{ marginBottom: 8 }} wrap>
        <Tag color="purple">AI chỉ đề xuất — không tự lưu</Tag>
        {liteMode && <Tag color="orange">Chế độ máy yếu</Tag>}
        <Tag color={ready ? 'green' : 'default'}>{ready ? 'Model đã sẵn sàng' : 'Model chưa tải'}</Tag>
      </Space>

      {!ready && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 8 }}
          title="AI chưa sẵn sàng"
          description={
            <>
              Model chỉ tải khi bạn bấm ở <Link to="/ai-settings">Cài đặt AI</Link>. Trong lúc đó vẫn nhập tay bình
              thường, hoặc dán văn bản rồi bấm “Điền số (không dùng AI)”.
            </>
          }
        />
      )}

      <Upload.Dragger
        accept="image/*"
        showUploadList={false}
        disabled={busy !== null}
        height={96}
        beforeUpload={(f) => {
          void runOcr(f);
          return false;
        }}
        data-testid="intake-upload"
      >
        <p style={{ margin: 0 }}>
          <InboxOutlined /> Kéo thả hoặc bấm để chọn ảnh CCCD / thẻ BHYT (đọc chữ ngay trong trình duyệt)
        </p>
      </Upload.Dragger>
      {busy === 'ocr' && <Typography.Text type="secondary">Đang đọc chữ từ ảnh…</Typography.Text>}
      {ocrInfo && <Alert type="warning" showIcon style={{ marginTop: 8 }} title={ocrInfo} />}

      <Input.TextArea
        rows={4}
        style={{ marginTop: 8 }}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Dán nội dung tiếp nhận (tin nhắn, ghi chú, văn bản OCR…)"
        data-testid="intake-input"
      />
      {liteMode && (
        <Typography.Text type={tooLong ? 'danger' : 'secondary'} style={{ fontSize: 12 }}>
          {text.trim().length}/{LITE_MAX_CHARS} ký tự (Chế độ máy yếu).
          {tooLong && ' Dài hơn giới hạn: AI sẽ không chạy, chỉ nhận dạng các số.'}
        </Typography.Text>
      )}

      <Space style={{ marginTop: 8 }} wrap>
        <Button
          type="primary"
          icon={<ThunderboltOutlined />}
          loading={busy === 'ai'}
          disabled={!text.trim() || disabledReason !== null || busy === 'ocr'}
          title={disabledReason ?? undefined}
          onClick={runAi}
          data-testid="intake-run"
        >
          Bóc tách bằng AI
        </Button>
        <Button disabled={!text.trim() || busy !== null} onClick={runRegexOnly} data-testid="intake-regex">
          Điền số (không dùng AI)
        </Button>
      </Space>

      {error && <Alert type="error" showIcon style={{ marginTop: 8 }} title={error} data-testid="intake-error" />}

      {outcome && (
        <div style={{ marginTop: 8 }} data-testid="intake-outcome">
          <Alert
            type={outcome.filled > 0 ? 'success' : 'info'}
            showIcon
            title={
              outcome.filled > 0
                ? `Đã điền ${outcome.filled} ô (nhãn AI). Hãy kiểm tra rồi bấm Lưu — AI không tự lưu.`
                : 'Không có ô nào được điền (thông tin không có trong văn bản hoặc ô đã có dữ liệu).'
            }
            description={`Nguồn: ${outcome.via}.${outcome.skipped ? ` Bỏ qua ${outcome.skipped} ô vì bạn đã nhập.` : ''}`}
          />
          {outcome.warnings.length > 0 && (
            <Alert
              type="warning"
              showIcon
              style={{ marginTop: 6 }}
              data-testid="intake-warnings"
              title={`${outcome.warnings.length} điều cần chú ý khi kiểm tra kết quả`}
              description={
                <ul style={{ margin: 0, paddingInlineStart: 18 }}>
                  {outcome.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              }
            />
          )}
          {outcome.note && (
            <Alert
              style={{ marginTop: 6 }}
              type="info"
              data-testid="clinical-note"
              title="AI gợi ý sơ bộ, cần nhân viên y tế xác nhận"
              description={
                <ul style={{ margin: 0, paddingInlineStart: 18 }}>
                  {outcome.note.symptoms?.length ? <li>Triệu chứng: {outcome.note.symptoms.join(', ')}</li> : null}
                  {outcome.note.symptom_duration ? <li>Thời gian: {outcome.note.symptom_duration}</li> : null}
                  {outcome.note.current_medications?.length ? (
                    <li>Thuốc đang dùng: {outcome.note.current_medications.join(', ')}</li>
                  ) : null}
                  {outcome.note.suggested_specialization_code ? (
                    <li>Chuyên khoa gợi ý: {ctx?.specializations.find((s) => s.code === outcome.note?.suggested_specialization_code)?.name_vi ?? outcome.note.suggested_specialization_code}</li>
                  ) : null}
                </ul>
              }
            />
          )}
        </div>
      )}
    </div>
  );
}
