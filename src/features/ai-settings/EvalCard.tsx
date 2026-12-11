import { useRef, useState } from 'react';
import { Alert, Button, Card, Progress, Space, Table, Tag, Typography } from 'antd';
import type { TableProps } from 'antd';
import { DownloadOutlined, PlayCircleOutlined, StopOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { listLifeInsurances, listSpecializations } from '../../shared/api/mock-patients';
import { MODELS, errorText, useModelStatus } from '../../shared/ai/engine';
import { extractIntake } from '../../shared/ai/extract';
import {
  VERDICT_LABEL,
  compareCase,
  loadEvalCases,
  pct,
  summarize,
  toCsv,
} from '../../shared/ai/eval';
import type { CaseResult, FieldResult, Summary, Tally, Verdict } from '../../shared/ai/eval';

const COLOR: Record<Verdict, string> = {
  ok: 'green',
  'ok-null': 'green',
  partial: 'gold',
  wrong: 'red',
  missed: 'orange',
  invented: 'magenta',
};

const show = (v: FieldResult['expected']) =>
  v === null ? '—' : Array.isArray(v) ? (v.length ? v.join(', ') : '[ ] (không dị ứng)') : String(v);

function download(name: string, mime: string, body: string) {
  // BOM để Excel mở CSV tiếng Việt không vỡ dấu.
  const blob = new Blob([mime.includes('csv') ? '﻿' + body : body], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function SummaryTable({ s }: { s: Summary }) {
  const row = (label: string, pick: (t: Tally) => [number, number]) => {
    const [a, ar] = pick(s.raw);
    const [b, br] = pick(s.final);
    return { key: label, label, raw: `${a}/${ar} (${pct(a, ar)})`, final: `${b}/${br} (${pct(b, br)})` };
  };
  const rows = [
    row('Điền đúng (đáp án có giá trị)', (t) => [t.ok, t.withValue]),
    row('Đúng một phần (danh sách)', (t) => [t.partial, t.withValue]),
    row('Điền sai', (t) => [t.wrong, t.withValue]),
    row('Bỏ sót (AI để null)', (t) => [t.missed, t.withValue]),
    row('Để null đúng (đáp án là null)', (t) => [t.okNull, t.withNull]),
    row('BỊA: điền khi đáp án là null', (t) => [t.invented, t.withNull]),
  ];
  return (
    <Table
      size="small"
      pagination={false}
      dataSource={rows}
      columns={[
        { title: 'Chỉ số (theo từng trường)', dataIndex: 'label' },
        { title: 'AI thô (trước hậu kiểm)', dataIndex: 'raw', width: 200 },
        { title: 'Sau hậu kiểm Null-First + regex', dataIndex: 'final', width: 240 },
      ]}
    />
  );
}

export function EvalCard() {
  const status = useModelStatus('ghost'); // Chế độ máy yếu dùng model 0.5B
  const ready = status.state === 'ready';
  const file = useQuery({ queryKey: ['eval-cases'], queryFn: loadEvalCases, staleTime: Infinity });
  const specs = useQuery({ queryKey: ['specializations'], queryFn: listSpecializations, staleTime: Infinity });
  const ins = useQuery({ queryKey: ['life-insurances'], queryFn: listLifeInsurances, staleTime: Infinity });

  const [results, setResults] = useState<CaseResult[]>([]);
  const [running, setRunning] = useState(false);
  const [stopReason, setStopReason] = useState<string | null>(null);
  const stop = useRef(false);

  const total = file.data?.cases.length ?? 0;
  const ctxReady = specs.data && ins.data;

  const run = async () => {
    if (!file.data || !specs.data || !ins.data) return;
    stop.current = false;
    setStopReason(null);
    setResults([]);
    setRunning(true);
    let consecutiveErrors = 0;
    for (const c of file.data.cases) {
      if (stop.current) {
        setStopReason('Đã dừng theo yêu cầu.');
        break;
      }
      const t0 = performance.now();
      try {
        const r = await extractIntake(c.text, { insurances: ins.data, specializations: specs.data }, 'lite');
        consecutiveErrors = 0;
        setResults((prev) => [...prev, compareCase(c, { raw: r.raw, final: r.data, warnings: r.warnings, elapsedMs: r.elapsedMs })]);
      } catch (e) {
        consecutiveErrors++;
        setResults((prev) => [
          ...prev,
          { id: c.id, group: c.group, text: c.text, note: c.note, elapsedMs: Math.round(performance.now() - t0), error: errorText(e), warnings: [], fields: [] },
        ]);
        if (consecutiveErrors >= 3) {
          setStopReason('Dừng vì 3 ca liên tiếp lỗi (thường do GPU mất hoặc model chưa sẵn sàng). Nạp lại model rồi chạy lại.');
          break;
        }
      }
    }
    setRunning(false);
  };

  const summary = summarize(results);
  const done = results.length;

  const columns: TableProps<CaseResult>['columns'] = [
    { title: 'Ca', dataIndex: 'id', width: 60 },
    { title: 'Nhóm', dataIndex: 'group', width: 130 },
    { title: 'Câu đầu vào', dataIndex: 'text', ellipsis: true },
    {
      title: 'Kết quả (sau hậu kiểm)',
      width: 220,
      render: (_: unknown, r) => {
        if (r.error) return <Tag color="red">Lỗi chạy</Tag>;
        const ok = r.fields.filter((f) => f.finalVerdict === 'ok' || f.finalVerdict === 'ok-null').length;
        const bad = r.fields.filter((f) => f.finalVerdict === 'invented').length;
        return (
          <Space size={4}>
            <Tag color={ok === r.fields.length ? 'green' : 'default'}>{`${ok}/${r.fields.length} đúng`}</Tag>
            {bad > 0 && <Tag color="magenta">{`${bad} bịa`}</Tag>}
          </Space>
        );
      },
    },
    { title: 'Giây', width: 70, render: (_: unknown, r) => (r.elapsedMs / 1000).toFixed(1) },
  ];

  const detailColumns: TableProps<FieldResult>['columns'] = [
    { title: 'Trường', dataIndex: 'label', width: 130 },
    { title: 'Đáp án gốc', render: (_: unknown, f) => show(f.expected) },
    {
      title: 'AI thô',
      render: (_: unknown, f) => (
        <Space size={4} wrap>
          {show(f.raw)}
          {f.rawVerdict !== 'ok-null' && <Tag color={COLOR[f.rawVerdict]}>{VERDICT_LABEL[f.rawVerdict]}</Tag>}
        </Space>
      ),
    },
    {
      title: 'Sau hậu kiểm',
      render: (_: unknown, f) => (
        <Space size={4} wrap>
          {show(f.final)}
          <Tag color={COLOR[f.finalVerdict]}>{VERDICT_LABEL[f.finalVerdict]}</Tag>
        </Space>
      ),
    },
  ];

  return (
    <Card title="Đánh giá hiệu quả (Chế độ máy yếu)" size="small" data-testid="eval-card">
      <Space orientation="vertical" style={{ width: '100%' }} size="small">
        <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
          Chạy {total || '…'} ca hư cấu (≤100 ký tự) qua model {MODELS.ghost.label} rồi đối chiếu từng trường với đáp án gốc
          trong <code>public/eval/lite-cases.json</code>. “AI thô” là JSON model trả về; “Sau hậu kiểm” là kết quả người dùng
          thật sự nhận (đã qua Null-First + regex). Bộ ca nhỏ nên số liệu chỉ mang tính chỉ báo, không phải thống kê chặt chẽ.
        </Typography.Paragraph>

        {!ready && (
          <Alert
            type="info"
            showIcon
            title={`Cần tải model ${MODELS.ghost.label} ở thẻ phía trên trước (trạng thái hiện tại: ${status.state}).`}
          />
        )}
        {file.isError && <Alert type="error" showIcon title="Không tải được bộ ca đối chiếu (public/eval/lite-cases.json)." />}

        <Space wrap>
          <Button type="primary" icon={<PlayCircleOutlined />} disabled={!ready || !ctxReady || !total || running} loading={running} onClick={run} data-testid="eval-run">
            Chạy {total} ca
          </Button>
          <Button icon={<StopOutlined />} disabled={!running} onClick={() => (stop.current = true)} data-testid="eval-stop">
            Dừng
          </Button>
          <Button
            icon={<DownloadOutlined />}
            disabled={!done || running}
            onClick={() => download('danh-gia-che-do-may-yeu.csv', 'text/csv', toCsv(results))}
            data-testid="eval-csv"
          >
            Tải CSV
          </Button>
          <Button
            icon={<DownloadOutlined />}
            disabled={!done || running}
            onClick={() =>
              download(
                'danh-gia-che-do-may-yeu.json',
                'application/json',
                JSON.stringify({ created_at: new Date().toISOString(), model: MODELS.ghost.id, mode: 'lite', summary, results }, null, 2),
              )
            }
            data-testid="eval-json"
          >
            Tải JSON
          </Button>
        </Space>

        {(running || done > 0) && <Progress percent={total ? Math.round((done / total) * 100) : 0} status={running ? 'active' : 'normal'} format={() => `${done}/${total}`} />}
        {stopReason && <Alert type="warning" showIcon title={stopReason} />}

        {done > 0 && (
          <div data-testid="eval-summary">
            <Typography.Text strong>
              Tổng hợp {summary.cases - summary.failed}/{summary.cases} ca chạy được · trung bình {(summary.avgMs / 1000).toFixed(1)} giây/ca
              {summary.rawInvalid > 0 && ` · ${summary.rawInvalid} ca JSON thô không đọc được (tính như toàn null)`}
              {summary.failed > 0 && ` · ${summary.failed} ca lỗi`}
            </Typography.Text>
            <div style={{ marginTop: 8 }}>
              <SummaryTable s={summary} />
            </div>
            <Table<CaseResult>
              style={{ marginTop: 12 }}
              size="small"
              rowKey="id"
              dataSource={results}
              columns={columns}
              pagination={{ pageSize: 25, hideOnSinglePage: true, showTotal: (n) => `Tổng ${n} ca` }}
              expandable={{
                expandedRowRender: (r) =>
                  r.error ? (
                    <Alert type="error" showIcon title={r.error} />
                  ) : (
                    <div>
                      <Typography.Paragraph type="secondary" style={{ marginBottom: 6 }}>
                        Ca kiểm tra: {r.note}
                      </Typography.Paragraph>
                      <Table<FieldResult> size="small" rowKey="key" pagination={false} dataSource={r.fields} columns={detailColumns} />
                      {r.warnings.length > 0 && (
                        <Alert type="warning" showIcon style={{ marginTop: 6 }} title={`Hậu kiểm đã xử lý: ${r.warnings.join(' | ')}`} />
                      )}
                    </div>
                  ),
              }}
            />
          </div>
        )}
      </Space>
    </Card>
  );
}
