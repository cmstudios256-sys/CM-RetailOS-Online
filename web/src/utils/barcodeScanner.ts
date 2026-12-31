export type ScannerHardwareTrigger = 'either_volume' | 'volume_up' | 'volume_down' | 'off'

export function isAndroidNativeWrapper(): boolean {
  const capacitor = (globalThis as typeof globalThis & { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } }).Capacitor
  return capacitor?.isNativePlatform?.() === true && capacitor.getPlatform?.() === 'android'
}

export function matchesNativeVolumeTrigger(button: 'volume_up' | 'volume_down', trigger: ScannerHardwareTrigger): boolean {
  return trigger !== 'off' && (trigger === 'either_volume' || trigger === button)
}

export function addNativeVolumeListener(handler: (button: 'volume_up' | 'volume_down') => void): () => void {
  const listener = (event: Event) => {
    const button = (event as CustomEvent<{ button?: string }>).detail?.button
    if (button === 'volume_up' || button === 'volume_down') handler(button)
  }
  window.addEventListener('cm-retailos-volume-button', listener)
  return () => window.removeEventListener('cm-retailos-volume-button', listener)
}

export function matchesScannerTriggerKey(
  event: KeyboardEvent,
  trigger: ScannerHardwareTrigger = 'either_volume',
): boolean {
  if (trigger === 'off' || event.repeat) return false

  const key = event.key
  const code = event.code
  const keyCode = event.keyCode || event.which

  const isVolumeUp =
    key === 'AudioVolumeUp'
    || key === 'VolumeUp'
    || code === 'AudioVolumeUp'
    || code === 'VolumeUp'
    || keyCode === 175
    || keyCode === 24

  const isVolumeDown =
    key === 'AudioVolumeDown'
    || key === 'VolumeDown'
    || code === 'AudioVolumeDown'
    || code === 'VolumeDown'
    || keyCode === 174
    || keyCode === 25

  if (trigger === 'volume_up') return isVolumeUp
  if (trigger === 'volume_down') return isVolumeDown
  return isVolumeUp || isVolumeDown
}

export type BarcodeScannerCapabilities = {
  torchSupported: boolean
  torchOn: boolean
  zoomSupported: boolean
  zoomMin: number
  zoomMax: number
  zoomCurrent: number
  zoomPresets: number[]
  canSwitchCamera: boolean
  activeCameraLabel: string
  usingNativeDetector: boolean
}

export type BarcodeScannerSession = {
  stop: () => void
  setTorch: (enabled: boolean) => Promise<boolean>
  setZoom: (zoom: number) => Promise<number>
  refocus: (normX?: number, normY?: number) => Promise<void>
  switchCamera: () => Promise<BarcodeScannerCapabilities>
  getCapabilities: () => BarcodeScannerCapabilities
}

export type StartBarcodeScannerOptions = {
  video: HTMLVideoElement
  onResult: (code: string, format?: string) => void
  onCapabilitiesChange?: (capabilities: BarcodeScannerCapabilities) => void
}

type NativeBarcodeResult = {
  rawValue?: string
  format?: string
}

type NativeBarcodeDetectorConstructor = {
  new (options?: { formats?: string[] }): {
    detect: (source: ImageBitmapSource) => Promise<NativeBarcodeResult[]>
  }
  getSupportedFormats?: () => Promise<string[]>
}

const PREFERRED_CAMERA_STORAGE_KEY = 'cm_preferred_barcode_camera_v1'

// Complete set of standard Web Barcode Detection API 1D & 2D/QR formats.
const ALL_STANDARD_NATIVE_FORMATS = [
  'aztec',
  'code_128',
  'code_39',
  'code_93',
  'codabar',
  'data_matrix',
  'ean_13',
  'ean_8',
  'itf',
  'pdf417',
  'qr_code',
  'upc_a',
  'upc_e',
]

export const SUPPORTED_BARCODE_TYPE_LABELS = [
  'EAN-13',
  'EAN-8',
  'UPC-A',
  'UPC-E',
  'Code-128',
  'Code-39',
  'Code-93',
  'Codabar',
  'ITF-14',
  'GS1 DataBar',
  'QR Code',
  'Data Matrix',
  'PDF417',
  'Aztec',
] as const

