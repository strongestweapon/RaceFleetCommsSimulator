import { ILCA_LAYOUTS } from './ilca-course.js';
import { ANTENNA_FIELDS, COMPARISON_FIELDS, COMPARISON_VERSION, MODES, comparisonSettings, offeredKbps } from './link-comparison.js';
import { comparisonNotes, hardwareNotes } from './link-comparison-notes.js';

const $ = id => document.getElementById(id);
const modes = Object.keys(MODES);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const n = (value, digits = 1) => Number.isFinite(value) ? Number(value.toFixed(digits)).toLocaleString('ko-KR', { maximumFractionDigits: digits }) : '—';
const pct = value => Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : '—';
const fmtKm = value => value ? `${n(value / 1000, 3)} km` : '—';
const fmtMs = value => Number.isFinite(value) ? `${n(value)} ms` : '—';
const statusText = { pass: '모형 기준 충족', capacity: '용량 부족', link: '링크 마진 부족', availability: '채널·앞단 가용성 부족' };
const modelText = { surface: '수면 two-ray', free: '자유공간' };
const layoutNames = { ilcaStart: 'ILCA · 스타트', ilcaBeat: 'ILCA · 첫 업윈드', ilcaMark: 'ILCA · 풍상 회항',
  ilcaDownwind: 'ILCA · 다운윈드', ilcaLeeward: 'ILCA · 풍하 게이트', spread: '분산', start: '스타트', split: '양쪽으로 분리', leader: '선두 이탈', chain: '일렬' };
const settingsTabs = { transmit: '운용·전파', antenna: '안테나·수신기', protocol: '프레임·앞단 BLE', course: '코스' };
const selects = {
  boats: [[30, '30척'], [100, '100척']],
  model: Object.entries(modelText),
  saveMode: [['domestic', '국내 설계'], ['equal', '동일 EIRP · RF 비교']],
  front: [['ble', 'BLE로 애드온 연동'], ['wired', '직결·내장 무선']],
  shadowSide: [['bow','선수'], ['stern','선미'], ['port','좌현'], ['starboard','우현']],
  layout: [...ILCA_LAYOUTS, 'spread', 'start', 'split', 'leader', 'chain'].map(id => [id, layoutNames[id] ?? id])
};

function input(config, key, label, radio) {
  const value = radio ? config.radios[radio][key] : config[key];
  const name = radio ? `${radio}.${key}` : key;
  const control = selects[key] ?
    `<select data-setting="${name}">${selects[key].map(([val, title]) => `<option value="${val}"${val === value ? ' selected' : ''}>${title}</option>`).join('')}</select>` :
    (() => {
      const [min, max, step] = (radio ? ANTENNA_FIELDS : COMPARISON_FIELDS)[key];
      return `<input type="number" min="${min}" max="${max}" step="${step}" data-setting="${name}" value="${value}">`;
    })();
  return `<label>${label}${control}</label>`;
}

