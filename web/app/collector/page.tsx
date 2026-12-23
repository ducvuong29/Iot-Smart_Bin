'use client';
import Link from 'next/link';
import { useState } from 'react';
import { BinExplorer } from '@/components/BinExplorer';
import { FilterBar } from '@/components/FilterBar';
import { Shell } from '@/components/Shell';
import { TripPlanner, type TripMapState } from '@/components/TripPlanner';

// Điều phối thu gom cho nhân viên và quản trị: danh sách + bản đồ mọi thùng (toàn Hà Nội theo bộ lọc chung),
// chọn thùng rồi lập tuyến. Xác nhận đã thu: mở thùng từ danh sách/bản đồ, hoặc xác nhận từng điểm trong chuyến.
export default function CollectorPage() {
  return <Shell><Collector /></Shell>;
}

function Collector() {
  const [selected, setSelected] = useState<number[]>([]);
  const [map, setMap] = useState<TripMapState>({ route: null, start: null, end: null, pickMode: false });
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Thu gom</h1>
        <Link href="/trips">Chuyến thu gom</Link>
      </div>
      <FilterBar />
      <div className="card">
        <BinExplorer mode="select" selected={selected} onSelectionChange={setSelected} extraMapProps={map} />
      </div>
      <TripPlanner selected={selected} onSelectionChange={setSelected} onMapChange={setMap} />
    </>
  );
}
