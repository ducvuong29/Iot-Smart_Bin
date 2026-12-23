// Cấu hình thiết bị: PUT /bins/:id/config. Đây là đường DUY NHẤT của gói quản lý được phép đẩy MQTT, và chỉ khi cấu hình đổi.
import express from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth.ts';
import { clearConfig, publishConfig, sendCommand } from '../mqtt.ts';
import { binSummaries } from '../state.ts';
import { broadcast } from '../ws.ts';
import { makeBinService } from '../core/bin-service.ts';
import { binRepo, sendHttpError } from './bin-repo.ts';

export const binConfigApi = express.Router();
const service = makeBinService({ repo: binRepo, gateway: { publishConfig, clearConfig, sendCommand } });

binConfigApi.put('/:id/config', requireAuth('ADMIN'), async (req, res) => {
  try {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const bin = await service.updateConfig(id, req.body);
    broadcast({ type: 'changed', bin_id: bin.id });
    res.json((await binSummaries({ id, includeHidden: true }))[0]);
  } catch (e) { sendHttpError(res, e); }
});
