export const hardwareNotes = {
  sub: ['경기정 SX1262 또는 기존 RAK3112 내장 무선', '코치보트 SX1302 농축기 1대와 호스트·필터·안테나·전원', '기존 1채널 펌웨어에서 125kHz 채널표·LBT·PPS 슬롯·100척 ID·시퀀스·인증으로 변경', '국내 이동형 USN 기준으로 설계. 해당 장비와 설정의 적합성 확인 필요'],
  css: ['경기정 SX1280 애드온', '코치보트 선택한 채널마다 SX1280 RF 체인 1개. 최대 3개, 공통 SF·호스트·안테나·전원', 'PPS 스케줄러, 고유 ID·시퀀스·인증 및 필요 시 앞단 BLE 중앙 역할 작성', '점유 대역폭과 평균 전력밀도는 최종 안테나·출력·패킷 설정에서 인증 측정 필요'],
  ble: ['경기정 ESP32-S3의 현재 1M GATT 알림 형식', '코치보트 전용 ESP32-S3 중앙 장치. 각 RF 체인은 연결 이벤트를 순차 처리', '선단용 수집 소프트웨어·MTU/DLE 협상·재연결 검증 필요. 기본 펌웨어의 10Hz를 비교 주기로 조절', '표준 BLE 도약의 국내 적합성은 사용하는 보드와 최종 구성의 인증을 확인'],
  coded: ['경기정 ESP32-S3의 LE Coded 지원', '코치보트 양방향 Coded를 지원하는 전용 중앙 장치. 폰·태블릿 성능은 개별 확인', '양쪽 PHY 선택과 S2/S8, 광고·발견 범위·재연결·MTU/DLE 검증 필요. 현재 레거시 광고는 통상 1M', '표준 BLE 도약의 국내 적합성은 사용하는 보드와 최종 구성의 인증을 확인']
};

