import { createServer } from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import { initSchema, q } from './db.ts';
import { hashPassword } from './auth.ts';
import { api } from './api.ts';
import { syncCollectionTasks } from './collection-tasks.ts';
import { startMqtt } from './mqtt.ts';
import { startSimulator } from './sim.ts';
import { type Bin, clock, connection, ensureHustArea, lastSeen, loadLastSeen, openAlert } from './state.ts';
import { attachWebSocket, broadcast } from './ws.ts';

for (const key of ['DATABASE_URL', 'MQTT_URL', 'MQTT_USER', 'MQTT_PASSWORD', 'JWT_SECRET', 'ADMIN_EMAIL', 'ADMIN_PASSWORD']) {
  if (!process.env[key]) throw new Error(`Thiếu biến môi trường ${key} trong file .env`);
}
if (process.env.JWT_SECRET!.length < 32 || process.env.JWT_SECRET!.startsWith('DOI_THANH')) {
  throw new Error('JWT_SECRET phải là chuỗi ngẫu nhiên dài ít nhất 32 ký tự');
}

await initSchema();
await ensureHustArea();
const [admin] = await q('SELECT id FROM users WHERE lower(email) = lower($1)', [process.env.ADMIN_EMAIL]);
if (!admin) {
  await q(`INSERT INTO users (name, email, password_hash, role) VALUES ('Quản trị viên', $1, $2, 'ADMIN')
    ON CONFLICT (email) DO NOTHING`, [process.env.ADMIN_EMAIL, hashPassword(process.env.ADMIN_PASSWORD!)]);
}
if (process.env.NODE_ENV !== 'production') {
  const [demo] = await q(`SELECT id FROM users WHERE email IN ('svien@gmail.com', 'nvien@gmail.com') LIMIT 1`);
  if (!demo) await q(`INSERT INTO users (name, email, password_hash, role) VALUES
    ('Sinh viên demo', 'svien@gmail.com', $1, 'STUDENT'), ('Nhân viên demo', 'nvien@gmail.com', $1, 'COLLECTOR')
    ON CONFLICT (email) DO NOTHING`, [hashPassword('123')]);
}
await loadLastSeen();

const app = express();
app.set('trust proxy', 'loopback'); // web Next.js chuyển tiếp /api từ cùng máy
const parseJson = express.json({ limit: '20kb' });
// Các đường tải ảnh tự dùng bộ đọc JSON 4 MB riêng
const OWN_BODY_PARSER = [
  /^\/api\/collection-tasks\/[^/]+\/proof\/?$/i,
  /^\/api\/bins\/[^/]+\/photo\/?$/i,
  /^\/api\/incidents\/?$/i,
];
app.use((req, res, next) => {
  if ((req.method === 'POST' || req.method === 'PUT') && OWN_BODY_PARSER.some((re) => re.test(req.path))) return next();
  parseJson(req, res, next);
});
app.use('/api', api);
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0]?.message ?? 'Dữ liệu không hợp lệ' });
  if ((err as { status?: number })?.status === 413) return res.status(413).json({ error: 'Dữ liệu gửi lên quá lớn' });
  if ((err as { status?: number })?.status === 400) return res.status(400).json({ error: 'Dữ liệu không hợp lệ' });
  console.error(err);
  res.status(500).json({ error: 'Lỗi máy chủ' });
});

const server = createServer(app);
attachWebSocket(server);
startMqtt();
startSimulator();
const refreshTasks = () => syncCollectionTasks().catch((e: Error) => console.error('[nhiem vu]', e.message));
await refreshTasks();
setInterval(refreshTasks, 2000);

// Phát hiện thiết bị im lặng quá 2 chu kỳ gửi (bổ sung cho LWT của broker)
setInterval(async () => {
  try {
    for (const bin of await q<Bin>(`SELECT * FROM bins WHERE status = 'ACTIVE'`)) {
      if (lastSeen.has(bin.id) && connection(bin) === 'OFFLINE') {
        await openAlert(bin, 'OFFLINE', `Không nhận được tin từ ${clock(lastSeen.get(bin.id)!)} (quá 2 chu kỳ gửi ${bin.period_s} s)`);
        broadcast({ type: 'changed', bin_id: bin.id });
      }
    }
  } catch (e) {
    console.error('[watchdog]', (e as Error).message);
  }
}, 5000);

const port = Number(process.env.PORT ?? 4000);
server.listen(port, '0.0.0.0', () => console.log(`Backend chay tai http://localhost:${port} (API /api, WebSocket /ws)`));
