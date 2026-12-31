<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useVirtualizer } from '@tanstack/vue-virtual'
import {
  AlertCircle,
  Camera,
  Barcode,
  CheckCircle2,
  ChevronUp,
  Delete,
  LayoutGrid,
  List,
  Lock,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Share2,
  ShoppingCart,
  Trash2,
  X,
  Zap,
} from '@lucide/vue'
import {
  findProductByScannedCode,
  isAndroidNativeWrapper,
  matchesNativeVolumeTrigger,
  matchesScannerTriggerKey,
  startBarcodeScanner,
  type BarcodeScannerCapabilities,
  type BarcodeScannerSession,
} from '../utils/barcodeScanner'
import { apiRequest, formatDate, formatMoney, formatQuantity, formatTime, readCachedGet, readOnlinePrefs, type Product, type Sale } from '../api'
import MobileReceiptShare from './MobileReceiptShare.vue'
import { isTouchDevice } from '../utils/device'
import { usePhoneBreakpoint, useTabletBreakpoint } from '../utils/breakpoints'
import { escapeHtml, openPrintDocument, receiptNumber, shortSaleId } from '../utils/reporting'
import { useBottomSheetDrag } from '../utils/useBottomSheetDrag'
import {
  autoConnectSavedDirectPrinters,
  getDefaultDirectPrinter,
  printSaleToDirectPrinter,
} from '../utils/directPrinter'

type CartItem = {
  product: Product
  quantity: number
}

const {
  sheetRef: mobileCartSheetRef,
  sheetStyle: mobileCartSheetStyle,
  onPointerDown: onCartPointerDown,
  onPointerMove: onCartPointerMove,
  onPointerUp: onCartPointerUp,
  onPointerCancel: onCartPointerCancel,
} = useBottomSheetDrag(() => {
  mobileCartOpen.value = false
})

type ShopReceiptSettings = {
  shopName: string
  currency: string
  address: string
  phone: string
  receiptHeader: string
  receiptFooter: string
  receiptShowPhone: boolean
}

const props = defineProps<{ currency: string; shopName: string; role: string; sidebarCollapsed: boolean }>()
const products = ref<Product[]>([])
const cart = ref<CartItem[]>([])
const mobileCartOpen = ref(false)
const mobileTouch = ref(false)
const cameraSupported = ref(false)
const cameraOpen = ref(false)
const cameraError = ref('')
const cameraVideo = ref<HTMLVideoElement | null>(null)
const continuousScanMode = ref(true)
const cameraScannedCount = ref(0)
const cameraLastScannedItem = ref('')
let lastScannedBarcode = ''
let lastScannedTime = 0
const shareSale = ref<Sale | null>(null)
const { isPhone } = usePhoneBreakpoint()
const { isTablet } = useTabletBreakpoint()
let cameraControls: BarcodeScannerSession | null = null
let cameraSession = 0
const cameraCaps = ref<BarcodeScannerCapabilities>({
  torchSupported: false,
  torchOn: false,
  zoomSupported: false,
  zoomMin: 1,
  zoomMax: 1,
  zoomCurrent: 1,
  zoomPresets: [],
  canSwitchCamera: false,
  activeCameraLabel: '',
  usingNativeDetector: false,
})
const cameraFocusRing = ref<{ x: number; y: number; id: number } | null>(null)
let focusRingTimer: ReturnType<typeof setTimeout> | null = null
const search = ref('')
const searchInputRef = ref<HTMLInputElement | null>(null)
const searchPlaceholder = computed(() => isPhone.value || isTablet.value ? 'Search products' : 'Scan or search...')
let savedViewMode = (typeof localStorage !== 'undefined' ? localStorage.getItem('cm_pos_view_mode') : null) as 'list' | 'grid' | null
const viewMode = ref<'list' | 'grid'>(
  isPhone.value || isTablet.value ? 'grid' : savedViewMode === 'list' ? 'list' : 'grid',
)
function setViewMode(mode: 'list' | 'grid') {
  if (isPhone.value || isTablet.value) return
  viewMode.value = mode
  savedViewMode = mode
  try {
    localStorage.setItem('cm_pos_view_mode', mode)
  } catch {}
}

watch([isPhone, isTablet, () => props.sidebarCollapsed], ([phone, tablet]) => {
  updatePosGridColumns()
  if (phone || tablet) {
    viewMode.value = 'grid'
    mobileTouch.value = isTouchDevice() || phone || tablet
    if (typeof navigator !== 'undefined') {
      cameraSupported.value = true
    }
  } else {
    viewMode.value = savedViewMode === 'list' ? 'list' : 'grid'
    mobileTouch.value = isTouchDevice()
    cameraSupported.value = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
  }
})

const paymentMethod = ref<'cash' | 'mobile_money' | 'card'>('cash')
const discountAmount = ref<number | ''>('')
const discountSupervisorUnlocked = ref(false)
const showDiscountPinDialog = ref(false)
const discountPinEntry = ref('')
const approvedDiscountPin = ref('')
const verifyingDiscountPin = ref(false)
const amountTendered = ref<number | ''>('')
const loading = ref(true)
const submitting = ref(false)
const error = ref('')
const completedSale = ref<Sale | null>(null)
const completedChange = ref(0)
const shopSettings = ref<ShopReceiptSettings | null>(null)

// Toast notifications
const showErrorToast = ref(false)
const errorToastMessage = ref('')
const showSuccessToast = ref(false)
const successToastMessage = ref('')
let toastTimer: ReturnType<typeof setTimeout> | null = null

// Hardware barcode scanner wedge state
let barcodeBuffer = ''
let lastKeyTime = 0

function triggerErrorToast(message: string) {
  errorToastMessage.value = message
  showErrorToast.value = true
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    showErrorToast.value = false
  }, 3200)
}

function triggerSuccessToast(message: string) {
  successToastMessage.value = message
  showSuccessToast.value = true
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    showSuccessToast.value = false
  }, 3500)
}

const prefsTick = ref(0)
const onlinePrefs = computed(() => {
  void prefsTick.value
  return readOnlinePrefs()
})
const discountPinRequired = computed(() => onlinePrefs.value.applicationSettings?.requirePinForDiscounts === true)
const normalizedRole = computed(() => String(props.role || '').toLowerCase())
const cashierNeedsDiscountPin = computed(() => normalizedRole.value === 'cashier' && discountPinRequired.value)
const canApplyDiscount = computed(() => {
  if (normalizedRole.value === 'owner' || normalizedRole.value === 'manager' || normalizedRole.value === 'administrator') return true
  if (normalizedRole.value === 'cashier') return !discountPinRequired.value || discountSupervisorUnlocked.value
  return false
})
const shouldShowPosImages = computed(() => isPhone.value || onlinePrefs.value.applicationSettings?.showPosImages !== false)

watch(discountPinRequired, (required) => {
  if (!required) {
    discountSupervisorUnlocked.value = false
    approvedDiscountPin.value = ''
    discountPinEntry.value = ''
    showDiscountPinDialog.value = false
  }
})

function appendDiscountPinDigit(digit: number) {
  if (discountPinEntry.value.length < 4) discountPinEntry.value += String(digit)
}

function clearDiscountPinEntry() {
  discountPinEntry.value = ''
}

function deleteDiscountPinDigit() {
  discountPinEntry.value = discountPinEntry.value.slice(0, -1)
}

async function verifyDiscountPin() {
  if (discountPinEntry.value.length !== 4 || verifyingDiscountPin.value) return
  verifyingDiscountPin.value = true
  try {
    const result = await apiRequest<{ valid: boolean }>('/settings/verify-discount-pin', {
      method: 'POST',
      body: { pin: discountPinEntry.value },
    })
    if (!result.valid) {
      discountPinEntry.value = ''
      triggerErrorToast('Invalid supervisor PIN.')
      return
    }
    approvedDiscountPin.value = discountPinEntry.value
    discountSupervisorUnlocked.value = true
    discountPinEntry.value = ''
    showDiscountPinDialog.value = false
    triggerSuccessToast('Supervisor verified. Discount unlocked.')
  } catch (reason) {
    triggerErrorToast(reason instanceof Error ? reason.message : 'Could not verify the supervisor PIN.')
    discountPinEntry.value = ''
  } finally {
    verifyingDiscountPin.value = false
  }
}



function handlePrefsUpdated() {
  prefsTick.value++
}

function playScannerBeep() {
  if (!isPhone.value && onlinePrefs.value.applicationSettings?.barcodeBeep === false) return
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(1046.5, ctx.currentTime)
    gain.gain.setValueAtTime(0.08, ctx.currentTime)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.07)
  } catch {
    // ignore audio restrictions
  }
}

const filteredProducts = computed(() => {
  const hideZero = onlinePrefs.value.applicationSettings?.hideOutOfStock === true
  const baseList = hideZero ? products.value.filter(product => product.quantity > 0) : products.value
  const query = search.value.trim().toLowerCase()
  if (!query) return baseList
  return baseList.filter(product =>
    product.name.toLowerCase().includes(query)
    || product.sku.toLowerCase().includes(query)
    || product.barcode.toLowerCase().includes(query)
    || product.category.toLowerCase().includes(query),
  )
})

const posGridRef = ref<HTMLElement | null>(null)
const posGridColumns = ref(3)
const posGridRowHeight = computed(() => isPhone.value ? 146 : isTablet.value ? 140 : 158)

function updatePosGridColumns() {
  if (isPhone.value) {
    posGridColumns.value = 2
  } else if (isTablet.value) {
    posGridColumns.value = window.innerWidth >= 768 ? 4 : 3
  } else {
    posGridColumns.value = props.sidebarCollapsed ? 4 : 3
  }
}

const posGridRowCount = computed(() =>
  Math.ceil(filteredProducts.value.length / posGridColumns.value),
)

const posGridVirtualizer = useVirtualizer(computed(() => ({
  count: posGridRowCount.value,
  getScrollElement: () => posGridRef.value,
  estimateSize: () => posGridRowHeight.value,
  overscan: 3,
})))

const virtualPosRows = computed(() => posGridVirtualizer.value.getVirtualItems())

function posGridProducts(rowIndex: number) {
  const start = rowIndex * posGridColumns.value
  return filteredProducts.value.slice(start, start + posGridColumns.value)
}

const posListRef = ref<HTMLElement | null>(null)
const posListVirtualizer = useVirtualizer(computed(() => ({
  count: filteredProducts.value.length,
  getScrollElement: () => posListRef.value,
  estimateSize: () => 38,
  overscan: 8,
})))
const virtualPosListItems = computed(() => posListVirtualizer.value.getVirtualItems())

watch(
  () => [search.value, viewMode.value, filteredProducts.value.length],
  () => {
    posGridRef.value?.scrollTo({ top: 0 })
    posListRef.value?.scrollTo({ top: 0 })
  },
)

const subtotal = computed(() =>
  Math.round(cart.value.reduce((sum, item) => sum + item.product.sellingPrice * item.quantity, 0) * 100) / 100,
)

const discountValue = computed(() => {
  if (!canApplyDiscount.value) return 0
  const parsed = Number(discountAmount.value)
  if (!Number.isFinite(parsed) || parsed <= 0) return 0
  return Math.round(parsed * 100) / 100
})

const discountValid = computed(() => {
  if (!canApplyDiscount.value) return discountAmount.value === '' || Number(discountAmount.value) === 0
  if (discountAmount.value === '') return true
  const parsed = Number(discountAmount.value)
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= subtotal.value
})

const payableTotal = computed(() => Math.max(0, Math.round((subtotal.value - discountValue.value) * 100) / 100))

const tenderedValue = computed(() => {
  const parsed = Number(amountTendered.value)
  if (!Number.isFinite(parsed) || parsed <= 0) return 0
  return Math.round(parsed * 100) / 100
})

const changeDue = computed(() => Math.round((tenderedValue.value - payableTotal.value) * 100) / 100)
const tenderValid = computed(() => amountTendered.value === '' || tenderedValue.value >= payableTotal.value)
const cartUnits = computed(() => cart.value.reduce((sum, item) => sum + item.quantity, 0))

watch(paymentMethod, () => {
  amountTendered.value = ''
})

async function loadProducts() {
  const cachedProducts = readCachedGet<{ products: Product[] }>('/products')
  const cachedSettings = readCachedGet<{ settings: ShopReceiptSettings }>('/settings')
  if (cachedProducts) {
    products.value = cachedProducts.products
  }
  if (cachedSettings?.settings) {
    shopSettings.value = cachedSettings.settings
  }

  const hasWarmData = Boolean(cachedProducts || products.value.length > 0)
  loading.value = !hasWarmData
  error.value = ''
  try {
    const [result, settingsResult] = await Promise.all([
      apiRequest<{ products: Product[] }>('/products'),
      apiRequest<{ settings: ShopReceiptSettings }>('/settings').catch(() => null),
    ])
    products.value = result.products
    if (settingsResult?.settings) {
      shopSettings.value = settingsResult.settings
    }
  } catch (reason) {
    if (!hasWarmData) {
      error.value = reason instanceof Error ? reason.message : 'Products could not be loaded.'
    }
  } finally {
    loading.value = false
  }
}

function getStockStatusClass(product: Product) {
  if (product.quantity <= 0) return 'status-out-of-stock'
  if (product.quantity <= product.minStock) return 'status-low-stock'
  return 'status-in-stock'
}

function getStockStatusText(product: Product) {
  const qty = formatQuantity(product.quantity)
  if (product.quantity <= 0) return `Out of Stock (${qty})`
  if (product.quantity <= product.minStock) return `Low Stock (${qty})`
  return `In Stock (${qty})`
}

function addToCart(product: Product): boolean {
  completedSale.value = null
  error.value = ''
  if (product.quantity <= 0) {
    triggerErrorToast(`Cannot add "${product.name}": Out of Stock!`)
    return false
  }
  const existing = cart.value.find(item => item.product.id === product.id)
  if (existing) {
    if (existing.quantity + 1 > product.quantity) {
      triggerErrorToast(`Only ${formatQuantity(product.quantity)} ${product.unit} of "${product.name}" available in stock.`)
      return false
    }
    existing.quantity = Math.round((existing.quantity + 1) * 1000) / 1000
    return true
  }
  cart.value.push({ product, quantity: Math.min(1, product.quantity) })
  return true
}

function addScannedProduct(code: string) {
  const match = findProductByScannedCode(products.value, code)
  if (!match) {
    triggerErrorToast(`Code not found: "${code}"`)
    return
  }
  playScannerBeep()
  if (addToCart(match)) triggerSuccessToast(`${match.name} added to cart.`)
}

