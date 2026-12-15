const byId = id => document.getElementById(id);
const historyBin = byId("history-bin");
const historyRange = byId("history-range");
const historyNote = byId("history-note");
const historyPlot = byId("history-plot");
const historyCanvas = byId("chart");
const collectionStatus = byId("collection-status");
const clock = new Intl.DateTimeFormat("vi-VN", { timeStyle: "medium" });
const axisClock = new Intl.DateTimeFormat("vi-VN", { timeStyle: "short" });
const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "medium" });
const day = new Intl.DateTimeFormat("vi-VN", { day: "numeric", month: "numeric" });
const deviceStates = {
  online: ["Đang gửi", "active"],
  offline: ["Mất kết nối", "offline"],
  sensor_error: ["Lỗi cảm biến", "sensor-error"],
  never_seen: ["Chưa kết nối", ""],
};
let fullThreshold;
let historyChart;
let chartSnapshot;
let historyRequest = 0;
let binsRequest = 0;
const savingCollections = new Set();
const pendingCollections = new Map();

function element(tag, label) {
  const node = document.createElement(tag);
  if (label !== undefined) node.textContent = label;
  return node;
}

async function getJson(url, options = {}) {
  const response = await fetch(url, { ...options, cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("API không khả dụng");
  return response.json();
}

function renderBins({ bins, full_threshold }) {
  fullThreshold = full_threshold;
  const reporting = bins.filter(bin => bin.online);
  byId("priority").textContent = bins.filter(bin => bin.needs_collection).length;
  byId("online").textContent = reporting.length + "/" + bins.length;
  const offline = bins.filter(bin => bin.device_state === "offline").length;
  const faults = bins.filter(bin => bin.device_state === "sensor_error").length;
  byId("device-summary").textContent = `${offline} mất kết nối · ${faults} lỗi cảm biến`;
  byId("threshold").textContent = "Mức đầy từ " + full_threshold + "%";
  // The API sorts reporting bins by fill level, highest first.
  const fullest = reporting[0];
  byId("fullest").textContent = fullest ? `${fullest.fill_percent}%` : "—";
  byId("fullest-bin").textContent = fullest ? `${fullest.name} · ${fullest.area}` : "Chưa có số đo mới";

  const areas = new Map();
  for (const bin of bins) {
    if (!areas.has(bin.area)) areas.set(bin.area, []);
    if (bin.online) areas.get(bin.area).push(bin.fill_percent);
  }
  byId("areas").replaceChildren(...Array.from(areas.entries()).sort(([left], [right]) =>
    left.localeCompare(right, "vi")).map(([area, levels]) => {
    const item = element("li", area);
    const average = levels.length ? Math.round(levels.reduce((sum, level) => sum + level, 0) / levels.length) + "%" : "—";
    item.append(element("strong", average));
    return item;
  }));

  const focusedAction = document.activeElement?.matches(".collection-button") ? document.activeElement.id : null;
  byId("bins").replaceChildren(...bins.map(bin => {
    const row = element("tr");
    const name = element("td", bin.name);
    name.append(element("small", bin.bin_id + " · " + bin.source));
    const fill = element("td", bin.fill_percent === null ? "—" : bin.fill_percent + "%");
    if (bin.fill_percent !== null) {
      const meter = element("progress");
      meter.max = 100;
      meter.value = bin.fill_percent;
      meter.setAttribute("aria-label", "Mức đầy của " + bin.name);
      fill.append(meter);
      if (!bin.online && !bin.awaiting_reading) fill.append(element("small", "Mức đo trước đó"));
    }
    const state = element("td");
    let [label, tone] = deviceStates[bin.device_state];
    if (bin.needs_collection) [label, tone] = ["Cần thu gom", "urgent"];
    if (bin.online && bin.awaiting_reading) label = "Đã thu gom";
    const status = element("span", label);
    status.className = "status " + tone;
    state.append(status);
    const timestamps = element("td");
    timestamps.className = "device-timestamps";
    const contact = bin.last_contact_at;
    timestamps.append(
      element("small", `Liên lạc · ${contact === null ? "—" : dateTime.format(contact * 1000)}`),
      element("small", `Số đo · ${bin.latest ? dateTime.format(bin.latest.received_at * 1000) : "—"}`),
    );
    const action = element("td");
    const saving = savingCollections.has(bin.bin_id);
    const button = element("button", saving ? "Đang ghi nhận…" : "Xác nhận thu gom");
    button.id = "collect-" + bin.bin_id;
    button.type = "button";
    button.className = bin.needs_collection ? "collection-button urgent" : "collection-button";
    button.disabled = saving || bin.awaiting_reading;
    button.setAttribute("aria-label", `Xác nhận thu gom ${bin.name}`);
    button.addEventListener("click", () => recordCollection(bin, button));
    action.append(button);
    row.append(name, element("td", bin.area), fill, state, timestamps, action);
    return row;
  }));
  if (focusedAction) byId(focusedAction)?.focus({ preventScroll: true });

  if (!historyBin.options.length) {
    historyBin.replaceChildren(...bins.map(bin => new Option(bin.name, bin.bin_id)));
  }
}

function setHistoryNote(message) {
  if (historyNote.textContent !== message) historyNote.textContent = message;
}

function drawHistory(readings, collections, startAt, endAt) {
  const points = readings.map(row => ({ x: row.received_at * 1000, y: row.fill_percent, order: row.id }));
  for (const event of collections) {
    points.push({ x: event.collected_at * 1000, y: 0, order: event.last_reading_id + 0.5, reset: true });
  }
  points.sort((a, b) => a.x - b.x || a.order - b.order);
  const markers = collections.map(event => ({ x: event.collected_at * 1000, y: 96 }));
  const last = points.at(-1);
  const lastCollection = markers.at(-1);
  const snapshot = JSON.stringify([historyBin.value, fullThreshold, startAt, endAt, points, markers]);
  historyPlot.hidden = false;
  if (snapshot === chartSnapshot) return;

  byId("history-latest").hidden = !last;
  byId("history-latest").textContent = last ? last.y + "%" : "";
  byId("history-threshold").textContent = `Ngưỡng thu gom ${fullThreshold}%`;
  byId("history-collection-key").hidden = !lastCollection;
  const summary = byId("history-collections");
  summary.hidden = !lastCollection;
  summary.textContent = lastCollection
    ? `${markers.length} lần thu gom · Gần nhất lúc ${dateTime.format(lastCollection.x)}` : "";
  historyCanvas.setAttribute("aria-label",
    `Biểu đồ có ${readings.length} mẫu và ${markers.length} lần thu gom. Mức cuối ${last.y}%.`);

  if (!historyChart) {
    historyChart = new Chart(historyCanvas, {
      type: "line",
      data: { datasets: [{
        label: "Mức đầy",
        borderColor: "#236746",
        backgroundColor: "rgba(35, 103, 70, 0.09)",
        borderWidth: 2.5,
        fill: "origin",
        pointRadius: context => {
          const count = context.dataset.data.length;
          if (context.dataIndex === count - 1) return 4;
          return count <= 60 ? 1.5 : 0;
        },
        pointHoverRadius: 5,
      }, {
        type: "scatter",
        label: "Đã thu gom",
        pointStyle: "rectRot",
        pointRadius: 5,
        pointHoverRadius: 7,
        backgroundColor: "#226ea0",
        borderColor: "#fff",
        borderWidth: 1,
      }] },
      options: {
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: "nearest", axis: "x", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: {
            title: ([item]) => dateTime.format(item.parsed.x),
            label: item => item.dataset.type === "scatter" ? "Đã thu gom"
              : item.raw.reset ? "Mức đầy sau thu gom 0%" : `Mức đầy ${item.parsed.y}%`,
          } },
        },
        scales: {
          x: { type: "linear", grid: { display: false }, ticks: {
            maxRotation: 0,
            maxTicksLimit: 5,
            callback: (value, _index, ticks) => {
              const spansDays = day.format(ticks[0].value) !== day.format(ticks.at(-1).value);
              return spansDays ? [day.format(value), axisClock.format(value)] : axisClock.format(value);
            },
          } },
          y: { min: 0, max: 100, ticks: { stepSize: 25, callback: value => value + "%" },
            grid: { color: "#e8ede7" } },
        },
      },
      plugins: [{
        id: "historyGuides",
        beforeDatasetsDraw(chart) {
          const { ctx, chartArea, scales } = chart;
          const y = scales.y.getPixelForValue(fullThreshold);
          ctx.save();
          ctx.strokeStyle = "#a25525";
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.moveTo(chartArea.left, y);
          ctx.lineTo(chartArea.right, y);
          ctx.stroke();
          ctx.strokeStyle = "#6b9fbe";
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          for (const marker of chart.data.datasets[1].data) {
            const x = scales.x.getPixelForValue(marker.x);
            ctx.moveTo(x, chartArea.top);
            ctx.lineTo(x, chartArea.bottom);
          }
          ctx.stroke();
          ctx.restore();
        },
      }],
    });
  }

  historyChart.data.datasets[0].data = points;
  historyChart.data.datasets[1].data = markers;
  historyChart.options.scales.x.min = startAt * 1000;
  historyChart.options.scales.x.max = endAt * 1000;
  historyChart.update("none");
  chartSnapshot = snapshot;
}

