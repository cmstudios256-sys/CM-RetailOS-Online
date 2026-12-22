import type { Product, Sale, SaleItem } from './api'

export type GuestStockMovement = {
  id: string
  productId: number
  quantityDelta: number
  reason: string
  saleId?: string
  createdAt: string
}

export type GuestSettings = {
  shopName: string
  currency: string
  address: string
  phone: string
  receiptHeader: string
  receiptFooter: string
  receiptShowPhone: boolean
  preferences: Record<string, unknown>
}

export type GuestBundle = {
  schemaVersion: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13
  guestDeviceId: string
  idempotencyKey: string
  products: Product[]
  categories: string[]
  sales: Sale[]
  stockMovements: GuestStockMovement[]
  settings: GuestSettings
}

type GuestMember = {
  id: string
  fullName: string
  email: string
  role: string
  active: boolean
  createdAt: string
  permissions: string[]
}

type GuestState = GuestBundle & {
  demoData?: boolean
  seedPurgeVersion?: number
  onlineSeedVersion?: number
  members: GuestMember[]
  auditLogs: { id: string; user: string; action: string; details: string; level: string; timestamp: string }[]
}

const SEED_PURGE_VERSION = 3
const DEVICE_KEY = 'cm_retailos_guest_device_v1'
const STORE_KEY = 'cm_retailos_guest_data_v2'
const OLD_STORE_KEY = 'cm_retailos_guest_data_v1'
const LOCAL_PREFS_KEY = 'cm_retailos_online_settings_prefs_v1'
const AUTH_USER_KEY = 'cm_retailos_auth_user_v1'
const SWR_CACHE_PREFIX = 'cm_retailos_swr_v1:'

const LEGACY_DEMO_PRODUCTS = new Map([
  ['FTW-SNK-001', 'Classic Red Sneakers'],
  ['FTW-CNV-002', 'White Canvas Low-Tops'],
  ['FTW-OXF-003', 'Leather Oxford Dress Shoes'],
  ['ELC-HDP-004', 'Studio Wireless Headphones'],
  ['ELC-CAM-005', 'Instant Film Camera'],
  ['ELC-SPK-006', 'Bluetooth Speaker Mini'],
  ['ELC-EAR-007', 'True Wireless Earbuds'],
  ['ELC-CBL-008', 'USB-C Fast Charging Cable'],
  ['ELC-ADP-009', '20W USB-C Power Adapter'],
  ['ELC-PWR-010', '20000mAh Power Bank'],
  ['ACC-BTL-011', 'Everyday Water Bottle'],
  ['ACC-WCH-012', 'Minimalist Wristwatch'],
  ['ACC-SUN-013', 'Polarized Sunglasses'],
  ['ACC-BPK-014', 'Classic Canvas Backpack'],
  ['ACC-WLT-015', 'Genuine Leather Bi-fold Wallet'],
  ['GRO-COF-016', 'Medium Roast Coffee Beans 500g'],
  ['GRO-SUG-017', 'Pure Granulated Sugar 1kg'],
  ['GRO-RIC-018', 'Premium Long Grain Rice 2kg'],
  ['GRO-OIL-019', 'Pure Vegetable Cooking Oil 1L'],
  ['GRO-MAZ-020', 'Fortified Maize Flour 2kg'],
  ['GRO-BRD-021', 'Sliced Whole Wheat Bread 800g'],
  ['GRO-EGG-022', 'Fresh Farm Egg Tray (30 pcs)'],
  ['GRO-MLK-023', 'Full Cream Milk Powder 400g'],
  ['GRO-SLT-024', 'Iodized Table Salt 1kg'],
  ['GRO-TEA-025', 'Organic Black Tea Leaves 250g'],
  ['GRO-TOM-026', 'Tomato Puree & Paste 400g'],
  ['GRO-BEN-027', 'Dry Red Haricot Beans 1kg'],
  ['GRO-GNT-028', 'Roasted Groundnuts 500g'],
  ['GRO-HNY-029', 'Pure Blossom Honey 500g'],
  ['GRO-OAT-030', 'Rolled Oats Cereal 1kg'],
  ['BEV-WTR-031', 'Sparkling Mineral Water 500ml'],
  ['BEV-COL-032', 'Cola Carbonated Soft Drink 500ml'],
  ['BEV-ORN-033', 'Orange Citrus Soda 500ml'],
  ['BEV-PSN-034', 'Fresh Passion Fruit Juice 1L'],
  ['BEV-MNG-035', 'Mango Nectar Juice 500ml'],
  ['BEV-ENG-036', 'Premium Energy Drink 400ml'],
  ['BEV-MLK-037', 'Fresh Pasteurized Milk 500ml'],
  ['BEV-YGH-038', 'Strawberry Drinking Yoghurt 500ml'],
  ['SNK-POT-039', 'Salted Potato Crisps 120g'],
  ['SNK-CHK-040', 'Cheddar Cheese Crackers 150g'],
  ['SNK-CHB-041', 'Dark Chocolate Bar 100g'],
  ['SNK-CKI-042', 'Butter Shortbread Cookies 200g'],
  ['SNK-POP-043', 'Sweet Caramel Popcorn 100g'],
  ['PER-TPS-044', 'Herbal Toothpaste 100ml'],
  ['PER-TBR-045', 'Soft Bristle Toothbrush 2-Pack'],
  ['PER-SOP-046', 'Antibacterial Body Soap 150g'],
  ['PER-LTN-047', 'Nourishing Cocoa Body Lotion 400ml'],
  ['HOU-DET-048', 'Bio Laundry Detergent Powder 1kg'],
  ['HOU-DSH-049', 'Lemon Antibacterial Dish Soap 500ml'],
  ['HOU-FLR-050', 'Multi-Surface Floor Cleaner 1L'],
])
const LEGACY_DEMO_SALE_PATTERN = /^SALE-0(?:0[1-9]|[1-4]\d|50)$/
function clearLocalSwrCache(): void {
  if (typeof localStorage === 'undefined') return
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && key.startsWith(SWR_CACHE_PREFIX)) keys.push(key)
    }
    for (const key of keys) localStorage.removeItem(key)
  } catch {
    // ignore storage errors
  }
}