async function openBarcodeCamera() {
  if (cameraOpen.value) return
  cameraError.value = ''
  cameraOpen.value = true
  cameraScannedCount.value = 0
  cameraLastScannedItem.value = ''
  lastScannedBarcode = ''
  lastScannedTime = 0
  const session = ++cameraSession

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    cameraError.value = window.isSecureContext === false
      ? 'Camera access requires a secure connection (HTTPS or localhost).'
      : 'Camera is not supported on this browser or device.'
    return
  }

  try {
    await nextTick()
    if (!cameraVideo.value) throw new Error('The camera preview could not be opened.')
    const controls = await startBarcodeScanner({
      video: cameraVideo.value,
      onCapabilitiesChange: (caps) => {
        cameraCaps.value = caps
      },
      onResult: (code) => {
        if (!code || session !== cameraSession || !cameraOpen.value) return

        const now = Date.now()
        // Prevent duplicate burst scans of the same code within 1.4 seconds
        if (code === lastScannedBarcode && now - lastScannedTime < 1400) return
        lastScannedBarcode = code
        lastScannedTime = now

        const match = findProductByScannedCode(products.value, code)

        if (match) {
          playScannerBeep()
          addToCart(match)
          cameraScannedCount.value++
          cameraLastScannedItem.value = `✓ ${match.name}`
          triggerSuccessToast(`${match.name} added to cart.`)
        } else {
          cameraLastScannedItem.value = `⚠ Not found: ${code}`
          triggerErrorToast(`Code not found: "${code}"`)
        }

        if (!continuousScanMode.value) {
          closeBarcodeCamera()
        }
      },
    })
    if (session !== cameraSession || !cameraOpen.value) controls.stop()
    else cameraControls = controls
  } catch (reason) {
    if (session !== cameraSession || !cameraOpen.value) return
    const stream = cameraVideo.value?.srcObject
    if (stream instanceof MediaStream) stream.getTracks().forEach(track => track.stop())
    if (cameraVideo.value) cameraVideo.value.srcObject = null
    cameraError.value = reason instanceof Error
      ? reason.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access in your browser settings and try again.'
        : reason.message
      : 'Camera access failed. Check permission and try again.'
  }
}

function closeBarcodeCamera() {
  cameraSession++
  cameraOpen.value = false
  cameraControls?.stop()
  cameraControls = null
  cameraScannedCount.value = 0
  cameraLastScannedItem.value = ''
  cameraFocusRing.value = null
  if (focusRingTimer) {
    clearTimeout(focusRingTimer)
    focusRingTimer = null
  }
  const stream = cameraVideo.value?.srcObject
  if (stream instanceof MediaStream) stream.getTracks().forEach(track => track.stop())
  if (cameraVideo.value) cameraVideo.value.srcObject = null
}

function handleCameraTapToFocus(event: MouseEvent) {
  const target = event.currentTarget as HTMLElement | null
  if (!target || !cameraControls) return
  const rect = target.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  const x = event.clientX - rect.left
  const y = event.clientY - rect.top
  cameraFocusRing.value = { x, y, id: Date.now() }
  if (focusRingTimer) clearTimeout(focusRingTimer)
  focusRingTimer = setTimeout(() => {
    cameraFocusRing.value = null
  }, 750)
  void cameraControls.refocus(x / rect.width, y / rect.height)
}

async function toggleCameraTorch() {
  if (!cameraControls) return
  await cameraControls.setTorch(!cameraCaps.value.torchOn)
}

async function selectCameraZoom(zoom: number) {
  if (!cameraControls) return
  await cameraControls.setZoom(zoom)
}

async function cycleRearCamera() {
  if (!cameraControls) return
  try {
    await cameraControls.switchCamera()
  } catch {
    // ignore camera switch failure
  }
}

function openReceiptShare(sale: Sale) {
  if (mobileTouch.value || isPhone.value || isTablet.value) shareSale.value = sale
}

function handleSearchInputEnter() {
  const query = search.value.trim()
  if (!query) return
  const exactMatch = findProductByScannedCode(products.value, query)
  if (exactMatch) {
    playScannerBeep()
    addToCart(exactMatch)
    search.value = ''
    return
  }
  if (filteredProducts.value.length === 1) {
    playScannerBeep()
    addToCart(filteredProducts.value[0])
    search.value = ''
    return
  }
  triggerErrorToast(`Product not found for "${query}".`)
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && cameraOpen.value) {
    closeBarcodeCamera()
    return
  }
  if (event.key === 'Escape' && mobileCartOpen.value) {
    mobileCartOpen.value = false
    return
  }

  const scannerTrigger = onlinePrefs.value.applicationSettings?.scannerHardwareTrigger ?? 'either_volume'
  if (matchesScannerTriggerKey(event, scannerTrigger)) {
    event.preventDefault()
    if (cameraOpen.value) {
      closeBarcodeCamera()
    } else if (cameraSupported.value) {
      void openBarcodeCamera()
    }
    return
  }


  const activeTag = document.activeElement?.tagName
  if (activeTag === 'TEXTAREA' || activeTag === 'SELECT') return
  // If focused on a non-search input (e.g. discount, customer name), allow normal typing
  if (activeTag === 'INPUT' && document.activeElement !== searchInputRef.value) return

  const now = Date.now()
  // 100ms tolerance accommodates Bluetooth scanner packet delay and Android wedge services
  if (now - lastKeyTime > 100) {
    barcodeBuffer = ''
  }

  if (event.key === 'Enter') {
    if (barcodeBuffer.length >= 3) {
      event.preventDefault()
      const code = barcodeBuffer.trim().toLowerCase()
      barcodeBuffer = ''
      const match = products.value.find(product =>
        (product.barcode && product.barcode.toLowerCase() === code)
        || product.sku.toLowerCase() === code,
      )
      if (match) {
        playScannerBeep()
        addToCart(match)
        if (searchInputRef.value && document.activeElement === searchInputRef.value) {
          search.value = ''
        }
        triggerSuccessToast(`${match.name} added to cart.`)
      } else {
        triggerErrorToast(`Barcode not found: "${code}"`)
      }
    }
  } else if (event.key.length === 1) {
    barcodeBuffer += event.key
  }
  lastKeyTime = now
}

function handleNativeVolumeButton(button: 'volume_up' | 'volume_down') {
  if (!isAndroidNativeWrapper()) return
  const trigger = onlinePrefs.value.applicationSettings?.scannerHardwareTrigger ?? 'either_volume'
  if (!matchesNativeVolumeTrigger(button, trigger)) return
  if (cameraOpen.value) closeBarcodeCamera()
  else if (cameraSupported.value) void openBarcodeCamera()
}
let removeNativeVolumeListener: (() => void) | null = null

function changeQuantity(item: CartItem, nextQuantity: number) {
  if (!Number.isFinite(nextQuantity) || nextQuantity <= 0) {
    removeFromCart(item.product.id)
    return
  }
  if (nextQuantity > item.product.quantity) {
    item.quantity = item.product.quantity
    triggerErrorToast(`Max available stock (${formatQuantity(item.product.quantity)}) reached for "${item.product.name}".`)
    return
  }
  item.quantity = Math.round(nextQuantity * 1000) / 1000
}

function removeFromCart(productId: number) {
  cart.value = cart.value.filter(item => item.product.id !== productId)
}

function clearCart() {
  cart.value = []
  discountAmount.value = ''
  paymentMethod.value = 'cash'
  amountTendered.value = ''
  error.value = ''
  discountSupervisorUnlocked.value = false
  approvedDiscountPin.value = ''
  discountPinEntry.value = ''
  showDiscountPinDialog.value = false
}

function printCompletedReceipt(sale: Sale) {
  const settings = shopSettings.value
  const storeTitle = settings?.shopName || props.shopName
  const prefs = readOnlinePrefs()
  const directPrinter = getDefaultDirectPrinter(isPhone.value || isTablet.value)

  if (directPrinter) {
    printSaleToDirectPrinter(sale, directPrinter, {
      shopName: storeTitle,
      currency: props.currency,
      phone: prefs.receiptsSettings?.showPhone !== false ? settings?.phone : undefined,
      address: settings?.address,
      headerText: prefs.receiptsSettings?.headerText ?? settings?.receiptHeader,
      footerText: prefs.receiptsSettings?.footerText ?? settings?.receiptFooter,
      showCashier: prefs.receiptsSettings?.showCashier !== false,
      copies: prefs.receiptsSettings?.printCopies || 1,
    })
      .then(() => {
        triggerSuccessToast(`Receipt printed to ${directPrinter.name}`)
      })
      .catch(err => {
        triggerErrorToast(err instanceof Error ? err.message : 'Thermal printer error')
        if (isPhone.value || isTablet.value) {
          shareSale.value = sale
        }
      })
    return
  } else if (isPhone.value || isTablet.value) {
    shareSale.value = sale
    return
  }

  const showLogo = prefs.receiptsSettings?.showLogo !== false
  const showPhone = (prefs.receiptsSettings?.showPhone ?? settings?.receiptShowPhone) !== false
  const showCashier = prefs.receiptsSettings?.showCashier !== false
  const headerText = prefs.receiptsSettings?.headerText ?? settings?.receiptHeader ?? ''
  const footerText = prefs.receiptsSettings?.footerText || settings?.receiptFooter || 'Thank you for shopping with us!'
  const receiptMaxWidth = prefs.receiptsSettings?.paperWidth === '58mm' ? '220px' : '300px'
  const logoMaxWidth = prefs.receiptsSettings?.paperWidth === '58mm' ? '140px' : '180px'
  const logoMaxHeight = prefs.receiptsSettings?.paperWidth === '58mm' ? '46px' : '56px'
  const logoHtml = showLogo && prefs.logo
    ? `<div style="display:flex;justify-content:center;margin-bottom:8px;"><img src="${escapeHtml(prefs.logo)}" style="width:auto;max-width:${logoMaxWidth};height:auto;max-height:${logoMaxHeight};object-fit:contain;filter:brightness(0);" /></div>`
    : ''
  const rows = sale.items.map(item => `
    <div style="margin-bottom: 6px;">
      <div style="font-weight: 700;">${escapeHtml(item.productName)}</div>
      <div style="display: flex; justify-content: space-between; padding-left: 8px;">
        <span>${escapeHtml(formatQuantity(item.quantity))} x ${escapeHtml(formatMoney(item.unitPrice, props.currency))}</span>
        <span>${escapeHtml(formatMoney(item.lineTotal, props.currency))}</span>
      </div>
    </div>
  `).join('')

  const discountRows = sale.discount > 0
    ? `<div style="display:flex;justify-content:space-between;margin:3px 0;"><span>Subtotal</span><span>${escapeHtml(formatMoney(sale.subtotal, props.currency))}</span></div>
       <div style="display:flex;justify-content:space-between;margin:3px 0;"><span>Discount</span><span>-${escapeHtml(formatMoney(sale.discount, props.currency))}</span></div>`
    : ''

  openPrintDocument(
    `Receipt ${receiptNumber(sale)}`,
    `<div style="max-width:${receiptMaxWidth};margin:0 auto;font-family:'Courier New',Courier,monospace;font-size:12px;color:#000;">
      <div style="text-align:center;margin-bottom:8px;">
        ${logoHtml}
        <div style="font-size:16px;font-weight:700;text-transform:uppercase;">${escapeHtml(storeTitle)}</div>
        ${settings?.address ? `<div>${escapeHtml(settings.address)}</div>` : ''}
        ${showPhone && settings?.phone ? `<div>Tel: ${escapeHtml(settings.phone)}</div>` : ''}
        ${headerText ? `<div style="margin-top:4px;font-style:italic;">${escapeHtml(headerText)}</div>` : ''}
      </div>
      <div style="text-align:center;">--------------------------------</div>
      <div style="margin:6px 0;">
        <div style="display:flex;justify-content:space-between;"><span>Receipt:</span><span>#${escapeHtml(receiptNumber(sale))}</span></div>
        <div style="display:flex;justify-content:space-between;"><span>Sale ID:</span><span>#${escapeHtml(shortSaleId(sale.id))}</span></div>
        <div style="display:flex;justify-content:space-between;"><span>Date:</span><span>${escapeHtml(formatDate(sale.completedAt))} ${escapeHtml(formatTime(sale.completedAt))}</span></div>
        ${showCashier ? `<div style="display:flex;justify-content:space-between;"><span>Cashier:</span><span>${escapeHtml(sale.cashierName || 'Admin')}</span></div>` : ''}
        ${sale.customerName ? `<div style="display:flex;justify-content:space-between;"><span>Customer:</span><span>${escapeHtml(sale.customerName)}</span></div>` : ''}
      </div>
      <div style="text-align:center;">--------------------------------</div>
      <div style="display:flex;justify-content:space-between;font-weight:700;text-transform:uppercase;margin:4px 0;"><span>Item</span><span>Amount</span></div>
      <div style="text-align:center;">--------------------------------</div>
      <div style="margin:6px 0;">${rows}</div>
      <div style="text-align:center;">--------------------------------</div>
      <div style="margin:6px 0;">
        ${discountRows}
        <div style="display:flex;justify-content:space-between;font-weight:700;font-size:14px;margin-top:4px;"><span>TOTAL</span><span>${escapeHtml(formatMoney(sale.total, props.currency))}</span></div>
      </div>
      <div style="text-align:center;">--------------------------------</div>
      <div style="text-align:center;margin-top:8px;">
        <div>${escapeHtml(footerText)}</div>
        <div style="font-size:10px;color:#555;margin-top:6px;">Powered by CM-RetailOS</div>
      </div>
    </div>`,
  )
}

