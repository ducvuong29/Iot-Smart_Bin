import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGeocoder, mapNominatim } from '../src/core/geocode.ts';
import { createCache, createLimiter } from '../src/core/rate-limiter.ts';

const env = { GEOCODER_URL: 'http://geo.test/', GEOCODER_USER_AGENT: 'smart-bin-ha-noi/1.0' };
const hit = (name: string, road: string, suburb: string, lat = '21.0', lon = '105.8') => ({
  display_name: `${name}, ${road}, ${suburb}, Hà Nội, Việt Nam`, lat, lon, type: 'yes', name, address: { road, suburb },
});
const ok = (body: unknown) => async () => ({ ok: true, status: 200, json: async () => body });

function fakeClock() {
  let t = 0;
  const sleeps: number[] = [];
  return { sleeps, now: () => t, sleep: async (ms: number) => { sleeps.push(ms); t += ms; } };
}

test('limiter: 3 lệnh gọi xếp hàng cách nhau >= 1,1 s', async () => {
  const clock = fakeClock();
  const limit = createLimiter(1100, clock);
  const starts: number[] = [];
  await Promise.all([1, 2, 3].map(() => limit(async () => { starts.push(clock.now()); })));
  assert.equal(starts.length, 3);
  assert.ok(starts[1] - starts[0] >= 1100 && starts[2] - starts[1] >= 1100, String(starts));
});

test('limiter: lỗi một lệnh không làm kẹt hàng đợi', async () => {
  const limit = createLimiter(0, fakeClock());
  await assert.rejects(limit(async () => { throw new Error('x'); }));
  assert.equal(await limit(async () => 5), 5);
});

test('cache LRU: đẩy mục cũ nhất, hết hạn', () => {
  let t = 0;
  const c = createCache<number>(2, 100, () => t);
  c.set('a', 1); c.set('b', 2); c.get('a'); c.set('c', 3);
  assert.equal(c.get('b'), undefined);
  assert.equal(c.get('a'), 1);
  t = 500;
  assert.equal(c.get('a'), undefined);
});

test('tắt (GEOCODER_URL rỗng) -> available:false, không gọi fetch', async () => {
  let n = 0;
  const g = createGeocoder({ GEOCODER_URL: '' }, async () => { n++; throw new Error('no'); });
  const r = await g.search('Đại Cồ Việt');
  assert.deepEqual([r.available, r.results.length, n], [false, 0, 0]);
  assert.match(r.error!, /chưa được bật/);
  assert.equal((await g.reverse(21, 105.8)).available, false);
});

test('gửi User-Agent từ env (không thông tin cá nhân), tham số lệch về Hà Nội', async () => {
  let url = '', ua = '';
  const g = createGeocoder(env, async (u, init) => { url = u; ua = init.headers['User-Agent']; return { ok: true, status: 200, json: async () => [] }; }, createLimiter(0, fakeClock()));
  await g.search('Tạ Quang Bửu');
  assert.equal(ua, 'smart-bin-ha-noi/1.0');
  assert.doesNotMatch(ua, /@/);
  assert.match(url, /^http:\/\/geo\.test\/search\?/);
  assert.match(url, /viewbox=105\.28,21\.40,106\.02,20\.55/);
  assert.match(url, /countrycodes=vn/);
  assert.match(url, /q=T%E1%BA%A1%20Quang/);
  const g2 = createGeocoder({ GEOCODER_URL: 'http://geo.test' }, async (_u, init) => { ua = init.headers['User-Agent']; return { ok: true, status: 200, json: async () => [] }; }, createLimiter(0, fakeClock()));
  await g2.reverse(21.0049, 105.8445);
  assert.equal(ua, 'smart-bin-ha-noi/1.0'); // mặc định chung
});

test('lỗi upstream (ném, 500, rác, timeout) -> available:false', async () => {
  const mk = (f: any) => createGeocoder(env, f, createLimiter(0, fakeClock()));
  const bad = [
    async () => { throw new Error('ECONNRESET'); },
    async () => ({ ok: false, status: 500, json: async () => ({}) }),
    async () => ({ ok: true, status: 200, json: async () => 'rác' }),
    async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } }),
    (_u: string, init: { signal: AbortSignal }) => new Promise((_r, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted')))),
  ];
  for (const [i, f] of bad.entries()) {
    const t0 = Date.now();
    const r = await mk(f).search('Đại Cồ Việt');
    assert.deepEqual([r.available, r.results.length], [false, 0], `case ${i}`);
    assert.ok(r.error);
    if (i === 4) assert.ok(Date.now() - t0 >= 5500); // chờ hết 6 s mới bỏ
  }
});

test('cache: lần 2 không gọi fetch lại; lỗi không bị cache', async () => {
  let n = 0;
  const g = createGeocoder(env, async () => { n++; return { ok: true, status: 200, json: async () => [hit('A', 'Đại Cồ Việt', 'Bách Khoa')] }; }, createLimiter(0, fakeClock()));
  await g.search('Đại Cồ Việt'); const r = await g.search('  đại cồ việt ');
  assert.equal(n, 1); assert.equal(r.results.length, 1);
  let calls = 0;
  const flaky = createGeocoder(env, async () => { calls++; if (calls === 1) throw new Error('x'); return { ok: true, status: 200, json: async () => [] }; }, createLimiter(0, fakeClock()));
  assert.equal((await flaky.search('abc')).available, false);
  assert.equal((await flaky.search('abc')).available, true);
});

test('giữ dấu tiếng Việt; short phân biệt hai kết quả cùng tên', () => {
  const res = mapNominatim([hit('Nhà C7', 'Tạ Quang Bửu', 'Bách Khoa'), hit('Nhà C7', 'Trần Đại Nghĩa', 'Bách Khoa', '21.001', '105.846'), { display_name: 'hỏng', lat: 'x' }]);
  assert.equal(res.length, 2); // mục hỏng bị bỏ
  assert.match(res[0].label, /Tạ Quang Bửu/);
  assert.notEqual(res[0].short, res[1].short);
  assert.match(res[0].short, /Tạ Quang Bửu/);
  assert.equal(res[1].lat, 21.001);
  assert.throws(() => mapNominatim('x'));
});