function readExistingPreferences(): Record<string, unknown> {
  const raw = localStorage.getItem(LOCAL_PREFS_KEY)
  if (!raw) return {}
  const parsed: unknown = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Saved settings could not be read. Correct or clear this browser’s CM RetailOS preferences and reload.')
  }
  return parsed as Record<string, unknown>
}

function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  return [...bytes].map((byte, index) => {
    const value = byte.toString(16).padStart(2, '0')
    return [4, 6, 8, 10].includes(index) ? `-${value}` : value
  }).join('')
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

function pureSha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input)
  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]
  const h = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]
  const bitLen = bytes.length * 8
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64
  const padded = new Uint8Array(paddedLen)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false)
  view.setUint32(paddedLen - 4, bitLen >>> 0, false)
  const w = new Uint32Array(64)
  const rotr = (value: number, shift: number) => (value >>> shift) | (value << (32 - shift))
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (hh + S1 + ch + k[i] + w[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0
      hh = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    h[0] = (h[0] + a) >>> 0
    h[1] = (h[1] + b) >>> 0
    h[2] = (h[2] + c) >>> 0
    h[3] = (h[3] + d) >>> 0
    h[4] = (h[4] + e) >>> 0
    h[5] = (h[5] + f) >>> 0
    h[6] = (h[6] + g) >>> 0
    h[7] = (h[7] + hh) >>> 0
  }
  return h.map(value => value.toString(16).padStart(8, '0')).join('')
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
    return bytesToHex(new Uint8Array(digest))
  }
  return pureSha256Hex(input)
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

async function hashLocalPassword(password: string): Promise<string> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16))
  const saltHex = bytesToHex(saltBytes)
  const digestHex = await sha256Hex(`${saltHex}:${password}`)
  return `sha256$${saltHex}$${digestHex}`
}

async function verifyLocalPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$')
  if (parts.length !== 3 || parts[0] !== 'sha256' || !parts[1] || !parts[2]) return false
  const digestHex = await sha256Hex(`${parts[1]}:${password}`)
  return constantTimeEqual(digestHex, parts[2])
}