export function inferBarcodeTypeLabel(code: string, rawFormat?: string): string {
  const normalizedFmt = String(rawFormat ?? '').trim().toLowerCase()
  if (normalizedFmt) {
    if (normalizedFmt === 'qr_code' || normalizedFmt === 'micro_qr_code' || normalizedFmt === '11' || normalizedFmt === '17') return 'QR Code'
    if (normalizedFmt === 'data_matrix' || normalizedFmt === '5') return 'Data Matrix'
    if (normalizedFmt === 'pdf417' || normalizedFmt === 'pdf_417' || normalizedFmt === '10') return 'PDF417'
    if (normalizedFmt === 'aztec' || normalizedFmt === '0' || normalizedFmt === 'maxicode' || normalizedFmt === '9') return 'Aztec'
    if (normalizedFmt === 'ean_13' || normalizedFmt === '7') return 'EAN-13'
    if (normalizedFmt === 'ean_8' || normalizedFmt === '6') return 'EAN-8'
    if (normalizedFmt === 'upc_a' || normalizedFmt === '14') return 'UPC-A'
    if (normalizedFmt === 'upc_e' || normalizedFmt === '15') return 'UPC-E'
    if (normalizedFmt === 'code_128' || normalizedFmt === '4') return 'Code-128'
    if (normalizedFmt === 'code_39' || normalizedFmt === '2') return 'Code-39'
    if (normalizedFmt === 'code_93' || normalizedFmt === '3') return 'Code-93'
    if (normalizedFmt === 'codabar' || normalizedFmt === '1') return 'Codabar'
    if (normalizedFmt === 'itf' || normalizedFmt === '8') return 'ITF-14'
    if (normalizedFmt === 'rss_14' || normalizedFmt === 'rss_expanded' || normalizedFmt === '12' || normalizedFmt === '13') return 'GS1 DataBar'
  }

  const trimmed = code.trim()
  if (/^\d{13}$/.test(trimmed)) return 'EAN-13'
  if (/^\d{12}$/.test(trimmed)) return 'UPC-A'
  if (/^\d{8}$/.test(trimmed)) return 'EAN-8'
  if (/^\d{6,7}$/.test(trimmed)) return 'UPC-E'
  if (/^\d{14}$/.test(trimmed)) return 'ITF-14'
  if (/^https?:\/\//i.test(trimmed) || (trimmed.startsWith('{') && trimmed.endsWith('}'))) return 'QR Code'
  return 'Code-128'
}

function extractCandidateCodesFromPayload(rawCode: string): string[] {
  const trimmed = rawCode.trim()
  if (!trimmed) return []
  const candidates = new Set<string>([trimmed])

  // 1. UPC-A (12 digits) <-> EAN-13 (leading '0' + 12 digits) & GTIN-14 (leading '0' or '00') equivalence.
  if (/^\d{12}$/.test(trimmed)) {
    candidates.add(`0${trimmed}`)
    candidates.add(`00${trimmed}`)
  } else if (/^0\d{12}$/.test(trimmed)) {
    candidates.add(trimmed.slice(1))
  } else if (/^00\d{12}$/.test(trimmed)) {
    candidates.add(trimmed.slice(1))
    candidates.add(trimmed.slice(2))
  } else if (/^0\d{13}$/.test(trimmed)) {
    candidates.add(trimmed.slice(1))
  }

  // 2. GS1-128 / GS1 QR / DataMatrix Application Identifier (01) GTIN-14 prefix: "(01)01234567890128..." or "0101234567890128..."
  const gs1ParenMatch = trimmed.match(/^\(01\)(\d{14})/)
  if (gs1ParenMatch?.[1]) {
    const gtin14 = gs1ParenMatch[1]
    candidates.add(gtin14)
    if (gtin14.startsWith('0')) candidates.add(gtin14.slice(1))
    if (gtin14.startsWith('00')) candidates.add(gtin14.slice(2))
  }

  // 3. Structured JSON QR payload: {"barcode":"..."} / {"sku":"..."} / {"code":"..."} / {"gtin":"..."}
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>
      for (const key of ['barcode', 'sku', 'code', 'gtin', 'ean', 'upc', 'productCode', 'id']) {
        const val = parsed[key]
        if (typeof val === 'string' || typeof val === 'number') {
          const str = String(val).trim()
          if (str) {
            for (const sub of extractCandidateCodesFromPayload(str)) candidates.add(sub)
          }
        }
      }
    } catch {
      // not valid JSON; keep literal string
    }
  }

  // 4. URL QR payload: https://example.com/p/SKU-123 or https://example.com/?barcode=640000...
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed)
      for (const key of ['barcode', 'sku', 'code', 'gtin', 'ean', 'upc', 'product']) {
        const param = url.searchParams.get(key)?.trim()
        if (param) {
          for (const sub of extractCandidateCodesFromPayload(param)) candidates.add(sub)
        }
      }
      const lastSegment = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '').trim()
      if (lastSegment && lastSegment.length >= 3) {
        for (const sub of extractCandidateCodesFromPayload(lastSegment)) candidates.add(sub)
      }
    } catch {
      // ignore malformed URL
    }
  }

  return [...candidates]
}