async function checkout() {
  if (!cart.value.length) return
  if (!discountValid.value) {
      error.value = canApplyDiscount.value
        ? 'Discount must be between 0 and the cart subtotal.'
        : 'A supervisor PIN is required before a cashier can apply a discount.'
    return
  }
  if (!tenderValid.value) {
    error.value = 'Cash received cannot be less than the total due.'
    return
  }

  submitting.value = true
  error.value = ''
  try {
    const result = await apiRequest<{ sale: Sale }>('/sales/checkout', {
      method: 'POST',
      body: {
        customerName: '',
        paymentMethod: paymentMethod.value,
        discount: discountValue.value,
        discountSupervisorPin: cashierNeedsDiscountPin.value ? approvedDiscountPin.value : '',
        items: cart.value.map(item => ({
          productId: item.product.id,
          quantity: item.quantity,
        })),
      },
    })
    completedChange.value = paymentMethod.value === 'cash' && tenderedValue.value > 0
      ? Math.max(0, Math.round((tenderedValue.value - result.sale.total) * 100) / 100)
      : 0
    completedSale.value = result.sale
    triggerSuccessToast(`Sale #${shortSaleId(result.sale.id)} completed (${formatMoney(result.sale.total, props.currency)})`)
    const prefs = readOnlinePrefs()
    if (isPhone.value || isTablet.value || prefs.applicationSettings?.autoClearCart !== false) {
      clearCart()
      mobileCartOpen.value = false
    }
    if (prefs.receiptsSettings?.autoPrint) {
      printCompletedReceipt(result.sale)
    }
    await loadProducts()
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : 'Checkout could not be completed.'
    if (message.toLowerCase().includes('supervisor pin')) {
      discountSupervisorUnlocked.value = false
      approvedDiscountPin.value = ''
    }
    error.value = message
  } finally {
    submitting.value = false
  }
}

onMounted(() => {
  mobileTouch.value = isTouchDevice() || isPhone.value || isTablet.value
  cameraSupported.value = typeof navigator !== 'undefined' && (!!navigator.mediaDevices?.getUserMedia || isPhone.value || isTablet.value)
  void autoConnectSavedDirectPrinters().catch(() => {})
  loadProducts()
  updatePosGridColumns()
  window.addEventListener('resize', updatePosGridColumns)
  window.addEventListener('keydown', handleGlobalKeydown)
  const nativeVolumeHandler = (event: Event) => handleNativeVolumeButton((event as CustomEvent<{button: 'volume_up' | 'volume_down'}>).detail.button)
  window.addEventListener('cm-retailos-volume-button', nativeVolumeHandler)
  removeNativeVolumeListener = () => window.removeEventListener('cm-retailos-volume-button', nativeVolumeHandler)
  window.addEventListener('online-prefs-updated', handlePrefsUpdated)
})

onUnmounted(() => {
  removeNativeVolumeListener?.()
  removeNativeVolumeListener = null
  closeBarcodeCamera()
  window.removeEventListener('resize', updatePosGridColumns)
  window.removeEventListener('keydown', handleGlobalKeydown)
  window.removeEventListener('online-prefs-updated', handlePrefsUpdated)
  if (toastTimer) clearTimeout(toastTimer)
})
</script>

<template>
  <div class="pos-container" :class="{ 'has-cart-items': cartUnits > 0, 'tablet-pos': isTablet }">
    <!-- Toast Notifications -->
    <div v-if="showErrorToast" class="pos-toast pos-toast-error" role="alert">
      <AlertCircle :size="20" />
      <span>{{ errorToastMessage }}</span>
    </div>
    <div v-if="showSuccessToast && !isPhone" class="pos-toast pos-toast-success" role="status">
      <CheckCircle2 :size="20" />
      <span>{{ successToastMessage }}</span>
      <button v-if="completedSale" type="button" class="toast-print-btn" @click="printCompletedReceipt(completedSale)">
        <Printer :size="14" /> Print Receipt
      </button>
    </div>
    <Transition name="mobile-cart-slide">
      <button
        v-if="cartUnits > 0"
        type="button"
        class="mobile-cart-toggle has-items"
        aria-controls="pos-cart-panel"
        :aria-expanded="mobileCartOpen"
        @click="mobileCartOpen = true"
      >
        <div class="mobile-cart-toggle-left">
          <div class="cart-icon-bubble">
            <ShoppingCart :size="17" />
            <span class="cart-bubble-badge">{{ formatQuantity(cartUnits) }}</span>
          </div>
          <span class="cart-toggle-label">View Order · {{ formatQuantity(cartUnits) }} {{ cartUnits === 1 ? 'item' : 'items' }}</span>
        </div>
        <div class="mobile-cart-toggle-right">
          <strong class="cart-toggle-total">{{ formatMoney(payableTotal, currency) }}</strong>
          <ChevronUp :size="18" class="cart-toggle-chevron" />
        </div>
      </button>
    </Transition>

    <!-- Left Panel: Product Selection -->
    <div class="products-panel">
      <div class="panel-header">
        <h2 class="panel-title">Products</h2>
        <div class="header-controls">
          <div class="view-switcher">
            <button
              type="button"
              :class="{ active: viewMode === 'grid' }"
              title="Grid View"
              @click="setViewMode('grid')"
            >
              <LayoutGrid :size="15" />
            </button>
            <button
              type="button"
              :class="{ active: viewMode === 'list' }"
              title="List View"
              @click="setViewMode('list')"
            >
              <List :size="15" />
            </button>
          </div>
          <div class="search-bar">
            <Search class="search-icon" :size="14" />
            <input
              ref="searchInputRef"
              v-model="search"
              type="text"
              :placeholder="searchPlaceholder"
              :aria-label="isPhone || isTablet ? 'Search products' : 'Scan barcode or search products'"
              @keydown.enter.prevent="handleSearchInputEnter"
            />
            <div class="scanner-indicator" title="Hardware & Bluetooth scanner ready • Sunmi, Zebra, Honeywell & Bluetooth scanners supported">
              <Barcode :size="13" class="scanner-icon" />
              <span class="scanner-dot"></span>
            </div>
          </div>
          <button
            v-if="cameraSupported && (isPhone || isTablet || mobileTouch)"
            type="button"
            class="mobile-scan-button"
            @click="openBarcodeCamera"
          >
            <Camera :size="17" />
            Scan
          </button>
        </div>
      </div>

      <div v-if="loading" class="empty-message">Loading products...</div>

      <!-- Product Grid View -->
      <div v-else-if="viewMode === 'grid'" ref="posGridRef" class="product-grid">
        <div v-if="!filteredProducts.length" class="empty-grid-message">No products found.</div>
        <div
          v-else
          class="virtual-grid-spacer"
          :style="{ height: `${posGridVirtualizer.getTotalSize()}px` }"
        >
          <div
            v-for="virtualRow in virtualPosRows"
            :key="String(virtualRow.key)"
            class="virtual-grid-row"
            :style="{
              transform: `translateY(${virtualRow.start}px)`,
              gridTemplateColumns: isPhone ? 'repeat(2, minmax(0, 1fr))' : `repeat(${posGridColumns}, minmax(0, 1fr))`,
            }"
          >
            <div
              v-for="product in posGridProducts(virtualRow.index)"
              :key="product.id"
              class="product-card"
              :class="{ disabled: product.quantity <= 0, 'out-of-stock': product.quantity <= 0, 'low-stock': product.quantity > 0 && product.quantity <= product.minStock, 'in-stock': product.quantity > product.minStock, 'no-image': !product.image, 'has-product-image': !!product.image }"
              @click="addToCart(product)"
            >
              <div class="product-name" :title="product.name">{{ product.name }}</div>
              <div class="product-category" :title="product.category || 'General'">
                {{ product.category || 'General' }}
              </div>
              <div class="product-card-body">
                <div class="card-meta">
                  <div
                    class="product-stock"
                    :class="{
                      'in-stock': product.quantity > product.minStock,
                      low: product.quantity <= product.minStock && product.quantity > 0,
                      out: product.quantity <= 0
                    }"
                  >
                    <span v-if="product.quantity > product.minStock">In Stock ({{ formatQuantity(product.quantity) }})</span>
                    <span v-else-if="product.quantity > 0">Low Stock ({{ formatQuantity(product.quantity) }})</span>
                    <span v-else>Out of Stock ({{ formatQuantity(product.quantity) }})</span>
                  </div>
                  <div class="product-price">{{ formatMoney(product.sellingPrice, currency) }}</div>
                </div>
                <div v-if="shouldShowPosImages && product.image" class="product-image-small has-image">
                  <img
                    :src="product.image"
                    :alt="product.name"
                    class="real-product-img"
                    loading="lazy"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
        <div v-if="filteredProducts.length" class="pos-scroll-bottom-spacer" aria-hidden="true"></div>
      </div>

      <!-- Product List View -->
      <div v-else ref="posListRef" class="product-list-container virtual-list-container">
        <div class="virtual-list-header pos-list-header">
          <span>Name</span><span>Category</span><span>Price</span><span>Quantity</span><span>Action</span>
        </div>
        <div v-if="!filteredProducts.length" class="empty-grid-message">No products found.</div>
        <div
          v-else
          class="virtual-list-spacer"
          :style="{ height: `${posListVirtualizer.getTotalSize()}px` }"
        >
          <div
            v-for="virtualRow in virtualPosListItems"
            :key="String(virtualRow.key)"
            class="virtual-list-row pos-list-header"
            :class="{ 'out-of-stock': filteredProducts[virtualRow.index]?.quantity <= 0 }"
            :style="{ transform: `translateY(${virtualRow.start}px)`, height: `${virtualRow.size}px` }"
            @click="filteredProducts[virtualRow.index] && addToCart(filteredProducts[virtualRow.index])"
          >
            <template v-if="filteredProducts[virtualRow.index]">
              <span class="font-medium text-slate-200" :title="filteredProducts[virtualRow.index].name">{{ filteredProducts[virtualRow.index].name }}</span>
              <span>
                <span class="table-category-name" :title="filteredProducts[virtualRow.index].category || 'Uncategorized'">
                  {{ filteredProducts[virtualRow.index].category || 'Uncategorized' }}
                </span>
              </span>
              <span>{{ formatMoney(filteredProducts[virtualRow.index].sellingPrice, currency) }}</span>
              <span>
                <span class="stock-badge" :class="getStockStatusClass(filteredProducts[virtualRow.index])">
                  {{ getStockStatusText(filteredProducts[virtualRow.index]) }}
                </span>
              </span>
              <span>
                <button
                  type="button"
                  class="add-btn-list"
                  :disabled="filteredProducts[virtualRow.index].quantity <= 0"
                  title="Add to cart"
                  @click.stop="addToCart(filteredProducts[virtualRow.index])"
                >
                  <Plus :size="16" />
                </button>
              </span>
            </template>
          </div>
        </div>
        <div v-if="filteredProducts.length" class="pos-scroll-bottom-spacer" aria-hidden="true"></div>
      </div>
    </div>

    <!-- Right Panel: Cart -->
    <div
      v-if="mobileCartOpen"
      class="mobile-cart-backdrop"
      @click="mobileCartOpen = false"
    ></div>
    <div
      id="pos-cart-panel"
      ref="mobileCartSheetRef"
      class="cart-panel"
      :class="{ 'mobile-cart-open': mobileCartOpen }"
      :style="mobileCartOpen ? mobileCartSheetStyle : undefined"
    >
      <div
        class="mobile-sheet-drag-area"
        @pointerdown="onCartPointerDown"
        @pointermove="onCartPointerMove"
        @pointerup="onCartPointerUp"
        @pointercancel="onCartPointerCancel"
      >
        <div class="mobile-sheet-drag-handle" aria-hidden="true"></div>
      </div>
      <div
        class="panel-header cart-panel-header"
        @pointerdown="onCartPointerDown"
        @pointermove="onCartPointerMove"
        @pointerup="onCartPointerUp"
        @pointercancel="onCartPointerCancel"
      >
        <div class="cart-title-group">
          <div class="cart-title-badge">
            <ShoppingCart :size="15" />
          </div>
          <h2 class="panel-title">Cart</h2>
          <span v-if="cartUnits > 0" class="cart-count-pill">{{ formatQuantity(cartUnits) }} {{ cartUnits === 1 ? 'item' : 'items' }}</span>
        </div>
        <div class="cart-header-actions">
          <button
            v-if="cart.length > 0"
            type="button"
            class="clear-cart-btn"
            title="Clear Cart"
            @click="clearCart"
          >
            <span class="clear-btn-text">Clear</span>
          </button>
          <button
            type="button"
            class="mobile-cart-close"
            aria-label="Close cart"
            @click="mobileCartOpen = false"
          >
            <X :size="20" />
          </button>
        </div>
      </div>

      <div v-if="error" class="inline-error pos-inline-error" role="alert">{{ error }}</div>

      <div v-if="completedSale && !cart.length" class="completed-sale-banner" role="status">
        <div>
          <strong>Sale #{{ shortSaleId(completedSale.id) }} completed</strong>
          <span>
            Total {{ formatMoney(completedSale.total, currency) }}
            <template v-if="completedChange > 0"> · Change {{ formatMoney(completedChange, currency) }}</template>
          </span>
        </div>
        <button type="button" class="banner-print-btn" @click="printCompletedReceipt(completedSale)">
          <Printer :size="15" /> Print Receipt
        </button>
        <button
          v-if="mobileTouch || isPhone || isTablet"
          type="button"
          class="mobile-receipt-share"
          @click="openReceiptShare(completedSale)"
        >
          <Share2 :size="16" /> Share to WhatsApp
        </button>
      </div>

      <div v-if="cart.length === 0" class="empty-cart">
        <div class="empty-cart-icon-wrap">
          <ShoppingCart :size="40" />
        </div>
        <p class="empty-cart-title">Your cart is empty</p>
        <span class="empty-cart-subtitle">Add products from the catalog to build an order.</span>
      </div>

      <div v-else class="cart-items">
        <div v-for="item in cart" :key="item.product.id" class="cart-item">
          <div class="cart-item-top">
            <div class="item-info">
              <p class="item-name" :title="item.product.name">{{ item.product.name }}</p>
              <p class="item-price">{{ formatMoney(item.product.sellingPrice, currency) }} each</p>
            </div>
            <p class="item-total">{{ formatMoney(item.product.sellingPrice * item.quantity, currency) }}</p>
          </div>
          <div class="cart-item-bottom">
            <div class="quantity-controls">
              <button
                type="button"
                class="qty-btn"
                aria-label="Decrease quantity"
                @click="changeQuantity(item, item.quantity - 1)"
              >
                <Minus :size="12" />
              </button>
              <input
                type="number"
                class="quantity-input"
                :value="item.quantity"
                min="0.001"
                :max="item.product.quantity"
                step="any"
                @change="changeQuantity(item, Number(($event.target as HTMLInputElement).value))"
              />
              <button
                type="button"
                class="qty-btn"
                aria-label="Increase quantity"
                :disabled="item.quantity >= item.product.quantity"
                @click="changeQuantity(item, item.quantity + 1)"
              >
                <Plus :size="12" />
              </button>
            </div>
            <button
              type="button"
              class="remove-item-btn"
              title="Remove item"
              aria-label="Remove item"
              @click="removeFromCart(item.product.id)"
            >
              <Trash2 :size="13" />
            </button>
          </div>
        </div>
      </div>

      <div class="order-summary">
        <div class="summary-row discount-row">
          <span class="summary-label">Discount</span>
          <button
            v-if="cashierNeedsDiscountPin && !discountSupervisorUnlocked"
            type="button"
            class="discount-locked-note locked-discount-btn"
            @click="showDiscountPinDialog = true"
          >
            <span>Unlock</span>
            <Lock :size="14" />
          </button>
          <div v-else-if="canApplyDiscount" class="discount-input-wrapper">
            <span class="currency-prefix">{{ currency }}</span>
            <input
              v-model.number="discountAmount"
              type="number"
              placeholder="0"
              min="0"
              :max="subtotal"
              step="any"
              class="discount-input"
            />
          </div>
          <span v-else class="discount-locked-note" title="Discounts can only be applied by Owners and Managers">
            <Lock :size="13" /> Owner / Manager only
          </span>
        </div>

        <div v-if="discountValue > 0" class="summary-row summary-subtotal-row">
          <span>Subtotal</span>
          <span>{{ formatMoney(subtotal, currency) }}</span>
        </div>

        <div class="summary-total-banner">
          <div class="total-text-group">
            <span class="total-label">Total to Pay</span>
            <span v-if="cartUnits > 0" class="total-badge">{{ formatQuantity(cartUnits) }} {{ cartUnits === 1 ? 'item' : 'items' }}</span>
          </div>
          <strong class="total-amount">{{ formatMoney(payableTotal, currency) }}</strong>
        </div>

        <!-- Change Calculator Section -->
        <div v-if="cart.length > 0" class="change-calculator">
          <div class="tendered-input-row">
            <label class="tendered-label" for="payment-method-select">Payment Received</label>
            <select id="payment-method-select" v-model="paymentMethod" class="payment-method-select">
              <option value="cash">Cash</option>
              <option value="mobile_money">Mobile Money</option>
              <option value="card">Card</option>
            </select>
          </div>
          <div class="discount-input-wrapper tendered-wrapper">
            <span class="currency-prefix">{{ currency }}</span>
            <input
              id="payment-amount-received"
              v-model.number="amountTendered"
              type="number"
              placeholder="Enter amount..."
              min="0"
              step="any"
              class="discount-input tendered-input"
              aria-label="Payment amount received"
            />
          </div>

          <div
            v-if="paymentMethod === 'cash' && Number(amountTendered) > 0"
            class="change-display-row"
            :class="changeDue >= 0 ? 'change-valid' : 'change-insufficient'"
          >
            <span class="change-status-text">{{ changeDue < 0 ? 'Still Due' : 'Change to Return' }}</span>
            <span class="change-amount">{{ formatMoney(Math.abs(changeDue), currency) }}</span>
          </div>
        </div>

        <button
          type="button"
          class="checkout-btn"
          :disabled="cart.length === 0 || submitting || !discountValid || !tenderValid"
          @click="checkout"
        >
          <span v-if="submitting">Processing…</span>
          <span v-else class="checkout-btn-content">
            <span>Checkout</span>
            <span class="checkout-btn-price">{{ formatMoney(payableTotal, currency) }}</span>
          </span>
        </button>
      </div>
    </div>


    <Teleport to="body">
      <div v-if="showDiscountPinDialog" class="discount-pin-backdrop" @click.self="showDiscountPinDialog = false; discountPinEntry = ''">
        <section class="discount-pin-dialog" role="dialog" aria-modal="true" aria-labelledby="discount-pin-title">
          <header class="discount-pin-heading">
            <div>
              <h2 id="discount-pin-title">Supervisor PIN Required</h2>
              <p>Enter the 4 digit PIN to unlock this cart’s discount.</p>
            </div>
            <button type="button" class="discount-pin-close" aria-label="Close PIN dialog" @click="showDiscountPinDialog = false; discountPinEntry = ''">
              <X :size="18" />
            </button>
          </header>
          <div class="discount-pin-dots" aria-label="PIN entry">
            <span v-for="index in 4" :key="index" :class="{ filled: index <= discountPinEntry.length }"></span>
          </div>
          <div class="discount-pin-pad">
            <button v-for="digit in [1, 2, 3, 4, 5, 6, 7, 8, 9]" :key="digit" type="button" @click="appendDiscountPinDigit(digit)">{{ digit }}</button>
            <button type="button" class="pin-pad-action" @click="clearDiscountPinEntry">C</button>
            <button type="button" @click="appendDiscountPinDigit(0)">0</button>
            <button type="button" class="pin-pad-action" aria-label="Delete last PIN digit" @click="deleteDiscountPinDigit"><Delete :size="18" /></button>
          </div>
          <button type="button" class="discount-pin-verify" :disabled="discountPinEntry.length !== 4 || verifyingDiscountPin" @click="verifyDiscountPin">
            {{ verifyingDiscountPin ? 'Verifying…' : 'Verify PIN' }}
          </button>
        </section>
      </div>
      <div v-if="cameraOpen" class="barcode-camera-backdrop" @click.self="closeBarcodeCamera">
        <section
          class="barcode-camera-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="barcode-camera-title"
        >
          <header class="barcode-camera-heading">
            <div>
              <h2 id="barcode-camera-title">Scan barcode or QR code</h2>
              <p>Supports all 1D barcodes &amp; QR codes · Tap preview to focus</p>
            </div>
            <button type="button" class="barcode-camera-close" aria-label="Close barcode scanner" @click="closeBarcodeCamera">
              <X :size="19" />
            </button>
          </header>
          <div class="barcode-camera-viewfinder-wrap" @click="handleCameraTapToFocus">
            <video ref="cameraVideo" class="barcode-camera-preview" autoplay muted playsinline></video>
            <div class="barcode-camera-overlay-controls" @click.stop>
              <button
                v-if="cameraCaps.torchSupported"
                type="button"
                class="camera-overlay-pill"
                :class="{ active: cameraCaps.torchOn }"
                :aria-pressed="cameraCaps.torchOn"
                aria-label="Toggle camera flash"
                @click="toggleCameraTorch"
              >
                <Zap :size="15" />
                <span>{{ cameraCaps.torchOn ? 'Flash On' : 'Flash' }}</span>
              </button>
              <button
                v-if="cameraCaps.canSwitchCamera"
                type="button"
                class="camera-overlay-pill"
                aria-label="Switch rear camera lens"
                @click="cycleRearCamera"
              >
                <RefreshCw :size="14" />
                <span>Lens</span>
              </button>
            </div>
            <div class="barcode-scan-reticle">
              <div class="reticle-corner tl"></div>
              <div class="reticle-corner tr"></div>
              <div class="reticle-corner bl"></div>
              <div class="reticle-corner br"></div>
              <div class="reticle-laser-line"></div>
            </div>
            <div
              v-if="cameraFocusRing"
              :key="cameraFocusRing.id"
              class="camera-tap-focus-ring"
              :style="{ left: `${cameraFocusRing.x}px`, top: `${cameraFocusRing.y}px` }"
            ></div>
            <div
              v-if="cameraCaps.zoomSupported && cameraCaps.zoomPresets.length > 1"
              class="camera-zoom-pills"
              @click.stop
            >
              <button
                v-for="preset in cameraCaps.zoomPresets"
                :key="preset"
                type="button"
                class="camera-zoom-pill"
                :class="{ active: Math.abs(cameraCaps.zoomCurrent - preset) < 0.22 }"
                @click="selectCameraZoom(preset)"
              >
                {{ preset }}x
              </button>
            </div>
            <div v-if="cameraLastScannedItem" class="barcode-scan-feedback">
              {{ cameraLastScannedItem }}
            </div>
          </div>
          <p v-if="cameraError" class="barcode-camera-error" role="alert">{{ cameraError }}</p>
          <div v-else class="barcode-camera-toolbar">
            <label class="continuous-scan-toggle">
              <input type="checkbox" v-model="continuousScanMode" />
              <span>Continuous Scan (Keep open)</span>
            </label>
            <span v-if="cameraScannedCount > 0" class="scanned-count-badge">
              {{ cameraScannedCount }} scanned
            </span>
          </div>
          <button type="button" class="barcode-camera-cancel" @click="closeBarcodeCamera">
            {{ cameraScannedCount > 0 ? `Done (${cameraScannedCount} added)` : 'Cancel scan' }}
          </button>
        </section>
      </div>
      <MobileReceiptShare
        :sale="shareSale"
        :shop-name="shopSettings?.shopName || shopName"
        :currency="currency"
        @close="shareSale = null"
      />
    </Teleport>
  </div>
