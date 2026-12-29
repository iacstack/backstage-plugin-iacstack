// Only the reviewed development snapshot. A new build requires contract review.
export const experimental = Object.freeze({
  version: 'v0.8.7',
  status: 'experimental',
  revision: 'aac4e1b71f78c5601454a47aef9ca7c3e94f9f3f',
  crdsSHA256: '92e8099c3cc9cab5b2df7f07be4b7744b20310281034211b3eac763f0ef47718',
} as const);
export function isComposition(version?: string): version is 'v0.8.5' | 'v0.8.7' {
  return version === 'v0.8.5' || version === experimental.version;
}
