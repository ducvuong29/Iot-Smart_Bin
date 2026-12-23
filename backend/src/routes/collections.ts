// Nhật ký thu gom (ADMIN): danh sách, chi tiết, xuất CSV/XLSX/JSON. Chỉ đọc; không gọi MQTT.
import express, { type Request, type Response } from 'express';
import { q } from '../db.ts';
import { requireAuth } from '../auth.ts';
import { parseCollectionFilter } from '../core/collection-filter.ts';
import { FilterError, periodInfo } from '../core/period.ts';
import { clampPage, countQuery, detailQuery, filterEcho, rowFromDb, rowsQuery } from '../core/collection-query.ts';
import { exportColumns, formatLocal, rowToCells, toCsv } from '../core/export-csv.ts';
import { buildXlsx } from '../core/export-xlsx.ts';

export const collectionsApi = express.Router();
collectionsApi.use(requireAuth('ADMIN'));

const TZ = () => process.env.TZ_NAME || 'Asia/Ho_Chi_Minh';
const maxRows = () => Math.max(1, Number(process.env.EXPORT_MAX_ROWS) || 200000);
const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
  fn(req, res).catch((e) => {
    if (e instanceof FilterError) return res.status(400).json({ error: e.message });
    console.error(e);
    res.status(500).json({ error: 'Không đọc được nhật ký thu gom' });
  });

const filterOf = (req: Request) => parseCollectionFilter(req.query as Record<string, unknown>, new Date(), TZ());

collectionsApi.get('/', wrap(async (req, res) => {
  const f = filterOf(req);
  const { page, pageSize } = clampPage(req.query.page, req.query.page_size);
  const c = countQuery(f);
  const [{ n }] = await q<{ n: number }>(c.sql, c.params);
  const r = rowsQuery(f, pageSize, (page - 1) * pageSize);
  const items = (await q(r.sql, r.params)).map(rowFromDb);
  res.json({ items, total: n, page, page_size: pageSize, period: periodInfo(f.period) });
}));

collectionsApi.get('/export', wrap(async (req, res) => {
  const f = filterOf(req);
  const format = String(req.query.format ?? 'csv');
  if (!['csv', 'xlsx', 'json'].includes(format)) return res.status(400).json({ error: 'Định dạng xuất không hợp lệ (csv, xlsx, json)' });
  const cap = maxRows();
  const c = countQuery(f);
  const [{ n: total }] = await q<{ n: number }>(c.sql, c.params);
  const r = rowsQuery(f, cap, 0);
  const rows = (await q(r.sql, r.params)).map(rowFromDb);
  const truncated = total > rows.length;
  res.setHeader('X-Total-Rows', String(total));
  if (truncated) res.setHeader('X-Truncated', '1');
  if (format === 'json') return res.json({ rows, total, truncated });

  const tz = TZ();
  const cells = rows.map((x) => rowToCells(x, tz));
  const stamp = `${f.period.first_day}_${f.period.last_day}`;
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nhat-ky-thu-gom_${stamp}.csv"`);
    return res.send(toCsv(exportColumns, cells));
  }
  const name = async (sql: string, id: unknown) => (id === null || id === 'auto' || id === 'none' ? null : (await q<{ n: string }>(sql, [id]))[0]?.n ?? null);
  const labels = {
    area: await name('SELECT name AS n FROM areas WHERE id = $1', f.area),
    bin: await name('SELECT code || \' - \' || name AS n FROM bins WHERE id = $1', f.bin),
    actor: await name('SELECT name AS n FROM users WHERE id = $1', f.actor),
  };
  const echo = filterEcho(f, labels, total, rows.length, truncated, new Date(), formatLocal);
  const file = buildXlsx([
    { name: 'Nhật ký', columns: exportColumns, rows: cells },
    { name: 'Bộ lọc', columns: ['Mục', 'Giá trị'], rows: echo },
  ]);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="nhat-ky-thu-gom_${stamp}.xlsx"`);
  res.send(Buffer.from(file));
}));

collectionsApi.get('/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Không có lượt thu gom này' });
  const d = detailQuery(id);
  const [row] = await q(d.sql, d.params);
  if (!row) return res.status(404).json({ error: 'Không có lượt thu gom này' });
  res.json(rowFromDb(row));
}));