export const comparisonNotes = [
  {
    title: '동일 조건과 수신 판정',
    text: '각 경기정이 생성한 보고서별로 최초의 기한 내 수신만 집계합니다. 코스 스케일은 동일 배치와 환경 표본을 모든 방식에 재사용하고, 매 시점에 가장 먼 배까지의 거리를 참조 거리로 맞춥니다. 실제 코스는 RC와 경기정의 원래 거리를 사용합니다. 단일 링크는 지정 거리에서 높이 고정, 파도·선체 가림 없이 계산합니다. 평균 유효량과 별개로 경기정별 성공률의 최솟값이 목표 이상이어야 통과합니다. 스케줄러는 다음 생성 주기까지 넘겨 보내지 않으며 실제 장치의 스케줄러 구현이 필요합니다.'
  },
  {
    title: '국내 920 MHz 이동형 프로파일',
    text: '제8조 제4항 이동형 USN 설계로 922.1~923.3 MHz 7개 채널은 25mW EIRP, 여덟 번째 921.9 MHz는 10mW EIRP로 제한합니다. 실외 고정형 200mW 예외는 제외했습니다. 대역폭 125kHz와 채널 간격 200kHz를 사용합니다. 전송 직전 최소 5ms, −65dBm 기준의 LBT와 기기별 50ms 휴지를 편성합니다. 바쁨을 설정하면 예약된 슬롯 안에서 대기 후 다시 감지하고 계속 사용 중이면 슬롯을 건너뜁니다. 실제 점유 검출과 채널 인접 억압은 실측 대상입니다. 국내 기술기준 적용 여부는 최종 제품과 전파 형식 확인이 필요합니다.',
    links: [['국립전파연구원 기술기준 제8조', 'https://www.law.go.kr/LSW/admRulInfoP.do?admRulSeq=2100000274462&chrClsCd=010201'],
      ['채널별 복사전력 표', 'https://www.law.go.kr/LSW/flDownload.do?flSeq=161553965'],
      ['LoRa Alliance KR920 채널표', 'https://read.uberflip.com/i/1540208-rp002-1-0-5-lorawan-regional-parameters/82']]
  },
  {
    title: '국내 2.4 GHz CSS와 BLE',
    text: '제7조 제7항 CSS의 점유 대역폭 0.5~26MHz, 급전선 공급 평균 전력밀도 10mW/MHz, 안테나 절대이득 기본 6dBi 조건을 검토했습니다. 812.5/1625kHz와 +8/+11dBm의 도통 출력 상한은 설계용 가정입니다. 해당 대역폭과 출력이 인증된 조합은 아닙니다. 203/406kHz는 국내 비교 대상에서 뺐습니다. 표준 BLE는 37개 데이터 채널을 시간 분할 도약합니다. 법규의 FHSS 대역 전체 전력밀도·비중첩 15채널·0.4초 체류 조건은 CSS와 구별됩니다. BLE +10dBm EIRP는 제품 미확정 상태의 설계 상한입니다. 동일 EIRP 화면은 RF 비교용이며 송신 상한 때문에 설정 불가능한 조합을 제외합니다.',
    links: [['국립전파연구원 기술기준 제7조', 'https://www.law.go.kr/LSW/admRulInfoP.do?admRulSeq=2100000274462&chrClsCd=010201'],
      ['2.4GHz CSS 기술 수치', 'https://www.law.go.kr/LSW/flDownload.do?flSeq=161553935'],
      ['Bluetooth Core Link Layer', 'https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/Core-62/out/en/low-energy-controller/link-layer-specification.html']]
  },
  {
    title: '현재 펌웨어 감사',
    text: 'ESP32-S3 · NimBLE 2.5.0. ble.cpp에서 43B GATT 알림을 기본 100ms 간격으로 발행하며 15–30ms 연결 간격 및 4초 감독 시간 요청, 호스트 연결 최대 3개 설정입니다. 200ms 레거시 광고와 스캔 응답을 사용합니다. Coded는 SDK에서 지원되나 앱 코드의 명시적 PHY 선택이 없습니다. setPower는 dBm 인자입니다. 현재 ESP_PWR_LVL_P9 열거값 11은 v2.5.0의 반올림을 거쳐 명목 +12dBm 설정 요청으로 해석됩니다. 성공 반환·실제 출력과 EIRP는 측정하지 않았습니다. 현재 LoRa 펌웨어의 SX1262는 922.55MHz·500kHz·SF7·+8dBm·고정 24B·PPS 32슬롯으로, 국내 다채널 기준의 새 후보와 별개입니다. 저장된 구형 100척 스냅샷의 수신 안테나는 6m, 도통 송신 설정은 +20dBm입니다.',
    links: [['NimBLE 2.5.0 구현', 'https://github.com/h2zero/esp-nimble-cpp/blob/2.5.0/src/NimBLEDevice.cpp#L443-L483'],
      ['ESP-IDF 제어기와 PHY', 'https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/bluetooth/controller_vhci.html'],
      ['ESP32-S3 RF 데이터시트', 'https://documentation.espressif.com/esp32-s3_datasheet_en.pdf']]
  },
  {
    title: '무선 프레임과 수신기',
    text: 'LoRa의 유효 데이터 기본 24B 위에 새 프로토콜 4B(ID·버전·시퀀스) 및 인증 태그 4B를 예산으로 잡습니다. PHY 명시 헤더·CRC·12심볼 프리앰블·4:5 FEC는 패킷 시간에 포함합니다. 두 칩의 시간 공식을 각각 적용했습니다. SX1302는 125kHz 고정 8채널 이내를 쓰며, SX1280은 개별 채널·한 SF당 RF 체인 1개입니다. BLE는 기존 알림 최소 43B 외에 ATT 3B·L2CAP 4B와 암호화 가정 시 LL MIC 4B를 적용합니다. Coded S2/S8와 1M 각각 LL 물리 패킷, 연결 이벤트·양방향 빈 프레임·IFS·LL 재시도 시간을 예약합니다. 다중 중앙 장치의 자체 간섭은 보수적으로 실측이 필요합니다. BLE 수신기 1대는 37채널을 동시에 수신하지 않습니다.',
    links: [['SX1262 데이터시트 §6.1.4', 'https://uelectronics.com/wp-content/uploads/2022/12/Datasheet-LoRa-SX1262.pdf'],
      ['SX1280 데이터시트 표 6-1 · §7.4.4', 'https://shop.richardsonrfpd.com/docs/rfpd/DS_SX1280-1_V3_3.pdf'],
      ['SX1302 데이터시트', 'https://media.digikey.com/pdf/Data%20Sheets/Semtech%20PDFs/SX1302_rev1.0_Jun2019.pdf'],
      ['Semtech 3채널 SX1280 게이트웨이', 'https://www.semtech.com/products/wireless-rf/lora-core/sx1280zxxxxgw1']]
  },
  {
    title: '해상 전파와 검증의 범위',
    text: '자유공간과 수면 two-ray의 원거리 포락선 중 큰 손실을 쓰는 모델을 제공합니다. 원거리 항에 920 MHz의 자유공간 이득을 추가하지 않습니다. 바다 표면의 간섭무늬를 재현하지 않습니다. 3분 구간의 최대 13개 코스 표본에서 얻은 상대 거리, 파도에 따른 유효 안테나 높이·기울기, 방위별 가림과 추가 손실을 공통 적용합니다. 안테나 이득 입력은 효율 적용 전의 지향 이득입니다. 실현 이득을 알고 있으면 효율 100%와 실현 이득을 입력해 중복 차감을 피합니다. 감도는 실험실 전형값으로, 감도 여유와 로그정규 그림자 페이딩 표준편차는 설정 가능한 가정입니다. 동일 보고서의 재시도에는 동일 페이딩을 적용합니다. 샘플 검증은 시간 상관 약 2.2초의 페이딩·공통 난수로 8개 시드를 평가합니다. 중앙값·P95는 도착분, 정보 나이는 최초 도착 이후의 모의 기간을 사용합니다.',
    links: [['다른 안테나·설정으로 진행된 2.4GHz 수상 실험', 'https://www.mdpi.com/2079-9292/8/8/909']]
  },
  {
    title: 'BLE 앞단과 장비 부담',
    text: '기본 BLE 앞단 지연 30ms는 연결 간격에 기반한 예산입니다. 재연결 기본 0은 관측 자료가 없어 중단을 가정하지 않은 상태입니다. 재연결 주기·중단 시간을 설정하면 보고서 손실에 포함합니다. 2.4GHz 애드온과 앞단 BLE가 가까우면 차폐·안테나 이격·송수신 시간 분리를 시험해야 합니다. 추가 충돌 기본 0은 간섭 실측값이 아닙니다. LoRa는 LBT·반복, BLE는 유휴 연결 이벤트까지 duty를 표시합니다. 소비전류·배터리 시간과 현지 가격은 부품·설치 미확정으로 계산하지 않습니다. 코치보트의 SX1302 1대 또는 SX1280 체인별 비용은 RF 보드·안테나/필터·호스트·케이스·전원/배선으로 구분합니다. BLE 중앙 배열은 중앙 장치 수만큼 RF 보드·포트·전원과 통합 수집기가 필요합니다.'
  }
];
