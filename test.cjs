const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

function load(file) {
  const node = {style:{}, addEventListener() {}};
  const ctx = vm.createContext({
    document: {getElementById: () => node, addEventListener() {}},
    window: {addEventListener() {}}, assert
  });
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, {filename:file});
  return code => vm.runInContext(code, ctx);
}

test('자동 감지 중 줄을 바꾸면 1초를 새로 센다', () => {
  for (const fps of [60, 120]) {
    const run = load('tuner.js');
    run('updateStringUIHighlight = () => {}; playSuccessChime = () => {}');
    for (let i = 0; i < 21; i++) run('updateTunerReadings(82.41, ' + (i * 16) + ')');
    for (let i = 0; i < fps; i++) run('updateTunerReadings(110, ' + (350 + 1000*i/fps) + ')');
    assert.equal(run('state.tunedStrings.size'), 0);
    run('updateTunerReadings(110, 1350)');
    assert.ok(run('state.tunedStrings.has(5)'));
    run('updateTunerReadings(146.83, 1400); updateTunerReadings(146.83, 2600)');
    assert.equal(run('state.tunedStrings.size'), 1);
  }
});

test('기타 여섯 줄의 기준 주파수 검출', () => {
  const run = load('tuner.js');
  run(`for (const rate of [44100,48000,96000,192000]) {
    for (const {freq} of GUITAR_STRINGS) {
      const samples = Float32Array.from({length:analysisSize(rate)}, (_,i) => Math.sin(2*Math.PI*i*freq/rate));
      assert.ok(Math.abs(detectPitchYIN(samples,rate) - freq) < 0.1);
    }
  }`);
});

test('GIF 축소 시 최소 1px을 유지한다', () => {
  const run = load('gif.js');
  assert.equal(run('outputSize(640,480,0.5).width'),320);
  assert.equal(run('outputSize(1,1,0.125).height'),1);
});