</template>

<style scoped>
.pos-container {
  display: flex;
  gap: 4px;
  height: 100%;
  min-height: 0;
  flex: 1;
  width: 100%;
  color: var(--text-secondary);
  position: relative;
}

.pos-toast {
  position: fixed;
  top: 24px;
  left: 50%;
  transform: translateX(-50%);
  color: #ffffff;
  padding: 0.75rem 1.25rem;
  border-radius: 9999px;
  display: flex;
  align-items: center;
  gap: 0.65rem;
  font-weight: 600;
  font-size: 0.9rem;
  z-index: 9999;
  box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.45);
}

.pos-toast-error {
  background-color: #ef4444;
  border: 1px solid #f87171;
}

.pos-toast-success {
  background-color: #16a34a;
  border: 1px solid #4ade80;
}

.toast-print-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  margin-left: 0.4rem;
  padding: 0.25rem 0.65rem;
  border-radius: 9999px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(15, 23, 42, 0.35);
  color: #ffffff;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}

.products-panel,
.cart-panel {
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  border: 1px solid var(--glass-border);
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.pos-scroll-bottom-spacer {
  display: none;
}

.products-panel {
  flex: 1 1 0%;
  min-width: 0;
}

.cart-panel {
  flex: 0 0 380px;
  width: 380px;
  min-width: 320px;
  max-width: 420px;
}

@media (max-width: 1200px) {
  .cart-panel {
    flex: 0 0 340px;
    width: 340px;
  }
}

.panel-header {
  height: 44px;
  min-height: 44px;
  padding: 0 14px;
  box-sizing: border-box;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: nowrap;
  gap: 8px;
  flex-shrink: 0;
}

.panel-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  flex-shrink: 0;
  color: var(--text-primary);
}

.header-controls {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 6px;
  min-width: 0;
}

.view-switcher {
  display: flex;
  align-items: center;
  background-color: var(--bg-surface);
  border-radius: 6px;
  padding: 2px;
  gap: 2px;
  height: 28px;
  box-sizing: border-box;
  border: 1px solid var(--border-color);
  flex-shrink: 0;
}

.view-switcher button {
  background: transparent;
  border: none;
  color: var(--text-muted);
  padding: 0 6px;
  height: 22px;
  border-radius: 4px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.view-switcher button.active {
  background-color: var(--bg-sidebar);
  color: var(--text-primary);
}

.search-bar {
  position: relative;
  display: flex;
  align-items: center;
  flex: 0 1 185px;
  width: 185px;
  min-width: 120px;
  max-width: 185px;
}

.search-icon {
  position: absolute;
  left: 8px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--text-muted);
  pointer-events: none;
}

.search-bar input {
  background-color: var(--bg-surface);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  height: 28px;
  box-sizing: border-box;
  padding: 0 28px 0 26px;
  color: var(--text-primary);
  width: 100%;
  font-size: 12px;
}

.search-bar input:focus {
  outline: none;
  border-color: var(--accent-color);
}

.scanner-indicator {
  position: absolute;
  right: 7px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  gap: 3px;
  color: var(--text-muted);
  pointer-events: none;
}

.scanner-dot {
  width: 6px;
  height: 6px;
  background-color: #22c55e;
  border-radius: 50%;
  box-shadow: 0 0 6px #22c55e;
}

.mobile-scan-button,
.mobile-receipt-share {
  min-width: 44px;
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 12px;
  border: 1px solid rgba(14, 165, 233, .35);
  border-radius: 9px;
  color: #bae6fd;
  background: rgba(14, 165, 233, .12);
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
}

.mobile-receipt-share {
  border-color: rgba(34, 197, 94, .35);
  color: #dcfce7;
  background: rgba(22, 163, 74, .18);
}

.barcode-camera-backdrop {
  position: fixed;
  z-index: 110;
  inset: 0;
  display: grid;
  place-items: center;
  padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  background: rgba(2, 6, 23, .86);
}

.barcode-camera-dialog {
  width: min(100%, 520px);
  padding: 18px;
  border: 1px solid rgba(148, 163, 184, .2);
  border-radius: 16px;
  background: #101a2a;
  color: #e5edf7;
  box-shadow: 0 24px 70px rgba(0, 0, 0, .45);
}

.barcode-camera-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.barcode-camera-heading h2 {
  margin: 0 0 4px;
  font-size: 18px;
}

.barcode-camera-heading p,
.barcode-camera-status,
.barcode-camera-error {
  margin: 0;
  color: #aab8ca;
  font-size: 13px;
  line-height: 1.5;
}

.barcode-camera-close,
.barcode-camera-cancel {
  min-width: 44px;
  min-height: 44px;
  border: 1px solid rgba(148, 163, 184, .2);
  border-radius: 9px;
  color: #dbe5f0;
  background: rgba(148, 163, 184, .06);
  cursor: pointer;
}

.barcode-camera-viewfinder-wrap {
  position: relative;
  width: 100%;
  overflow: hidden;
  border-radius: 12px;
  background: #020617;
}

.barcode-camera-preview {
  width: 100%;
  max-height: min(55dvh, 480px);
  aspect-ratio: 4 / 3;
  display: block;
  border-radius: 10px;
  background: #020617;
  object-fit: cover;
}

.barcode-scan-reticle {
  position: absolute;
  inset: 15% 12%;
  border-radius: 8px;
  pointer-events: none;
}

.reticle-corner {
  position: absolute;
  width: 20px;
  height: 20px;
  border-color: #38bdf8;
  border-style: solid;
}

.reticle-corner.tl { top: 0; left: 0; border-width: 3px 0 0 3px; border-top-left-radius: 6px; }
.reticle-corner.tr { top: 0; right: 0; border-width: 3px 3px 0 0; border-top-right-radius: 6px; }
.reticle-corner.bl { bottom: 0; left: 0; border-width: 0 0 3px 3px; border-bottom-left-radius: 6px; }
.reticle-corner.br { bottom: 0; right: 0; border-width: 0 3px 3px 0; border-bottom-right-radius: 6px; }