export function findProductByScannedCode<T extends { barcode?: string; sku: string }>(
  products: T[],
  rawCode: string,
): T | undefined {
  const candidates = extractCandidateCodesFromPayload(rawCode).map(c => c.toLowerCase())
  if (candidates.length === 0) return undefined

  // Prefer exact raw match first, then normalized UPC/EAN/GS1/QR candidates.
  for (const candidate of candidates) {
    const match = products.find(
      product =>
        (product.barcode && product.barcode.trim().toLowerCase() === candidate)
        || (product.sku && product.sku.trim().toLowerCase() === candidate),
    )
    if (match) return match
  }
  return undefined
}

function scoreRearCameraLabel(label: string): number {
  const lower = label.toLowerCase()
  let score = 0
  if (lower.includes('back') || lower.includes('rear') || lower.includes('environment')) score += 40
  if (lower.includes('front') || lower.includes('user') || lower.includes('selfie')) score -= 100
  if (
    lower.includes('ultra')
    || lower.includes('0.5')
    || lower.includes('0.6')
    || lower.includes('wide-angle')
    || lower.includes('wide angle')
    || lower.includes('fisheye')
  ) {
    score -= 45
  }
  if (lower.includes('tele') || lower.includes('depth') || lower.includes('tof') || lower.includes('ir')) {
    score -= 35
  }
  if (/camera2?\s*0\b/.test(lower) && (lower.includes('back') || lower.includes('rear'))) {
    score += 30
  }
  if (lower.includes('main') || lower.includes('standard')) {
    score += 20
  }
  return score
}

function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return
  for (const track of stream.getTracks()) {
    try {
      track.stop()
    } catch {
      // ignore stopped track errors
    }
  }
}

async function openRearCameraStream(deviceId?: string): Promise<MediaStream> {
  const baseTarget: MediaTrackConstraints = deviceId
    ? { deviceId: { exact: deviceId } }
    : { facingMode: { ideal: 'environment' } }

  const constraintCandidates: MediaStreamConstraints[] = [
    {
      audio: false,
      video: {
        ...baseTarget,
        width: { ideal: 1920, min: 1280 },
        height: { ideal: 1080, min: 720 },
        frameRate: { ideal: 30, min: 15 },
      },
    },
    {
      audio: false,
      video: {
        ...baseTarget,
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    },
    {
      audio: false,
      video: baseTarget,
    },
  ]

  let lastError: unknown = null
  for (const constraints of constraintCandidates) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints)
    } catch (err) {
      lastError = err
      if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
        throw err
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Camera access failed.')
}

function trackSupportsContinuousFocus(track: MediaStreamTrack): boolean {
  try {
    const caps = (track.getCapabilities?.() ?? {}) as Record<string, unknown>
    const modes = caps.focusMode
    return Array.isArray(modes) && (modes.includes('continuous') || modes.includes('single-shot'))
  } catch {
    return false
  }
}

