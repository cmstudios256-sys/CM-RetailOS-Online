import type { Sale } from '../api'
import {
  autoConnectSavedBluetoothPrinter,
  buildEscPosReceipt,
  buildEscPosTestPrint,
  isBluetoothPrinterConnected,
  isWebBluetoothSupported,
  sendToBluetoothPrinter,
  type BluetoothPrinterInfo,
} from './bluetoothPrinter'

export type DirectPrinterConfig = {
  id: string
  name: string
  protocol: string
  connectionType: string
  address: string
  paperWidth: string
  characterWidth: number
  isDefault: boolean
  usbVendorId?: number
  usbProductId?: number
  usbSerialNumber?: string
  baudRate?: number
  capabilities?: {
    supportsCut: boolean
    supportsQRCode: boolean
    supportsBarcode: boolean
    supportsStatus: boolean
    maxColumns?: number
  }
}

export type DirectReceiptPrintOptions = {
  shopName: string
  currency: string
  phone?: string
  address?: string
  headerText?: string
  footerText?: string
  showCashier?: boolean
  copies?: number
}

const LOCAL_PRINTERS_KEY = 'cm_retailos_online_printers_v1'
const LOCAL_JOBS_KEY = 'cm_retailos_online_print_jobs_v1'
const DIRECT_CHUNK_SIZE = 512

type UsbConnection = {
  device: any
  interfaceNumber: number
  endpointNumber: number
}

let cachedUsbConnection: UsbConnection | null = null
let cachedSerialPort: any = null
let cachedSerialBaudRate = 9600
let usbHotplugRegistered = false
let serialHotplugRegistered = false

function formatHexId(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0000'
  return value.toString(16).padStart(4, '0').toUpperCase()
}

function dispatchDirectPrinterStatus(
  transport: 'usb' | 'serial' | 'bluetooth',
  connected: boolean,
  deviceName: string,
) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('direct-printer-status', {
        detail: { transport, connected, deviceName },
      }),
    )
  }
}

