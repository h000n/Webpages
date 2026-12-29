/**
 * 클래식 기타 6개 줄 표준 튜닝 데이터 (A4 = 440Hz 기준)
 * 실제 클래식 기타 슬롯 헤드스톡 위->아래 물리적 페그 배치 순서대로 정렬:
 * 좌측 (위->아래): 4번줄(D3), 5번줄(A2), 6번줄(E2)
 * 우측 (위->아래): 3번줄(G3), 2번줄(B3), 1번줄(E4)
 */
const GUITAR_STRINGS = [
  {
    num: 4,
    note: 'D3',
    koreanName: '4번줄 (레)',
    freq: 146.83,
    side: 'left',
    material: '실버 권선',
    pegHint: '왼쪽 맨 위 페그를 몸 바깥쪽으로 돌리세요'
  },
  {
    num: 5,
    note: 'A2',
    koreanName: '5번줄 (라)',
    freq: 110.00,
    side: 'left',
    material: '실버 권선',
    pegHint: '왼쪽 가운데 페그를 몸 바깥쪽으로 돌리세요'
  },
  {
    num: 6,
    note: 'E2',
    koreanName: '6번줄 (미 · 저음)',
    freq: 82.41,
    side: 'left',
    material: '실버 권선',
    pegHint: '왼쪽 맨 아래 페그를 몸 바깥쪽으로 돌리세요'
  },
  {
    num: 3,
    note: 'G3',
    koreanName: '3번줄 (솔)',
    freq: 196.00,
    side: 'right',
    material: '나일론',
    pegHint: '오른쪽 맨 위 페그를 몸 바깥쪽으로 돌리세요'
  },
  {
    num: 2,
    note: 'B3',
    koreanName: '2번줄 (시)',
    freq: 246.94,
    side: 'right',
    material: '나일론',
    pegHint: '오른쪽 가운데 페그를 몸 바깥쪽으로 돌리세요'
  },
  {
    num: 1,
    note: 'E4',
    koreanName: '1번줄 (미 · 고음)',
    freq: 329.63,
    side: 'right',
    material: '나일론',
    pegHint: '오른쪽 맨 아래 페그를 몸 바깥쪽으로 돌리세요'
  }
];

// 애플리케이션 상태 관리
const state = {
  isStarting: false,
  isListening: false,
  audioCtx: null,
  micSource: null,
  micFilter: null,
  analyser: null,
  micStream: null,
  rafId: null,
  autoDetect: true,          // true: 자동 줄 판별, false: 사용자가 선택한 줄 고정
  selectedStringNum: 6,      // 현재 활성화된 줄 번호 (1~6)
  noiseThreshold: 0.015,     // RMS 소음 임계값
  smoothedFreq: null,        // 지수이동평균(EMA) 적용 주파수
  stableSince: null,
  lastReading: null,
  samples: null,
  tunedStrings: new Set(),   // 튜닝 완료된 줄 번호 집합
  lastChimeTime: 0,          // 완료 효과음 중복 방지 타임스탬프
  silenceFrames: 0           // 무음 지속 프레임 카운터
};

