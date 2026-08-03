import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockClear, mockGet, mockSet } = vi.hoisted(() => ({
  mockClear: vi.fn(),
  mockGet: vi.fn(),
  mockSet: vi.fn(),
}))

vi.mock('electron-store', () => ({
  default: vi.fn(function () {
    return { clear: mockClear, get: mockGet, set: mockSet }
  }),
}))

const mockIsEncryptionAvailable = vi.hoisted(() => vi.fn(() => true))
const mockEncryptString = vi.hoisted(() =>
  vi.fn((value: string) => Buffer.from(`encrypted:${value}`)),
)
const mockDecryptString = vi.hoisted(() =>
  vi.fn((value: Buffer) => value.toString().replace('encrypted:', '')),
)

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => '/tmp/raven-store-test') },
  safeStorage: {
    decryptString: mockDecryptString,
    encryptString: mockEncryptString,
    isEncryptionAvailable: mockIsEncryptionAvailable,
  },
}))

import {
  clearApiKeys,
  getAllSettings,
  getApiKey,
  getApiKeyStatus,
  getSetting,
  getStore,
  hasApiKeys,
  isFreeMode,
  isProMode,
  resetAll,
  saveApiKeys,
  saveOpenAIApiKey,
  saveSetting,
  saveSettings,
} from '../store'

function encrypted(value: string): string {
  return Buffer.from(`encrypted:${value}`).toString('base64')
}

describe('store', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockIsEncryptionAvailable.mockReturnValue(true)
    mockGet.mockReturnValue('')
  })

  it('exposes the local store for main-process consumers', () => {
    expect(getStore()).toEqual(expect.objectContaining({ get: mockGet, set: mockSet }))
  })

  it('reads ordinary settings directly', () => {
    mockGet.mockReturnValue('dark')
    expect(getSetting('theme')).toBe('dark')
    expect(mockGet).toHaveBeenCalledWith('theme')
  })

  it('encrypts and decrypts API keys through safeStorage', () => {
    saveSetting('openaiApiKey', 'sk-test')
    expect(mockSet).toHaveBeenCalledWith('openaiApiKey', encrypted('sk-test'))

    mockGet.mockReturnValue(encrypted('sk-test'))
    expect(getApiKey('openaiApiKey')).toBe('sk-test')
  })

  it('fails closed rather than storing plaintext without secure storage', () => {
    mockIsEncryptionAvailable.mockReturnValue(false)
    expect(() => saveSetting('openaiApiKey', 'sk-plaintext')).toThrow(
      /trousseau macOS/,
    )
    expect(mockSet).not.toHaveBeenCalledWith('openaiApiKey', 'sk-plaintext')
  })

  it('fails closed rather than returning an undecryptable or legacy plaintext key', () => {
    mockGet.mockReturnValue('sk-legacy-plaintext')
    mockIsEncryptionAvailable.mockReturnValue(false)
    expect(getApiKey('openaiApiKey')).toBe('')

    mockIsEncryptionAvailable.mockReturnValue(true)
    mockDecryptString.mockImplementationOnce(() => {
      throw new Error('bad ciphertext')
    })
    expect(getApiKey('openaiApiKey')).toBe('')
  })

  it('routes bulk writes through the secret-aware setter', () => {
    saveSettings({ theme: 'dark', openaiApiKey: 'sk-bulk' })
    expect(mockSet).toHaveBeenCalledWith('theme', 'dark')
    expect(mockSet).toHaveBeenCalledWith('openaiApiKey', encrypted('sk-bulk'))
  })

  it('redacts all secrets from the renderer settings snapshot', () => {
    const values: Record<string, unknown> = {
      mode: 'free',
      theme: 'dark',
      deepgramApiKey: encrypted('dg-secret'),
      anthropicApiKey: encrypted('ant-secret'),
      openaiApiKey: encrypted('sk-secret'),
      apiKeysConfigured: true,
    }
    mockGet.mockImplementation((key: string) => values[key] ?? '')

    const settings = getAllSettings()
    expect(settings.deepgramApiKey).toBe('')
    expect(settings.anthropicApiKey).toBe('')
    expect(settings.openaiApiKey).toBe('')
    expect(settings.apiKeysConfigured).toBe(true)
  })

  it('reports only configuration booleans to renderer consumers', () => {
    mockGet.mockImplementation((key: string) => {
      if (key === 'openaiApiKey') return encrypted('sk-test')
      return ''
    })
    expect(getApiKeyStatus()).toEqual({
      anthropic: false,
      deepgram: false,
      openai: true,
      secureStorageAvailable: true,
    })
    expect(hasApiKeys()).toBe(true)
  })

  it('stores the MVP OpenAI key and selects the supported realtime model', () => {
    saveOpenAIApiKey('  sk-realtime  ')
    expect(mockSet).toHaveBeenCalledWith('openaiApiKey', encrypted('sk-realtime'))
    expect(mockSet).toHaveBeenCalledWith('apiKeysConfigured', true)
    expect(mockSet).toHaveBeenCalledWith('aiProvider', 'openai')
    expect(mockSet).toHaveBeenCalledWith('aiModel', 'gpt-realtime-2.1')
  })

  it('keeps the legacy multi-key write encrypted while migrations still call it', () => {
    saveApiKeys('dg-key', 'ant-key', 'sk-key')
    expect(mockSet).toHaveBeenCalledWith('deepgramApiKey', encrypted('dg-key'))
    expect(mockSet).toHaveBeenCalledWith('anthropicApiKey', encrypted('ant-key'))
    expect(mockSet).toHaveBeenCalledWith('openaiApiKey', encrypted('sk-key'))
  })

  it('clears every legacy secret and configuration flag', () => {
    clearApiKeys()
    expect(mockSet).toHaveBeenCalledWith('deepgramApiKey', '')
    expect(mockSet).toHaveBeenCalledWith('anthropicApiKey', '')
    expect(mockSet).toHaveBeenCalledWith('openaiApiKey', '')
    expect(mockSet).toHaveBeenCalledWith('apiKeysConfigured', false)
  })

  it('keeps plan helpers and reset behavior intact', () => {
    mockGet.mockReturnValueOnce('free').mockReturnValueOnce('pro')
    expect(isFreeMode()).toBe(true)
    expect(isProMode()).toBe(true)
    resetAll()
    expect(mockClear).toHaveBeenCalledOnce()
  })
})