function readLocalAuthUser(): { id?: string; shopId?: string; fullName?: string; role?: string } | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(AUTH_USER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { id?: string; shopId?: string; fullName?: string; role?: string }
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function currentLocalActorName(state: GuestState): string {
  const authUser = readLocalAuthUser()
  if (authUser?.shopId === 'guest-device' && typeof authUser.fullName === 'string' && authUser.fullName.trim()) {
    return authUser.fullName.trim()
  }
  return String(state.settings.preferences?.ownerName || 'Shop Owner')
}

export function getGuestDeviceId(): string {
  let deviceId = localStorage.getItem(DEVICE_KEY)
  if (!deviceId) {
    deviceId = uuid()
    localStorage.setItem(DEVICE_KEY, deviceId)
  }
  return deviceId
}

function createEmptyState(): GuestState {
  const existingPrefs = readExistingPreferences()
  return {
    schemaVersion: 13,
    guestDeviceId: getGuestDeviceId(),
    idempotencyKey: uuid(),
    demoData: false,
    seedPurgeVersion: SEED_PURGE_VERSION,
    products: [],
    categories: [],
    sales: [],
    stockMovements: [],
    settings: {
      shopName: (existingPrefs.shopName as string) || 'My Shop',
      currency: (existingPrefs.currency as string) || 'UGX',
      address: '',
      phone: '',
      receiptHeader: '',
      receiptFooter: 'Thank you for shopping with us!',
      receiptShowPhone: true,
      preferences: {
        receiptsSettings: {
          paperWidth: '80mm',
          autoPrint: true,
          showLogo: true,
          showCashier: true,
        },
        applicationSettings: {
          barcodeBeep: true,
          showPosImages: true,
          hideOutOfStock: false,
        },
        ...existingPrefs,
      },
    },
    members: [],
    auditLogs: [],
  }
}

function purgeSeedData(state: GuestState): void {
  const seededProductIds = new Set(
    state.products
      .filter(product => {
        const sku = String(product.sku ?? '').trim().toUpperCase()
        const name = String(product.name ?? '').trim()
        return sku.startsWith('CM-DEMO-') || sku.startsWith('DEMO-') || LEGACY_DEMO_PRODUCTS.get(sku) === name
      })
      .map(product => product.id),
  )
  const customProducts = state.products.filter(product => !seededProductIds.has(product.id))
  state.products = customProducts
  state.sales = state.sales.filter(sale => {
    const id = String(sale.id ?? '')
    return !id.startsWith('DEMO-')
      && !LEGACY_DEMO_SALE_PATTERN.test(id)
      && !(Array.isArray(sale.items) && sale.items.some(item => seededProductIds.has(item.productId)))
  })
  state.stockMovements = Array.isArray(state.stockMovements)
    ? state.stockMovements.filter(movement => !seededProductIds.has(movement.productId))
    : []
  state.demoData = false
  state.seedPurgeVersion = SEED_PURGE_VERSION
  delete state.onlineSeedVersion
  state.schemaVersion = 13
  clearLocalSwrCache()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function migrateLegacyGuestState(raw: string): GuestState {
  let legacy: unknown
  try {
    legacy = JSON.parse(raw)
  } catch {
    throw new Error('Legacy guest data could not be read and has been left unchanged.')
  }
  if (!isRecord(legacy) || !Array.isArray(legacy.products) || !Array.isArray(legacy.sales)) {
    throw new Error('Legacy guest data is incomplete and has been left unchanged.')
  }

  const legacyDeviceId = typeof legacy.guestDeviceId === 'string' ? legacy.guestDeviceId : ''
  if (!localStorage.getItem(DEVICE_KEY) && legacyDeviceId) {
    localStorage.setItem(DEVICE_KEY, legacyDeviceId)
  }
  const defaults = createEmptyState()
  const legacySettings = isRecord(legacy.settings) ? legacy.settings : {}
  const legacyPreferences = isRecord(legacySettings.preferences) ? legacySettings.preferences : {}

  return {
    ...defaults,
    schemaVersion: 13,
    guestDeviceId: getGuestDeviceId(),
    idempotencyKey: typeof legacy.idempotencyKey === 'string' && legacy.idempotencyKey
      ? legacy.idempotencyKey
      : uuid(),
    products: legacy.products as Product[],
    categories: Array.isArray(legacy.categories) ? legacy.categories as string[] : [],
    sales: legacy.sales as Sale[],
    stockMovements: Array.isArray(legacy.stockMovements)
      ? legacy.stockMovements as GuestStockMovement[]
      : [],
    settings: {
      shopName: typeof legacySettings.shopName === 'string' ? legacySettings.shopName : defaults.settings.shopName,
      currency: typeof legacySettings.currency === 'string' ? legacySettings.currency : defaults.settings.currency,
      address: typeof legacySettings.address === 'string' ? legacySettings.address : defaults.settings.address,
      phone: typeof legacySettings.phone === 'string' ? legacySettings.phone : defaults.settings.phone,
      receiptHeader: typeof legacySettings.receiptHeader === 'string' ? legacySettings.receiptHeader : defaults.settings.receiptHeader,
      receiptFooter: typeof legacySettings.receiptFooter === 'string' ? legacySettings.receiptFooter : defaults.settings.receiptFooter,
      receiptShowPhone: typeof legacySettings.receiptShowPhone === 'boolean'
        ? legacySettings.receiptShowPhone
        : defaults.settings.receiptShowPhone,
      preferences: { ...defaults.settings.preferences, ...legacyPreferences },
    },
    demoData: typeof legacy.demoData === 'boolean' ? legacy.demoData : undefined,
    seedPurgeVersion: typeof legacy.seedPurgeVersion === 'number' ? legacy.seedPurgeVersion : 0,
    onlineSeedVersion: typeof legacy.onlineSeedVersion === 'number' ? legacy.onlineSeedVersion : undefined,
    members: Array.isArray(legacy.members) ? legacy.members as GuestMember[] : [],
    auditLogs: Array.isArray(legacy.auditLogs) ? legacy.auditLogs as GuestState['auditLogs'] : [],
  }
}

function readState(): GuestState {
  let raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : null
  if (!raw && typeof localStorage !== 'undefined') {
    const legacyRaw = localStorage.getItem(OLD_STORE_KEY)
    if (legacyRaw) {
      const migrated = migrateLegacyGuestState(legacyRaw)
      writeState(migrated)
      localStorage.removeItem(OLD_STORE_KEY)
      raw = localStorage.getItem(STORE_KEY)
    }
  }
  if (!raw) {
    const state = createEmptyState()
    writeState(state)
    return state
  }
  let state: GuestState
  try {
    state = JSON.parse(raw) as GuestState
  } catch {
    throw new Error('Guest workspace data could not be read and has been left unchanged.')
  }
  if (state.guestDeviceId !== getGuestDeviceId()
    || !Array.isArray(state.products)
    || !Array.isArray(state.sales)
    || !Array.isArray(state.categories)) {
    throw new Error('Guest workspace data is incomplete or belongs to another device; it has been left unchanged.')
  }
  let dirty = false
  if (!Array.isArray(state.auditLogs)) {
    state.auditLogs = []
    dirty = true
  }
  if (!Array.isArray(state.members)) {
    state.members = []
    dirty = true
  }
  if ((state.seedPurgeVersion ?? 0) < SEED_PURGE_VERSION) {
    purgeSeedData(state)
    dirty = true
  } else {
    if (!state.schemaVersion || state.schemaVersion < 13) {
      state.schemaVersion = 13
      dirty = true
    }
  }
  if (dirty) {
    writeState(state)
  }
  return state
}

function writeState(state: GuestState): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state))
  } catch {
    throw new Error('Your browser could not save guest data. Free up browser storage and try again.')
  }
}

function record(state: GuestState, action: string, details: string): void {
  state.auditLogs.unshift({
    id: uuid(),
    user: currentLocalActorName(state),
    action,
    details,
    level: 'AUDIT',
    timestamp: new Date().toISOString(),
  })
  state.auditLogs = state.auditLogs.slice(0, 500)
}

function productsFor(state: GuestState, url: URL): Product[] {
  const query = (url.searchParams.get('q') ?? '').toLocaleLowerCase()
  return state.products
    .filter(product => (product as Product & { active?: boolean }).active !== false)
    .filter(product => !query || [product.name, product.sku, product.barcode, product.category].some(value => value.toLocaleLowerCase().includes(query)))
}