.reticle-laser-line {
  position: absolute;
  top: 50%;
  left: 5%;
  right: 5%;
  height: 2px;
  background: #ef4444;
  box-shadow: 0 0 8px #ef4444;
  animation: posLaserSweep 2s ease-in-out infinite alternate;
}

@keyframes posLaserSweep {
  0% { transform: translateY(-40px); opacity: 0.7; }
  100% { transform: translateY(40px); opacity: 1; }
}

.barcode-scan-feedback {
  position: absolute;
  bottom: 46px;
  left: 50%;
  transform: translateX(-50%);
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.92);
  border: 1px solid rgba(56, 189, 248, 0.4);
  color: #38bdf8;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
  pointer-events: none;
}

.barcode-camera-overlay-controls {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 6px;
}

.camera-overlay-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 11px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(2, 6, 23, 0.72);
  backdrop-filter: blur(8px);
  color: #f1f5f9;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.camera-overlay-pill.active {
  background: rgba(250, 204, 21, 0.22);
  border-color: #facc15;
  color: #fde047;
}

.camera-zoom-pills {
  position: absolute;
  bottom: 10px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: 999px;
  background: rgba(2, 6, 23, 0.72);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(148, 163, 184, 0.28);
}

.camera-zoom-pill {
  min-width: 38px;
  height: 26px;
  padding: 0 8px;
  border-radius: 999px;
  border: 0;
  background: transparent;
  color: #cbd5e1;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
}

.camera-zoom-pill.active {
  background: #38bdf8;
  color: #020617;
}

.camera-tap-focus-ring {
  position: absolute;
  width: 54px;
  height: 54px;
  margin-left: -27px;
  margin-top: -27px;
  border: 2px solid #38bdf8;
  border-radius: 50%;
  box-shadow: 0 0 12px rgba(56, 189, 248, 0.55);
  pointer-events: none;
  animation: cameraTapFocusPulse 0.7s ease-out forwards;
}

@keyframes cameraTapFocusPulse {
  0% { transform: scale(1.35); opacity: 1; }
  60% { transform: scale(0.92); opacity: 0.95; }
  100% { transform: scale(1); opacity: 0; }
}

.barcode-camera-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 14px 0;
  gap: 12px;
}

.continuous-scan-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #cbd5e1;
  cursor: pointer;
  user-select: none;
}

.continuous-scan-toggle input[type="checkbox"] {
  accent-color: #0284c7;
  width: 16px;
  height: 16px;
  cursor: pointer;
}

.scanned-count-badge {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(34, 197, 94, 0.18);
  border: 1px solid rgba(34, 197, 94, 0.4);
  color: #86efac;
  font-size: 12px;
  font-weight: 600;
}

.barcode-camera-status,
.barcode-camera-error {
  margin: 12px 0;
}

.barcode-camera-error {
  color: #fca5a5;
}

.barcode-camera-cancel {
  width: 100%;
}

/* Grid View */
.product-grid {
  padding: 1rem;
  display: block;
  grid-template-columns: repeat(auto-fill, minmax(155px, 1fr));
  grid-auto-rows: max-content;
  gap: 0.75rem;
  overflow-y: auto;
  flex-grow: 1;
  align-content: start;
}

.virtual-grid-spacer {
  position: relative;
  width: 100%;
}

.virtual-grid-row {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  display: grid;
  gap: 0.75rem;
}

.empty-grid-message {
  grid-column: 1 / -1;
  text-align: center;
  padding: 2rem;
  color: var(--text-muted);
}

.product-card {
  background-color: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  padding: 9px 10px 10px 11px;
  cursor: pointer;
  transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s, border-color 0.2s, background-color 0.2s;
  display: flex;
  flex-direction: column;
  position: relative;
  min-height: 146px;
  height: 146px;
  width: 100%;
  box-sizing: border-box;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
  user-select: none;
  overflow: hidden;
  isolation: isolate;
}

.product-card::after {
  position: absolute;
  z-index: 3;
  top: 0;
  right: 12px;
  left: 12px;
  height: 2px;
  border-radius: 0 0 2px 2px;
  background: linear-gradient(90deg, transparent, var(--card-status-accent, var(--accent-color)), transparent);
  content: '';
  pointer-events: none;
}

.product-card.in-stock { --card-status-accent: #10b981; }
.product-card.low-stock { --card-status-accent: #f59e0b; }
.product-card.out-of-stock { --card-status-accent: #ef4444; }

.product-card.has-product-image {
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 4px 16px -2px rgba(0, 0, 0, 0.35);
}

.product-card.has-product-image::before {
  position: absolute;
  z-index: 1;
  inset: 0;
  background: linear-gradient(180deg, rgba(8, 14, 24, 0.28) 0%, rgba(8, 14, 24, 0.08) 50%, rgba(8, 14, 24, 0.42) 100%);
  content: '';
  pointer-events: none;
  transition: background 0.25s ease;
}

.product-card.has-product-image:hover::before {
  background: linear-gradient(180deg, rgba(8, 14, 24, 0.22) 0%, rgba(8, 14, 24, 0.04) 50%, rgba(8, 14, 24, 0.34) 100%);
}

.product-card.has-product-image > .product-name,
.product-card.has-product-image > .product-category,
.product-card.has-product-image .card-meta {
  position: relative;
  z-index: 2;
}

.product-card.has-product-image > .product-card-body {
  position: static;
}

.product-card.has-product-image .product-image-small.has-image {
  position: absolute;
  z-index: 0;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  border: none !important;
  border-radius: inherit;
  opacity: 1;
}

.product-card.has-product-image .real-product-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: brightness(1.34) saturate(1.18) contrast(1.04);
  transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.product-card.has-product-image:hover .real-product-img {
  transform: none;
}

.product-card.has-product-image .product-name,
.product-card.has-product-image .product-category,
.product-card.has-product-image .product-price {
  max-width: 100%;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: #ffffff !important;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95), 0 0 8px rgba(0, 0, 0, 0.85);
  box-shadow: none;
}

.product-card.has-product-image .product-name {
  font-weight: 700;
}

.product-card.has-product-image .product-category {
  font-size: 10px;
  font-weight: 650;
  text-transform: uppercase;
  color: #cbd5e1 !important;
  background: rgba(15, 23, 42, 0.45);
  padding: 1px 5px;
  border-radius: 3px;
}

.product-card.has-product-image .product-stock {
  position: relative;
  z-index: 2;
  padding: 1px 0;
  border: 0;
  background: transparent;
  color: var(--card-status-accent, #ffffff);
  font-size: 11px;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95), 0 0 7px rgba(0, 0, 0, 0.8);
}

.product-card.has-product-image .product-price {
  color: var(--card-status-accent, #ffb14a) !important;
  font-size: 14px;
  font-weight: 800;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.98), 0 0 8px rgba(0, 0, 0, 0.85);
}

.product-card.has-product-image.out-of-stock {
  opacity: 1;
  filter: none;
}

.product-card.has-product-image.out-of-stock .real-product-img {
  filter: grayscale(100%) brightness(0.82);
}

[data-theme='light'] .product-card.has-product-image::before {
  background: linear-gradient(180deg, rgba(248, 250, 252, 0.58) 0%, rgba(248, 250, 252, 0.1) 46%, rgba(248, 250, 252, 0.76) 100%);
}

[data-theme='light'] .product-card.has-product-image:hover::before {
  background: linear-gradient(180deg, rgba(248, 250, 252, 0.68) 0%, rgba(248, 250, 252, 0.18) 46%, rgba(248, 250, 252, 0.84) 100%);
}

[data-theme='light'] .product-card.has-product-image .real-product-img {
  filter: brightness(1.1) saturate(1.08);
}

[data-theme='light'] .product-card.has-product-image.out-of-stock .real-product-img {
  filter: grayscale(100%) brightness(0.94);
}

[data-theme='light'] .product-card.in-stock { --card-status-accent: #047857; }
[data-theme='light'] .product-card.low-stock { --card-status-accent: #b45309; }
[data-theme='light'] .product-card.out-of-stock { --card-status-accent: #b91c1c; }

[data-theme='light'] .product-card.has-product-image .product-name {
  width: fit-content;
  max-width: 100%;
  padding: 2px 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.86);
  color: #0f172a !important;
  text-shadow: none;
}

[data-theme='light'] .product-card.has-product-image .product-category {
  width: fit-content;
  max-width: 100%;
  padding: 2px 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.88);
  color: #334155 !important;
  text-shadow: none;
}

[data-theme='light'] .product-card.has-product-image .product-stock,
[data-theme='light'] .product-card.has-product-image .product-price {
  width: fit-content;
  max-width: 100%;
  padding: 2px 5px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.9);
  color: var(--card-status-accent) !important;
  text-shadow: none;
}

.product-card.no-image .product-image-small {
  width: 48px;
  height: 48px;
  flex-basis: 48px;
}

[data-theme='light'] .product-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.06);
}

.product-card:hover {
  transform: translateY(-3px) translateZ(0);
  border-color: var(--card-status-accent, var(--accent-color));
  box-shadow: 0 0 0 1px var(--card-status-accent, var(--accent-color)), 0 8px 24px -4px rgba(0, 0, 0, 0.35);
  background: linear-gradient(135deg, var(--bg-surface-hover) 0%, var(--glass-bg, var(--bg-surface)) 100%);
  z-index: 5;
}

[data-theme='light'] .product-card:hover {
  background: #ffffff;
  border-color: var(--card-status-accent, var(--accent-color));
  box-shadow: 0 0 0 1px var(--card-status-accent, var(--accent-color)), 0 8px 20px -4px rgba(14, 165, 233, 0.18), 0 2px 6px rgba(0, 0, 0, 0.06);
}

.product-card.disabled,
.product-card.out-of-stock {
  opacity: 0.5;
  cursor: not-allowed;
  filter: grayscale(100%);
}

.product-card.disabled:hover,
.product-card.out-of-stock:hover {
  transform: none;
  filter: none;
  border-color: var(--card-status-accent, var(--border-subtle));
  box-shadow: 0 0 0 1px var(--card-status-accent, var(--border-subtle));
}

.product-card .product-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 3px;
  line-height: 1.3;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
  word-break: break-word;
  letter-spacing: -0.01em;
  flex-shrink: 0;
}

[data-theme='light'] .product-card .product-name {
  color: #0f172a;
  font-weight: 700;
}

.product-card .product-category {
  font-size: 10.5px;
  font-weight: 600;
  color: #94a3b8;
  background: rgba(148, 163, 184, 0.14);
  padding: 2px 6px;
  border-radius: 4px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  line-height: 1.2;
  display: inline-block;
  align-self: flex-start;
  margin-bottom: 4px;
  width: fit-content;
  max-width: 100%;
  flex-shrink: 0;
}

[data-theme='light'] .product-card .product-category {
  color: #334155;
  background: #f1f5f9;
  border: 1px solid #cbd5e1;
}

.product-card-body {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  margin-top: auto;
  position: relative;
}

.card-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-end;
  gap: 5px;
  flex: 1 1 0%;
  min-width: 0;
  overflow: hidden;
}

.product-stock {
  display: inline-flex;
  align-items: center;
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 9999px;
  line-height: 1.2;
  white-space: nowrap;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}

.product-stock.in-stock {
  background: rgba(16, 185, 129, 0.2);
  color: #34d399;
  border: 1px solid rgba(16, 185, 129, 0.3);
}

.product-stock.low {
  background: rgba(245, 158, 11, 0.2);
  color: #fbbf24;
  border: 1px solid rgba(245, 158, 11, 0.3);
}

.product-stock.out {
  background: rgba(239, 68, 68, 0.2);
  color: #f87171;
  border: 1px solid rgba(239, 68, 68, 0.3);
}

.product-price {
  margin: 0;
  font-weight: 800;
  color: var(--card-status-accent, #f97316);
  font-size: 14px;
  line-height: 1.2;
  white-space: nowrap;
  letter-spacing: -0.01em;
  margin-top: 1px;
  text-shadow: 0 0 5px rgba(15, 23, 42, 0.9), 0 0 10px rgba(15, 23, 42, 0.8);
}

[data-theme='light'] .product-price {
  color: var(--card-status-accent, #ea580c);
  font-weight: 850;
  text-shadow: 0 0 5px rgba(255, 255, 255, 0.95), 0 0 10px rgba(255, 255, 255, 0.9);
}

.product-image-small {
  width: 66px;
  height: 66px;
  margin-left: auto;
  flex-shrink: 0;
  border-radius: 9px;
  overflow: hidden;
  background: rgba(15, 23, 42, 0.7);
  border: 1px solid rgba(255, 255, 255, 0.12);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.25s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}

[data-theme='light'] .product-image-small {
  background: #f1f5f9;
  border: 1px solid #cbd5e1;
}

.real-product-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.25s ease;
}

.image-fallback {
  background: linear-gradient(135deg, rgba(30, 41, 59, 0.5) 0%, rgba(15, 23, 42, 0.75) 100%);
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.2s ease;
}

[data-theme='light'] .image-fallback {
  background: linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%);
}

.product-card:hover .image-fallback {
  background: rgba(14, 165, 233, 0.12);
}

.fallback-icon {
  width: 34px;
  height: 34px;
  color: #94a3b8;
  opacity: 0.85;
  transition: color 0.2s ease, opacity 0.2s ease, transform 0.2s ease;
}

