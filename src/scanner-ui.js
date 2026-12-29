import { createScanner } from './scanner.js';

const CAMERA_MESSAGES = {
  NotAllowedError: 'Kamera nuk u lejua. Lejoje kamerën për këtë faqe, ose shkruaje barkodin me dorë.',
  NotFoundError: 'Ky telefon nuk ka kamerë që mund të përdoret. Shkruaje barkodin me dorë.',
  NotSupportedError: 'Ky shfletues nuk e hap dot kamerën. Shkruaje barkodin me dorë.',
};
const CAMERA_FALLBACK = 'Kamera nuk u hap. Provo përsëri, ose shkruaje barkodin me dorë.';

let active = null;

export function openScanner({ onCode, onError }) {
  if (active) return;
  const overlay = document.getElementById('scanner');
  const close = () => {
    if (!active) return;
    active.stop();
    active = null;
    overlay.hidden = true;
    closeButton.removeEventListener('click', close);
  };
  const closeButton = document.getElementById('scan-close');
  active = createScanner({
    video: document.getElementById('scan-video'),
    onCode(code) { close(); onCode(code); },
  });
  overlay.hidden = false;
  closeButton.addEventListener('click', close);
  active.start().catch((err) => {
    close();
    onError(CAMERA_MESSAGES[err && err.name] || CAMERA_FALLBACK);
  });
}