function table(headers, rows, className = '') {
  return `<table class="link-table ${className}"><thead><tr>${headers.map(x => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${
    rows.map(row => `<tr><th scope="row">${row[0]}</th>${row.slice(1).map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
const status = result => `<span class="link-verdict ${result}">${statusText[result]}</span>`;
const coloredName = id => `<span class="link-swatch" style="--swatch:${MODES[id].color}"></span>${MODES[id].label}`;
const badge = text => `<span class="link-badge">${text}</span>`;

function renderSettings(container, config, page) {
  const group = entries => `<div class="link-input-grid">${entries.map(entry => input(config, ...entry)).join('')}</div>`;
  if (page === 'transmit') {
    container.innerHTML = group([
      ['saveMode', '출력 비교 기준'], ['equalEirp', '동일 EIRP 목표 (dBm)'], ['sigma', '페이딩 표준편차 (dB)'],
      ['margin', '표기 감도 대비 여유 (dB)'], ['excess', '공통 추가 손실 (dB)'], ['body', '선체·사람 최대 가림 (dB)'],
      ['shadowSide', '가림 방향'], ['polarization', '기울기·편파 손실 배율'], ['waveHeight', '유의 파고 (m)'],
      ['wavePeriod', '파도 주기 (초)'], ['wavesDb', '파도 가림 가정 (dB/m)'], ['collision', '시도당 외부 충돌 (%)'],
      ['lbtBusy', 'LBT 감지당 채널 사용 중 (%)'], ['holdoff', 'LBT 재감지 전 대기 (ms)']
    ]) + '<p class="link-footnote">바쁨과 충돌의 기본 0%는 간섭이 없는 모의 조건입니다. 2.4GHz 애드온과 BLE의 동시 운용 영향은 프레임·앞단 BLE에서 따로 조절합니다.</p>';
  } else if (page === 'antenna') {
    const labels = [['txCap', '송신 상한 dBm'], ['txGain', '송신 지향 이득 dBi'], ['txEfficiency', '송신 효율 %'],
      ['txLoss', '송신 설치 손실 dB'], ['rxGain', '수신 지향 이득 dBi'], ['rxEfficiency', '수신 효율 %'], ['rxLoss', '수신 설치 손실 dB']];
    container.innerHTML = group([['boatHeight','경기정 높이 (m)'], ['coachHeight','코치보트 높이 (m)'], ['krChannels','SX1302 수신 채널'],
      ['cssRadios','SX1280 수신 체인'], ['bleRadios','GATT 중앙 장치'], ['connections','중앙 장치당 연결 한도']]) +
      `<div class="link-antenna-grid">${modes.map(id => `<fieldset><legend>${coloredName(id)}</legend>${labels.map(entry => input(config, ...entry, id)).join('')}</fieldset>`).join('')}</div>
      <p class="link-footnote">지향 이득에 효율과 케이스·급전 손실을 한 번씩 적용합니다. 실현 이득을 알고 있으면 그 값과 효율 100%를 입력하세요. BLE 3연결 초과는 중앙 장치 구성 변경이 필요합니다.</p>`;
  } else if (page === 'protocol') {
    container.innerHTML = group([['loraHeader','LoRa 앱 헤더 (B)'], ['mic','LoRa 인증 태그 (B)'], ['maxAttempts','보고서당 총 시도 상한'],
      ['guard','LoRa 슬롯 여유 (ms)'], ['front','LoRa 앞단 연결'], ['frontDelay','앞단 BLE 지연 예산 (ms)'],
      ['frontReconnect','앞단 BLE 재연결 주기 (초)'], ['frontOutage','재연결 중단 길이 (초)'], ['coexistence','CSS와 앞단 BLE 근접 충돌 (%)']]) +
      '<p class="link-footnote">LoRa는 ACK 없이 시도 횟수만큼 반복합니다. BLE 재시도 예약은 링크 계층 ACK 기반입니다. 태그를 0으로 설정하면 BLE LL 암호화 오버헤드도 제외됩니다. 재연결 주기 0은 중단을 모의하지 않습니다.</p>';
  } else {
    container.innerHTML = group([['layout','배치'], ['legLength','풍상 레그 (m)'], ['spacing','배치·스타트 폭 설정 (m)'],
      ['leewardOffset','풍하 게이트 위치 (m)'], ['speed','경기정 속도 (kn)'], ['seed','공통 난수 시드']]) +
      '<div class="link-import-actions"><button type="button" id="link-copy-base">탐색 설정 가져오기</button><button type="button" id="link-defaults">비교 기본값</button></div><p class="link-footnote">코스·풍하 게이트·속도·파도·시드·유효 데이터·주기·안테나 높이를 가져옵니다. PHY와 국내 출력 제한은 비교 프로파일을 적용합니다.</p>';
  }
}

function renderOverview(result) {
  const { config: c, summaries, requiredKbps } = result;
  $('link-conditions').textContent = `${modelText[c.model]} · 경기정 ${n(c.boatHeight)}m / 코치 ${n(c.coachHeight)}m · 페이딩 σ ${n(c.sigma)}dB · ${selects.saveMode.find(([id]) => id === c.saveMode)[1]}${c.saveMode === 'equal' ? ` ${n(c.equalEirp)}dBm` : ''}`;
  $('link-legend').innerHTML = modes.map(coloredName).join(' ');
  $('link-overview').innerHTML = table(['방식', '같은 유효율 최대 거리', `${fmtKm(c.distance)} 판정 · 최저 수신`, '참조 거리 최대 유효량', '참조 거리 PHY · 수신'], modes.map(id => {
    const s = summaries[id], a = s.atRange, p = a.plan;
    const power = p && (p.powers[a.worstBoat.lane - 1] ?? p.powers[0]);
    const radio = p ? `${p.phy} · ${id === 'sub' ? `${p.lanes}ch / SX1302 1대` : `${p.lanes} RF 체인`}<small>도통 ${n(power.conducted, 1)} / EIRP ${n(power.eirp, 1)} dBm · ${p.attempts}회 예약</small>` : `${s.rxInventory}대 구성`;
    const capReason = s.requiredBleRadios && s.requiredBleRadios > c.bleRadios ? ` · 중앙 ${s.requiredBleRadios}대 필요` : '';
    const max = s.maxGoodput.hz ? `${n(s.maxGoodput.deliveredKbps, 2)} kbps · ${s.maxGoodput.capped ? '≥' : ''}${n(s.maxGoodput.hz, 2)}Hz` : '—';
    const horizon = s.range.meters ? `${s.range.capped ? '≥' : ''}${fmtKm(s.range.meters)}` : '—';
    return [`<button type="button" class="link-mode-link" data-link-mode="${id}">${coloredName(id)}</button>`, horizon,
      `${status(a.status)}${p ? ` · ${pct(a.worst)}` : capReason}`, max, radio];
  }), 'link-overview-table');
  $('link-overview-note').textContent = `요구 유효량 ${n(requiredKbps, 3)} kbps · 경기정별 ${n(c.target)}% · 생성 후 ${n(c.deadline)}ms · 실선은 경기정별 기준 충족 · 모형 추정`;
}

function renderMatrix(result) {
  const { config: c, summaries, antennaSweep, crossover } = result;
  const allRates = summaries.sub.byFleet[30].rates.map(r => r.hz);
  $('link-matrix').innerHTML = table(['방식', '경기정', ...allRates.map(hz => `${n(hz, 2)}Hz 최대 거리`),
    `${fmtKm(c.distance)} 최대 갱신`, `전 배 ${fmtKm(c.distance)} · ${n(c.hz, 2)}Hz`], modes.flatMap(id => {
    const s = summaries[id];
    return [30, 100].map(boats => {
      const group = s.byFleet[boats];
      return [coloredName(id), `${boats}척`, ...group.rates.map(r => r.range.meters ?
        `${r.range.capped ? '≥' : ''}${fmtKm(r.range.meters)}<small>${n(r.required, 3)} kbps 요구</small>` :
        `${r.capacity ? '미충족' : '용량 부족'}<small>${n(r.required, 3)} kbps 요구</small>`),
      group.maxUpdates.hz ? `${group.maxUpdates.capped ? '≥' : ''}${n(group.maxUpdates.hz, 2)}Hz<small>${n(group.maxUpdates.deliveredKbps, 2)} kbps</small>` : '—',
      s.singleBoatsAtDistance.boats ? `${s.singleBoatsAtDistance.capped ? '≥' : ''}${s.singleBoatsAtDistance.boats}척` : '—'];
    });
  }), 'link-matrix-table');
  const cross = crossover === null ? '0–40dB 내 전환점 없음' : crossover === 0 ? '추가 손실이 없어도 2.4 GHz 거리가 더 김' : `약 ${n(crossover)}dB부터 2.4 GHz 거리 우세`;
  $('link-antenna-sweep').innerHTML = `<h3>920 MHz 경기정 안테나 추가 손실 · ${c.boats}척 · ${n(c.hz, 2)}Hz</h3>
    <div class="link-sweep-values">${antennaSweep.map(row => `<span>+${row.loss}dB <strong>${fmtKm(row.meters)}</strong></span>`).join('')}
    <span>전환점 <strong>${cross}</strong></span></div>`;
}

function selectBoats(result, id, view, boatSelect) {
  const previous = Number(boatSelect.value);
  const report = result?.summaries[id][view];
  boatSelect.replaceChildren(new Option('최저 수신 경기정', '0'));
  for (const row of report?.boats ?? []) boatSelect.add(new Option(`경기정 ${row.boat} · ${pct(row.probability)}`, String(row.boat)));
  boatSelect.value = previous && report?.boats?.[previous - 1] ? String(previous) : '0';
}

function metrics(entries) {
  return `<dl class="link-metrics">${entries.map(([key, value]) => `<div><dt>${key}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

function renderDetails(result, id, view, selectedBoat) {
  const container = $('link-detail');
  const { config: c, summaries } = result;
  const s = summaries[id], a = s[view], p = a.plan, notes = hardwareNotes[id];
  const qualification = c.saveMode === 'equal' ? 'RF 계산용 / 국내 적합성 미확인' : '국내 설계 기준 / 최종 적합성 확인';
  if (!p) {
    const lacksCentrals = s.requiredBleRadios && s.requiredBleRadios > c.bleRadios;
    container.innerHTML = `<h3>${status(a.status)}</h3><p>${lacksCentrals ?
      `중앙 ${c.bleRadios}대 × ${c.connections}연결 = ${c.bleRadios * c.connections}척. 이 선단에는 최소 ${s.requiredBleRadios}대가 필요합니다.` :
      '선택한 EIRP, 갱신 주기와 지연 안에 송신 슬롯을 배정할 수 있는 설정이 없습니다.'}</p>
      <p>단일 링크 최대 거리 ${fmtKm(s.singleRange.meters)} · 참조 거리 수신 ${s.one.plan ? pct(s.one.worst) : '—'} · 최대 갱신 ${s.singleMaxHz.hz ? `${s.singleMaxHz.capped ? '≥' : ''}${n(s.singleMaxHz.hz, 2)}Hz` : '—'}</p>
      <p class="link-footnote">${notes.join(' · ')}</p>`;
    return;
  }
  const row = a.boats[selectedBoat - 1] ?? a.worstBoat;
  const pw = p.powers[row.lane - 1] ?? p.powers[0];
  const radio = c.radios[id];
  const validation = view === 'atRange' ? s.validation : view === 'course' ? s.courseValidation : null;
  const sampled = validation?.byBoat[row.boat - 1];
  const ble = id === 'ble' || id === 'coded';
  const channels = ble ? `37 도약 · ${p.lanes} RF 체인` : p.frequencies.map(x => n(x, 2)).join(' / ') + ' MHz';
  const rfBytes = ble ? `${p.pduBytes}B LL 본문 · GATT 값 ${p.valueBytes}B` : `${p.valueBytes}B · 헤더 ${c.loraHeader}B + MIC ${c.mic}B`;
  container.innerHTML = `<div class="link-detail-summary"><strong>${coloredName(id)} · 경기정 ${row.boat}${row.boat === a.worstBoat.boat ? ' · 최저 수신' : ''}</strong>
     ${status(a.status)} ${badge(qualification)}</div>
     ${metrics([
       ['경기정 · 선단 평균', `${pct(row.probability)} · ${pct(a.mean)}`],
       ['선단 최저 · 실제 최대거리', `${pct(a.worst)} · ${fmtKm(a.farthest)}`],
       ['수신전력 · 감도 · 유효 마진', `${n(row.rssi)} / ${n(p.sensitivity)} dBm · ${n(row.margin)} dB`],
       ['PHY · 명목 속도', `${p.phy} · ${n(p.kbps, 2)} kbps${ble ? '' : ' (FEC 전)'}`],
       ['도통 출력 · EIRP', `${n(pw.conducted, 2)} / ${n(pw.eirp, 2)} dBm${ble ? ` · 코치 ${n(pw.coachEirp)} dBm` : ''}`],
       ['안테나 순이득 · 설치 손실', `송신 ${n(pw.netTx)} / 수신 ${n(pw.netRx)} dBi · 설치 ${n(radio.txLoss)}/${n(radio.rxLoss)} dB`],
       ['채널·중앙 수신기', `${channels} · ${p.hardwareCount}대`],
       ['패킷 · 슬롯 · 시도', `${fmtMs(p.airtimeMs)} · ${fmtMs(ble ? p.interval : p.slot)} · ${p.attempts}회 예약`],
       ['채널 점유 · 경기정 송신 duty', `${n(p.airOccupancy, 2)}% · ${n(p.txDuty, 2)}%${ble ? ' (유휴 포함)' : ''}`],
       ['지연 중앙값 · P95 · 정보 나이', `${fmtMs(row.p50)} · ${fmtMs(row.p95)} · ${fmtMs(row.aoi)}`],
       ['무선 본문 · 유효 데이터', `${rfBytes} · 유효 ${c.payload}B`],
       ['링크 · 충돌 · LBT · 앞단 실패', `${pct(row.weak)} · ${pct(row.collision)} · ${pct(row.busy)} · ${pct(row.upstream)}`]
     ])}
     <p class="link-footnote">${p.front.active ? `앞단 BLE ${fmtMs(p.front.delay)} · 가용성 ${pct(p.front.availability)} · 유휴 연결 부담 별도. ` : ''}${notes[0]} · ${notes[1]}.</p>
     <p class="link-footnote">${notes[2]}. ${notes[3]}.</p>
     ${view === 'course' ? `<p class="link-course-phases">${Object.entries(s.coursePhases).map(([layout, phase]) =>
       `<span>${layoutNames[layout].replace('ILCA · ', '')} <strong class="link-verdict ${phase.status}">${pct(phase.worst)}</strong> <small>${fmtKm(phase.farthest)}</small></span>`).join('')}</p>` : ''}
     ${validation ? `<p class="link-validation-line">표본 ${validation.seeds.length}시드 × ${validation.seconds}초 · 선단 최저(시드별) ${pct(validation.worstSeed)}~${pct(validation.bestSeed)} · 전원 수신 ${validation.completeRounds}/${validation.observationsPerBoat}회 · 경기정 ${row.boat} ${sampled.received}/${validation.observationsPerBoat} · 정보 나이 ${fmtMs(sampled.aoi)}</p>` : ''}`;
}

function drawChart(canvas, result, graphKind, cursor) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  const left = 43, right = w - 15, top = 12, bottom = h - 26;
  if (bottom <= top) return;
  const { config: c, requiredKbps, xMax } = result;
  const curves = graphKind === 'capacity' ? result.capacityChart : result.charts;
  const requirement = requiredKbps * c.target / 100;
  const yMax = Math.max(requiredKbps, ...Object.values(curves).flat().map(p => p.kbps ?? 0)) * 1.1;
  const x = d => left + (right - left) * d / xMax;
  const y = value => bottom - (bottom - top) * value / yMax;
  ctx.font = '10px system-ui';
  ctx.strokeStyle = '#314866';
  ctx.fillStyle = '#bac6d6';
  ctx.textAlign = 'right';
  ctx.fillText('kbps', left - 6, top + 7);
  for (let i = 0; i <= 4; i++) {
    const value = yMax * i / 4, pos = y(value);
    ctx.beginPath(); ctx.moveTo(left, pos); ctx.lineTo(right, pos); ctx.stroke();
    if (i !== 4) ctx.fillText(n(value, 1), left - 7, pos + 3);
  }
  ctx.textAlign = 'center';
  for (let i = 0; i <= 6; i++) {
    const meters = i * xMax / 6;
    ctx.fillText(`${n(meters / 1000, 2)}${i === 6 ? ' km' : ''}`, x(meters), h - 7);
  }
  ctx.setLineDash([4, 3]);
  const reference = x(c.distance);
  ctx.strokeStyle = '#7286a7';
  ctx.beginPath(); ctx.moveTo(reference, top); ctx.lineTo(reference, bottom); ctx.stroke();
  ctx.strokeStyle = '#b0bfd4';
  ctx.beginPath(); ctx.moveTo(left, y(requirement)); ctx.lineTo(right, y(requirement)); ctx.stroke();
  ctx.fillStyle = '#d1dcef';
  ctx.textAlign = 'left';
  ctx.fillText(`목표 최소 ${n(requirement, 2)} kbps`, left + 5, Math.max(top + 10, y(requirement) - 4));
  ctx.setLineDash([]);
  modes.forEach((id, index) => {
    const points = curves[id].filter(p => p.meters <= xMax && p.kbps !== null);
    if (!points.length || (graphKind === 'capacity' && points.every(p => p.kbps === 0))) return;
    ctx.strokeStyle = MODES[id].color;
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1], to = points[i];
      const passes = from.status === 'pass' && to.status === 'pass';
      ctx.setLineDash(passes ? [] : [4, 3]);
      ctx.lineWidth = passes ? 2.5 : 1.4;
      ctx.beginPath(); ctx.moveTo(x(from.meters), y(from.kbps)); ctx.lineTo(x(to.meters), y(to.kbps)); ctx.stroke();
    }
    ctx.setLineDash([]);
    const distance = result.summaries[id].range.meters;
    if (distance && graphKind !== 'capacity') {
      const end = Math.min(right, x(distance));
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = MODES[id].color;
      ctx.fillRect(left, bottom - 4 - index * 3, end - left, 2);
      ctx.globalAlpha = 1;
    }
  });
  if (cursor != null && cursor >= left && cursor <= right) {
    const meters = (cursor - left) / (right - left) * xMax;
    const values = modes.flatMap(id => {
      const points = curves[id].filter(p => p.kbps !== null);
      if (!points.length) return [];
      const near = points.reduce((best, p) => Math.abs(p.meters - meters) < Math.abs(best.meters - meters) ? p : best);
      return [[id, near]];
    });
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#bac6d6';
    ctx.beginPath(); ctx.moveTo(cursor, top); ctx.lineTo(cursor, bottom); ctx.stroke();
    const start = cursor + 187 > right ? cursor - 185 : cursor + 7;
    const infoHeight = 20 + values.length * 14;
    ctx.fillStyle = '#142035';
    ctx.fillRect(start, top + 3, 177, infoHeight);
    ctx.strokeStyle = '#516b8a';
    ctx.strokeRect(start, top + 3, 177, infoHeight);
    ctx.fillStyle = '#f6f8fb';
    ctx.fillText(`가까운 표본 · ${n(meters, 0)} m`, start + 7, top + 16);
    values.forEach(([id, p], i) => {
      ctx.fillStyle = MODES[id].color;
      ctx.fillText(`${MODES[id].label} ${n(p.kbps, 2)} kbps`, start + 7, top + 30 + i * 14);
    });
  }
}