// DOM 요소 캐싱
const els = {
  micToggleBtn: document.getElementById('mic-toggle-btn'),
  micBtnText: document.getElementById('mic-btn-text'),
  micStatusDot: document.getElementById('mic-status-dot'),
  resetProgressBtn: document.getElementById('reset-progress-btn'),
  alertBanner: document.getElementById('alert-banner'),
  alertTitle: document.getElementById('alert-title'),
  alertDesc: document.getElementById('alert-desc'),
  alertCloseBtn: document.getElementById('alert-close-btn'),
  modeAutoBtn: document.getElementById('mode-auto-btn'),
  modeManualBtn: document.getElementById('mode-manual-btn'),
  leftStringsCol: document.getElementById('left-strings-col'),
  rightStringsCol: document.getElementById('right-strings-col'),
  noiseSlider: document.getElementById('noise-threshold-slider'),
  thresholdLabel: document.getElementById('threshold-label'),
  tunerDisplayCard: document.getElementById('tuner-display-card'),
  detectedStringBadge: document.getElementById('detected-string-badge'),
  detectionModeBadge: document.getElementById('detection-mode-badge'),
  liveHz: document.getElementById('live-hz'),
  targetHz: document.getElementById('target-hz'),
  noteNameDisplay: document.getElementById('note-name-display'),
  stringTitleDisplay: document.getElementById('string-title-display'),
  centsValueDisplay: document.getElementById('cents-value-display'),
  gaugeTicks: document.getElementById('gauge-ticks'),
  gaugeNeedle: document.getElementById('gauge-needle'),
  guidanceBox: document.getElementById('guidance-box'),
  pegDirectionIcon: document.getElementById('peg-direction-icon'),
  guidanceHeadline: document.getElementById('guidance-headline'),
  guidanceSubtext: document.getElementById('guidance-subtext'),
  stabilityRing: document.getElementById('stability-ring'),
  stabilityPercent: document.getElementById('stability-percent'),
  volumeBar: document.getElementById('volume-bar'),
  waveformCanvas: document.getElementById('waveform-canvas')
};

/**
 * 초기화 실행
 */
function init() {
  renderGaugeTicks();
  renderStringCards();
  setupCanvas();
  bindEvents();
  updateStringUIHighlight(null);
}

/**
 * 반원 게이지의 정밀 눈금(-50 ~ +50 cents)을 SVG로 생성
 */
