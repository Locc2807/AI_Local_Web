import { useEffect, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Input,
  Popconfirm,
  Progress,
  Row,
  Space,
  Switch,
  Tag,
  Typography,
  Upload,
} from 'antd';
import {
  CheckCircleOutlined,
  CloudDownloadOutlined,
  DeleteOutlined,
  InboxOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { listLifeInsurances, listSpecializations, resetDemoData } from '../../shared/api/mock-patients';
import {
  MODELS,
  allRoles,
  detectWebGPU,
  estimatedVramMB,
  loadModel,
  refreshCacheState,
  removeModel,
  unloadModel,
  useModelStatus,
  type GpuInfo,
  type ModelRole,
  type ModelState,
} from '../../shared/ai/engine';
import { LITE_MAX_CHARS, extractIntake, extractRole, type ExtractResult } from '../../shared/ai/extract';
import { OCR_LANG, ocrImage, type OcrResult } from '../../shared/ai/ocr';
import { setAiSettings, useAiSettings } from '../../shared/ai/ai-settings';
import { fmtEmpty } from '../../shared/format';
import { EvalCard } from './EvalCard';

const SAMPLES: { label: string; text: string }[] = [
  { label: 'Chỉ tên + SĐT', text: 'Nguyễn Văn An, SĐT 0988 123 456' },
  { label: 'Chị Lan (có dị ứng)', text: 'Chị Lan 0912 345 678, đau đầu 3 ngày, dị ứng penicillin' },
  {
    label: 'Đầy đủ',
    text:
      'Anh Trần Quốc Việt, sinh ngày 15/03/1990, nam, CCCD 079090123456, SĐT +84 903 111 222, ' +
      'địa chỉ 25 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh. Thẻ BHYT GD4797912345678. ' +
      'Ho khan, sốt nhẹ 2 ngày, cao 172cm nặng 68kg. Không dị ứng thuốc. Đang bị tăng huyết áp.',
  },
];

const STATE_TAG: Record<ModelState, { color: string; text: string }> = {
  unknown: { color: 'default', text: 'Đang kiểm tra…' },
  'not-loaded': { color: 'default', text: 'Chưa tải' },
  cached: { color: 'blue', text: 'Đã có trong cache' },
  loading: { color: 'processing', text: 'Đang tải' },
  ready: { color: 'success', text: 'Sẵn sàng' },
  error: { color: 'error', text: 'Lỗi' },
};

function ModelCard({ role, gpuOk }: { role: ModelRole; gpuOk: boolean }) {
  const { message } = App.useApp();
  const status = useModelStatus(role);
  const model = MODELS[role];
  const vram = estimatedVramMB(role);
  const tag = STATE_TAG[status.state];

  useEffect(() => {
    void refreshCacheState(role);
  }, [role]);

  const onLoad = () =>
    loadModel(role).catch((e: unknown) => message.error(e instanceof Error ? e.message : 'Không tải được model'));

  return (
    <Card
      title={model.label}
      extra={<Tag color={tag.color}>{tag.text}</Tag>}
      size="small"
      data-testid={`model-card-${role}`}
    >
      <Descriptions column={1} size="small" colon={false}>
        <Descriptions.Item label="Mã model">
          <Typography.Text code>{model.id}</Typography.Text>
        </Descriptions.Item>
        <Descriptions.Item label="Mục đích">{model.purpose}</Descriptions.Item>
        <Descriptions.Item label="VRAM ước tính">{vram ? `${Math.round(vram)} MB` : fmtEmpty(null)}</Descriptions.Item>
      </Descriptions>

      {status.state === 'loading' && (
        <div style={{ margin: '8px 0' }}>
          <Progress percent={Math.round(status.progress * 100)} size="small" />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {status.text}
          </Typography.Text>
        </div>
      )}
      {status.state === 'error' && (
        <Alert type="error" showIcon title={status.error ?? 'Lỗi không xác định'} style={{ margin: '8px 0' }} />
      )}

      <Space wrap style={{ marginTop: 8 }}>
        {status.state !== 'ready' && (
          <Button
            type="primary"
            icon={<CloudDownloadOutlined />}
            loading={status.state === 'loading'}
            disabled={!gpuOk}
            onClick={onLoad}
          >
            {status.state === 'cached' ? 'Nạp từ cache' : 'Tải model'}
          </Button>
        )}
        {status.state === 'ready' && <Button onClick={() => void unloadModel(role)}>Giải phóng bộ nhớ</Button>}
        {(status.state === 'cached' || status.state === 'ready') && (
          <Popconfirm
            title="Xoá model khỏi cache trình duyệt?"
            description="Lần dùng sau sẽ phải tải lại."
            okText="Xoá"
            cancelText="Hủy"
            onConfirm={() => void removeModel(role)}
          >
            <Button danger icon={<DeleteOutlined />}>
              Xoá cache
            </Button>
          </Popconfirm>
        )}
      </Space>
      {!gpuOk && (
        <div style={{ marginTop: 8 }}>
          <Typography.Text type="secondary">Cần WebGPU để tải model.</Typography.Text>
        </div>
      )}
    </Card>
  );
}

export function AiSettingsPage() {
  const { message } = App.useApp();
  const settings = useAiSettings();
  const extractMode = settings.liteMode ? 'lite' : 'standard';
  const extractModelRole = extractRole(extractMode);
  const extractStatus = useModelStatus(extractModelRole);
  const [gpu, setGpu] = useState<GpuInfo | null>(null);

  const insurances = useQuery({ queryKey: ['life-insurances'], queryFn: listLifeInsurances });
  const specializations = useQuery({ queryKey: ['specializations'], queryFn: listSpecializations });

  const [text, setText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [result, setResult] = useState<ExtractResult | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);

  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<{ p: number; status: string } | null>(null);
  const [ocr, setOcr] = useState<OcrResult | null>(null);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    void detectWebGPU().then(setGpu);
  }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const runExtract = async () => {
    if (!insurances.data || !specializations.data) {
      message.warning('Đang tải danh mục, thử lại sau giây lát.');
      return;
    }
    setExtracting(true);
    setExtractError(null);
    setResult(null);
    try {
      setResult(
        await extractIntake(text, { insurances: insurances.data, specializations: specializations.data }, extractMode),
      );
    } catch (e) {
      setExtractError(e instanceof Error ? e.message : 'Lỗi không xác định');
    } finally {
      setExtracting(false);
    }
  };

  const runOcr = async (file: File) => {
    setOcrBusy(true);
    setOcrError(null);
    setOcr(null);
    setOcrProgress({ p: 0, status: 'Đang khởi tạo OCR…' });
    setPreview(URL.createObjectURL(file));
    try {
      const r = await ocrImage(file, (p, status) => setOcrProgress({ p, status }));
      setOcr(r);
    } catch (e) {
      setOcrError(e instanceof Error ? e.message : 'Không đọc được ảnh');
    } finally {
      setOcrBusy(false);
      setOcrProgress(null);
    }
  };

  const gpuOk = gpu?.supported === true;
  const canExtract = extractStatus.state === 'ready' && text.trim().length > 0;

  return (
    <Space orientation="vertical" size={16} style={{ width: '100%' }}>
      {gpu === null ? (
        <Alert type="info" showIcon title="Đang kiểm tra WebGPU…" />
      ) : gpu.supported ? (
        <Alert
          type="success"
          showIcon
          icon={<CheckCircleOutlined />}
          title="Trình duyệt hỗ trợ WebGPU"
          description={`GPU: ${fmtEmpty(gpu.adapter)}`}
        />
      ) : (
        <Alert
          type="warning"
          showIcon
          title="Trình duyệt không hỗ trợ WebGPU"
          description={
            <>
              <div data-testid="gpu-reason">{gpu.reason}</div>
              <div style={{ marginTop: 4 }}>
                Không thể chạy model AI. Bạn vẫn nhập hồ sơ thủ công bình thường; OCR ảnh vẫn dùng được.
              </div>
            </>
          }
        />
      )}

      <Row gutter={16}>
        {allRoles.map((role) => (
          <Col span={12} key={role}>
            <ModelCard role={role} gpuOk={gpuOk} />
          </Col>
        ))}
      </Row>

      <Card title="Tùy chọn" size="small">
        <Descriptions column={1} size="small" colon={false}>
          <Descriptions.Item label="Gợi ý chữ mờ (Ghost Text)">
            <Switch
              checked={settings.ghostEnabled}
              onChange={(v) => setAiSettings({ ghostEnabled: v })}
              checkedChildren="Bật"
              unCheckedChildren="Tắt"
            />
            <Typography.Text type="secondary" style={{ marginLeft: 12 }}>
              Dùng ở các ô văn bản dài trong màn Hồ sơ cá nhân; cần model 0.5B sẵn sàng.
            </Typography.Text>
          </Descriptions.Item>
          <Descriptions.Item label="Chế độ máy yếu">
            <Switch
              checked={settings.liteMode}
              onChange={(v) => setAiSettings({ liteMode: v })}
              checkedChildren="Bật"
              unCheckedChildren="Tắt"
              data-testid="lite-switch"
            />
            <Typography.Text type="secondary" style={{ marginLeft: 12 }}>
              Bóc tách bằng model 0.5B thay vì 1.5B, cho GPU tích hợp không đủ bộ nhớ. Chỉ xử lý văn bản ngắn (tối đa{' '}
              {LITE_MAX_CHARS} ký tự; dài hơn chỉ nhận dạng các số SĐT/CCCD/BHYT/ngày sinh) và kém chính xác — luôn rà
              soát kỹ kết quả.
            </Typography.Text>
          </Descriptions.Item>
          <Descriptions.Item label="Ngôn ngữ OCR">
            <Tag>{OCR_LANG}</Tag>
            <Typography.Text type="secondary">Tiếng Việt (cố định)</Typography.Text>
          </Descriptions.Item>
          <Descriptions.Item label="Dữ liệu demo">
            <Popconfirm
              title="Xoá các hồ sơ đã tạo/sửa trong trình duyệt?"
              okText="Reset"
              cancelText="Hủy"
              onConfirm={() => {
                resetDemoData();
                message.success('Đã reset dữ liệu demo');
              }}
            >
              <Button>Reset dữ liệu demo</Button>
            </Popconfirm>
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Card title="Thử nhanh" size="small">
        <Row gutter={16}>
          <Col span={12}>
            <Typography.Title level={5} style={{ marginTop: 0 }}>
              1. Ảnh CCCD / thẻ BHYT → văn bản (OCR)
            </Typography.Title>
            <Upload.Dragger
              height={160}
              accept="image/*"
              maxCount={1}
              showUploadList={false}
              disabled={ocrBusy}
              beforeUpload={(file) => {
                void runOcr(file);
                return false;
              }}
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">Kéo thả hoặc bấm để chọn ảnh</p>
              <p className="ant-upload-hint">Ảnh chỉ xử lý trong trình duyệt, không được lưu hay tải lên.</p>
            </Upload.Dragger>
            {ocrProgress && (
              <div style={{ marginTop: 8 }} data-testid="ocr-progress">
                <Progress percent={Math.round(ocrProgress.p * 100)} size="small" />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {ocrProgress.status}
                </Typography.Text>
              </div>
            )}
            {ocrError && <Alert type="error" showIcon title={ocrError} style={{ marginTop: 8 }} />}
            {preview && (
              <img src={preview} alt="Ảnh đã chọn" style={{ maxWidth: '100%', maxHeight: 160, marginTop: 8 }} />
            )}
            {ocr && (
              <div style={{ marginTop: 8 }} data-testid="ocr-result">
                <Space>
                  <Tag color={ocr.confidence >= 60 ? 'green' : 'orange'}>Độ tin cậy {ocr.confidence}%</Tag>
                  <Typography.Text type="secondary">{ocr.elapsedMs} ms</Typography.Text>
                </Space>
                {ocr.confidence < 60 && (
                  <Alert type="warning" showIcon title="Ảnh khó đọc, hãy chụp lại rõ hơn." style={{ margin: '8px 0' }} />
                )}
                <Input.TextArea readOnly value={ocr.text || '—'} autoSize={{ minRows: 3, maxRows: 8 }} />
                <Button style={{ marginTop: 8 }} onClick={() => setText(ocr.text)} disabled={!ocr.text}>
                  Dùng văn bản này để bóc tách
                </Button>
              </div>
            )}
          </Col>

          <Col span={12}>
            <Typography.Title level={5} style={{ marginTop: 0 }}>
              2. Văn bản → JSON 2 luồng
            </Typography.Title>
            <Space wrap style={{ marginBottom: 8 }}>
              {SAMPLES.map((s) => (
                <Button key={s.label} size="small" onClick={() => setText(s.text)}>
                  {s.label}
                </Button>
              ))}
            </Space>
            <Input.TextArea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Dán hoặc gõ thông tin bệnh nhân…"
              autoSize={{ minRows: 5, maxRows: 10 }}
              data-testid="extract-input"
            />
            <Space style={{ marginTop: 8 }}>
              <Button
                type="primary"
                icon={<ThunderboltOutlined />}
                loading={extracting}
                disabled={!canExtract}
                onClick={() => void runExtract()}
              >
                Bóc tách
              </Button>
              {extractStatus.state !== 'ready' && (
                <Typography.Text type="secondary">
                  Cần tải model {extractMode === 'lite' ? '0.5B (chế độ máy yếu)' : '1.5B'} trước.
                </Typography.Text>
              )}
            </Space>
            {extractError && <Alert type="error" showIcon title={extractError} style={{ marginTop: 8 }} />}
            {result && (
              <div style={{ marginTop: 8 }} data-testid="extract-result">
                <Space>
                  <Tag color={result.mode === 'lite' ? 'orange' : 'blue'} data-testid="extract-mode-tag">
                    {result.mode === 'lite' ? 'Chế độ máy yếu' : 'Chế độ chuẩn'} · {result.modelLabel}
                  </Tag>
                  <Typography.Text type="secondary">Thời gian suy luận: {Math.round(result.elapsedMs / 1000)} giây</Typography.Text>
                </Space>
                {result.mode === 'lite' && (
                  <Alert
                    type="warning"
                    showIcon
                    style={{ margin: '8px 0' }}
                    title="Model nhỏ có thể sai tên, giới tính hoặc bỏ sót thông tin. Hãy rà soát từng trường."
                  />
                )}
                {result.warnings.length > 0 && (
                  <Alert
                    type="warning"
                    showIcon
                    style={{ margin: '8px 0' }}
                    title="Đã điều chỉnh theo nguyên tắc Null-First"
                    description={
                      <ul style={{ margin: 0, paddingLeft: 18 }}>
                        {result.warnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    }
                  />
                )}
                <pre
                  data-testid="extract-json"
                  style={{ background: '#fafafa', border: '1px solid #f0f0f0', padding: 12, maxHeight: 360, overflow: 'auto', fontSize: 12 }}
                >
                  {JSON.stringify(result.data, null, 2)}
                </pre>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  AI gợi ý sơ bộ, cần nhân viên y tế xác nhận.
                </Typography.Text>
              </div>
            )}
          </Col>
        </Row>
      </Card>

      <EvalCard />
    </Space>
  );
}
