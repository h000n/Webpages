// 각 프레임을 독립적으로 압축한다. 워커는 픽셀 배열 한 장만 보유한다.
function gifWorker() {
  function paletteFor(data, limit, transparent) {
    const first = transparent ? 1 : 0;
    const colors = new Map();
    const indices = new Uint8Array(data.length / 4);
    const palette = new Uint8Array(768);
    let exact = true;
    // 색이 적은 그림은 원래 RGB 값을 그대로 보존한다.
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const rgb = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      if (!colors.has(rgb)) {
        if (colors.size + first === limit) { exact = false; break; }
        const n = colors.size + first;
        colors.set(rgb, n);
        palette.set(data.subarray(i, i + 3), n * 3);
      }
      indices[i / 4] = colors.get(rgb);
    }
    if (exact) return { indices, palette, count: colors.size + first };
    // 5비트 RGB 히스토그램을 빈도 가중 중앙값으로 분할한다.
    const bins = new Array(32768);
    const key = i => ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const k = key(i);
      const bin = bins[k] || (bins[k] = { sum: [0, 0, 0], size: 0 });
      for (let j = 0; j < 3; j++) bin.sum[j] += data[i + j];
      bin.size++;
    }
    const used = bins.filter(Boolean);
    if (!used.length) return { indices, palette, count: 2 };
    function group(list) {
      const low = [255,255,255], high = [0,0,0], sum = [0,0,0];
      let size = 0;
      for (const bin of list) {
        size += bin.size;
        for (let j = 0; j < 3; j++) {
          const value = bin.sum[j] / bin.size;
          low[j] = Math.min(low[j], value);
          high[j] = Math.max(high[j], value);
          sum[j] += bin.sum[j];
        }
      }
      const spread = high.map((v,j) => v - low[j]);
      const range = Math.max(...spread);
      return { list, size, sum, axis: spread.indexOf(range), score: range * Math.sqrt(size) };
    }
    const groups = [group(used)];
    while (groups.length + first < limit) {
      const part = groups.reduce((a,b) => a.score > b.score ? a : b);
      if (!part.score) break;
      const {list, axis, size} = part;
      list.sort((a,b) => a.sum[axis] / a.size - b.sum[axis] / b.size);
      let mid = 0, total = 0;
      while (mid < list.length - 1 && total < size / 2) total += list[mid++].size;
      groups.splice(groups.indexOf(part), 1, group(list.slice(0,mid)), group(list.slice(mid)));
    }
    groups.forEach(({sum, size, list}, n) => {
      palette.set(sum.map(v => Math.round(v / size)), 3 * (n + first));
      for (const bin of list) bin.index = n + first;
    });
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] >= 128) indices[i / 4] = bins[key(i)].index;
    }
    return { indices, palette, count: groups.length + first };
  }

  // GIF LZW. 코드는 하위 비트부터 쓰고 255바이트마다 블록을 나눈다.
  function compress(pixels, depth, output, pos) {
    const clear = 1 << depth;
    let next = clear + 2, width = depth + 1;
    const dictionary = new Map();
    output[pos++] = depth;
    let block = pos++, bits = 0, buffer = 0;
    function emit(code) {
      buffer |= code << bits;
      bits += width;
      while (bits >= 8) {
        if (pos - block === 256) {
          output[block] = 255;
          block = pos++;
        }
        output[pos++] = buffer & 255;
        buffer >>>= 8;
        bits -= 8;
      }
      if (next === 1 << width && width < 12) width++;
    }
    emit(clear);
    let prefix = pixels[0];
    for (let i = 1; i < pixels.length; i++) {
      const byte = pixels[i];
      const key = (prefix << 8) | byte;
      const found = dictionary.get(key);
      if (found !== undefined) {
        prefix = found;
        continue;
      }
      emit(prefix);
      if (next < 4096) dictionary.set(key, next++);
      else {
        emit(clear);
        dictionary.clear();
        width = depth + 1;
        next = clear + 2;
      }
      prefix = byte;
    }
    emit(prefix);
    emit(clear + 1);
    if (bits) {
      if (pos - block === 256) {
        output[block] = 255;
        block = pos++;
      }
      output[pos++] = buffer;
    }
    output[block] = pos - block - 1;
    output[pos++] = 0;
    return pos;
  }

  self.onmessage = ({ data }) => {
    const { pixels, width, height, delay, limit, transparent, first } = data;
    const { indices, palette, count } = paletteFor(pixels, limit, transparent);
    const depth = Math.max(2, Math.ceil(Math.log2(count)));
    const bytes = new Uint8Array(indices.length * 2 + 1024);
    let pos = 0;
    function write(...values) { bytes.set(values, pos); pos += values.length; }
    function word(n) { write(n & 255, n >> 8); }
    if (first) {
      write(71,73,70,56,57,97); // GIF89a
      word(width); word(height);
      write(0x70,0,0);
      write(0x21,0xff,11,78,69,84,83,67,65,80,69,50,46,48,3,1,0,0,0); // 무한 반복
    }
    write(0x21,0xf9,4,transparent ? 9 : 4);
    word(delay / 10);
    write(0,0,0x2c,0,0,0,0);
    word(width); word(height);
    write(0x80 | (depth - 1));
    write(...palette.subarray(0, 3 << depth));
    pos = compress(indices, depth, bytes, pos);
    const chunk = bytes.slice(0, pos);
    self.postMessage(chunk, [chunk.buffer]);
  };
}