function renderGaugeTicks() {
  const cx = 180, cy = 170, rOuter = 145;
  let ticksHtml = '';
  for (let c = -50; c <= 50; c += 5) {
    // -50 cents -> -75도, +50 cents -> +75도
    const angleDeg = (c / 50) * 75;
    const angleRad = (angleDeg - 90) * (Math.PI / 180);
    const isMajor = c % 10 === 0;
    const isCenter = c === 0;
    const len = isCenter ? 18 : (isMajor ? 13 : 7);
    const rInner = rOuter - len;

    const x1 = cx + rInner * Math.cos(angleRad);
    const y1 = cy + rInner * Math.sin(angleRad);
    const x2 = cx + rOuter * Math.cos(angleRad);
    const y2 = cy + rOuter * Math.sin(angleRad);

    const stroke = isCenter ? '#4ade80' : (isMajor ? 'var(--muted)' : 'var(--line)');
    const width = isCenter ? 3 : (isMajor ? 2 : 1.2);

    ticksHtml += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`;
  }
  els.gaugeTicks.innerHTML = ticksHtml;
}

/**
 * 좌/우 6개 줄 카드 UI 생성 (6,5,4번 좌측 / 1,2,3번 우측)
 */
function renderStringCards() {
  els.leftStringsCol.innerHTML = '';
  els.rightStringsCol.innerHTML = '';

  GUITAR_STRINGS.forEach((str) => {
    const card = document.createElement('div');
    card.id = `string-card-${str.num}`;
    card.className = 'string';
    card.innerHTML = `
      <button class="pick" aria-label="${str.num}번줄 ${str.note} 고정">
        <span id="tuned-badge-${str.num}" class="hidden">✓</span>
        ${str.num}번 <b>${str.note}</b><small>${str.freq.toFixed(1)} Hz</small>
      </button>
      <button class="play-ref-btn" aria-label="${str.num}번줄 ${str.note} 기준음">
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 7h4l7-5v20l-7-5H4z"/><path d="M18 7q5 5 0 10" fill="none" stroke="currentColor" stroke-width="2"/></svg>기준음
      </button>`;
    card.querySelector('.pick').addEventListener('click', () => {
      state.selectedStringNum = str.num;
      setDetectionMode(false);
    });

    // 기준음 듣기 버튼 클릭
    const playBtn = card.querySelector('.play-ref-btn');
    playBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      playClassicalPluckTone(str.freq);
      // 시각적 피드백
      playBtn.classList.add('sounding');
      setTimeout(() => {
        playBtn.classList.remove('sounding');
      }, 350);
    });

    if (str.side === 'left') {
      els.leftStringsCol.appendChild(card);
    } else {
      els.rightStringsCol.appendChild(card);
    }
  });
}

/**
 * 클래식 기타 나일론 현 느낌의 기준음 합성 (Web Audio API)
 */
function playClassicalPluckTone(frequency) {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!state.audioCtx) {
      state.audioCtx = new AudioContextClass();
    }
    if (state.audioCtx.state === 'suspended') {
      state.audioCtx.resume();
    }

    const ctx = state.audioCtx;
    const now = ctx.currentTime;

    // 기본음(Triangle) + 따뜻한 2배음(Sine)으로 나일론 기타 음색 모사
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gainNode = ctx.createGain();

    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(frequency, now);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(frequency * 2, now);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(0.22, now);

    // 튕긴 직후 밝았다가 따뜻하게 감쇠하는 로우패스 필터
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(frequency * 5, now);
    filter.frequency.exponentialRampToValueAtTime(frequency * 1.5, now + 1.6);

    // ADSR 엔벨로프
    gainNode.gain.setValueAtTime(0.001, now);
    gainNode.gain.linearRampToValueAtTime(0.32, now + 0.02);
    gainNode.gain.exponentialRampToValueAtTime(0.0008, now + 2.0);

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 2.05);
    osc2.stop(now + 2.05);
  } catch (err) {
    console.warn('기준음 재생 오류:', err);
  }
}

/**
 * 튜닝 완료 시 맑은 차임벨 알림음 재생
 */
function playSuccessChime() {
  const nowMs = Date.now();
  if (nowMs - state.lastChimeTime < 2500) return;
  state.lastChimeTime = nowMs;

  try {
    if (!state.audioCtx) return;
    const ctx = state.audioCtx;
    const now = ctx.currentTime;

    [880, 1318.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);

      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.linearRampToValueAtTime(0.12, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + idx * 0.09 + 0.55);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.6);
    });
  } catch (e) {
    // 오디오 출력 무시
  }
}

/**
 * 자동 감지 / 수동 줄 고정 모드 전환
 */
function setDetectionMode(isAuto) {
  state.autoDetect = isAuto;
  resetStability();
  els.modeAutoBtn.setAttribute('aria-pressed', isAuto);
  els.modeManualBtn.setAttribute('aria-pressed', !isAuto);

  if (isAuto) {
    els.detectionModeBadge.textContent = '자동 감지';
    if (!state.isListening) resetIdleDisplay();
    updateStringUIHighlight(null);
  } else {
    selectTargetString(state.selectedStringNum);
  }
}

/**
 * 특정 줄 번호 선택 및 UI 강조
 */
function selectTargetString(stringNum) {
  state.selectedStringNum = stringNum;
  resetStability();
  const strObj = GUITAR_STRINGS.find(s => s.num === stringNum);
  if (!strObj) return;

  els.detectedStringBadge.textContent = `${strObj.num}번줄 (${strObj.note})`;
  els.detectedStringBadge.className = 'active';
  els.targetHz.textContent = `${strObj.freq.toFixed(2)} Hz`;
  els.stringTitleDisplay.textContent = strObj.koreanName;
  if (!state.autoDetect) {
    els.detectionModeBadge.textContent = `${strObj.num}번줄 고정`;
  }
  updateStringUIHighlight(stringNum);
}

/**
 * 헤드스톡 SVG 줄 및 줄 카드 시각적 하이라이트 업데이트
 */
function updateStringUIHighlight(activeNum) {
  GUITAR_STRINGS.forEach((s) => {
    const card = document.getElementById(`string-card-${s.num}`);
    const svgLine = document.getElementById(`svg-string-${s.num}`);
    const tunedBadge = document.getElementById(`tuned-badge-${s.num}`);
    const isTuned = state.tunedStrings.has(s.num);
    const isActive = s.num === activeNum;

    if (tunedBadge) {
      tunedBadge.classList.toggle('hidden', !isTuned);
    }

    if (card) {
      card.querySelector('.pick').setAttribute('aria-pressed', isActive);
      if (isActive) {
        card.className = 'string selected';
      } else if (isTuned) {
        card.className = 'string complete';
      } else {
        card.className = 'string';
      }
    }

    if (svgLine) {
      if (isActive) {
        svgLine.setAttribute('stroke', '#fbbf24');
        svgLine.classList.add('string-vibrating');
      } else if (isTuned) {
        svgLine.setAttribute('stroke', '#4ade80');
        svgLine.classList.remove('string-vibrating');
      } else {
        svgLine.setAttribute('stroke', s.num >= 4 ? '#d97706' : '#e7e5e4');
        svgLine.classList.remove('string-vibrating');
      }
    }
  });
}

/**
 * 마이크 스트림 시작 / 중지 토글
 */
async function toggleMicrophone() {
  if (state.isListening) {
    stopMicrophone();
  } else {
    await startMicrophone();
  }
}

async function startMicrophone() {
  if (state.isStarting || state.isListening) return;
  hideAlert();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showAlert('브라우저 미지원', '현재 사용 중인 브라우저에서는 마이크 입력 기능을 지원하지 않습니다. 최신 Chrome, Edge, Safari를 사용해 주세요.');
    return;
  }

  state.isStarting = true;
  els.micToggleBtn.disabled = true;
  els.micBtnText.textContent = '마이크 연결 중…';
  try {
    // 오디오 초기화가 실패해도 stopMicrophone에서 트랙을 해제할 수 있게 한다.
    state.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!state.audioCtx || state.audioCtx.state === 'closed') {
      state.audioCtx = new AudioContextClass();
    }
    if (state.audioCtx.state === 'suspended') {
      await state.audioCtx.resume();
    }

    state.micSource = state.audioCtx.createMediaStreamSource(state.micStream);

    // 클래식 기타 주파수 대역(65Hz ~ 1000Hz)에 집중하기 위한 로우패스 필터
    state.micFilter = state.audioCtx.createBiquadFilter();
    state.micFilter.type = 'lowpass';
    state.micFilter.frequency.value = 1100;

    state.analyser = state.audioCtx.createAnalyser();
    // 60Hz의 최대 주기가 버퍼 절반보다 짧도록 유지한다.
    state.analyser.fftSize = analysisSize(state.audioCtx.sampleRate);
    state.samples = new Float32Array(state.analyser.fftSize);

    state.micSource.connect(state.micFilter);
    state.micFilter.connect(state.analyser);

    state.isListening = true;
    state.smoothedFreq = null;
    resetStability();
    state.silenceFrames = 0;

    // UI 버튼 활성화 상태로 변경
    els.micToggleBtn.className = 'on';
    els.micBtnText.textContent = '마이크 끄기';

    els.guidanceHeadline.textContent = '마이크가 켜졌습니다! 줄을 튕겨보세요';
    els.guidanceSubtext.textContent = '6번줄(가장 두꺼운 줄)부터 1번줄까지 한 줄씩 튕기면 자동으로 몇 번 줄인지 인식합니다.';

    processAudioLoop();
  } catch (err) {
    stopMicrophone();
    console.error('마이크 접근 실패:', err);
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      showAlert('마이크 권한이 거부되었습니다', '브라우저 상단 주소창의 마이크 권한 설정을 "허용"으로 변경한 뒤 다시 버튼을 눌러주세요.');
    } else if (err.name === 'NotFoundError') {
      showAlert('마이크 장치를 찾을 수 없습니다', '연결된 마이크가 있는지 확인한 후 다시 시도해 주세요.');
    } else {
      showAlert('마이크 연결 오류', `오디오 장치를 여는 중 문제가 발생했습니다: ${err.message}`);
    }
  } finally {
    state.isStarting = false;
    els.micToggleBtn.disabled = false;
  }
}

function stopMicrophone() {
  state.isListening = false;
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
  if (state.micStream) {
    state.micStream.getTracks().forEach(track => track.stop());
    state.micStream = null;
  }
  // 기준음과 효과음에 사용하는 AudioContext는 유지한다.
  state.micSource?.disconnect();
  state.micFilter?.disconnect();
  state.analyser?.disconnect();
  state.micSource = null;
  state.micFilter = null;
  state.analyser = null;
  state.samples = null;
  resetStability();

  els.micToggleBtn.className = '';
  els.micBtnText.textContent = '마이크 켜기';
  els.volumeBar.style.width = '0%';

  resetIdleDisplay();
}

/**
 * 매 프레임마다 실행되는 실시간 오디오 분석 루프
 */
function processAudioLoop() {
  if (!state.isListening || !state.analyser) return;

  const timeDomainData = state.samples;
  state.analyser.getFloatTimeDomainData(timeDomainData);

  // 1. 파형 그리기 및 입력 RMS 볼륨 계산
  const rms = calculateRMSAndDrawWaveform(timeDomainData);
  const volumePct = Math.min(100, Math.round((rms / 0.15) * 100));
  els.volumeBar.style.width = `${volumePct}%`;

  // 2. 소음 임계값 이상일 때만 피치(주파수) 추출
  if (rms >= state.noiseThreshold) {
    state.silenceFrames = 0;
    const detectedFreq = detectPitchYIN(timeDomainData, state.audioCtx.sampleRate);

    // 클래식 기타 유효 주파수 범위 (60Hz ~ 450Hz)
    if (detectedFreq && detectedFreq >= 60 && detectedFreq <= 450) {
      // 급격한 튀는 값 방지를 위한 지수 이동 평균(EMA) 스무딩
      if (state.smoothedFreq === null || Math.abs(detectedFreq - state.smoothedFreq) > 25) {
        state.smoothedFreq = detectedFreq;
      } else {
        state.smoothedFreq = state.smoothedFreq * 0.72 + detectedFreq * 0.28;
      }

      updateTunerReadings(state.smoothedFreq);
    } else {
      state.smoothedFreq = null;
      resetStability();
      els.liveHz.textContent = '--.- Hz';
      els.tunerDisplayCard.className = 'panel';
      els.guidanceHeadline.textContent = '음정을 감지하지 못했습니다';
      els.guidanceSubtext.textContent = '한 줄씩 다시 튕겨주세요.';
    }
  } else {
    resetStability();
    // 소리가 작아지면 서서히 대기 상태로 복귀
    state.silenceFrames++;
    if (state.silenceFrames > 45) {
      state.smoothedFreq = null;
      resetStability();
      if (state.autoDetect) {
        updateStringUIHighlight(null);
      }
      els.liveHz.textContent = '--.- Hz';
      els.tunerDisplayCard.className = 'panel';
      els.guidanceHeadline.textContent = '다음 줄을 튕겨주세요';
      els.guidanceSubtext.textContent = '소리가 멈췄습니다. 조율할 기타 줄을 다시 또렷하게 튕겨주세요.';
      els.pegDirectionIcon.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="9"/><path d="M12 8v4l2.5 2.5"/>
        </svg>`;
    }
  }

  state.rafId = requestAnimationFrame(processAudioLoop);
}

