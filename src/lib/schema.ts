export const SEVERITIES = ['DEBUG', 'INFO', 'WARN', 'ERROR', 'CRIT'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEV_COUNT = SEVERITIES.length;
export const ALL_SEVERITIES_MASK = (1 << SEV_COUNT) - 1;

export const SOURCES = [
  'auth-gateway',
  'sso-broker',
  'edge-proxy',
  'waf-east-1',
  'ids-sensor-03',
  'vault-agent',
  'kms-signer',
  'k8s-apiserver',
  'backup-sched',
  'snapshot-svc',
  'object-audit',
  'db-primary',
  'dns-resolver',
  'mail-relay',
  'ci-runner',
  'endpoint-edr',
] as const;
export type Source = (typeof SOURCES)[number];
export const ALL_SOURCES_MASK = (1 << SOURCES.length) - 1;

/**
 * Message templates. `{kind}` placeholders are filled from two numeric args per row,
 * so a row costs 8 bytes of message args instead of a ~70-char (140-byte) string.
 */
export interface TemplateDef {
  text: string;
  sev: number; // index into SEVERITIES
  sources: readonly Source[];
  /** Relative frequency in normal traffic. */
  w: number;
  /** Relative frequency inside an incident window. */
  wi: number;
}

const S = (s: Severity) => SEVERITIES.indexOf(s);

export const TEMPLATES: readonly TemplateDef[] = [
  { text: 'Accepted publickey for {user} from {ip} port {port}', sev: S('INFO'), sources: ['auth-gateway'], w: 60, wi: 20 },
  { text: 'Failed password for {user} from {xip} port {port}', sev: S('WARN'), sources: ['auth-gateway'], w: 14, wi: 90 },
  { text: 'Account {user} locked after {n} failed attempts', sev: S('ERROR'), sources: ['auth-gateway', 'sso-broker'], w: 1, wi: 30 },
  { text: 'SAML assertion issued for {user} session={hash}', sev: S('INFO'), sources: ['sso-broker'], w: 50, wi: 15 },
  { text: 'MFA challenge passed for {user} via totp', sev: S('INFO'), sources: ['sso-broker'], w: 40, wi: 10 },
  { text: 'MFA challenge failed for {user} from {xip}', sev: S('WARN'), sources: ['sso-broker'], w: 4, wi: 40 },
  { text: 'Token refresh for client {hash} took {ms}ms', sev: S('DEBUG'), sources: ['sso-broker', 'auth-gateway'], w: 45, wi: 10 },
  { text: 'GET {path} 200 {ms}ms upstream={host}', sev: S('INFO'), sources: ['edge-proxy'], w: 120, wi: 40 },
  { text: 'POST {path} 201 {ms}ms upstream={host}', sev: S('INFO'), sources: ['edge-proxy'], w: 50, wi: 15 },
  { text: 'GET {path} 404 {ms}ms client={xip}', sev: S('DEBUG'), sources: ['edge-proxy'], w: 20, wi: 25 },
  { text: 'Upstream {host} returned 503 after {ms}ms', sev: S('ERROR'), sources: ['edge-proxy'], w: 2, wi: 50 },
  { text: 'TLS handshake failed from {xip}: unknown ca', sev: S('WARN'), sources: ['edge-proxy', 'waf-east-1'], w: 5, wi: 20 },
  { text: 'Blocked SQL injection pattern on {path} from {xip}', sev: S('WARN'), sources: ['waf-east-1'], w: 6, wi: 60 },
  { text: 'Rate limit exceeded for {xip}: {n} req/s', sev: S('WARN'), sources: ['waf-east-1', 'edge-proxy'], w: 5, wi: 70 },
  { text: 'Rule {hash} matched {n} requests in window', sev: S('DEBUG'), sources: ['waf-east-1'], w: 25, wi: 20 },
  { text: 'Port scan detected from {xip} ({n} ports)', sev: S('ERROR'), sources: ['ids-sensor-03'], w: 1, wi: 35 },
  { text: 'Outbound beacon to {xip} every {n}s matches C2 profile', sev: S('CRIT'), sources: ['ids-sensor-03', 'endpoint-edr'], w: 0.05, wi: 8 },
  { text: 'Signature set updated to rev {n}', sev: S('INFO'), sources: ['ids-sensor-03'], w: 3, wi: 1 },
  { text: 'Lease renewed for secret {path} ttl={n}s', sev: S('DEBUG'), sources: ['vault-agent'], w: 40, wi: 10 },
  { text: 'Permission denied reading {path} by {user}', sev: S('WARN'), sources: ['vault-agent'], w: 3, wi: 30 },
  { text: 'Key {hash} rotated, previous version retained', sev: S('INFO'), sources: ['kms-signer'], w: 4, wi: 2 },
  { text: 'Decrypt request for key {hash} from {host}', sev: S('DEBUG'), sources: ['kms-signer'], w: 30, wi: 10 },
  { text: 'Pod {host} restarted ({n} restarts)', sev: S('WARN'), sources: ['k8s-apiserver'], w: 4, wi: 25 },
  { text: 'RBAC: {user} denied create on secrets in ns {host}', sev: S('ERROR'), sources: ['k8s-apiserver'], w: 1, wi: 20 },
  { text: 'Admission webhook {hash} latency {ms}ms', sev: S('DEBUG'), sources: ['k8s-apiserver'], w: 20, wi: 10 },
  { text: 'Backup job {hash} completed: {bytes} in {n}s', sev: S('INFO'), sources: ['backup-sched'], w: 8, wi: 3 },
  { text: 'Backup job {hash} failed: target {host} unreachable', sev: S('ERROR'), sources: ['backup-sched'], w: 0.6, wi: 15 },
  { text: 'Immutable snapshot {hash} locked for {n}d', sev: S('INFO'), sources: ['snapshot-svc'], w: 6, wi: 4 },
  { text: 'Mass file rename on {host}: {n} files/min, entropy {pct}%', sev: S('CRIT'), sources: ['snapshot-svc', 'endpoint-edr'], w: 0.03, wi: 10 },
  { text: 'Snapshot deletion attempt on {hash} by {user} rejected', sev: S('CRIT'), sources: ['snapshot-svc'], w: 0.02, wi: 6 },
  { text: 'Object {path} read by {user} ({bytes})', sev: S('DEBUG'), sources: ['object-audit'], w: 35, wi: 30 },
  { text: 'Bucket policy changed on {host} by {user}', sev: S('WARN'), sources: ['object-audit'], w: 1, wi: 8 },
  { text: 'Slow query {ms}ms on table {host}', sev: S('WARN'), sources: ['db-primary'], w: 5, wi: 20 },
  { text: 'Replication lag {ms}ms to replica {host}', sev: S('INFO'), sources: ['db-primary'], w: 10, wi: 15 },
  { text: 'Connection pool exhausted ({n} in use)', sev: S('ERROR'), sources: ['db-primary'], w: 0.5, wi: 25 },
  { text: 'Query for {host} resolved in {ms}ms', sev: S('DEBUG'), sources: ['dns-resolver'], w: 60, wi: 20 },
  { text: 'NXDOMAIN spike for {host}: {n} lookups', sev: S('WARN'), sources: ['dns-resolver'], w: 1, wi: 25 },
  { text: 'Delivered message {hash} to {user} ({bytes})', sev: S('INFO'), sources: ['mail-relay'], w: 15, wi: 5 },
  { text: 'Quarantined attachment {hash} from {xip}', sev: S('WARN'), sources: ['mail-relay'], w: 2, wi: 15 },
  { text: 'Pipeline {hash} finished in {n}s', sev: S('INFO'), sources: ['ci-runner'], w: 8, wi: 3 },
  { text: 'Secret scan flagged commit {hash} by {user}', sev: S('ERROR'), sources: ['ci-runner'], w: 0.3, wi: 4 },
  { text: 'Process {path} quarantined on {host}', sev: S('ERROR'), sources: ['endpoint-edr'], w: 0.4, wi: 15 },
  { text: 'Heartbeat from {host} ok, cpu {pct}%', sev: S('DEBUG'), sources: ['endpoint-edr'], w: 50, wi: 20 },
];

export const USERS = [
  'a.ng', 'b.osei', 'c.ruiz', 'd.kim', 'e.novak', 'f.haddad', 'g.silva', 'h.ito', 'i.mensah', 'j.park',
  'k.weber', 'l.rossi', 'm.khan', 'n.olsen', 'o.adeyemi', 'p.laurent', 'svc-backup', 'svc-deploy', 'svc-scan', 'root',
] as const;

export const HOSTS = [
  'api-7f2c', 'api-91de', 'web-03', 'web-11', 'batch-2', 'vault-1', 'db-replica-a', 'db-replica-b', 'fs-east-04',
  'fs-west-02', 'ledger', 'billing', 'identity', 'staging', 'prod-core', 'tenant-north', 'tenant-orbit', 'nas-09',
] as const;

export const PATHS = [
  '/api/v2/sessions', '/api/v2/users/me', '/api/v2/backups', '/api/v2/snapshots/restore', '/login', '/oauth/token',
  '/admin/settings', '/healthz', '/metrics', '/static/app.js', 'secret/data/db', 'secret/data/kms', '/usr/bin/curl',
  '/tmp/.x/upd', 'reports/q3.parquet', 'exports/users.csv', '/var/lib/agent/run', '/api/v2/policies',
] as const;