async function applyContinuousFocusAndExposure(track: MediaStreamTrack): Promise<void> {
  try {
    const caps = (track.getCapabilities?.() ?? {}) as Record<string, unknown>
    const advanced: Record<string, unknown> = {}

    if (Array.isArray(caps.focusMode)) {
      if (caps.focusMode.includes('continuous')) {
        advanced.focusMode = 'continuous'
      } else if (caps.focusMode.includes('single-shot')) {
        advanced.focusMode = 'single-shot'
      }
    }
    if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes('continuous')) {
      advanced.exposureMode = 'continuous'
    }
    if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes('continuous')) {
      advanced.whiteBalanceMode = 'continuous'
    }

    if (Object.keys(advanced).length > 0) {
      await track.applyConstraints({ advanced: [advanced as MediaTrackConstraintSet] })
    }
  } catch {
    // ignore unsupported advanced constraints
  }
}

function buildZoomPresets(min: number, max: number): number[] {
  if (!(max > min)) return []
  const candidates = [1, 1.5, 2, 2.5].filter(z => z >= min && z <= max)
  if (candidates.length === 0) {
    const mid = Math.round(((min + max) / 2) * 10) / 10
    return [...new Set([Math.round(min * 10) / 10, mid, Math.round(max * 10) / 10])]
  }
  return candidates.slice(0, 3)
}

async function createNativeDetector(): Promise<{
  detect: (source: ImageBitmapSource) => Promise<NativeBarcodeResult[]>
} | null> {
  const DetectorCtor = (globalThis as unknown as { BarcodeDetector?: NativeBarcodeDetectorConstructor }).BarcodeDetector
  if (!DetectorCtor) return null

  try {
    if (typeof DetectorCtor.getSupportedFormats === 'function') {
      const supported = await DetectorCtor.getSupportedFormats()
      if (Array.isArray(supported) && supported.length > 0) {
        // Enable EVERY 1D barcode and 2D/QR code format supported by the device's native hardware engine.
        return new DetectorCtor({ formats: supported })
      }
    }
    return new DetectorCtor({ formats: ALL_STANDARD_NATIVE_FORMATS })
  } catch {
    try {
      return new DetectorCtor()
    } catch {
      return null
    }
  }
}

async function createZxingUniversalDecoder() {
  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library'),
  ])

  const allFormats: number[] = [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.CODE_93,
    BarcodeFormat.CODABAR,
    BarcodeFormat.ITF,
    BarcodeFormat.RSS_14,
    BarcodeFormat.RSS_EXPANDED,
    BarcodeFormat.QR_CODE,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.PDF_417,
    BarcodeFormat.AZTEC,
    BarcodeFormat.MAXICODE,
  ]
  if (typeof BarcodeFormat.MICRO_QR_CODE === 'number') {
    allFormats.push(BarcodeFormat.MICRO_QR_CODE)
  }

  const hints = new Map()
  hints.set(DecodeHintType.POSSIBLE_FORMATS, allFormats)
  hints.set(DecodeHintType.TRY_HARDER, true)
  hints.set(DecodeHintType.ENABLE_CODE_39_EXTENDED_MODE, true)

  return new BrowserMultiFormatReader(hints, {
    delayBetweenScanAttempts: 75,
    delayBetweenScanSuccess: 300,
  })
}