async function updateHistory() {
  const id = historyBin.value;
  if (!id) return;
  const period = historyRange.value;
  const label = historyRange.selectedOptions[0].textContent;
  const request = ++historyRequest;
  try {
    const { readings, collections, start_at, end_at } = await getJson(
      "/api/bins/" + encodeURIComponent(id) + "/history?range=" + encodeURIComponent(period));
    if (request !== historyRequest) return;
    const last = readings.at(-1);
    setHistoryNote(last
      ? `${readings.length} mẫu trong ${label} qua · Lần đo cuối ${dateTime.format(last.received_at * 1000)}`
      : `Thùng này chưa có số đo trong ${label} qua.`);
    if (!last && !collections.length) {
      historyPlot.hidden = true;
      return;
    }
    drawHistory(readings, collections, start_at, end_at);
  } catch {
    if (request !== historyRequest) return;
    historyPlot.hidden = true;
    setHistoryNote("Chưa hiển thị được lịch sử.");
  }
}

async function recordCollection({ bin_id: id, name }, button) {
  if (savingCollections.has(id)) return;
  if (!pendingCollections.has(id)) {
    // getRandomValues also works when the dashboard is served over local HTTP.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    pendingCollections.set(id, Array.from(bytes, value => value.toString(16).padStart(2, "0")).join(""));
  }

  savingCollections.add(id);
  button.disabled = true;
  button.textContent = "Đang ghi nhận…";
  collectionStatus.textContent = "";
  let event;
  try {
    event = await getJson("/api/bins/" + encodeURIComponent(id) + "/collections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event_id: pendingCollections.get(id) }),
    });
  } catch {
    collectionStatus.textContent = `Chưa xác nhận được lần thu gom của ${name}. Bấm lại ở dòng của thùng để thử lại.`;
    const currentButton = byId("collect-" + id);
    if (currentButton) {
      currentButton.disabled = false;
      currentButton.textContent = "Xác nhận thu gom";
    }
    return;
  } finally {
    savingCollections.delete(id);
  }
  pendingCollections.delete(id);
  collectionStatus.textContent = `Đã ghi nhận ${name} được thu gom lúc ${dateTime.format(event.collected_at * 1000)}.`;
  historyBin.value = id;
  historyPlot.hidden = true;
  setHistoryNote("Đang tải lịch sử…");
  await Promise.allSettled([updateBins(), updateHistory()]);
}

async function updateBins() {
  const request = ++binsRequest;
  const data = await getJson("/api/bins");
  if (request === binsRequest) renderBins(data);
}

async function refresh() {
  try {
    await updateBins();
    byId("connection").textContent = "Đồng bộ lúc " + clock.format(new Date());
    await updateHistory();
  } catch {
    byId("connection").textContent = "Mất kết nối với máy chủ";
  }
  setTimeout(refresh, 3000);
}

function changeHistoryFilter() {
  historyPlot.hidden = true;
  setHistoryNote("Đang tải lịch sử…");
  updateHistory();
}

historyBin.addEventListener("change", changeHistoryFilter);
historyRange.addEventListener("change", changeHistoryFilter);
refresh();
