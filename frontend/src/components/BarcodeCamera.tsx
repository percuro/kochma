import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { FOOD_FORMATS, normalizeCode } from '../lib/barcode';

interface Detected {
  rawValue: string;
  format: string;
}

interface Detector {
  detect(source: HTMLVideoElement): Promise<Detected[]>;
}

interface NativeDetector {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
}

/**
 * The browser's own barcode reader where there is one (Android), else the WebAssembly reader
 * (iPhone), loaded from this server on first use; never from another site.
 */
async function makeDetector(): Promise<Detector> {
  const Native = (globalThis as { BarcodeDetector?: NativeDetector }).BarcodeDetector;
  if (Native) {
    try {
      const supported = await Native.getSupportedFormats();
      const formats = FOOD_FORMATS.filter((format) => supported.includes(format));
      if (formats.length) return new Native({ formats });
    } catch {
      // fall back to the reader below
    }
  }
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
  });
  return new BarcodeDetector({ formats: [...FOOD_FORMATS] }) as Detector;
}

// Only in a secure context (https, localhost), and not in every browser
const hasCamera = () => typeof navigator.mediaDevices?.getUserMedia === 'function';

type CameraState = 'starting' | 'scanning' | 'denied' | 'none' | 'failed';

/** The back camera, looking for a barcode until it finds one with a valid check digit. */
export function BarcodeCamera({ onCode }: { onCode: (code: string) => void }) {
  const s = useT().scan;
  const video = useRef<HTMLVideoElement>(null);
  const found = useRef(onCode);
  const [state, setState] = useState<CameraState>(() => (hasCamera() ? 'starting' : 'none'));
  useEffect(() => {
    found.current = onCode;
  });

  useEffect(() => {
    if (!hasCamera()) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    const start = async () => {
      try {
        const detector = makeDetector();
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        const element = video.current;
        if (stopped || !element) return;
        element.srcObject = stream;
        await element.play();
        const reader = await detector;
        if (stopped) return;
        setState('scanning');
        const look = async () => {
          if (stopped) return;
          try {
            if (element.readyState >= 2) {
              for (const item of await reader.detect(element)) {
                const code = normalizeCode(item.rawValue, item.format);
                if (code && !stopped) {
                  stopped = true;
                  navigator.vibrate?.(40);
                  found.current(code);
                  return;
                }
              }
            }
          } catch {
            // a frame that could not be read; try the next one
          }
          timer = window.setTimeout(() => void look(), 120);
        };
        void look();
      } catch (error) {
        if (stopped) return;
        const name = error instanceof DOMException ? error.name : '';
        setState(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' ? 'none' : 'failed');
      }
    };
    void start();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const message = { starting: s.starting, scanning: s.aim, denied: s.denied, none: s.noCamera, failed: s.cameraFailed }[state];
  return (
    <div className="scanner">
      {(state === 'starting' || state === 'scanning') && <video ref={video} muted playsInline aria-hidden="true" />}
      <p className={state === 'scanning' || state === 'starting' ? 'subtle small m-0' : 'notice m-0'} role="status">{message}</p>
    </div>
  );
}