const $ = id => document.getElementById(id);
const delayInput = $('delayInput'), qualityInput = $('qualityInput');
let frames = [], width = 0, height = 0, index = 0;
let timer = null, job = null, resultUrl = null;
let playing = false;

function showError(text = '') {
  $('message').textContent = text;
  $('message').hidden = !text;
  if (text) $('message').scrollIntoView({block: 'nearest'});
}

function clearResult() {
  $('result').hidden = true;
  $('finalGifImg').removeAttribute('src');
  $('downloadLink').removeAttribute('href');
  if (resultUrl) URL.revokeObjectURL(resultUrl);
  resultUrl = null;
}

function showFrame(n) {
  index = n;
  $('preview').src = frames[n].url;
  $('fileName').textContent = frames[n].file.name;
  $('seek').value = n + 1;
  $('counter').textContent = (n + 1) + ' / ' + frames.length;
}

function schedule() {
  clearInterval(timer);
  timer = null;
  if (playing && frames.length > 1 && !job && !document.hidden && delayInput.validity.valid) {
    timer = setInterval(() => showFrame((index + 1) % frames.length), delayInput.valueAsNumber);
  }
}

function playback(on) {
  playing = on && frames.length > 1;
  $('play').setAttribute('aria-label', playing ? '일시 정지' : '재생');
  $('playIcon').setAttribute('d', playing ? 'M4 3h4v14H4zm8 0h4v14h-4z' : 'M5 2l13 8-13 8Z');
  schedule();
}

function outputSize(w, h, ratio) {
  return {width: Math.max(1, Math.round(w * ratio)), height: Math.max(1, Math.round(h * ratio))};
}

function refresh() {
  clearResult();
  const size = outputSize(width, height, Number($('scale').value));
  const pixels = size.width * size.height * frames.length;
  $('estimate').textContent = size.width + ' × ' + size.height + 'px · 총 ' +
    pixels.toLocaleString('ko-KR') + '픽셀' +
    (pixels > 100_000_000 ? ' · 메모리 사용량이 많을 수 있습니다. 출력 크기를 줄여보세요.' : '');
  const bg = $('bg').value;
  $('frame').style.background = bg === 'transparent' ? '' : bg;
  $('duration').textContent = !delayInput.validity.valid ? '간격 확인' :
    (frames.length * delayInput.valueAsNumber / 1000).toFixed(2) + '초';
  schedule();
}

function fitPreview() {
  if (!width) return;
  const stage = $('frame').parentElement;
  const scale = Math.min(stage.clientWidth / width, stage.clientHeight / height);
  $('frame').style.width = width * scale + 'px';
  $('frame').style.height = height * scale + 'px';
}

