import { describe, expect, it } from 'vitest'
import { getDomainRouting } from './domain-routing'

describe('getDomainRouting', () => {
  it('recognizes only configured production hosts', () => {
    expect(getDomainRouting('app.chatsfly.com', 'chatsfly.com').isAppSubdomain).toBe(true)
    expect(getDomainRouting('cfhq.chatsfly.com', 'chatsfly.com').isCfhqSubdomain).toBe(true)
    expect(getDomainRouting('admin.chatsfly.com', 'chatsfly.com').isLegacyAdminSubdomain).toBe(true)
  })

  it.each(['app.attacker.example', 'cfhq.attacker.example', 'admin.attacker.example'])(
    'does not classify unrelated host %s as a ChatsFly subdomain',
    (hostname) => {
      const routing = getDomainRouting(hostname, 'chatsfly.com')

      expect(routing.isAppSubdomain).toBe(false)
      expect(routing.isCfhqSubdomain).toBe(false)
      expect(routing.isLegacyAdminSubdomain).toBe(false)
    },
  )

  it('keeps the configured dev hosts isolated from production subdomains', () => {
    expect(getDomainRouting('dev.chatsfly.com', 'chatsfly.com')).toMatchObject({
      isAppSubdomain: false,
      isCfhqSubdomain: false,
    })
    expect(getDomainRouting('www.dev.chatsfly.com', 'chatsfly.com')).toMatchObject({
      isAppSubdomain: false,
      isCfhqSubdomain: false,
    })
    expect(getDomainRouting('dev.attacker.example', 'chatsfly.com')).toMatchObject({
      isAppSubdomain: false,
      isCfhqSubdomain: false,
    })
  })

  it('normalizes hostname casing and trailing dots', () => {
    expect(getDomainRouting('APP.CHATSFLY.COM.', 'CHATSFLY.COM').isAppSubdomain).toBe(true)
  })
})
