// Camera barcode reading.
// Chrome and Samsung Internet on Android read barcodes themselves (BarcodeDetector).
// Safari on iPhone does not, so there the same interface comes from ZXing
// compiled to WebAssembly, served from this page's own vendor/ folder.
import { BarcodeDetector as WasmDetector, prepareZXingModule } from 'barcode-detector/ponyfill';

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];
const SCAN_EVERY_MS = 120;
let wasmPrepared = false;

async function pickDetector() {
  const Native = globalThis.BarcodeDetector;
  if (Native && typeof Native.getSupportedFormats === 'function') {
    try {
      const supported = await Native.getSupportedFormats();
      if (supported.includes('ean_13')) return new Native({ formats: FORMATS.filter((f) => supported.includes(f)) });
    } catch (err) { /* fall through to the bundled reader */ }
  }
  if (!wasmPrepared) {
    const wasmUrl = new URL('vendor/zxing_reader.wasm', document.baseURI).href;
    prepareZXingModule({ overrides: { locateFile: (file, prefix) => (file.endsWith('.wasm') ? wasmUrl : prefix + file) } });
    wasmPrepared = true;
  }
  return new WasmDetector({ formats: FORMATS });
}

export function createScanner({ video, onCode }) {
  let stream = null;
  let running = false;
  let timer = null;
  let lastValue = null;

  async function tick(detector) {
    if (!running) return;
    try {
      if (video.readyState >= 2) {
        const found = await detector.detect(video);
        const value = found.length ? String(found[0].rawValue).trim() : null;
        if (running && value && value === lastValue) { // the same value twice in a row
          stop();
          onCode(value);
          return;
        }
        lastValue = value || null;
      }
    } catch (err) { /* a frame that cannot be read is skipped */ }
    if (running) timer = setTimeout(() => tick(detector), SCAN_EVERY_MS);
  }

  async function start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new DOMException('no camera api', 'NotSupportedError');
    }
    running = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      if (!running) return release(); // closed while the permission prompt was open
      video.srcObject = stream;
      await video.play();
      const detector = await pickDetector();
      tick(detector);
    } catch (err) {
      stop();
      throw err;
    }
  }

  function release() {
    if (stream) stream.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
  }

  function stop() {
    running = false;
    clearTimeout(timer);
    lastValue = null;
    release();
  }

  return { start, stop };
}