export async function startBarcodeScanner(options: StartBarcodeScannerOptions): Promise<BarcodeScannerSession> {
  const { video, onResult, onCapabilitiesChange } = options
  let stopped = false
  let stream: MediaStream | null = null
  let activeTrack: MediaStreamTrack | null = null
  let rearCameras: MediaDeviceInfo[] = []
  let activeDeviceId = ''
  let torchOn = false
  let zoomSupported = false
  let zoomMin = 1
  let zoomMax = 1
  let zoomCurrent = 1
  let zoomPresets: number[] = []
  let torchSupported = false

  let savedPreferredId = ''
  try {
    savedPreferredId = localStorage.getItem(PREFERRED_CAMERA_STORAGE_KEY) || ''
  } catch {}

  if (savedPreferredId) {
    try {
      stream = await openRearCameraStream(savedPreferredId)
    } catch {
      stream = null
    }
  }
  if (!stream) {
    stream = await openRearCameraStream()
  }

  try {
    const allDevices = await navigator.mediaDevices.enumerateDevices()
    const videoInputs = allDevices.filter(d => d.kind === 'videoinput')
    const backCandidates = videoInputs
      .filter(d => !/front|user|selfie/i.test(d.label))
      .sort((a, b) => scoreRearCameraLabel(b.label) - scoreRearCameraLabel(a.label))

    rearCameras = backCandidates.length > 0 ? backCandidates : videoInputs

    const initialTrack = stream.getVideoTracks()[0]
    const initialSettings = initialTrack?.getSettings?.() ?? {}
    activeDeviceId = initialSettings.deviceId || ''
    const initialLabel = initialTrack?.label || ''

    const bestCandidate = rearCameras[0]
    const looksLikeBadDefaultLens =
      !savedPreferredId
      && bestCandidate
      && bestCandidate.deviceId
      && bestCandidate.deviceId !== activeDeviceId
      && (
        scoreRearCameraLabel(initialLabel) < 0
        || (!trackSupportsContinuousFocus(initialTrack) && scoreRearCameraLabel(bestCandidate.label) > scoreRearCameraLabel(initialLabel))
      )

    if (looksLikeBadDefaultLens) {
      try {
        const betterStream = await openRearCameraStream(bestCandidate.deviceId)
        const betterTrack = betterStream.getVideoTracks()[0]
        if (betterTrack) {
          stopMediaStream(stream)
          stream = betterStream
          activeDeviceId = bestCandidate.deviceId
        } else {
          stopMediaStream(betterStream)
        }
      } catch {
        // Keep initial working stream
      }
    }
  } catch {
    // enumerateDevices unavailable
  }

  if (stopped) {
    stopMediaStream(stream)
    throw new Error('Scanner closed.')
  }

  const nativeDetector = await createNativeDetector()
  const zxingReader = await createZxingUniversalDecoder()
  const cropCanvas = document.createElement('canvas')
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true })

  function readCapabilitiesSnapshot(): BarcodeScannerCapabilities {
    return {
      torchSupported,
      torchOn,
      zoomSupported,
      zoomMin,
      zoomMax,
      zoomCurrent,
      zoomPresets,
      canSwitchCamera: rearCameras.length > 1,
      activeCameraLabel: activeTrack?.label || 'Rear camera',
      usingNativeDetector: Boolean(nativeDetector),
    }
  }

  function emitCapabilities(): void {
    onCapabilitiesChange?.(readCapabilitiesSnapshot())
  }

  async function configureActiveStream(nextStream: MediaStream, applySweetSpotZoom: boolean): Promise<void> {
    stream = nextStream
    activeTrack = nextStream.getVideoTracks()[0] || null
    const settings = activeTrack?.getSettings?.() ?? {}
    if (settings.deviceId) {
      activeDeviceId = settings.deviceId
      try {
        localStorage.setItem(PREFERRED_CAMERA_STORAGE_KEY, activeDeviceId)
      } catch {}
    }

    torchOn = false
    torchSupported = false
    zoomSupported = false
    zoomMin = 1
    zoomMax = 1
    zoomCurrent = 1
    zoomPresets = []

    video.srcObject = nextStream
    video.setAttribute('playsinline', 'true')
    await video.play().catch(() => {})

    if (activeTrack) {
      await applyContinuousFocusAndExposure(activeTrack)

      try {
        const caps = (activeTrack.getCapabilities?.() ?? {}) as Record<string, unknown>
        torchSupported = caps.torch === true

        const zoomCap = caps.zoom as { min?: number; max?: number; step?: number } | undefined
        if (zoomCap && typeof zoomCap.min === 'number' && typeof zoomCap.max === 'number' && zoomCap.max > zoomCap.min) {
          zoomSupported = true
          zoomMin = Math.max(1, zoomCap.min)
          zoomMax = Math.min(4, zoomCap.max)
          const currentSettingZoom = Number((settings as Record<string, unknown>).zoom)
          zoomCurrent = Number.isFinite(currentSettingZoom) && currentSettingZoom >= zoomMin
            ? Math.round(currentSettingZoom * 10) / 10
            : zoomMin
          zoomPresets = buildZoomPresets(zoomMin, zoomMax)

          if (applySweetSpotZoom && zoomMax >= 1.5 && zoomCurrent < 1.25) {
            const targetZoom = Math.min(zoomMax, Math.max(zoomMin, 1.35))
            try {
              await activeTrack.applyConstraints({
                advanced: [{ zoom: targetZoom } as unknown as MediaTrackConstraintSet],
              })
              zoomCurrent = Math.round(targetZoom * 10) / 10
            } catch {
              // ignore if initial zoom constraint is rejected
            }
          }
        }
      } catch {
        // getCapabilities unsupported
      }
    }

    emitCapabilities()
  }

  await configureActiveStream(stream, true)

  if (stopped) {
    stopMediaStream(stream)
    throw new Error('Scanner closed.')
  }

  let frameCounter = 0
  let lastHitAt = 0
  let loopTimer: ReturnType<typeof setTimeout> | null = null

  const focusWatchdog = setInterval(() => {
    if (stopped || !activeTrack) return
    if (Date.now() - lastHitAt > 2800) {
      void applyContinuousFocusAndExposure(activeTrack)
    }
  }, 3200)

  function tryDecodeWithCroppedZxing(mode: 'center' | 'full' | 'inverted'): { text: string; format?: string } | null {
    if (!cropCtx || video.readyState < 2 || video.videoWidth < 64 || video.videoHeight < 64) {
      return null
    }
    const vw = video.videoWidth
    const vh = video.videoHeight
    // Square-friendly center crop (82% x 72%) fits both wide 1D barcodes and tall/square QR, Aztec, DataMatrix, and PDF417 codes.
    const cropWFraction = mode === 'full' ? 0.96 : 0.82
    const cropHFraction = mode === 'full' ? 0.92 : 0.72
    const sx = Math.floor(vw * ((1 - cropWFraction) / 2))
    const sy = Math.floor(vh * ((1 - cropHFraction) / 2))
    const sw = Math.max(64, Math.floor(vw * cropWFraction))
    const sh = Math.max(64, Math.floor(vh * cropHFraction))

    const scale = sw > 1024 ? 1024 / sw : 1
    const dw = Math.max(64, Math.round(sw * scale))
    const dh = Math.max(64, Math.round(sh * scale))

    if (cropCanvas.width !== dw) cropCanvas.width = dw
    if (cropCanvas.height !== dh) cropCanvas.height = dh

    if (mode === 'inverted') {
      // Handles white-on-black QR codes and light-on-dark barcodes printed on dark packaging.
      cropCtx.filter = 'invert(1)'
      cropCtx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh)
      cropCtx.filter = 'none'
    } else {
      cropCtx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh)
    }

    try {
      const result = zxingReader.decodeFromCanvas(cropCanvas)
      const text = result?.getText?.()?.trim()
      if (text) {
        return { text, format: String(result.getBarcodeFormat?.() ?? '') }
      }
    } catch {
      // NotFoundException on frames without a code
    }
    return null
  }

  async function scanTick(): Promise<void> {
    if (stopped) return

    let nextDelayMs = nativeDetector ? 45 : 70
    if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0 && !video.paused) {
      frameCounter++
      let detectedCode = ''
      let detectedFormat: string | undefined

      if (nativeDetector) {
        try {
          const results = await nativeDetector.detect(video)
          if (stopped) return
          for (const item of results) {
            const val = item.rawValue?.trim()
            if (val) {
              detectedCode = val
              detectedFormat = item.format
              break
            }
          }
        } catch {
          // fall through to ZXing companion pass
        }

        // Companion ZXing passes catch GS1 DataBar (RSS-14/Expanded), Micro QR, MaxiCode, and inverted white-on-black codes.
        if (!detectedCode && frameCounter % 8 === 0) {
          const zxingMode = frameCounter % 16 === 0 ? 'inverted' : 'center'
          const fallbackHit = tryDecodeWithCroppedZxing(zxingMode)
          if (fallbackHit) {
            detectedCode = fallbackHit.text
            detectedFormat = fallbackHit.format
          }
        }
      } else {
        const zxingMode: 'center' | 'full' | 'inverted' =
          frameCounter % 6 === 0 ? 'inverted' : frameCounter % 3 === 0 ? 'full' : 'center'
        const hit = tryDecodeWithCroppedZxing(zxingMode)
        if (hit) {
          detectedCode = hit.text
          detectedFormat = hit.format
        }
      }

      if (detectedCode && !stopped) {
        lastHitAt = Date.now()
        try {
          navigator.vibrate?.(35)
        } catch {}
        onResult(detectedCode, detectedFormat)
        nextDelayMs = 140
      }
    }

    if (!stopped) {
      loopTimer = setTimeout(() => {
        void scanTick()
      }, nextDelayMs)
    }
  }

  void scanTick()

  return {
    stop() {
      if (stopped) return
      stopped = true
      clearInterval(focusWatchdog)
      if (loopTimer) {
        clearTimeout(loopTimer)
        loopTimer = null
      }
      if (torchOn && activeTrack) {
        try {
          void activeTrack.applyConstraints({
            advanced: [{ torch: false } as unknown as MediaTrackConstraintSet],
          }).catch(() => {})
        } catch {}
      }
      stopMediaStream(stream)
      stream = null
      activeTrack = null
      if (video.srcObject) {
        video.srcObject = null
      }
    },

    async setTorch(enabled: boolean): Promise<boolean> {
      if (stopped || !activeTrack || !torchSupported) return false
      try {
        await activeTrack.applyConstraints({
          advanced: [{ torch: enabled } as unknown as MediaTrackConstraintSet],
        })
        torchOn = enabled
        emitCapabilities()
        return torchOn
      } catch {
        return torchOn
      }
    },

    async setZoom(targetZoom: number): Promise<number> {
      if (stopped || !activeTrack || !zoomSupported) return zoomCurrent
      const clamped = Math.min(zoomMax, Math.max(zoomMin, targetZoom))
      try {
        await activeTrack.applyConstraints({
          advanced: [{ zoom: clamped } as unknown as MediaTrackConstraintSet],
        })
        zoomCurrent = Math.round(clamped * 10) / 10
        emitCapabilities()
      } catch {
        // ignore unsupported zoom step
      }
      return zoomCurrent
    },

    async refocus(normX = 0.5, normY = 0.5): Promise<void> {
      if (stopped || !activeTrack) return
      try {
        const caps = (activeTrack.getCapabilities?.() ?? {}) as Record<string, unknown>
        const modes = Array.isArray(caps.focusMode) ? caps.focusMode : []
        const poiConstraint: Record<string, unknown> = {
          pointsOfInterest: [{ x: Math.min(1, Math.max(0, normX)), y: Math.min(1, Math.max(0, normY)) }],
        }

        if (modes.includes('single-shot')) {
          await activeTrack.applyConstraints({
            advanced: [{ ...poiConstraint, focusMode: 'single-shot' } as unknown as MediaTrackConstraintSet],
          }).catch(async () => {
            await activeTrack!.applyConstraints({
              advanced: [{ focusMode: 'single-shot' } as unknown as MediaTrackConstraintSet],
            }).catch(() => {})
          })
          if (modes.includes('continuous')) {
            setTimeout(() => {
              if (!stopped && activeTrack) {
                void applyContinuousFocusAndExposure(activeTrack)
              }
            }, 420)
          }
        } else {
          await applyContinuousFocusAndExposure(activeTrack)
        }
      } catch {
        // ignore on devices without programmable focus triggers
      }
    },

    async switchCamera(): Promise<BarcodeScannerCapabilities> {
      if (stopped || rearCameras.length < 2) return readCapabilitiesSnapshot()
      const currentIdx = rearCameras.findIndex(cam => cam.deviceId === activeDeviceId)
      const nextCamera = rearCameras[(currentIdx + 1) % rearCameras.length]
      if (!nextCamera?.deviceId) return readCapabilitiesSnapshot()

      const nextStream = await openRearCameraStream(nextCamera.deviceId)
      if (stopped) {
        stopMediaStream(nextStream)
        return readCapabilitiesSnapshot()
      }
      const prevStream = stream
      await configureActiveStream(nextStream, true)
      stopMediaStream(prevStream)
      return readCapabilitiesSnapshot()
    },

    getCapabilities(): BarcodeScannerCapabilities {
      return readCapabilitiesSnapshot()
    },
  }
}