/**
 * YIN 알고리즘 기반 고정밀 기본 주파수(Fundamental Frequency) 검출
 * 기타의 배음(Harmonics)에 속아 옥타브가 높게 잡히는 현상을 방지합니다.
 */
function detectPitchYIN(buffer, sampleRate) {
  const halfLen = Math.floor(buffer.length / 2);
  const minPeriod = Math.floor(sampleRate / 450); // ~450Hz 상한
  const maxPeriod = Math.floor(sampleRate / 60);  // ~60Hz 하한 (6번줄 여유)

  if (maxPeriod >= halfLen) return null;

  const yinBuffer = new Float32Array(maxPeriod + 1);

  // 1단계: 차분 함수 (Difference function)
  for (let tau = 0; tau <= maxPeriod; tau++) {
    let sum = 0;
    for (let i = 0; i < halfLen; i++) {
      const delta = buffer[i] - buffer[i + tau];
      sum += delta * delta;
    }
    yinBuffer[tau] = sum;
  }

  // 2단계: 누적 평균 정규화 차분 함수 (CMNDF)
  yinBuffer[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxPeriod; tau++) {
    runningSum += yinBuffer[tau];
    yinBuffer[tau] *= tau / (runningSum || 1);
  }

  // 3단계: 절대 임계값(0.15) 이하의 첫 번째 골짜기(Local Minimum) 탐색
  const threshold = 0.16;
  let tauEstimate = -1;
  for (let tau = minPeriod; tau <= maxPeriod; tau++) {
    if (yinBuffer[tau] < threshold) {
      while (tau + 1 <= maxPeriod && yinBuffer[tau + 1] < yinBuffer[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  if (tauEstimate === -1) return null;

  // 4단계: 포물선 보간법(Parabolic Interpolation)으로 소수점 단위 정밀 주기 계산
  let betterTau = tauEstimate;
  if (tauEstimate > 0 && tauEstimate < maxPeriod) {
    const s0 = yinBuffer[tauEstimate - 1];
    const s1 = yinBuffer[tauEstimate];
    const s2 = yinBuffer[tauEstimate + 1];
    const denominator = 2 * (2 * s1 - s2 - s0);
    if (denominator !== 0) {
      betterTau = tauEstimate + (s2 - s0) / denominator;
    }
  }

  return sampleRate / betterTau;
}

/**
 * 검출된 주파수를 바탕으로 가장 가까운 기타 줄을 찾고 센트 오차 및 한글 가이드 업데이트
 */
function updateTunerReadings(freq, now = performance.now()) {
  let targetString = null;

  if (state.autoDetect) {
    // 자동 감지 모드: 센트(반음 로그 거리) 기준으로 가장 가까운 기타 줄 찾기
    let minAbsCents = Infinity;
    for (const str of GUITAR_STRINGS) {
      const centsDiff = 1200 * Math.log2(freq / str.freq);
      if (Math.abs(centsDiff) < minAbsCents) {
        minAbsCents = Math.abs(centsDiff);
        targetString = str;
      }
    }
    if (targetString) {
      if (state.selectedStringNum !== targetString.num) resetStability();
      state.selectedStringNum = targetString.num;
      updateStringUIHighlight(targetString.num);
    }
  } else {
    // 수동 고정 모드
    targetString = GUITAR_STRINGS.find(s => s.num === state.selectedStringNum);
  }

  if (!targetString) return;

  // 목표 주파수 대비 센트(Cents) 오차 계산 (-50 ~ +50 범위로 클램핑)
  const rawCents = 1200 * Math.log2(freq / targetString.freq);
  const clampedCents = Math.max(-50, Math.min(50, rawCents));
  const roundedCents = Math.round(rawCents);

  // 상단 주파수 및 줄 정보 표시 업데이트
  els.detectedStringBadge.textContent = `${targetString.num}번줄 (${targetString.note})`;
  els.detectedStringBadge.className = 'active';
  els.liveHz.textContent = `${freq.toFixed(2)} Hz`;
  els.targetHz.textContent = `${targetString.freq.toFixed(2)} Hz`;
  els.noteNameDisplay.textContent = targetString.note;
  els.stringTitleDisplay.textContent = targetString.koreanName;
  els.centsValueDisplay.textContent = `${roundedCents > 0 ? '+' : ''}${roundedCents} cents`;

  // 게이지 바늘 회전 (-50 cents = -75도, +50 cents = +75도)
  const needleAngle = (clampedCents / 50) * 75;
  els.gaugeNeedle.style.transform = `rotate(${needleAngle.toFixed(1)}deg)`;

  // 오차 범위에 따른 시각 및 한글 가이드 분기
  const absCents = Math.abs(rawCents);

  if (absCents <= 3) {
    // [정음 범위: ±3 cents 이내]
    if (state.lastReading === null || now - state.lastReading > 200) state.stableSince = now;
    state.lastReading = now;
    const elapsed = now - state.stableSince;
    updateStabilityRing(Math.min(100, Math.floor(elapsed / 10)));

    els.tunerDisplayCard.className = 'panel exact';

    els.pegDirectionIcon.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>`;

    if (elapsed >= 1000) {
      if (!state.tunedStrings.has(targetString.num)) {
        state.tunedStrings.add(targetString.num);
        playSuccessChime();
        updateStringUIHighlight(targetString.num);
      }
      els.guidanceHeadline.textContent = `정확합니다! (${targetString.num}번줄 튜닝 완료)`;
      els.guidanceSubtext.textContent = `${targetString.koreanName}의 음정이 완벽하게 맞았습니다. 다음 줄을 튕겨보세요!`;
    } else {
      els.guidanceHeadline.textContent = '정확합니다! 그대로 잠시 유지하세요...';
      els.guidanceSubtext.textContent = '페그에서 손을 떼고 소리가 안정될 때까지 1초간 기다려주세요.';
    }

  } else if (rawCents < -3) {
    // [음정이 낮음 (Flat): 줄을 조여야 함]
    resetStability();

    const isVeryLow = rawCents < -15;
    els.tunerDisplayCard.className = 'panel low';

    // 위로 올리는 화살표 + 페그 조이기 아이콘
    els.pegDirectionIcon.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
        <line x1="12" y1="19" x2="12" y2="5"></line>
        <polyline points="5 12 12 5 19 12"></polyline>
      </svg>`;

    els.guidanceHeadline.textContent = isVeryLow
      ? '줄을 더 조이세요 (음정이 많이 낮습니다)'
      : '줄을 조금만 더 조이세요 (거의 다 맞았습니다)';
    els.guidanceSubtext.textContent = `${targetString.pegHint} · 줄을 튕기면서 천천히 감아 올리세요.`;

  } else {
    // [음정이 높음 (Sharp): 줄을 풀어야 함]
    resetStability();

    const isVeryHigh = rawCents > 15;
    els.tunerDisplayCard.className = 'panel high';

    // 아래로 내리는 화살표 + 페그 풀기 아이콘
    els.pegDirectionIcon.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
        <line x1="12" y1="5" x2="12" y2="19"></line>
        <polyline points="19 12 12 19 5 12"></polyline>
      </svg>`;

    els.guidanceHeadline.textContent = isVeryHigh
      ? '줄을 푸세요 (음정이 많이 높습니다)'
      : '줄을 아주 살짝만 푸세요 (조금 높습니다)';
    els.guidanceSubtext.textContent = `${targetString.num}번줄 페그를 몸 안쪽(브리지 방향)으로 살짝 돌려 장력을 낮추세요.`;
  }
}

/**
 * 튜닝 안정화 원형 프로그레스 링 업데이트
 */
function updateStabilityRing(percent) {
  const circumference = 125.6;
  const offset = circumference - (percent / 100) * circumference;
  els.stabilityRing.style.strokeDashoffset = offset.toFixed(1);
  els.stabilityPercent.textContent = `${percent}%`;
}

/**
 * 캔버스 크기 반응형 조정 및 파형 렌더링
 */
function setupCanvas() {
  const resizeCanvas = () => {
    const rect = els.waveformCanvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    els.waveformCanvas.width = rect.width * dpr;
    els.waveformCanvas.height = rect.height * dpr;
    drawFlatLine();
  };
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
}

function drawFlatLine() {
  const canvas = els.waveformCanvas;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(113, 137, 207, .55)';
  ctx.lineWidth = 2;
  ctx.moveTo(0, canvas.height / 2);
  ctx.lineTo(canvas.width, canvas.height / 2);
  ctx.stroke();
}

function calculateRMSAndDrawWaveform(data) {
  const canvas = els.waveformCanvas;
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;

  let sumSquares = 0;
  for (let i = 0; i < data.length; i++) {
    sumSquares += data[i] * data[i];
  }
  const rms = Math.sqrt(sumSquares / data.length);

  ctx.clearRect(0, 0, width, height);

  // 중앙 기준선
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(113, 137, 207, .35)';
  ctx.lineWidth = 1;
  ctx.moveTo(0, height / 2);
  ctx.lineTo(width, height / 2);
  ctx.stroke();

  // 파형 그리기
  ctx.beginPath();
  ctx.strokeStyle = rms >= state.noiseThreshold ? '#597cf7' : 'rgba(113,137,207,.65)';
  ctx.lineWidth = 2.2;

  const step = Math.ceil(data.length / 320);
  const sliceWidth = width / (data.length / step);
  let x = 0;

  for (let i = 0; i < data.length; i += step) {
    const v = data[i] * 2.5; // 시각적 가독성을 위한 증폭
    const y = (height / 2) + (v * (height / 2));
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
    x += sliceWidth;
  }
  ctx.stroke();

  return rms;
}

/**
 * 대기 화면 초기화
 */
function resetIdleDisplay() {
  els.detectedStringBadge.textContent = '대기 중';
  els.detectedStringBadge.className = '';
  els.liveHz.textContent = '--.- Hz';
  els.targetHz.textContent = '--.- Hz';
  els.noteNameDisplay.textContent = '--';
  els.tunerDisplayCard.className = 'panel';
  els.stringTitleDisplay.textContent = '줄을 튕기세요';
  els.centsValueDisplay.textContent = '0 cents';
  els.gaugeNeedle.style.transform = 'rotate(0deg)';
  els.pegDirectionIcon.textContent = '♪';
  els.guidanceHeadline.textContent = '소리를 기다리는 중';
  els.guidanceSubtext.textContent = '마이크를 켜고 기타 줄을 한 줄씩 튕겨보세요.';
  updateStabilityRing(0);
  if (state.autoDetect) updateStringUIHighlight(null);
  else selectTargetString(state.selectedStringNum);
  drawFlatLine();
}

function showAlert(title, desc) {
  els.alertTitle.textContent = title;
  els.alertDesc.textContent = desc;
  els.alertBanner.classList.remove('hidden');
}

function hideAlert() {
  els.alertBanner.classList.add('hidden');
}

/**
 * 이벤트 리스너 바인딩
 */
function bindEvents() {
  els.micToggleBtn.addEventListener('click', toggleMicrophone);
  els.alertCloseBtn.addEventListener('click', hideAlert);

  els.modeAutoBtn.addEventListener('click', () => setDetectionMode(true));
  els.modeManualBtn.addEventListener('click', () => setDetectionMode(false));

  els.resetProgressBtn.addEventListener('click', () => {
    state.tunedStrings.clear();
    resetStability();
    updateStringUIHighlight(state.autoDetect ? null : state.selectedStringNum);
  });

  els.noiseSlider.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    state.noiseThreshold = val;
    const pct = (val * 100).toFixed(1);
    let desc = '보통';
    if (val <= 0.01) desc = '민감 (조용한 방)';
    else if (val >= 0.03) desc = '둔감 (소음 많은 곳)';
    els.thresholdLabel.textContent = `${desc} (${pct}%)`;
  });
}

function analysisSize(rate) {
  return Math.max(4096, 2 ** Math.ceil(Math.log2(2 * (Math.floor(rate / 60) + 1))));
}

function resetStability() {
  if (state.stableSince !== null) updateStabilityRing(0);
  state.stableSince = null;
  state.lastReading = null;
}

document.addEventListener('visibilitychange', () => {
  resetStability();
  state.smoothedFreq = null;
});
window.addEventListener('pagehide', () => {
  if (state.isListening) stopMicrophone();
});
window.addEventListener('load', init);