function busy(on) {
  for (const id of ['options','files','dropZone','replace','cancel','play','seek']) {
    $(id).disabled = id === 'cancel' ? !on : on;
  }
  $('progress').hidden = !on;
  if (on) {
    $('bar').value = 0;
    $('cancel').focus();
  }
  $('play').disabled = $('seek').disabled = on || frames.length < 2;
  $('workspace').setAttribute('aria-busy', on);
  schedule();
}

function progress(text, n, count) {
  $('bar').value = Math.round(n * 100 / count);
  $('status').textContent = text + ' · ' + n + ' / ' + count;
}

// 파일 교체와 변환은 한 번에 하나만 실행하고 취소·실패 때도 잠금을 푼다.
async function run(task) {
  if (job) return;
  job = new AbortController();
  const signal = job.signal;
  showError();
  busy(true);
  try {
    await task(signal);
  } catch (e) {
    if (signal.aborted) showError('작업을 취소했습니다.');
    else if (e instanceof DOMException) showError('파일을 처리하지 못했습니다. 이미지 크기와 브라우저 설정을 확인해 주세요.');
    else showError(e.message || '처리할 수 없습니다. 파일을 확인해 주세요.');
  } finally {
    job = null;
    busy(false);
    if (document.activeElement === document.body || document.activeElement === $('cancel')) {
      const target = !frames.length ? 'dropZone' : task === render ? 'renderBtn' : 'replace';
      $(target).focus({preventScroll:true});
    }
  }
}

function waitFor(signal, setup) {
  return new Promise((resolve, reject) => {
    const abort = () => finish(new Error('취소'));
    const timeout = setTimeout(() => finish(new Error('처리 시간이 초과됐습니다. 더 작은 이미지로 다시 시도해 주세요.')), 60000);
    function finish(error, value) {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve(value);
    }
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, {once: true});
    try { setup(finish); } catch (e) { finish(e); }
  });
}

function decode(frame, signal) {
  return waitFor(signal, finish => {
    const img = new Image();
    img.onload = () => finish(null, img);
    img.onerror = () => finish(new Error(frame.file.name + ' 파일을 읽을 수 없습니다. PNG가 손상되지 않았는지 확인해 주세요.'));
    img.src = frame.url;
  });
}

function release(list) {
  for (const item of list) URL.revokeObjectURL(item.url);
}