@media (hover: hover) and (pointer: fine) and (min-width: 1081px) {
  .product-card.no-image:hover .product-image-small {
    transform: scale(1.04);
    border-color: rgba(14, 165, 233, 0.35);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
  }

  .product-card:hover .fallback-icon {
    color: var(--accent-color, #38bdf8);
    opacity: 1;
    transform: scale(1.06);
  }
}

/* List View */
.product-list-container {
  overflow-y: auto;
  overflow-x: auto;
  flex-grow: 1;
  min-height: 0;
}

.virtual-list-container {
  position: relative;
}

.virtual-list-spacer {
  position: relative;
  width: 100%;
}

.virtual-list-header,
.virtual-list-row {
  display: grid;
  grid-template-columns: minmax(140px, 2.2fr) minmax(80px, 0.8fr) minmax(90px, 1fr) minmax(100px, 1fr) 52px;
  min-width: 500px;
}

.virtual-list-header {
  position: sticky;
  top: 0;
  z-index: 20;
  min-height: 38px;
  align-items: center;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
  font-size: 0.75rem;
  text-transform: uppercase;
  color: var(--text-muted);
}

.virtual-list-header > span,
.virtual-list-row > span {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.4rem 0.65rem;
  border-right: 1px solid var(--border-subtle);
  border-bottom: 1px solid var(--border-subtle);
  text-align: center;
  font-size: 0.825rem;
  white-space: nowrap;
  box-sizing: border-box;
  height: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.virtual-list-header > span:last-child,
.virtual-list-row > span:last-child {
  border-right: none;
  padding: 0.4rem 0.25rem;
}

.virtual-list-row {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
}

.table-category-name {
  display: block;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.virtual-list-row:hover {
  background: var(--bg-surface);
}

.product-list-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  background-color: var(--bg-sidebar);
  border-top: 1px solid var(--border-subtle);
  border-left: 1px solid var(--border-subtle);
}

.product-list-table th,
.product-list-table td {
  padding: 0.4rem 0.75rem;
  text-align: center;
  border-bottom: 1px solid var(--border-subtle);
  border-right: 1px solid var(--border-subtle);
  white-space: nowrap;
  vertical-align: middle;
  font-size: 0.825rem;
}

.product-list-table th {
  position: sticky;
  top: 0;
  background-color: var(--bg-surface);
  z-index: 10;
  color: var(--text-muted);
  font-size: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.product-list-table tbody tr:hover {
  background-color: var(--bg-surface);
}

.product-list-table tr.out-of-stock {
  opacity: 0.5;
  cursor: not-allowed;
}

.stock-badge {
  padding: 0.2rem 0.55rem;
  border-radius: 9999px;
  font-size: 0.7rem;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  border: 1px solid;
}

.stock-badge.status-in-stock {
  border-color: #22c55e;
  color: #4ade80;
  background-color: rgba(34, 197, 94, 0.1);
}

.stock-badge.status-low-stock {
  border-color: #f59e0b;
  color: #fbbf24;
  background-color: rgba(245, 158, 11, 0.1);
}

.stock-badge.status-out-of-stock {
  border-color: #ef4444;
  color: #f87171;
  background-color: rgba(239, 68, 68, 0.1);
}

.add-btn-list {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin: 0 auto;
  background-color: color-mix(in srgb, var(--accent-color) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent-color) 30%, transparent);
  color: var(--accent-color);
  width: 24px;
  height: 24px;
  min-width: 24px;
  border-radius: 5px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.add-btn-list:hover:not(:disabled) {
  background-color: var(--accent-color);
  color: #ffffff;
  border-color: var(--accent-color);
  transform: scale(1.08);
  box-shadow: 0 0 10px var(--glow-primary, color-mix(in srgb, var(--accent-color) 40%, transparent));
}

.add-btn-list:disabled {
  opacity: 0.35;
  cursor: not-allowed;
  background-color: transparent;
  border-color: transparent;
  color: var(--text-muted);
}

/* Cart Panel */
.mobile-sheet-drag-area,
.mobile-sheet-drag-handle {
  display: none;
}

.cart-panel.mobile-cart-open .mobile-sheet-drag-area {
  display: flex;
}

.cart-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 44px;
  min-height: 44px;
  padding: 0 14px;
  box-sizing: border-box;
  border-bottom: 1px solid var(--border-subtle);
}

.cart-title-group {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.cart-title-badge {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  background: transparent;
  color: #38bdf8;
  display: grid;
  place-items: center;
  border: none;
}

.cart-count-pill {
  padding: 2px 8px;
  border-radius: 9999px;
  font-size: 0.72rem;
  font-weight: 600;
  background: rgba(56, 189, 248, 0.15);
  color: #38bdf8;
  border: 1px solid rgba(56, 189, 248, 0.28);
}

.cart-header-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.clear-cart-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.7rem;
  font-weight: 650;
  color: #f87171;
  background: rgba(239, 68, 68, 0.12);
  border: none !important;
  outline: none !important;
  cursor: pointer;
  height: 24px;
  padding: 0 7px;
  border-radius: 6px;
  transition: all 0.15s;
  box-sizing: border-box;
}

.clear-cart-btn:hover {
  color: #ef4444;
  background-color: rgba(239, 68, 68, 0.24);
}

.clear-btn-text {
  display: inline;
}

.mobile-cart-close {
  display: none;
}

.pos-inline-error {
  margin: 0.75rem 1rem 0;
}

.completed-sale-banner {
  margin: 0.75rem 1rem 0;
  padding: 0.65rem 0.85rem;
  border-radius: 0.5rem;
  background: rgba(34, 197, 94, 0.12);
  border: 1px solid rgba(34, 197, 94, 0.3);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.8rem;
}

.completed-sale-banner strong {
  display: block;
  color: #4ade80;
}

.completed-sale-banner span {
  color: var(--text-secondary);
}

.banner-print-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.35rem 0.65rem;
  border-radius: 0.375rem;
  border: 1px solid rgba(56, 189, 248, 0.35);
  background: rgba(14, 165, 233, 0.15);
  color: #38bdf8;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.empty-cart {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  color: var(--text-muted);
  text-align: center;
  padding: 2rem 1.5rem;
}

.empty-cart-icon-wrap {
  width: 64px;
  height: 64px;
  border-radius: 16px;
  background: rgba(148, 163, 184, 0.08);
  border: 1px dashed rgba(148, 163, 184, 0.2);
  display: grid;
  place-items: center;
  color: var(--text-muted);
  margin-bottom: 0.75rem;
}

.empty-cart-title {
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-secondary);
  margin: 0 0 0.25rem;
}

.empty-cart-subtitle {
  font-size: 0.8rem;
  color: var(--text-muted);
  max-width: 220px;
}

.cart-items {
  flex: 1 1 auto;
  min-height: 0;
  max-height: none;
  overflow-y: auto;
  padding: 0.75rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.cart-item {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  padding: 0.65rem 0.75rem;
  background: rgba(30, 41, 59, 0.5);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 10px;
  transition: border-color 0.15s, background-color 0.15s;
}

.cart-item:hover {
  background: rgba(30, 41, 59, 0.75);
  border-color: rgba(56, 189, 248, 0.2);
}

.cart-item-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.6rem;
}

.cart-item-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  padding-top: 0.25rem;
  border-top: 1px dashed rgba(255, 255, 255, 0.06);
}

.item-info {
  flex-grow: 1;
  min-width: 0;
}

.item-name {
  margin: 0;
  font-weight: 600;
  color: var(--text-primary);
  font-size: 0.88rem;
  line-height: 1.25;
  word-break: break-word;
}

.item-price {
  margin: 0.15rem 0 0;
  font-size: 0.75rem;
  color: var(--text-muted);
}

.quantity-controls {
  display: inline-flex;
  align-items: center;
  gap: 0.15rem;
  background-color: rgba(255, 255, 255, 0.06);
  border: none !important;
  outline: none !important;
  border-radius: 6px;
  padding: 1.5px 2px;
}

.quantity-controls button {
  background: rgba(255, 255, 255, 0.06);
  border: none !important;
  outline: none !important;
  color: var(--text-secondary);
  cursor: pointer;
  width: 22px;
  height: 22px;
  border-radius: 4px;
  display: grid;
  place-items: center;
  transition: all 0.15s;
}

.quantity-controls button:hover:not(:disabled) {
  background: rgba(56, 189, 248, 0.2);
  color: #38bdf8;
}

.quantity-controls button:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.quantity-input {
  width: 1.9rem;
  text-align: center;
  font-weight: 700;
  font-size: 0.78rem;
  background: transparent;
  border: none !important;
  outline: none !important;
  color: #ffffff;
  padding: 0;
  -moz-appearance: textfield;
}

.quantity-input::-webkit-outer-spin-button,
.quantity-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.item-total {
  margin: 0;
  font-weight: 700;
  text-align: right;
  font-size: 0.88rem;
  color: #38bdf8;
  white-space: nowrap;
}

.remove-item-btn {
  background: rgba(239, 68, 68, 0.12);
  border: none !important;
  outline: none !important;
  color: #f87171;
  cursor: pointer;
  width: 24px;
  height: 24px;
  border-radius: 5px;
  display: grid;
  place-items: center;
  transition: all 0.15s;
}

.remove-item-btn:hover {
  background: rgba(239, 68, 68, 0.24);
  color: #ef4444;
}

.order-summary {
  margin-top: auto;
  padding: 0.85rem 1rem;
  border-top: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
  background-color: rgba(15, 23, 42, 0.65);
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  flex-shrink: 0;
}

[data-theme='light'] .order-summary {
  background-color: #ffffff;
  border-top: 1px solid #e2e8f0;
}

.summary-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.85rem;
}

.summary-subtotal-row {
  color: var(--text-muted);
  font-size: 0.8rem;
}

.summary-total-banner {
  min-height: 40px;
  background: transparent;
  border: none;
  border-radius: 0;
  padding: 0.5rem;
  box-sizing: border-box;
  display: flex;
  justify-content: space-between;
  align-items: center;
  box-shadow: none;
}

[data-theme='light'] .summary-total-banner {
  background: transparent;
  border: none;
  box-shadow: none;
}

[data-theme='light'] .total-label {
  color: #475569;
}

[data-theme='light'] .total-amount {
  color: #0f172a;
}

[data-theme='light'] .total-badge {
  color: var(--accent-color);
  background: color-mix(in srgb, var(--accent-color) 12%, transparent);
}

[data-theme='light'] .discount-input-wrapper {
  background-color: rgba(15, 23, 42, 0.05);
  border: none !important;
}

[data-theme='light'] .discount-input {
  color: #0f172a;
}

[data-theme='light'] .cart-item {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
}

[data-theme='light'] .cart-item:hover {
  background: #f8fafc;
  border-color: #cbd5e1;
}

[data-theme='light'] .cart-item-bottom {
  border-top: 1px dashed #e2e8f0;
}

[data-theme='light'] .quantity-controls {
  background-color: rgba(15, 23, 42, 0.06);
  border: none !important;
}

[data-theme='light'] .quantity-controls button {
  background: #ffffff;
  color: #0f172a;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
}

[data-theme='light'] .quantity-controls button:hover:not(:disabled) {
  background: #f8fafc;
  color: var(--accent-color);
}

[data-theme='light'] .quantity-input {
  color: #0f172a;
}

[data-theme='light'] .item-total {
  color: var(--accent-color);
}

[data-theme='light'] .checkout-btn:disabled {
  background: #e2e8f0;
  color: #94a3b8;
}

[data-theme='light'] .change-calculator {
  background-color: #f8fafc;
  border-color: #e2e8f0;
}

[data-theme='light'] .payment-method-select {
  background: #ffffff;
  border-color: #cbd5e1;
  color: #0f172a;
}

[data-theme='light'] .tendered-wrapper {
  background-color: rgba(15, 23, 42, 0.05);
  border: none !important;
}

[data-theme='light'] .tendered-input {
  color: var(--accent-color);
}

[data-theme='light'] .cart-panel {
  background: #ffffff !important;
  border-color: #e2e8f0 !important;
}

[data-theme='light'] .cart-panel-header {
  background: #ffffff !important;
  border-bottom: 1px solid #e2e8f0 !important;
}

[data-theme='light'] .cart-title-badge {
  background: transparent !important;
  color: var(--accent-color) !important;
  border: none !important;
}

[data-theme='light'] .cart-count-pill {
  background: color-mix(in srgb, var(--accent-color) 12%, transparent) !important;
  color: var(--accent-color) !important;
  border-color: color-mix(in srgb, var(--accent-color) 25%, transparent) !important;
}

[data-theme='light'] .empty-cart-icon-wrap {
  background: #f1f5f9 !important;
  border-color: #cbd5e1 !important;
  color: #94a3b8 !important;
}

[data-theme='light'] .empty-cart-title {
  color: #0f172a !important;
}

[data-theme='light'] .empty-cart-subtitle {
  color: #64748b !important;
}

[data-theme='light'] .mobile-cart-close {
  background: #f1f5f9 !important;
  border: 1px solid #e2e8f0 !important;
  color: #64748b !important;
}

[data-theme='light'] .mobile-cart-close:hover {
  background: #e2e8f0 !important;
  color: #0f172a !important;
}

[data-theme='light'] .mobile-sheet-drag-handle {
  background: #cbd5e1 !important;
}

.total-text-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.total-label {
  font-size: 0.62rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #94a3b8;
  font-weight: 700;
}

.total-badge {
  font-size: 0.7rem;
  color: #38bdf8;
  background: rgba(56, 189, 248, 0.12);
  padding: 1px 6px;
  border-radius: 9999px;
  font-weight: 600;
  width: fit-content;
}

.total-amount {
  font-size: 1.15rem;
  font-weight: 800;
  color: #34d399;
  letter-spacing: -0.01em;
}

.discount-input-wrapper {
  display: flex;
  align-items: center;
  background-color: rgba(255, 255, 255, 0.06);
  border: none !important;
  outline: none !important;
  border-radius: 6px;
  padding: 0 6px;
  width: 92px;
  height: 26px;
  box-sizing: border-box;
  transition: background-color 0.15s ease;
}

.discount-input-wrapper:focus-within {
  background-color: rgba(255, 255, 255, 0.1);
}

.currency-prefix {
  color: var(--text-muted);
  font-size: 0.7rem;
  margin-right: 0.2rem;
  user-select: none;
  font-weight: 600;
}

.discount-input {
  background: transparent;
  border: none !important;
  color: var(--text-primary);
  font-size: 0.78rem;
  font-weight: 650;
  width: 100%;
  text-align: right;
  outline: none !important;
  -moz-appearance: textfield;
}

.discount-input::-webkit-outer-spin-button,
.discount-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.discount-locked-note {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  font-size: 0.75rem;
  color: var(--text-muted);
  background: rgba(148, 163, 184, 0.08);
  padding: 0.2rem 0.5rem;
  border-radius: 0.35rem;
}

.change-calculator {
  background-color: var(--bg-surface);
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  padding: 0.65rem 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.tendered-input-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.85rem;
  color: var(--text-secondary);
  font-weight: 500;
}

.payment-method-select {
  width: 132px;
  min-width: 0;
  height: 32px;
  padding: 0 9px;
  border: 1px solid var(--border-color);
  border-radius: 7px;
  background: var(--bg-base);
  color: var(--text-primary);
  font-size: 0.78rem;
  font-weight: 600;
  outline: none;
}

.payment-method-select:focus {
  border-color: var(--accent-color);
}

.tendered-wrapper {
  width: 100%;
  min-width: 0;
  height: 34px;
  background-color: rgba(255, 255, 255, 0.06);
}

.tendered-input {
  font-weight: 600;
  color: #38bdf8;
}