function resolvePeriodBounds(period: string, explicitDate?: string) {
  const now = new Date()
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)

  let start: Date
  let end: Date
  let previousStart: Date
  let previousEnd: Date

  if (explicitDate) {
    const parts = explicitDate.split('-').map(Number)
    start = new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0)
    end = new Date(start)
    end.setDate(end.getDate() + 1)
    previousStart = new Date(start)
    previousStart.setDate(previousStart.getDate() - 1)
    previousEnd = new Date(start)
  } else if (period === 'Weekly') {
    const daysSinceMonday = (day.getDay() + 6) % 7
    start = new Date(day)
    start.setDate(start.getDate() - daysSinceMonday)
    end = new Date(start)
    end.setDate(end.getDate() + 7)
    previousStart = new Date(start)
    previousStart.setDate(previousStart.getDate() - 7)
    previousEnd = new Date(start)
  } else if (period === 'Monthly') {
    start = new Date(day.getFullYear(), day.getMonth(), 1, 0, 0, 0, 0)
    end = new Date(day.getFullYear(), day.getMonth() + 1, 1, 0, 0, 0, 0)
    previousStart = new Date(day.getFullYear(), day.getMonth() - 1, 1, 0, 0, 0, 0)
    previousEnd = new Date(start)
  } else {
    start = new Date(day)
    end = new Date(start)
    end.setDate(end.getDate() + 1)
    previousStart = new Date(start)
    previousStart.setDate(previousStart.getDate() - 1)
    previousEnd = new Date(start)
  }

  return { now, start, end, previousStart, previousEnd }
}

function dashboardFor(state: GuestState, url: URL) {
  const period = url.searchParams.get('period') ?? 'Daily'
  const reportDate = url.searchParams.get('reportDate')?.trim()
  const topDate = url.searchParams.get('date')?.trim()
  const { now, start, end, previousStart, previousEnd } = resolvePeriodBounds(period, reportDate)

  const selected = state.sales.filter(sale => {
    const completed = new Date(sale.completedAt)
    return completed >= start && completed < end
  })
  const previousSales = state.sales.filter(sale => {
    const completed = new Date(sale.completedAt)
    return completed >= previousStart && completed < previousEnd
  })
  const revenue = (sales: Sale[]) => sales.reduce((sum, sale) => sum + sale.total, 0)
  const profit = (sales: Sale[]) => sales.reduce((sum, sale) => sum + sale.items.reduce((lineSum, item) => lineSum + item.lineTotal - item.quantity * item.unitCost, 0) - sale.discount, 0)

  const chartPeriod = reportDate ? 'Daily' : period
  const chart: { label: string; sales: number; profit: number }[] = (() => {
    if (chartPeriod === 'Weekly') {
      const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      return labels.map(label => ({ label, sales: 0, profit: 0 }))
    }
    if (chartPeriod === 'Monthly') {
      return Array.from({ length: 4 }, (_, i) => ({ label: `Week ${i + 1}`, sales: 0, profit: 0 }))
    }
    // Daily: 24 points starting at 6am (6am to 5am), matching mother app and retail.go
    return Array.from({ length: 24 }, (_, i) => {
      const hour = (i + 6) % 24
      const displayHour = hour % 12 === 0 ? 12 : hour % 12
      const meridiem = hour >= 12 ? 'pm' : 'am'
      return { label: `${displayHour}${meridiem}`, sales: 0, profit: 0 }
    })
  })()

  for (const sale of selected) {
    const completed = new Date(sale.completedAt)
    let index: number
    if (chartPeriod === 'Weekly') {
      index = (completed.getDay() + 6) % 7
    } else if (chartPeriod === 'Monthly') {
      index = Math.floor((completed.getDate() - 1) / 7)
      if (index > 3) index = 3
    } else {
      index = (completed.getHours() - 6 + 24) % 24
    }

    const saleProfit = sale.items.reduce((sum, item) => sum + item.lineTotal - item.quantity * item.unitCost, 0) - sale.discount
    if (index >= 0 && index < chart.length) {
      chart[index].sales += sale.total
      chart[index].profit += saleProfit
    }
  }

  const topTargetSales = (topDate && topDate !== reportDate)
    ? state.sales.filter(sale => {
        const completed = new Date(sale.completedAt)
        const parts = topDate.split('-').map(Number)
        const tStart = new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0)
        const tEnd = new Date(tStart)
        tEnd.setDate(tEnd.getDate() + 1)
        return completed >= tStart && completed < tEnd
      })
    : selected

  const productTotals = new Map<number, { name: string; quantitySold: number; revenue: number }>()
  const categoryTotals = new Map<string, number>()
  for (const sale of topTargetSales) {
    for (const item of sale.items) {
      const current = productTotals.get(item.productId) ?? { name: item.productName, quantitySold: 0, revenue: 0 }
      current.quantitySold += item.quantity
      current.revenue += item.lineTotal
      productTotals.set(item.productId, current)

      const prod = productById(state, item.productId)
      const cat = prod?.category?.trim() || 'General'
      const itemProfit = item.lineTotal - item.quantity * item.unitCost - (sale.subtotal > 0 ? (sale.discount * item.lineTotal) / sale.subtotal : 0)
      categoryTotals.set(cat, (categoryTotals.get(cat) ?? 0) + itemProfit)
    }
  }
  const todayStart = new Date(now)
  todayStart.setHours(0, 0, 0, 0)
  const todayEnd = new Date(todayStart)
  todayEnd.setDate(todayEnd.getDate() + 1)
  const todaySales = state.sales.filter(sale => {
    const completed = new Date(sale.completedAt)
    return completed >= todayStart && completed < todayEnd
  })
  const activeProducts = productsFor(state, url)
  return {
    productCount: activeProducts.length,
    lowStockCount: activeProducts.filter(product => product.quantity <= product.minStock).length,
    inventoryValue: activeProducts.reduce((sum, product) => sum + product.costPrice * product.quantity, 0),
    todaySales: todaySales.length,
    todayRevenue: revenue(todaySales),
    currency: state.settings.currency,
    revenue: revenue(selected),
    profit: profit(selected),
    previousRevenue: revenue(previousSales),
    previousProfit: profit(previousSales),
    orderCount: selected.length,
    previousOrders: previousSales.length,
    unitsSold: selected.reduce((sum, sale) => sum + sale.items.reduce((itemSum, item) => itemSum + item.quantity, 0), 0),
    chart,
    topProducts: [...productTotals.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 15),
    profitByCategory: [...categoryTotals.entries()]
      .map(([name, value]) => ({ name, value: Math.max(0, Math.round(value)) }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6),
  }
}

