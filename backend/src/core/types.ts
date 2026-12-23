// Kiểu dùng chung của các module lõi: lấy từ web/lib/api-types.mts (CONTRACT mục 4), không khai báo lại.
import type { Overview } from '../../../web/lib/api-types.mts';
import type { Bin } from '../state.ts';

export type {
  Forecast, ForecastStatus, LatLng, LookupBin, ModeMetrics, PlanError, PlanRequest, PlanResponse, RouteMode, Source, SourceFilter,
  State, Unreachable, UnreachableReason, Vehicle, VehicleInfo,
} from '../../../web/lib/api-types.mts';
export type OverviewTotals = Overview['totals'];

// Cổng MQTT: chỉ đường cấu hình thiết bị (PUT /bins/:id/config, legacy PUT, thêm thùng) được dùng; đường quản lý KHÔNG nhận cổng này
export type MqttGateway = {
  publishConfig(bin: Bin): void;
  clearConfig(code: string): void;
  sendCommand(bin: Bin, cmd: Record<string, unknown>): boolean;
};