.change-display-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-top: 0.45rem;
  border-top: 1px dashed var(--border-color);
  font-size: 0.875rem;
  font-weight: 600;
}

.change-valid {
  color: #4ade80;
}

.change-insufficient {
  color: #f87171;
}

.change-amount {
  font-size: 1rem;
  font-weight: 700;
}

.checkout-btn {
  width: 100%;
  background: linear-gradient(135deg, #22c55e 0%, #16a34a 100%);
  color: #ffffff;
  font-weight: 700;
  padding: 0.8rem 1rem;
  border-radius: 12px;
  border: none;
  cursor: pointer;
  margin-top: 0.35rem;
  font-size: 1rem;
  transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  box-shadow: 0 4px 16px rgba(34, 197, 94, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
}

.checkout-btn-content {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
}

.checkout-btn-price {
  background: rgba(0, 0, 0, 0.22);
  padding: 0.25rem 0.65rem;
  border-radius: 8px;
  font-size: 0.92rem;
  font-weight: 800;
  letter-spacing: 0.01em;
}

.checkout-btn:hover:not(:disabled) {
  background: linear-gradient(135deg, #16a34a 0%, #15803d 100%);
  box-shadow: 0 6px 20px rgba(34, 197, 94, 0.45);
  transform: translateY(-1px);
}

.checkout-btn:active:not(:disabled) {
  transform: translateY(0);
}

.checkout-btn:disabled {
  background: var(--bg-hover);
  color: var(--text-muted);
  box-shadow: none;
  cursor: not-allowed;
  transform: none;
}

.empty-message {
  text-align: center;
  padding: 2rem;
  color: var(--text-muted);
}

.text-center {
  text-align: center;
}

.font-medium {
  font-weight: 500;
}

.text-slate-200 {
  color: var(--text-primary);
}

.locked-discount-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.35rem 0.75rem;
  border-radius: 0.375rem;
  border: 1px solid var(--border-color);
  background-color: var(--bg-surface);
  color: var(--accent-color);
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}

.locked-discount-btn:hover {
  background-color: var(--bg-hover);
  border-color: var(--accent-color);
}

.discount-pin-backdrop {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: transparent;
  backdrop-filter: none;
}

.discount-pin-dialog {
  width: min(100%, 330px);
  padding: 20px;
  border: 1px solid var(--border-color);
  border-radius: 16px;
  background: var(--bg-surface);
  color: var(--text-primary);
  box-shadow: 0 24px 60px rgba(2, 6, 23, 0.35);
}

.discount-pin-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.discount-pin-heading h2 {
  margin: 0;
  color: var(--text-primary);
  font-size: 1rem;
  font-weight: 750;
}

.discount-pin-heading p {
  margin: 5px 0 0;
  color: var(--text-muted);
  font-size: 0.78rem;
  line-height: 1.45;
}

.discount-pin-close {
  display: grid;
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  place-items: center;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--bg-base);
  color: var(--text-muted);
  cursor: pointer;
}

.discount-pin-close:hover {
  color: var(--text-primary);
  border-color: var(--accent-color);
}

.discount-pin-dots {
  display: flex;
  justify-content: center;
  gap: 13px;
  margin: 20px 0 16px;
}

.discount-pin-dots span {
  width: 13px;
  height: 13px;
  border: 1px solid var(--border-color);
  border-radius: 50%;
  background: transparent;
}

.discount-pin-dots span.filled {
  border-color: var(--accent-color);
  background: var(--accent-color);
  box-shadow: 0 0 12px color-mix(in srgb, var(--accent-color) 38%, transparent);
}

.discount-pin-pad {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.discount-pin-pad button {
  min-height: 44px;
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background: var(--bg-base);
  color: var(--text-primary);
  font-size: 1rem;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.12s ease, border-color 0.12s ease;
}

.discount-pin-pad button:hover {
  border-color: var(--accent-color);
  background: var(--bg-hover);
}

.discount-pin-pad button.pin-pad-action {
  color: var(--text-muted);
}

.discount-pin-verify {
  width: 100%;
  min-height: 42px;
  margin-top: 12px;
  border: 0;
  border-radius: 10px;
  background: var(--accent-color);
  color: #fff;
  font-weight: 700;
  cursor: pointer;
}

.discount-pin-verify:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.pin-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.65);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
}

.pin-modal-content {
  width: 310px;
  background-color: var(--bg-sidebar);
  border: 1px solid var(--border-color);
  border-radius: 16px;
  padding: 1.25rem;
  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
}

.pin-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1rem;
}

.pin-header h3 {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  color: var(--text-primary);
}

.pin-close-btn {
  background: transparent;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
  padding: 0.25rem;
  display: flex;
}

.pin-display {
  background-color: var(--bg-surface);
  border: 1px solid var(--border-color);
  border-radius: 10px;
  padding: 0.9rem;
  margin-bottom: 1rem;
  display: flex;
  justify-content: center;
}

.pin-dots {
  display: flex;
  gap: 0.85rem;
}

.pin-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid var(--text-muted);
  transition: all 0.15s;
}

.pin-dot.filled {
  background-color: var(--accent-color);
  border-color: var(--accent-color);
}

.pin-pad {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.6rem;
  margin-bottom: 1rem;
}

.pin-btn {
  height: 48px;
  border-radius: 10px;
  border: 1px solid var(--border-color);
  background-color: var(--bg-surface);
  color: var(--text-primary);
  font-size: 1.1rem;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s;
}

.pin-btn:hover {
  background-color: var(--bg-hover);
  border-color: var(--accent-color);
}

.pin-btn-clear {
  color: #ef4444;
}

.pin-btn-del {
  color: var(--text-secondary);
}

.pin-verify-btn {
  width: 100%;
  padding: 0.7rem;
  border-radius: 10px;
  border: none;
  background-color: var(--accent-color);
  color: #ffffff;
  font-weight: 600;
  font-size: 0.95rem;
  cursor: pointer;
}

.pin-verify-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