function productById(state: GuestState, id: number): Product | undefined {
  return state.products.find(product => product.id === id && (product as Product & { active?: boolean }).active !== false)
}

function updateProductStock(state: GuestState, id: number, delta: number, reason: string, saleId?: string): Product {
  const product = productById(state, id)
  if (!product) throw new Error('That product is no longer available.')
  if (!Number.isFinite(delta) || delta === 0 || product.quantity + delta < 0) throw new Error('Stock cannot be adjusted below zero.')
  product.quantity = Math.round((product.quantity + delta) * 1000) / 1000
  state.stockMovements.push({
    id: uuid(),
    productId: id,
    quantityDelta: delta,
    reason,
    saleId,
    createdAt: new Date().toISOString(),
  })
  return product
}

function businessIntelligenceFor(state: GuestState, url: URL) {
  const period = url.searchParams.get('period') ?? 'Daily'
  const explicitDate = url.searchParams.get('date')?.trim()
  const { start, end } = resolvePeriodBounds(period, explicitDate)

  const selectedSales = state.sales.filter(sale => {
    const completed = new Date(sale.completedAt)
    return completed >= start && completed < end
  })

  const peakSalesHours = Array.from({ length: 12 }, () => 0)
  const profits = new Map<string, number>()
  const pairs = new Map<string, number>()
  for (const sale of selectedSales) {
    const hour = new Date(sale.completedAt).getHours()
    const hourWindow = Math.floor(((hour - 6 + 24) % 24) / 2)
    peakSalesHours[hourWindow]++
    for (const item of sale.items) {
      const discountShare = sale.subtotal > 0 ? (sale.discount * item.lineTotal) / sale.subtotal : 0
      profits.set(item.productName, (profits.get(item.productName) ?? 0) + item.lineTotal - item.quantity * item.unitCost - discountShare)
    }
    const names = [...new Set(sale.items.map(item => item.productName))].sort()
    for (let first = 0; first < names.length; first++) {
      for (let second = first + 1; second < names.length; second++) {
        const key = `${names[first]}\u0000${names[second]}`
        pairs.set(key, (pairs.get(key) ?? 0) + 1)
      }
    }
  }
  return {
    period,
    peakSalesHours,
    mostProfitableProducts: [...profits].map(([name, profit]) => ({ name, profit })).sort((a, b) => b.profit - a.profit).slice(0, 10),
    marketBasket: [...pairs].map(([key, frequency]) => ({ pair: key.split('\u0000') as [string, string], frequency })).sort((a, b) => b.frequency - a.frequency).slice(0, 10),
  }
}