function readConfiguredPrinters(): DirectPrinterConfig[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(LOCAL_PRINTERS_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function recordLocalPrintJob(printerName: string, receiptId: string, prefix: string) {
  if (typeof localStorage === 'undefined') return
  try {
    const rawJobs = localStorage.getItem(LOCAL_JOBS_KEY)
    const jobs: any[] = rawJobs ? JSON.parse(rawJobs) : []
    jobs.unshift({
      id: `${prefix}-job-${Date.now()}`,
      receiptId,
      printerName,
      status: 'completed',
      createdAt: new Date().toISOString(),
    })
    localStorage.setItem(LOCAL_JOBS_KEY, JSON.stringify(jobs.slice(0, 50)))
  } catch {
    // ignore storage errors
  }
}

export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && 'usb' in navigator
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator
}

export function isUsbPrinterConnected(): boolean {
  return Boolean(cachedUsbConnection?.device?.opened)
}

export function isSerialPrinterConnected(): boolean {
  return Boolean(cachedSerialPort?.writable)
}

function matchesSavedUsbDevice(printer: DirectPrinterConfig, device: any): boolean {
  if (printer.connectionType !== 'usb' || !device) return false
  if (typeof printer.usbVendorId !== 'number' || typeof printer.usbProductId !== 'number') {
    return false
  }
  if (device.vendorId !== printer.usbVendorId || device.productId !== printer.usbProductId) {
    return false
  }
  if (printer.usbSerialNumber && device.serialNumber && device.serialNumber !== printer.usbSerialNumber) {
    return false
  }
  return true
}

function matchesSavedSerialPort(printer: DirectPrinterConfig, port: any): boolean {
  if (printer.connectionType !== 'serial' || !port) return false
  const info = port.getInfo?.() || {}
  if (typeof printer.usbVendorId === 'number' && typeof printer.usbProductId === 'number') {
    return info.usbVendorId === printer.usbVendorId && info.usbProductId === printer.usbProductId
  }
  return false
}

function findBestUsbEndpoint(device: any): {
  interfaceNumber: number
  alternateSetting: number
  endpointNumber: number
} | null {
  const interfaces = device?.configuration?.interfaces
  if (!Array.isArray(interfaces)) return null

  let fallbackBulk: { interfaceNumber: number; alternateSetting: number; endpointNumber: number } | null = null
  let fallbackAny: { interfaceNumber: number; alternateSetting: number; endpointNumber: number } | null = null

  for (const iface of interfaces) {
    const alternates = Array.isArray(iface.alternates) ? iface.alternates : []
    for (const alt of alternates) {
      const endpoints = Array.isArray(alt.endpoints) ? alt.endpoints : []
      for (const ep of endpoints) {
        if (ep.direction !== 'out') continue
        const candidate = {
          interfaceNumber: iface.interfaceNumber,
          alternateSetting: alt.alternateSetting ?? 0,
          endpointNumber: ep.endpointNumber,
        }
        if (alt.interfaceClass === 7) {
          return candidate
        }
        if (ep.type === 'bulk' && !fallbackBulk) {
          fallbackBulk = candidate
        }
        if (!fallbackAny) {
          fallbackAny = candidate
        }
      }
    }
  }

  return fallbackBulk || fallbackAny
}

export function registerUsbHotplugListeners(): void {
  if (usbHotplugRegistered || !isWebUsbSupported()) return
  const usb = (navigator as any).usb
  if (!usb || typeof usb.addEventListener !== 'function') return
  usbHotplugRegistered = true

  usb.addEventListener('connect', (event: any) => {
    const device = event?.device
    if (!device) return
    const savedUsb = readConfiguredPrinters().find(p => matchesSavedUsbDevice(p, device))
    if (savedUsb) {
      void connectWebUsbDevice(device).catch(() => {})
    }
  })

  usb.addEventListener('disconnect', (event: any) => {
    const device = event?.device
    if (cachedUsbConnection && (!device || cachedUsbConnection.device === device)) {
      const name = device?.productName || 'USB Thermal Printer'
      cachedUsbConnection = null
      dispatchDirectPrinterStatus('usb', false, name)
    }
  })
}

export async function connectWebUsbDevice(device: any): Promise<boolean> {
  if (!device) return false
  const label = [device.manufacturerName, device.productName].filter(Boolean).join(' ').trim()
    || `USB Thermal Printer (${formatHexId(device.vendorId)}:${formatHexId(device.productId)})`

  if (!device.opened) {
    await device.open()
  }
  if (!device.configuration && typeof device.selectConfiguration === 'function') {
    await device.selectConfiguration(1)
  }

  const endpoint = findBestUsbEndpoint(device)
  if (!endpoint) {
    throw new Error('No writable USB print endpoint was found on this device.')
  }

  try {
    await device.claimInterface(endpoint.interfaceNumber)
    if (endpoint.alternateSetting && typeof device.selectAlternateInterface === 'function') {
      await device.selectAlternateInterface(endpoint.interfaceNumber, endpoint.alternateSetting)
    }
  } catch (err: any) {
    const errName = String(err?.name || '')
    if (errName === 'SecurityError' || errName === 'NetworkError') {
      throw new Error(
        "Windows or another driver is locking direct USB access to this printer. If your printer exposes a COM port, switch transport to 'USB Serial / COM', or print via 'Windows Spooler'.",
      )
    }
    throw err
  }

  cachedUsbConnection = {
    device,
    interfaceNumber: endpoint.interfaceNumber,
    endpointNumber: endpoint.endpointNumber,
  }
  dispatchDirectPrinterStatus('usb', true, label)
  return true
}

export async function requestWebUsbPrinter(): Promise<{
  name: string
  address: string
  usbVendorId: number
  usbProductId: number
  usbSerialNumber?: string
  paperWidthHint: '58mm' | '80mm'
} | null> {
  if (!isWebUsbSupported()) {
    throw new Error('Direct USB (WebUSB) is not supported in this browser. Use Google Chrome or Microsoft Edge.')
  }
  registerUsbHotplugListeners()

  const usb = (navigator as any).usb
  try {
    const device = await usb.requestDevice({ filters: [] })
    if (!device) return null

    await connectWebUsbDevice(device)

    const vidHex = formatHexId(device.vendorId)
    const pidHex = formatHexId(device.productId)
    const name = [device.manufacturerName, device.productName].filter(Boolean).join(' ').trim()
      || `USB Thermal Printer (${vidHex}:${pidHex})`
    const address = `USB VID:${vidHex} PID:${pidHex}`
    const paperWidthHint: '58mm' | '80mm' = /58|mpt|mtp|rpp|pt-210/i.test(name) ? '58mm' : '80mm'

    return {
      name,
      address,
      usbVendorId: device.vendorId,
      usbProductId: device.productId,
      usbSerialNumber: device.serialNumber || undefined,
      paperWidthHint,
    }
  } catch (err: any) {
    if (err?.name === 'NotFoundError') return null
    throw err
  }
}

export async function autoConnectSavedUsbPrinter(): Promise<boolean> {
  if (!isWebUsbSupported()) return false
  registerUsbHotplugListeners()
  const usb = (navigator as any).usb
  if (!usb || typeof usb.getDevices !== 'function') return false

  try {
    const devices: any[] = await usb.getDevices()
    if (!Array.isArray(devices) || devices.length === 0) return false

    const usbPrinters = readConfiguredPrinters().filter(p => p.connectionType === 'usb')
    const defaultUsb = usbPrinters.find(p => p.isDefault) || usbPrinters[0]
    const target = defaultUsb
      ? (devices.find(d => matchesSavedUsbDevice(defaultUsb, d)) || devices[0])
      : devices[0]

    if (target) {
      return await connectWebUsbDevice(target)
    }
  } catch (err) {
    console.warn('[USB Printer] Auto-connect failed:', err)
  }
  return false
}

export async function disconnectUsbPrinter(): Promise<void> {
  if (!cachedUsbConnection) return
  const { device, interfaceNumber } = cachedUsbConnection
  const label = [device?.manufacturerName, device?.productName].filter(Boolean).join(' ').trim() || 'USB Thermal Printer'
  cachedUsbConnection = null
  try {
    if (device?.opened) {
      await device.releaseInterface?.(interfaceNumber).catch(() => {})
      await device.close?.().catch(() => {})
    }
  } catch {
    // ignore close errors
  }
  dispatchDirectPrinterStatus('usb', false, label)
}

export async function sendToUsbPrinter(
  printer: DirectPrinterConfig,
  rawBytes: Uint8Array,
  receiptId: string = 'USB-THERMAL',
): Promise<{ success: boolean; message: string }> {
  if (!isWebUsbSupported()) {
    throw new Error('Direct USB (WebUSB) is not supported in this browser. Use Google Chrome or Microsoft Edge.')
  }

  const matchesCurrent = cachedUsbConnection?.device?.opened && (
    typeof printer.usbVendorId !== 'number' || matchesSavedUsbDevice(printer, cachedUsbConnection.device)
  )

  if (!matchesCurrent) {
    const usb = (navigator as any).usb
    const devices: any[] = typeof usb?.getDevices === 'function' ? await usb.getDevices() : []
    const matched = devices.find(d => matchesSavedUsbDevice(printer, d))
      || (typeof printer.usbVendorId !== 'number' ? devices[0] : null)
    if (matched) {
      await connectWebUsbDevice(matched)
    }
  }

  if (!cachedUsbConnection?.device?.opened) {
    throw new Error(`USB printer "${printer.name}" is disconnected. Reconnect the cable or click "Connect" in Settings → Receipt & Printing.`)
  }

  const { device, endpointNumber } = cachedUsbConnection
  for (let i = 0; i < rawBytes.length; i += DIRECT_CHUNK_SIZE) {
    const chunk = rawBytes.slice(i, i + DIRECT_CHUNK_SIZE)
    const result = await device.transferOut(endpointNumber, chunk)
    if (result && result.status && result.status !== 'ok') {
      throw new Error(`USB transfer failed (${result.status}) for "${printer.name}".`)
    }
  }

  recordLocalPrintJob(printer.name, receiptId, 'usb')
  return {
    success: true,
    message: `Receipt printed to ${printer.name} (${printer.paperWidth || '80mm'}).`,
  }
}

export function registerSerialHotplugListeners(): void {
  if (serialHotplugRegistered || !isWebSerialSupported()) return
  const serial = (navigator as any).serial
  if (!serial || typeof serial.addEventListener !== 'function') return
  serialHotplugRegistered = true

  serial.addEventListener('connect', (event: any) => {
    const port = event?.target
    if (!port) return
    const savedSerial = readConfiguredPrinters().find(p => matchesSavedSerialPort(p, port))
    if (savedSerial) {
      void connectWebSerialPort(port, savedSerial.baudRate || 9600).catch(() => {})
    }
  })

  serial.addEventListener('disconnect', (event: any) => {
    const port = event?.target
    if (cachedSerialPort && (!port || cachedSerialPort === port)) {
      cachedSerialPort = null
      dispatchDirectPrinterStatus('serial', false, 'Serial Thermal Printer')
    }
  })
}

export async function connectWebSerialPort(port: any, baudRate: number = 9600): Promise<boolean> {
  if (!port) return false
  const targetBaud = baudRate || 9600

  if (cachedSerialPort === port && port.writable && cachedSerialBaudRate !== targetBaud) {
    try {
      await port.close()
    } catch {
      // ignore close error before reopening at new baud rate
    }
  }

  if (!port.writable) {
    try {
      await port.open({ baudRate: targetBaud })
    } catch (err: any) {
      if (err?.name !== 'InvalidStateError') {
        throw err
      }
    }
  }

  cachedSerialPort = port
  cachedSerialBaudRate = targetBaud
  const info = port.getInfo?.() || {}
  const label = info.usbVendorId
    ? `USB Serial Thermal Printer (${formatHexId(info.usbVendorId)}:${formatHexId(info.usbProductId)})`
    : 'Serial COM Thermal Printer'
  dispatchDirectPrinterStatus('serial', true, label)
  return true
}

export async function requestWebSerialPrinter(baudRate: number = 9600): Promise<{
  name: string
  address: string
  usbVendorId?: number
  usbProductId?: number
  baudRate: number
} | null> {
  if (!isWebSerialSupported()) {
    throw new Error('USB Serial / COM (WebSerial) is not supported in this browser. Use Google Chrome or Microsoft Edge.')
  }
  registerSerialHotplugListeners()

  const serial = (navigator as any).serial
  const targetBaud = baudRate || 9600
  try {
    const port = await serial.requestPort({ filters: [] })
    if (!port) return null

    const info = port.getInfo?.() || {}
    await connectWebSerialPort(port, targetBaud)

    const hasUsbIds = typeof info.usbVendorId === 'number' && typeof info.usbProductId === 'number'
    const vidHex = formatHexId(info.usbVendorId)
    const pidHex = formatHexId(info.usbProductId)
    const name = hasUsbIds
      ? `USB Serial Thermal Printer (${vidHex}:${pidHex})`
      : 'Serial COM Thermal Printer'
    const address = hasUsbIds
      ? `COM / USB-Serial (${vidHex}:${pidHex})`
      : `Serial Port (${targetBaud} baud)`

    return {
      name,
      address,
      usbVendorId: info.usbVendorId,
      usbProductId: info.usbProductId,
      baudRate: targetBaud,
    }
  } catch (err: any) {
    if (err?.name === 'NotFoundError') return null
    throw err
  }
}

export async function autoConnectSavedSerialPrinter(): Promise<boolean> {
  if (!isWebSerialSupported()) return false
  registerSerialHotplugListeners()
  const serial = (navigator as any).serial
  if (!serial || typeof serial.getPorts !== 'function') return false

  try {
    const ports: any[] = await serial.getPorts()
    if (!Array.isArray(ports) || ports.length === 0) return false

    const serialPrinters = readConfiguredPrinters().filter(p => p.connectionType === 'serial')
    const defaultSerial = serialPrinters.find(p => p.isDefault) || serialPrinters[0]
    const target = defaultSerial
      ? (ports.find(p => matchesSavedSerialPort(defaultSerial, p)) || ports[0])
      : ports[0]

    if (target) {
      return await connectWebSerialPort(target, defaultSerial?.baudRate || 9600)
    }
  } catch (err) {
    console.warn('[Serial Printer] Auto-connect failed:', err)
  }
  return false
}

export async function disconnectSerialPrinter(): Promise<void> {
  if (!cachedSerialPort) return
  const port = cachedSerialPort
  cachedSerialPort = null
  try {
    await port.close?.().catch(() => {})
  } catch {
    // ignore close errors
  }
  dispatchDirectPrinterStatus('serial', false, 'Serial Thermal Printer')
}

export async function sendToSerialPrinter(
  printer: DirectPrinterConfig,
  rawBytes: Uint8Array,
  receiptId: string = 'SERIAL-THERMAL',
): Promise<{ success: boolean; message: string }> {
  if (!isWebSerialSupported()) {
    throw new Error('USB Serial / COM (WebSerial) is not supported in this browser. Use Google Chrome or Microsoft Edge.')
  }

  const targetBaud = printer.baudRate || 9600
  if (!cachedSerialPort?.writable) {
    const serial = (navigator as any).serial
    const ports: any[] = typeof serial?.getPorts === 'function' ? await serial.getPorts() : []
    const matched = ports.find(p => matchesSavedSerialPort(printer, p)) || ports[0]
    if (matched) {
      await connectWebSerialPort(matched, targetBaud)
    }
  }

  if (!cachedSerialPort?.writable) {
    throw new Error(`Serial printer "${printer.name}" is disconnected. Reconnect it or click "Connect" in Settings → Receipt & Printing.`)
  }

  const writer = cachedSerialPort.writable.getWriter()
  try {
    for (let i = 0; i < rawBytes.length; i += DIRECT_CHUNK_SIZE) {
      const chunk = rawBytes.slice(i, i + DIRECT_CHUNK_SIZE)
      await writer.write(chunk)
    }
  } finally {
    writer.releaseLock()
  }

  recordLocalPrintJob(printer.name, receiptId, 'serial')
  return {
    success: true,
    message: `Receipt printed to ${printer.name} (${printer.paperWidth || '80mm'}).`,
  }
}

export function canUseDirectTransport(printer: DirectPrinterConfig | null | undefined): boolean {
  if (!printer) return false
  if (printer.connectionType === 'bluetooth') return isWebBluetoothSupported()
  if (printer.connectionType === 'usb') {
    return isWebUsbSupported() && (typeof printer.usbVendorId === 'number' || isUsbPrinterConnected())
  }
  if (printer.connectionType === 'serial') return isWebSerialSupported()
  return false
}

export function isDirectPrinterLiveConnected(printer: DirectPrinterConfig): boolean {
  if (printer.connectionType === 'bluetooth') return isBluetoothPrinterConnected()
  if (printer.connectionType === 'usb') return isUsbPrinterConnected()
  if (printer.connectionType === 'serial') return isSerialPrinterConnected()
  return true
}

export function getDefaultDirectPrinter(preferAnyDirectOnMobile: boolean = false): DirectPrinterConfig | null {
  const list = readConfiguredPrinters()
  if (list.length === 0) return null
  const defaultPrinter = list.find(p => p.isDefault) || list[0]
  if (defaultPrinter && canUseDirectTransport(defaultPrinter)) {
    return defaultPrinter
  }
  if (preferAnyDirectOnMobile) {
    return list.find(p => canUseDirectTransport(p)) || null
  }
  return null
}

export async function autoConnectSavedDirectPrinters(): Promise<void> {
  registerUsbHotplugListeners()
  registerSerialHotplugListeners()
  await Promise.allSettled([
    autoConnectSavedBluetoothPrinter(),
    autoConnectSavedUsbPrinter(),
    autoConnectSavedSerialPrinter(),
  ])
}

async function dispatchBytesToPrinter(
  printer: DirectPrinterConfig,
  rawBytes: Uint8Array,
  receiptId: string,
): Promise<{ success: boolean; message: string }> {
  if (printer.connectionType === 'usb') {
    return await sendToUsbPrinter(printer, rawBytes, receiptId)
  }
  if (printer.connectionType === 'serial') {
    return await sendToSerialPrinter(printer, rawBytes, receiptId)
  }
  return await sendToBluetoothPrinter(printer as BluetoothPrinterInfo, rawBytes)
}

export async function printSaleToDirectPrinter(
  sale: Sale,
  printer: DirectPrinterConfig,
  options: DirectReceiptPrintOptions,
): Promise<{ success: boolean; message: string }> {
  const paperWidth: '58mm' | '80mm' = printer.paperWidth === '80mm' ? '80mm' : '58mm'
  const bytes = buildEscPosReceipt(sale, {
    shopName: options.shopName,
    currency: options.currency,
    phone: options.phone,
    address: options.address,
    headerText: options.headerText,
    footerText: options.footerText,
    showCashier: options.showCashier,
    paperWidth,
    supportsCut: printer.capabilities?.supportsCut !== false,
  })
  const copies = Math.max(1, Math.min(5, options.copies || 1))
  let lastResult = {
    success: true,
    message: `Receipt printed to ${printer.name} (${paperWidth}).`,
  }
  for (let i = 0; i < copies; i++) {
    lastResult = await dispatchBytesToPrinter(printer, bytes, sale.id || 'RECEIPT')
    if (i < copies - 1) {
      await new Promise(resolve => setTimeout(resolve, 400))
    }
  }
  return lastResult
}

export async function sendTestToDirectPrinter(
  printer: DirectPrinterConfig,
): Promise<{ success: boolean; message: string }> {
  const paperWidth: '58mm' | '80mm' = printer.paperWidth === '80mm' ? '80mm' : '58mm'
  const transportTitle = printer.connectionType === 'usb'
    ? 'DIRECT USB PRINTER'
    : printer.connectionType === 'serial'
      ? 'USB SERIAL PRINTER'
      : 'BLUETOOTH PRINTER'
  const bytes = buildEscPosTestPrint(
    printer.name,
    paperWidth,
    transportTitle,
    printer.capabilities?.supportsCut !== false,
  )
  return await dispatchBytesToPrinter(printer, bytes, 'TEST-ESC-POS')
}