@media (min-width: 640px) and (max-width: 1080px) {
  .pos-container.tablet-pos {
    width: 100%;
    max-width: 100%;
    margin: 0;
    height: 100%;
    min-height: 0;
    flex: 1 1 0%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    gap: 0;
  }

  .tablet-pos .products-panel {
    width: 100%;
    height: 100%;
    min-height: 0;
    flex: 1 1 0%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: none !important;
    border-radius: 0;
  }

  .tablet-pos .cart-panel {
    display: none;
  }

  .tablet-pos .cart-panel.mobile-cart-open {
    display: flex !important;
    position: fixed;
    z-index: 45;
    bottom: calc(58px + env(safe-area-inset-bottom));
    left: 50%;
    transform: translateX(-50%);
    width: min(600px, calc(100% - 32px));
    height: min(82dvh, 880px);
    max-height: min(86dvh, 920px);
    min-height: min(68dvh, 600px);
    flex-direction: column;
    overflow: hidden;
    border-radius: 24px;
    background: #0d1527;
    border: 1px solid rgba(56, 189, 248, 0.28);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.8), 0 0 24px rgba(56, 189, 248, 0.12);
    backdrop-filter: blur(16px);
    animation: mobileCartSlideUp 0.22s cubic-bezier(0.16, 1, 0.3, 1);
  }

  [data-theme='light'] .tablet-pos .cart-panel.mobile-cart-open {
    background: #ffffff;
    border: 1px solid rgba(14, 165, 233, 0.2);
    box-shadow: 0 24px 64px rgba(15, 23, 42, 0.22), 0 0 24px rgba(14, 165, 233, 0.1);
  }

  .tablet-pos .mobile-cart-toggle {
    display: flex !important;
    position: fixed;
    z-index: 39;
    bottom: calc(78px + env(safe-area-inset-bottom));
    left: 50%;
    transform: translateX(-50%);
    width: min(580px, calc(100% - 32px));
    min-height: 54px;
    padding: 0 18px 0 16px;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border: none !important;
    outline: none !important;
    border-radius: 9999px;
    color: #f1f5f9;
    background: #111b2d;
    box-shadow: 0 16px 36px rgba(0, 0, 0, 0.55), 0 4px 12px rgba(0, 0, 0, 0.35);
    font-size: 13.5px;
    font-weight: 650;
    cursor: pointer;
    transition: transform 0.14s ease, box-shadow 0.16s ease;
  }

  [data-theme='light'] .tablet-pos .mobile-cart-toggle {
    background: #ffffff;
    color: #0f172a;
    box-shadow: 0 16px 36px -4px rgba(15, 23, 42, 0.22), 0 4px 14px rgba(15, 23, 42, 0.1);
  }

  .tablet-pos .mobile-cart-backdrop {
    display: block !important;
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.65);
    backdrop-filter: blur(4px);
    z-index: 44;
  }

  [data-theme='light'] .tablet-pos .mobile-cart-backdrop {
    background: rgba(15, 23, 42, 0.45);
  }

  .tablet-pos .mobile-cart-close {
    display: flex !important;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: transparent;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
  }

  .tablet-pos .mobile-sheet-drag-area {
    display: block !important;
    padding: 8px 0 4px;
    cursor: grab;
    touch-action: none;
  }

  .tablet-pos .mobile-sheet-drag-handle {
    display: block !important;
    width: 44px;
    height: 4px;
    border-radius: 9999px;
    background: rgba(255, 255, 255, 0.25);
    margin: 0 auto;
  }

  [data-theme='light'] .tablet-pos .mobile-sheet-drag-handle {
    background: rgba(0, 0, 0, 0.2);
  }

  .tablet-pos.has-cart-items .pos-scroll-bottom-spacer {
    display: block !important;
    height: 90px;
    flex-shrink: 0;
  }

  .tablet-pos .mobile-scan-button {
    height: 30px;
    min-height: 30px;
    padding: 0 10px;
    font-size: 12px;
    border-radius: 6px;
    flex-shrink: 0;
    gap: 5px;
    display: inline-flex;
    align-items: center;
    border: none !important;
    outline: none !important;
    background: rgba(14, 165, 233, 0.18);
    color: #38bdf8;
    cursor: pointer;
  }

  [data-theme='light'] .tablet-pos .mobile-scan-button {
    background: var(--accent-color) !important;
    color: #ffffff !important;
  }

  .tablet-pos .panel-header {
    height: 44px;
    min-height: 44px;
    padding: 0 12px;
    gap: 8px;
  }

  .tablet-pos .panel-title {
    font-size: 14px;
  }

  .tablet-pos .header-controls {
    flex: 0 1 auto;
    justify-content: flex-end;
    min-width: 0;
    gap: 6px;
  }

  .tablet-pos .view-switcher {
    display: none;
  }

  .tablet-pos .cart-items {
    flex: 1 1 auto;
    min-height: 220px;
    max-height: none;
    gap: 8px;
    padding: 8px 12px;
  }

  .tablet-pos .cart-item {
    gap: 6px;
    padding: 8px 10px;
    border-radius: 8px;
  }

  .tablet-pos .cart-item-bottom {
    padding-top: 6px;
  }

  .tablet-pos .quantity-controls button,
  .tablet-pos .remove-item-btn,
  .tablet-pos .clear-cart-btn {
    width: 32px;
    min-width: 32px;
    min-height: 30px;
    height: 30px;
    touch-action: manipulation;
  }

  .tablet-pos .clear-cart-btn {
    width: auto;
    min-width: 48px;
    gap: 4px;
    padding: 0 8px;
    font-size: 11px;
    touch-action: manipulation;
  }

  .tablet-pos .quantity-controls .quantity-input {
    min-height: 30px !important;
    height: 30px !important;
  }

  .tablet-pos .item-name {
    font-size: 13px;
    line-height: 1.2;
  }

  .tablet-pos .item-price {
    margin-top: 2px;
    font-size: 10px;
  }

  .tablet-pos .item-total {
    font-size: 12px;
  }

  .tablet-pos .search-bar {
    flex: 0 1 185px;
    width: 185px;
    max-width: 185px;
    min-width: 120px;
  }

  .tablet-pos .search-bar input {
    width: 100%;
  }

  .tablet-pos .product-grid {
    min-height: 0;
    flex: 1 1 0%;
    padding: 8px 10px;
    overflow-y: auto;
    overflow-x: hidden;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
  }

  .tablet-pos .virtual-grid-row {
    gap: 8px;
  }

  .tablet-pos .product-card {
    min-width: 0;
    max-width: none;
    min-height: 132px;
    height: 132px;
    padding: 7px 8px;
    overflow: hidden;
    isolation: isolate;
  }

  .tablet-pos .product-card.no-image .product-image-small {
    width: 46px;
    height: 46px;
    flex-basis: 46px;
  }

  .tablet-pos .product-card.no-image .fallback-icon {
    width: 22px;
    height: 22px;
  }

  .tablet-pos .product-card::after {
    position: absolute;
    z-index: 3;
    top: 0;
    right: 12px;
    left: 12px;
    height: 2px;
    border-radius: 0 0 2px 2px;
    background: linear-gradient(90deg, transparent, var(--card-status-accent, var(--accent-color)), transparent);
    content: '';
    pointer-events: none;
  }

  .tablet-pos .product-card.in-stock { --card-status-accent: #10b981; }
  .tablet-pos .product-card.low-stock { --card-status-accent: #f59e0b; }
  .tablet-pos .product-card.out-of-stock { --card-status-accent: #ef4444; }

  .tablet-pos .product-card .product-name {
    font-size: 12px;
  }

  .tablet-pos .product-card.has-product-image::before {
    position: absolute;
    z-index: 1;
    inset: 0;
    background: linear-gradient(180deg, rgba(8, 14, 24, 0.28) 0%, rgba(8, 14, 24, 0.08) 50%, rgba(8, 14, 24, 0.42) 100%);
    content: '';
    pointer-events: none;
  }

  .tablet-pos .product-card.has-product-image > .product-name,
  .tablet-pos .product-card.has-product-image > .product-category,
  .tablet-pos .product-card.has-product-image .card-meta {
    position: relative;
    z-index: 2;
  }

  .tablet-pos .product-card.has-product-image > .product-card-body {
    position: static;
  }

  .tablet-pos .product-card.has-product-image .product-name,
  .tablet-pos .product-card.has-product-image .product-category,
  .tablet-pos .product-card.has-product-image .product-price {
    max-width: 100%;
    padding: 0;
    background: transparent;
    border: 0;
    color: #ffffff !important;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95), 0 0 8px rgba(0, 0, 0, 0.75);
  }

  .tablet-pos .product-card.has-product-image .product-name {
    width: 100%;
    font-size: 12px;
    font-weight: 700;
    line-height: 1.2;
  }

  .tablet-pos .product-card.has-product-image .product-category {
    font-size: 9px;
    font-weight: 650;
  }

  .tablet-pos .product-card.has-product-image .product-stock {
    position: relative;
    z-index: 2;
    padding: 1px 0;
    border: 0;
    background: transparent;
    color: #ffffff;
    font-size: 9.5px;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95), 0 0 7px rgba(0, 0, 0, 0.8);
  }

  .tablet-pos .product-card.has-product-image .product-price {
    color: var(--card-status-accent, #ffb14a) !important;
    font-size: 13px;
    font-weight: 700;
    line-height: 1.15;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.98), 0 0 8px rgba(0, 0, 0, 0.85);
  }

  .tablet-pos .product-card.has-product-image .product-image-small.has-image {
    position: absolute;
    z-index: 0;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    border: 0;
    border-radius: inherit;
    opacity: 1;
  }

  .tablet-pos .product-card.has-product-image.out-of-stock {
    opacity: 1;
    filter: none;
  }

  .tablet-pos .product-card.has-product-image.out-of-stock .real-product-img {
    filter: grayscale(100%) brightness(0.82);
  }

  [data-theme='light'] .tablet-pos .product-card.has-product-image::before {
    background: linear-gradient(90deg, rgba(15, 23, 42, 0.38) 0%, rgba(15, 23, 42, 0.2) 48%, transparent 82%);
  }

  [data-theme='light'] .tablet-pos .product-card.has-product-image .product-stock.in-stock {
    color: #047857;
  }

  [data-theme='light'] .tablet-pos .product-card.has-product-image .product-stock.low {
    color: #92400e;
  }

  [data-theme='light'] .tablet-pos .product-card.has-product-image .product-stock.out {
    color: #b91c1c;
  }

  @media (prefers-reduced-motion: reduce) {
    .tablet-pos .product-card {
      transition: none;
    }
  }
}

@media (max-width: 639px) {
  .pos-container {
    width: 100%;
    max-width: 100%;
    margin: 0;
    height: 100%;
    min-height: 0;
    flex: 1 1 0%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    gap: 0;
  }

  .products-panel {
    width: 100%;
    height: 100%;
    min-height: 0;
    flex: 1 1 0%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: none !important;
    border-radius: 0;
  }

  .panel-header {
    height: 44px;
    min-height: 44px;
    padding: 0 10px;
    gap: 6px;
    border-bottom: none !important;
  }

  .panel-title {
    font-size: 14px;
  }

  .header-controls {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    min-width: 0;
  }

  .search-bar {
    flex: 0 1 165px;
    min-width: 105px;
    max-width: 165px;
    height: 30px;
  }

  .search-bar input {
    width: 100%;
    height: 30px !important;
    min-height: 30px !important;
    padding: 0 26px 0 24px;
    font-size: 12px;
    border: none !important;
    outline: none !important;
    box-shadow: none !important;
  }

  .mobile-scan-button {
    height: 30px;
    min-height: 30px;
    padding: 0 9px;
    font-size: 12px;
    border-radius: 6px;
    flex-shrink: 0;
    gap: 5px;
    border: none !important;
    outline: none !important;
    box-shadow: none !important;
  }

  [data-theme='light'] .mobile-scan-button {
    border: none !important;
    color: #ffffff !important;
    background: var(--accent-color) !important;
    box-shadow: 0 2px 7px color-mix(in srgb, var(--accent-color) 28%, transparent) !important;
  }

  .view-switcher {
    display: none;
  }

  .product-grid {
    width: 100%;
    height: 100%;
    min-height: 0;
    flex: 1 1 0%;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
    display: block;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    padding: 8px 8px 12px 8px;
  }

  .product-list-container {
    width: 100%;
    height: 100%;
    min-height: 0;
    flex: 1 1 0%;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
  }

  .pos-scroll-bottom-spacer {
    display: block;
    width: 100%;
    height: calc(88px + env(safe-area-inset-bottom));
    flex-shrink: 0;
    pointer-events: none;
  }

  .pos-container.has-cart-items .pos-scroll-bottom-spacer {
    height: calc(148px + env(safe-area-inset-bottom));
  }

  .product-card {
    min-width: 0;
    max-width: none;
    min-height: 138px;
    height: 138px;
    padding: 8px;
    border: none !important;
    outline: none !important;
    box-shadow: 0 4px 16px -2px rgba(0, 0, 0, 0.28) !important;
    overflow: hidden;
    isolation: isolate;
    transform-style: preserve-3d;
    transition: transform 0.18s ease, box-shadow 0.18s ease;
  }

  .product-card.has-product-image {
    border: none !important;
    box-shadow: 0 14px 24px -8px rgba(0, 0, 0, 0.42), 0 5px 10px rgba(0, 0, 0, 0.24) !important;
  }

  .product-card::after {
    position: absolute;
    z-index: 3;
    top: 0;
    right: 12px;
    left: 12px;
    height: 2px;
    border-radius: 0 0 2px 2px;
    background: linear-gradient(90deg, transparent, var(--card-status-accent, var(--accent-color)), transparent);
    content: '';
    pointer-events: none;
  }

  .product-card.in-stock { --card-status-accent: #10b981; }
  .product-card.low-stock { --card-status-accent: #f59e0b; }
  .product-card.out-of-stock { --card-status-accent: #ef4444; }

  .product-card.has-product-image::before {
    position: absolute;
    z-index: 1;
    inset: 0;
    background: linear-gradient(180deg, rgba(8, 14, 24, 0.28) 0%, rgba(8, 14, 24, 0.08) 50%, rgba(8, 14, 24, 0.42) 100%);
    content: '';
    pointer-events: none;
  }

  .product-card.has-product-image > .product-name,
  .product-card.has-product-image > .product-category {
    position: relative;
    z-index: 2;
  }

  .product-card.has-product-image > .product-card-body {
    position: static;
  }

  .product-card.has-product-image .card-meta {
    position: relative;
    z-index: 2;
  }

  .product-card.has-product-image .product-image-small.has-image {
    position: absolute;
    z-index: 0;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    border: none !important;
    border-radius: inherit;
    opacity: 1;
  }

  [data-theme='light'] .product-card.has-product-image::before {
    background: linear-gradient(180deg, rgba(255, 255, 255, 0.08) 0%, transparent 48%, rgba(15, 23, 42, 0.12) 100%);
  }

  [data-theme='light'] .product-card.has-product-image .real-product-img {
    filter: brightness(1.12) saturate(1.14) contrast(1.03);
  }

  [data-theme='light'] .product-card.has-product-image .product-image-small.has-image {
    opacity: 1;
  }

  [data-theme='light'] .product-card.has-product-image .product-name,
  [data-theme='light'] .product-card.has-product-image .product-category,
  [data-theme='light'] .product-card.has-product-image .product-price {
    max-width: 100%;
    padding: 2px 5px;
    border: 0;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.92);
    color: #0f172a !important;
    text-shadow: none;
    box-shadow: 0 1px 4px rgba(15, 23, 42, 0.16);
  }

  [data-theme='light'] .product-card.has-product-image .product-name {
    font-weight: 800;
    font-size: 12.5px;
  }

  [data-theme='light'] .product-card.has-product-image .product-category {
    font-size: 9.5px;
    font-weight: 700;
    background: rgba(255, 255, 255, 0.88);
    color: #334155 !important;
  }

  [data-theme='light'] .product-card.has-product-image .product-stock {
    padding: 3px 6px;
    border-width: 1px;
    text-shadow: none;
    box-shadow: 0 1px 5px rgba(15, 23, 42, 0.12);
  }

  [data-theme='light'] .product-card.has-product-image .product-stock.in-stock {
    color: #047857;
    background: rgba(236, 253, 245, 0.96);
    border-color: #6ee7b7;
  }

  [data-theme='light'] .product-card.has-product-image .product-stock.low {
    color: #92400e;
    background: rgba(255, 251, 235, 0.97);
    border-color: #fcd34d;
  }

  [data-theme='light'] .product-card.has-product-image .product-stock.out {
    color: #b91c1c;
    background: rgba(254, 242, 242, 0.97);
    border-color: #fca5a5;
  }

  [data-theme='light'] .product-card.has-product-image .product-price {
    color: var(--card-status-accent, #b45309) !important;
    font-weight: 850;
  }

  .product-card:hover,
  .product-card:active {
    border: none !important;
    outline: none !important;
    border-color: transparent !important;
  }

  [data-theme='light'] .product-card {
    border: none !important;
  }

  [data-theme='light'] .product-card.has-product-image {
    border: none !important;
    box-shadow: 0 14px 24px -8px rgba(15, 23, 42, 0.28), 0 5px 10px rgba(15, 23, 42, 0.16) !important;
  }

  .product-card:hover {
    transform: none;
    filter: none;
    box-shadow: 0 0 0 2px var(--card-status-accent, var(--accent-color)), 0 14px 24px -8px rgba(0, 0, 0, 0.42), 0 5px 10px rgba(0, 0, 0, 0.24) !important;
  }

  [data-theme='light'] .product-card:hover {
    box-shadow: 0 0 0 2px var(--card-status-accent, var(--accent-color)), 0 14px 24px -8px rgba(15, 23, 42, 0.28), 0 5px 10px rgba(15, 23, 42, 0.16) !important;
  }

  .product-card:active {
    transform: perspective(700px) rotateX(2deg) rotateY(-1deg) translateY(2px) scale(0.97);
    box-shadow: 0 4px 8px rgba(15, 23, 42, 0.22) !important;
  }

  .product-card .product-name {
    font-size: 12.5px;
    line-height: 1.25;
    margin-bottom: 2px;
    flex-shrink: 0;
  }

  .product-card.has-product-image .product-name {
    width: 100%;
    max-width: 100%;
    padding: 0;
    color: #ffffff !important;
    font-weight: 750;
    font-size: 12.5px;
    line-height: 1.25;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95), 0 0 8px rgba(0, 0, 0, 0.75);
  }

  .product-card .product-category {
    font-size: 9.5px;
    padding: 1.5px 5px;
    margin-bottom: 3px;
    flex-shrink: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    border: none !important;
  }

  .product-card.has-product-image .product-category {
    max-width: 100%;
    padding: 0;
    color: #ffffff !important;
    font-weight: 700;
    font-size: 9.5px;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95), 0 0 7px rgba(0, 0, 0, 0.8);
  }

  [data-theme='light'] .product-card .product-category {
    border: none !important;
  }

  .product-card-body {
    gap: 6px;
  }

  .product-card.has-product-image .product-stock {
    padding: 2px 0;
    font-size: 11px;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95), 0 0 7px rgba(0, 0, 0, 0.8);
  }

  .product-card.has-product-image .product-price {
    padding: 2px 0;
    color: var(--card-status-accent, #ffb14a) !important;
    font-size: 16px;
    line-height: 1.15;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.98), 0 0 8px rgba(0, 0, 0, 0.85);
  }

  .product-card.has-product-image.out-of-stock {
    opacity: 1;
    filter: none;
  }

  .product-card.has-product-image.out-of-stock .real-product-img {
    filter: grayscale(100%) brightness(0.82);
  }

  .product-image-small {
    width: 58px;
    height: 58px;
    flex-basis: 58px;
    border: none !important;
    outline: none !important;
    box-shadow: none !important;
  }

  .product-card.no-image .product-image-small {
    width: 48px;
    height: 48px;
    flex-basis: 48px;
    border-radius: 8px;
  }

  .product-card.no-image .fallback-icon {
    width: 24px;
    height: 24px;
  }

  .product-card:hover .product-image-small {
    transform: none;
    border: none !important;
    border-color: transparent !important;
    box-shadow: none !important;
  }

  [data-theme='light'] .product-image-small {
    border: none !important;
  }

  .product-stock,
  .product-stock.in-stock,
  .product-stock.low,
  .product-stock.out {
    border: none !important;
    outline: none !important;
  }

  .fallback-icon {
    width: 36px;
    height: 36px;
  }

  .product-card:hover .fallback-icon {
    transform: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .product-card {
      transition: none;
    }

    .product-card:active {
      transform: none;
    }
  }
}
/* Keep stock and price badges crisp above brighter dark-mode photos. */
.product-card.has-product-image .product-stock {
  width: fit-content;
  max-width: 100%;
  padding: 3px 6px;
  border: 1px solid transparent;
  border-radius: 999px;
  font-weight: 750;
  text-shadow: none;
  box-shadow: 0 1px 5px rgba(0, 0, 0, 0.2);
}

.product-card.has-product-image .product-stock.in-stock {
  color: #6ee7b7;
  background: rgba(6, 78, 59, 0.88);
  border-color: rgba(52, 211, 153, 0.58);
}

.product-card.has-product-image .product-stock.low {
  color: #fcd34d;
  background: rgba(120, 53, 15, 0.9);
  border-color: rgba(251, 191, 36, 0.62);
}

.product-card.has-product-image .product-stock.out {
  color: #fca5a5;
  background: rgba(127, 29, 29, 0.9);
  border-color: rgba(248, 113, 113, 0.62);
}

.product-card.has-product-image .product-price {
  width: fit-content;
  max-width: 100%;
  padding: 2px 6px;
  border: 1px solid rgba(148, 163, 184, 0.34);
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.84);
  color: var(--card-status-accent, #fbbf24) !important;
  text-shadow: none;
  box-shadow: 0 1px 5px rgba(0, 0, 0, 0.2);
}

[data-theme='light'] .product-card.has-product-image .product-stock.in-stock,
[data-theme='light'] .product-card.has-product-image.in-stock .product-price { color: #059669 !important; }
[data-theme='light'] .product-card.has-product-image .product-stock.low,
[data-theme='light'] .product-card.has-product-image.low-stock .product-price { color: #b45309 !important; }
[data-theme='light'] .product-card.has-product-image .product-stock.out,
[data-theme='light'] .product-card.has-product-image.out-of-stock .product-price { color: #dc2626 !important; }

[data-theme='light'] .product-card.has-product-image .product-stock.in-stock {
  color: #ffffff !important;
  background: #047857 !important;
  border-color: #047857 !important;
}

[data-theme='light'] .product-card.has-product-image .product-stock.low {
  color: #ffffff !important;
  background: #b45309 !important;
  border-color: #b45309 !important;
}

[data-theme='light'] .product-card.has-product-image .product-stock.out {
  color: #ffffff !important;
  background: #b91c1c !important;
  border-color: #b91c1c !important;
}

</style>