function loadFiles(selection) {
  if (job || !selection.length) return;
  const files = Array.from(selection).filter(f => f.type === 'image/png' || /\.png$/i.test(f.name));
  if (!files.length) return showError('PNG 파일을 선택해 주세요.');
  files.sort((a,b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
  const skipped = selection.length - files.length;
  return run(async signal => {
    const next = [];
    let w, h, mixed = false;
    try {
      for (const file of files) {
        progress('이미지 확인 중', next.length, files.length);
        const header = new Uint8Array(await file.slice(0,24).arrayBuffer());
        if (signal.aborted) throw new Error('취소');
        if (header.length < 24 || ![137,80,78,71,13,10,26,10].every((b,i) => header[i] === b)) {
          throw new Error(file.name + ' 파일은 올바른 PNG가 아닙니다.');
        }
        const view = new DataView(header.buffer);
        const x = view.getUint32(16), y = view.getUint32(20);
        if (!x || !y || x > 16384 || y > 16384 || x * y > 16777216) {
          throw new Error(file.name + ' 이미지 크기를 확인해 주세요. 한 변은 최대 16,384px, 한 장은 최대 16,777,216픽셀입니다.');
        }
        const item = {file, url: URL.createObjectURL(file)};
        next.push(item);
        const img = await decode(item, signal);
        item.width = img.naturalWidth;
        item.height = img.naturalHeight;
        if (!w) { w = item.width; h = item.height; }
        if (img.naturalWidth !== w || img.naturalHeight !== h) mixed = true;
      }
    } catch (e) {
      release(next);
      throw e;
    }
    release(frames);
    frames = next;
    width = w;
    height = h;
    $('empty').hidden = true;
    $('workspace').hidden = false;
    $('sizeNote').hidden = !mixed;
    $('seek').max = frames.length;
    $('info').textContent = frames.length + '장 · ' + w + ' × ' + h;
    fitPreview();
    showFrame(0);
    refresh();
    playback(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (skipped) showError('PNG가 아닌 파일 ' + skipped + '개를 제외했습니다.');
  });
}

async function render(signal) {
  clearResult();
  const {width, height} = outputSize(frames[0].width, frames[0].height, Number($('scale').value));
  const delay = delayInput.valueAsNumber;
  const limit = Math.round(256 - (qualityInput.valueAsNumber - 1) * 224 / 19);
  const bg = $('bg').value, transparent = bg === 'transparent';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) throw new Error('이미지를 그릴 수 없습니다. 이미지 크기를 줄여주세요.');
  const script = new Blob(['(', gifWorker.toString(), ')()'], {type: 'text/javascript'});
  const workerUrl = URL.createObjectURL(script);
  let worker;
  try {
    const parts = [];
    let bytes = 0;
    for (let i = 0; i < frames.length; i++) {
      progress('GIF 만드는 중', i, frames.length);
      const img = await decode(frames[i], signal);
      const scale = Math.min(width / img.naturalWidth, height / img.naturalHeight);
      const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
      if (transparent) ctx.clearRect(0,0,width,height);
      else {
        ctx.fillStyle = bg;
        ctx.fillRect(0,0,width,height);
      }
      ctx.drawImage(img, (width-w)/2, (height-h)/2, w, h);
      const pixels = ctx.getImageData(0,0,width,height).data;
      const chunk = await waitFor(signal, finish => {
        if (!worker) worker = new Worker(workerUrl);
        worker.onmessage = e => finish(null, e.data);
        worker.onerror = worker.onmessageerror = () => finish(new Error('GIF 변환에 실패했습니다. 다시 시도해 주세요.'));
        worker.postMessage({pixels,width,height,delay,limit,transparent,first:i === 0}, [pixels.buffer]);
      });
      bytes += chunk.byteLength;
      if (bytes > 128 * 1024 * 1024) {
        throw new Error('압축 프레임이 128MiB를 초과했습니다. 출력 크기나 장수를 줄여주세요.');
      }
      parts.push(chunk);
      progress('GIF 만드는 중', i + 1, frames.length);
    }
    parts.push(new Uint8Array([0x3b]));
    const blob = new Blob(parts, {type: 'image/gif'});
    resultUrl = URL.createObjectURL(blob);
    $('finalGifImg').src = resultUrl;
    $('downloadLink').href = resultUrl;
    $('done').textContent = 'GIF 완성 · ' + (blob.size / 1024).toFixed(1) + ' KB';
    $('result').hidden = false;
    playback(false);
    $('downloadLink').focus();
    $('result').scrollIntoView({ block: 'nearest' });
  } finally {
    if (worker) worker.terminate();
    URL.revokeObjectURL(workerUrl);
    canvas.width = canvas.height = 0;
  }
}

$('dropZone').onclick = $('replace').onclick = () => $('files').click();
$('files').onchange = e => {
  loadFiles(e.target.files);
  e.target.value = '';
};
window.addEventListener('dragover', e => {
  e.preventDefault();
  if (!job) $('app').classList.add('dragging');
});
window.addEventListener('dragleave', e => {
  if (!e.relatedTarget) $('app').classList.remove('dragging');
});
window.addEventListener('drop', e => {
  e.preventDefault();
  $('app').classList.remove('dragging');
  if (!job) loadFiles(e.dataTransfer.files);
});
$('settings').oninput = refresh;
$('settings').onsubmit = e => {
  e.preventDefault();
  if (frames.length && !job && $('settings').reportValidity()) run(render);
};
$('play').onclick = () => playback(!playing);
$('seek').oninput = () => {
  playback(false);
  showFrame($('seek').valueAsNumber - 1);
};
$('cancel').onclick = () => { if (job) job.abort(); };
window.addEventListener('resize', fitPreview);
document.addEventListener('visibilitychange', schedule);
window.addEventListener('pagehide', e => {
  if (job) job.abort();
  clearInterval(timer);
  if (!e.persisted) {
    release(frames);
    clearResult();
  }
});
window.addEventListener('pageshow', schedule);
