export function getDomainRouting(hostname: string, appDomain: string) {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  const domain = appDomain.toLowerCase().replace(/\.$/, '')

  return {
    isMainDomain: host === domain || host === `www.${domain}`,
    isAppSubdomain: host === `app.${domain}`,
    isCfhqSubdomain: host === `cfhq.${domain}`,
    isLegacyAdminSubdomain: host === `admin.${domain}`,
  }
}