export async function guestApiRequest<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const url = new URL(path, window.location.origin)
  const method = (options.method ?? (options.body === undefined ? 'GET' : 'POST')).toUpperCase()
  const body = (options.body ?? {}) as Record<string, unknown>
  const state = readState()
  const fail = (message: string): never => { throw new Error(message) }

  if (url.pathname.endsWith('/public/workspace')) {
    return {
      shopName: state.settings.shopName || 'My Shop',
      currency: state.settings.currency || 'UGX',
      ownerName: (state.settings.preferences?.ownerName as string) || 'Shop Owner',
      demo: false,
    } as T
  }
  if (url.pathname.endsWith('/demo/populate')) fail('Demo sample data is no longer available.')
  if (url.pathname.endsWith('/public/dashboard') || url.pathname.endsWith('/dashboard')) return dashboardFor(state, url) as T
  if (url.pathname.endsWith('/public/products') || url.pathname.endsWith('/products') && method === 'GET') {
    return { products: productsFor(state, url) } as T
  }
  if (url.pathname.endsWith('/categories') && method === 'GET') {
    const names = new Set(state.categories)
    for (const product of productsFor(state, url)) if (product.category) names.add(product.category)
    return { categories: [...names].sort((a, b) => a.localeCompare(b)) } as T
  }
  if (url.pathname.endsWith('/categories') && method === 'POST') {
    const name = String(body.name ?? '').trim()
    if (!name || name.length > 80) fail('Category names must be between 1 and 80 characters.')
    if (state.categories.some(category => category.toLocaleLowerCase() === name.toLocaleLowerCase())) fail('That category already exists in this shop.')
    state.categories.push(name)
    record(state, 'Category added', name)
    writeState(state)
    return { name } as T
  }
  if (url.pathname.endsWith('/categories') && method === 'PUT') {
    const oldName = String(body.oldName ?? '').trim()
    const name = String(body.name ?? '').trim()
    if (!oldName || !name || name.length > 80) fail('Category names must be between 1 and 80 characters.')
    state.categories = state.categories.filter(category => category.toLocaleLowerCase() !== oldName.toLocaleLowerCase())
    if (!state.categories.some(category => category.toLocaleLowerCase() === name.toLocaleLowerCase())) state.categories.push(name)
    for (const product of state.products) if (product.category.toLocaleLowerCase() === oldName.toLocaleLowerCase()) product.category = name
    record(state, 'Category renamed', `${oldName} → ${name}`)
    writeState(state)
    return { name } as T
  }
  if (url.pathname.endsWith('/categories') && method === 'DELETE') {
    const name = String(body.name ?? '').trim()
    state.categories = state.categories.filter(category => category.toLocaleLowerCase() !== name.toLocaleLowerCase())
    for (const product of state.products) if (product.category.toLocaleLowerCase() === name.toLocaleLowerCase()) product.category = ''
    record(state, 'Category deleted', name)
    writeState(state)
    return undefined as T
  }
  if (url.pathname === '/products' && method === 'POST') {
    const input = body as unknown as Omit<Product, 'id'>
    if (!String(input.name ?? '').trim() || !Number.isFinite(Number(input.sellingPrice)) || Number(input.sellingPrice) <= 0) fail('Enter a product name and a valid selling price.')
    const product: Product = {
      id: Math.max(0, ...state.products.map(item => item.id)) + 1,
      sku: String(input.sku ?? ''),
      name: String(input.name).trim(),
      category: String(input.category ?? ''),
      barcode: String(input.barcode ?? ''),
      unit: String(input.unit || 'piece'),
      sellingPrice: Number(input.sellingPrice),
      costPrice: Number(input.costPrice ?? 0),
      quantity: Number(input.quantity ?? 0),
      minStock: Number(input.minStock ?? 0),
      image: String(input.image ?? ''),
    }
    state.products.push(product)
    state.categories = [...new Set([...state.categories, product.category].filter(Boolean))]
    if (product.quantity > 0) state.stockMovements.push({ id: uuid(), productId: product.id, quantityDelta: product.quantity, reason: 'Opening stock', createdAt: new Date().toISOString() })
    record(state, 'Product added', product.name)
    writeState(state)
    return { product } as T
  }
  const productMatch = url.pathname.match(/^\/products\/(\d+)(?:\/(stock-adjustments|archive))?$/)
  if (productMatch) {
    const id = Number(productMatch[1])
    const action = productMatch[2]
    if (action === 'archive' && method === 'POST') {
      const product = productById(state, id)
      if (!product) throw new Error('That product is no longer available.')
      product.active = false
      record(state, 'Product archived', product.name)
      writeState(state)
      return undefined as T
    }
    if (action === 'stock-adjustments' && method === 'POST') {
      const product = updateProductStock(state, id, Number(body.delta), String(body.reason ?? '').trim())
      record(state, 'Stock adjusted', product.name)
      writeState(state)
      return { product } as T
    }
    if (!action && method === 'PUT') {
      const current = productById(state, id)
      if (!current) throw new Error('That product is no longer available.')
      const currentQuantity = current.quantity
      Object.assign(current, body, { id, quantity: currentQuantity })
      const updated = current as Product
      state.categories = [...new Set([...state.categories, updated.category].filter(Boolean))]
      record(state, 'Product updated', updated.name)
      writeState(state)
      return { product: updated } as T
    }
  }
  if (url.pathname.endsWith('/sales') && method === 'GET') {
    return { sales: [...state.sales].sort((a, b) => b.completedAt.localeCompare(a.completedAt)) } as T
  }
  if (url.pathname.endsWith('/sales/checkout') && method === 'POST') {
    const requestItems = Array.isArray(body.items) ? body.items as { productId: number; quantity: number }[] : []
    if (!requestItems.length) fail('A sale must contain at least one product.')
    const items: SaleItem[] = requestItems.map(line => {
      const product = productById(state, Number(line.productId))
      const quantity = Number(line.quantity)
      if (!product) throw new Error('A product is unavailable or has insufficient stock.')
      if (!Number.isFinite(quantity) || quantity <= 0 || product.quantity < quantity) {
        throw new Error('A product is unavailable or has insufficient stock.')
      }
      return {
        productId: product.id,
        productName: product.name,
        quantity,
        unitPrice: product.sellingPrice,
        unitCost: product.costPrice,
        lineTotal: Math.round(product.sellingPrice * quantity * 100) / 100,
      }
    })
    const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0)
    const discount = Number(body.discount ?? 0)
    if (!Number.isFinite(discount) || discount < 0 || discount > subtotal) fail('Discount must be between zero and the sale subtotal.')
    const activeUser = readLocalAuthUser()
    const activeRole = String(activeUser?.role ?? '').toLowerCase()
    const appSettings = state.settings.preferences?.applicationSettings as Record<string, unknown> | undefined
    if (discount > 0 && activeRole !== 'owner' && activeRole !== 'manager') {
      if (activeRole !== 'cashier') fail('Only an owner or manager can apply a discount.')
      if (appSettings?.requirePinForDiscounts === true) {
        const configuredPIN = String(appSettings.discountPin ?? '')
        const suppliedPIN = String(body.discountSupervisorPin ?? '')
        if (configuredPIN.length !== 4 || suppliedPIN.length !== 4 || configuredPIN !== suppliedPIN) {
          fail('A valid supervisor PIN is required to apply this discount.')
        }
      }
    }
    const sale: Sale = {
      id: uuid(),
      cashierName: currentLocalActorName(state),
      customerName: String(body.customerName ?? ''),
      subtotal,
      discount,
      total: Math.round((subtotal - discount) * 100) / 100,
      paymentMethod: (['cash', 'mobile_money', 'card'].includes(String(body.paymentMethod)) ? body.paymentMethod : 'cash') as Sale['paymentMethod'],
      completedAt: new Date().toISOString(),
      items,
    }
    for (const item of items) updateProductStock(state, item.productId, -item.quantity, `Sale ${sale.id}`, sale.id)
    state.sales.push(sale)
    record(state, 'Sale completed', sale.id)
    writeState(state)
    return { sale } as T
  }
  if (url.pathname.endsWith('/settings') && method === 'GET') {
    const { preferences: _preferences, ...settings } = state.settings
    return { settings } as T
  }
  if (url.pathname.endsWith('/settings') && method === 'PUT') {
    state.settings = { ...state.settings, ...body } as GuestSettings
    record(state, 'Shop settings updated', state.settings.shopName)
    writeState(state)
    return { settings: Object.fromEntries(Object.entries(state.settings).filter(([key]) => key !== 'preferences')) } as T
  }
  if (url.pathname.endsWith('/settings/logo') && method === 'PUT') {
    const logo = String(body.logo ?? '').trim()
    ;(state.settings as GuestSettings & { logo?: string }).logo = logo
    state.settings.preferences = {
      ...(state.settings.preferences || {}),
      logo,
    }
    record(state, 'Store logo updated', state.settings.shopName)
    writeState(state)
    return { logo } as T
  }
  if (url.pathname.endsWith('/settings/preferences') && method === 'GET') {
    const raw = structuredClone(state.settings.preferences || {})
    const staffPermissions: Record<string, string[]> = {}
    for (const member of state.members) {
      if (Array.isArray(member.permissions) && member.permissions.length > 0) {
        staffPermissions[member.id] = member.permissions
      }
    }
    const authUser = readLocalAuthUser()
    const activeMember = authUser?.shopId === 'guest-device' && authUser.id && authUser.id !== 'guest'
      ? state.members.find(member => member.id === authUser.id)
      : undefined
    const permissions = activeMember && Array.isArray(activeMember.permissions) ? activeMember.permissions : []
    if (String(authUser?.role ?? '').toLowerCase() === 'cashier' && raw.applicationSettings && typeof raw.applicationSettings === 'object') {
      ;(raw.applicationSettings as Record<string, unknown>).discountPin = ''
    }
    return { preferences: raw, permissions, staffPermissions } as T
  }
  if (url.pathname.endsWith('/settings/verify-discount-pin') && method === 'POST') {
    const authUser = readLocalAuthUser()
    const settings = state.settings.preferences?.applicationSettings as Record<string, unknown> | undefined
    const configuredPIN = String(settings?.discountPin ?? '')
    const candidate = String(body.pin ?? '')
    const valid = String(authUser?.role ?? '').toLowerCase() === 'cashier'
      && settings?.requirePinForDiscounts === true
      && candidate.length === 4
      && configuredPIN.length === 4
      && configuredPIN === candidate
    return { valid } as T
  }
  if (url.pathname.endsWith('/settings/preferences') && method === 'PUT') {
    state.settings.preferences = {
      ...(state.settings.preferences || {}),
      ...((body.preferences as Record<string, unknown>) ?? {}),
    }
    record(state, 'Preferences updated', 'Local guest preferences')
    writeState(state)
    return { preferences: state.settings.preferences } as T
  }
  if (url.pathname.endsWith('/auth/profile') && method === 'PUT') {
    const fullName = String(body.fullName ?? 'Shop Owner').trim() || 'Shop Owner'
    const username = String(body.username ?? '').trim()
    if (username && (username.length < 2 || username.length > 40 || /\s/.test(username))) {
      fail('Admin username must be 2–40 characters with no spaces.')
    }
    if (!state.settings.preferences) state.settings.preferences = {}
    if (typeof body.password === 'string' && body.password.length > 0) {
      if (body.password.length < 8 || body.password.length > 72) {
        fail('Admin password must be between 8 and 72 characters.')
      }
      state.settings.preferences.adminPasswordHash = await hashLocalPassword(body.password)
    }
    state.settings.preferences.ownerName = fullName
    state.settings.preferences.owner = fullName
    if (username) state.settings.preferences.adminUsername = username
    record(state, 'Profile updated', fullName)
    writeState(state)
    return {
      fullName,
      ...(username ? { username } : {}),
      hasAdminPassword: Boolean(state.settings.preferences.adminPasswordHash),
    } as T
  }
  if (url.pathname.endsWith('/auth/profile') && method === 'GET') {
    const fullName = String(state.settings.preferences?.ownerName || 'Shop Owner')
    const username = String(state.settings.preferences?.adminUsername || '').trim()
    const hasAdminPassword = Boolean(state.settings.preferences?.adminPasswordHash)
    return {
      fullName,
      ...(username ? { username } : {}),
      hasAdminPassword,
    } as T
  }
  if (url.pathname.endsWith('/auth/logout') && method === 'POST') {
    return undefined as T
  }
  if (url.pathname.endsWith('/auth/login') && method === 'POST') {
    const identifier = String(body.email ?? '').trim().toLowerCase()
    const password = String(body.password ?? '')
    const requestedRole = String(body.role ?? '').trim().toLowerCase()
    if (!identifier) fail('Please enter your username.')

    if (requestedRole === 'admin' || requestedRole === 'owner' || requestedRole === 'administrator') {
      const adminUsername = String(state.settings.preferences?.adminUsername ?? '').trim()
      const adminPasswordHash = String(state.settings.preferences?.adminPasswordHash ?? '')
      if (!adminUsername) {
        fail('This workspace does not have an Admin account yet. Create your Admin username and password in Settings first.')
      }
      if (identifier !== adminUsername.toLowerCase()) {
        fail('No Admin account with that username exists in this workspace.')
      }
      if (!password) {
        fail('Please enter your administrator password.')
      }
      if (adminPasswordHash) {
        const valid = await verifyLocalPassword(password, adminPasswordHash)
        if (!valid) fail('Password is incorrect.')
      } else {
        if (password.length < 8) fail('Password is incorrect.')
        if (!state.settings.preferences) state.settings.preferences = {}
        state.settings.preferences.adminPasswordHash = await hashLocalPassword(password)
      }
      const ownerName = String(state.settings.preferences?.ownerName || 'Shop Owner')
      state.auditLogs.unshift({
        id: uuid(),
        user: ownerName,
        action: 'Admin signed in',
        details: adminUsername,
        level: 'AUDIT',
        timestamp: new Date().toISOString(),
      })
      state.auditLogs = state.auditLogs.slice(0, 500)
      writeState(state)
      return {
        user: {
          id: 'guest',
          shopId: 'guest-device',
          fullName: ownerName,
          username: adminUsername,
          email: '',
          role: 'owner',
          shopName: state.settings.shopName || 'My Shop',
          currency: state.settings.currency || 'UGX',
        },
      } as T
    }

    const matchingMembers = state.members.filter(member => {
      const memberEmail = member.email.trim().toLowerCase()
      const memberName = member.fullName.trim().toLowerCase()
      const emailPrefix = memberEmail.split('@')[0]?.trim() ?? ''
      const matchesIdentifier = memberEmail === identifier || memberName === identifier || emailPrefix === identifier
      const matchesRole = !requestedRole || member.role.toLowerCase() === requestedRole
      return matchesIdentifier && matchesRole
    })
    const activeMember = matchingMembers.find(member => member.active)
    if (!activeMember) {
      if (matchingMembers.length > 0) {
        throw new Error('This staff account has been deactivated. Contact an Administrator.')
      }
      throw new Error(`No active ${requestedRole || 'staff'} account with that username exists in this workspace.`)
    }
    const staffName = activeMember.fullName || activeMember.email
    state.auditLogs.unshift({
      id: uuid(),
      user: staffName,
      action: 'Staff signed in',
      details: `${staffName} (${activeMember.role})`,
      level: 'AUDIT',
      timestamp: new Date().toISOString(),
    })
    state.auditLogs = state.auditLogs.slice(0, 500)
    writeState(state)
    return {
      user: {
        id: activeMember.id,
        shopId: 'guest-device',
        fullName: staffName,
        username: activeMember.email,
        email: activeMember.email,
        role: activeMember.role.toLowerCase(),
        shopName: state.settings.shopName || 'My Shop',
        currency: state.settings.currency || 'UGX',
      },
    } as T
  }
  if (url.pathname.endsWith('/business-intelligence')) return businessIntelligenceFor(state, url) as T
  if (url.pathname.endsWith('/audit-logs')) {
    if (method === 'DELETE') {
      state.auditLogs = []
      writeState(state)
      return { success: true, logs: [] } as T
    }
    return { logs: state.auditLogs } as T
  }
  if (url.pathname.endsWith('/team-members') && method === 'GET') return { members: state.members } as T
  if (url.pathname.endsWith('/team-members') && method === 'POST') {
    const member: GuestMember = {
      id: uuid(),
      fullName: String(body.fullName ?? 'Team Member'),
      email: String(body.email ?? ''),
      role: String(body.role ?? 'cashier'),
      active: true,
      createdAt: new Date().toISOString(),
      permissions: Array.isArray(body.permissions) ? body.permissions as string[] : [],
    }
    state.members.push(member)
    record(state, 'Team member added', member.fullName)
    writeState(state)
    return { member } as T
  }
  const memberMatch = url.pathname.match(/^\/team-members\/([^/]+)\/(permissions|status)$/)
  if (memberMatch) {
    const member = state.members.find(item => item.id === decodeURIComponent(memberMatch[1]))
    if (!member) throw new Error('That team member could not be found.')
    if (memberMatch[2] === 'permissions' && method === 'PUT') {
      member.permissions = Array.isArray(body.permissions) ? body.permissions as string[] : []
      if (typeof body.fullName === 'string' && body.fullName.trim()) {
        member.fullName = body.fullName.trim()
      }
      writeState(state)
      return { id: member.id, permissions: member.permissions } as T
    }
    if (memberMatch[2] === 'status' && method === 'PATCH') {
      member.active = Boolean(body.active)
      writeState(state)
      return { member } as T
    }
  }
  throw new Error(`Guest mode does not support ${method} ${url.pathname}.`)
}

export function exportGuestBundle(): GuestBundle {
  const {
    members: _members,
    auditLogs: _auditLogs,
    demoData: _demoData,
    seedPurgeVersion: _seedPurgeVersion,
    onlineSeedVersion: _onlineSeedVersion,
    ...bundle
  } = readState()
  return {
    ...bundle,
    schemaVersion: 1,
  }
}

export function clearGuestDataAfterClaim(): void {
  const deviceId = getGuestDeviceId()
  writeState({
    schemaVersion: 13,
    guestDeviceId: deviceId,
    idempotencyKey: uuid(),
    demoData: false,
    seedPurgeVersion: SEED_PURGE_VERSION,
    products: [],
    categories: [],
    sales: [],
    stockMovements: [],
    settings: {
      shopName: 'My Shop',
      currency: 'UGX',
      address: '',
      phone: '',
      receiptHeader: '',
      receiptFooter: 'Thank you for shopping with us!',
      receiptShowPhone: false,
      preferences: {},
    },
    members: [],
    auditLogs: [],
  })
}

export function resetGuestData(): void {
  const state = createEmptyState()
  localStorage.setItem(STORE_KEY, JSON.stringify(state))
  clearLocalSwrCache()
}