function parseSaved(contents) {
  const file = JSON.parse(contents);
  if (file?.comparisonVersion !== COMPARISON_VERSION || !file.config) throw new Error('통신 방식 비교의 JSON 파일을 선택하세요.');
  const sampled = Object.values(file.summaries ?? {}).find(s => s?.validation)?.validation;
  const validation = Number.isInteger(sampled?.seeds?.length) && sampled.seeds.length <= 8 &&
    Number.isInteger(sampled.seconds) && sampled.seconds > 0 && sampled.seconds <= 180 ?
    { seeds: sampled.seeds.length, seconds: sampled.seconds } : undefined;
  return { config: comparisonSettings(file.config), validation };
}

export function setupLinkComparison({ getBase, saveJson, openJson }) {
  const dialog = $('link-comparison'), canvas = $('link-chart'), tabs = $('link-tabs'), settings = $('link-settings-body');
  const storageKey = 'racefleet-link-comparison-v1';
  let config = comparisonSettings();
  try { config = comparisonSettings(JSON.parse(localStorage.getItem(storageKey))); } catch {}
  let settingsPage = 'transmit', page = 'compare', result, worker, request = 0, timer, cursor;
  let activeId = 'sub';
  const graphType = $('link-graph-kind');
  const view = $('link-view'), boat = $('link-boat');
  for (const id of modes) $('link-mode').add(new Option(MODES[id].label, id));
  const draw = () => { if (result && dialog.open && page === 'compare') drawChart(canvas, result, graphType.value, cursor); };
  const detail = (updateSelect = false) => {
    if (!result) return;
    if (updateSelect) selectBoats(result, activeId, view.value, boat);
    renderDetails(result, activeId, view.value, Number(boat.value));
  };
  const showForm = () => {
    $('comparison-controls').innerHTML = [
      ['boats', '경기정'], ['hz', '경기정당 갱신 (Hz)'], ['payload', '유효 데이터 (B)'],
      ['target', '경기정별 성공 (%)'], ['deadline', '허용 지연 (ms)'], ['distance', '참조 거리 (m)'], ['model', '전파 모델']
    ].map(([key, label]) => input(config, key, label)).join('');
    renderSettings(settings, config, settingsPage);
  };
  const progress = (message, busy = false) => {
    $('link-progress').textContent = message;
    $('link-save').disabled = busy || !result;
    $('link-validate').disabled = busy || !result;
  };
  const calculate = (validation) => {
    clearTimeout(timer);
    progress(validation ? `${validation.seeds}시드 × ${validation.seconds}초 검증 중` : '계산 중', true);
    if (!worker) {
      worker = new Worker(new URL('./link-comparison-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        if (data.request !== request) return;
        if (data.error) { result = null; progress(data.error); return; }
        result = data.result;
        renderOverview(result);
        renderMatrix(result);
        detail(true);
        draw();
        const sampled = modes.map(id => result.summaries[id].validation).find(Boolean);
        progress(sampled ? `${sampled.seeds.length}시드 검증 완료` : '계산 완료');
      };
      worker.onerror = error => { result = null; progress(error.message || '비교 계산을 시작할 수 없습니다.'); worker.terminate(); worker = null; };
    }
    worker.postMessage({ request: ++request, config, validation });
  };
  const replaceConfig = (newConfig, refresh = true, validation) => {
    config = comparisonSettings(newConfig);
    try { localStorage.setItem(storageKey, JSON.stringify(config)); } catch {}
    if (refresh) showForm();
    result = null;
    request++;
    clearTimeout(timer);
    progress('업데이트 중', true);
    timer = setTimeout(() => calculate(validation), 50);
  };
  function showPage(next) {
    page = next;
    for (const tab of tabs.querySelectorAll('button')) tab.setAttribute('aria-pressed', String(tab.dataset.linkPage === page));
    for (const panel of dialog.querySelectorAll('[data-link-panel]')) panel.hidden = panel.dataset.linkPanel !== page;
    if (page === 'details') detail(true);
    if (page === 'compare') requestAnimationFrame(draw);
  }
  $('open-link-comparison').onclick = () => {
    dialog.showModal();
    showForm();
    if (!result) calculate();
    else draw();
  };
  tabs.onclick = event => {
    const next = event.target.closest('[data-link-page]')?.dataset.linkPage;
    if (next) showPage(next);
  };
  const changeSetting = event => {
    if (!event.target.matches('[data-setting]')) return;
    const [key, radioKey] = event.target.dataset.setting.split('.');
    const value = ['model', 'saveMode', 'shadowSide', 'layout', 'front'].includes(key) ? event.target.value :
      event.target.value === '' ? undefined : Number(event.target.value);
    const newConfig = radioKey ? { ...config, radios: { ...config.radios, [key]: { ...config.radios[key], [radioKey]: value } } } : { ...config, [key]: value };
    replaceConfig(newConfig, false);
    event.target.value = radioKey ? config.radios[key][radioKey] : config[key];
  };
  $('comparison-controls').onchange = changeSetting;
  settings.onchange = changeSetting;
  $('link-settings-tabs').innerHTML = Object.entries(settingsTabs).map(([key, label]) =>
    `<button type="button" aria-pressed="${key === settingsPage}" data-link-settings="${key}">${label}</button>`).join('');
  $('link-settings-tabs').onclick = event => {
    const tab = event.target.closest('[data-link-settings]');
    if (!tab) return;
    settingsPage = tab.dataset.linkSettings;
    for (const b of $('link-settings-tabs').children) b.setAttribute('aria-pressed', String(tab === b));
    renderSettings(settings, config, settingsPage);
  };
  settings.onclick = event => {
    if (event.target.id === 'link-defaults') replaceConfig(comparisonSettings());
    if (event.target.id !== 'link-copy-base') return;
    const base = getBase();
    const imported = Object.fromEntries(['layout', 'legLength', 'spacing', 'leewardOffset', 'speed', 'seed', 'waveHeight', 'wavePeriod',
      'boatHeight', 'shadowSide', 'payload', 'hz'].map(key => [key, base[key]]));
    replaceConfig({ ...config, ...imported, boats: base.boats < 65 ? 30 : 100, coachHeight: base.receiverHeight,
      body: base.antennaShadow, deadline: base.deadline * 1000 });
  };
  $('link-sources').innerHTML = comparisonNotes.map(({ title, text, links }) =>
    `<details><summary>${esc(title)}</summary><p>${esc(text)}</p>${links ? `<p class="link-references">${links.map(([label, url]) =>
      `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`).join('')}</p>` : ''}</details>`).join('');
  $('link-overview').onclick = event => {
    const id = event.target.closest('[data-link-mode]')?.dataset.linkMode;
    if (!id) return;
    activeId = $('link-mode').value = id;
    view.value = 'atRange';
    showPage('details');
  };
  $('link-mode').onchange = () => { activeId = $('link-mode').value; detail(true); };
  view.onchange = () => detail(true);
  boat.onchange = () => detail();
  graphType.onchange = () => { cursor = undefined; draw(); };
  canvas.onpointermove = event => { cursor = event.offsetX; draw(); };
  canvas.onpointerleave = () => { cursor = undefined; draw(); };
  new ResizeObserver(draw).observe(canvas);
  $('link-validate').onclick = () => calculate({ seeds: 8, seconds: 180 });

  $('link-save').onclick = () => saveJson(`fleet-link-comparison-${Date.now()}.json`, { ...result, createdAt: new Date().toISOString() });
  const restore = contents => {
    const saved = parseSaved(contents);
    replaceConfig(saved.config, true, saved.validation);
  };
  $('link-load').onclick = async () => {
    if (!openJson) { $('link-file').click(); return; }
    try {
      const contents = await openJson();
      if (contents !== null) restore(contents);
    } catch (error) { progress(error.message ?? String(error)); }
  };
  $('link-file').onchange = async () => {
    const file = $('link-file').files[0];
    try {
      if (file) restore(await file.text());
    } catch (error) { progress(error.message ?? String(error)); }
    finally { $('link-file').value = ''; }
  };
}
