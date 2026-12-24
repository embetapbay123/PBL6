import { connect as connectTls, ConnectionOptions, TLSSocket } from 'node:tls';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApiError } from '../../../shared/src/errors';
import type { IEmailAdapter } from './auth.service';

export type SmtpSettings = { host: string; port: number; user: string; password: string; from: string; publicUrl: string };

export function emailActionLink(settings: Pick<SmtpSettings, 'publicUrl'>, path: 'verify-email' | 'reset-password', token: string) {
  const url = new URL(path, `${settings.publicUrl}/`);
  url.searchParams.set('token', token);
  return url.toString();
}

export class DevelopmentMockEmailAdapter implements IEmailAdapter {
  private unavailable(): never {
    throw new ApiError(503, 'EMAIL_DELIVERY_UNAVAILABLE', 'Mock email mode does not deliver messages. Configure SMTP or inject a test capture adapter.');
  }
  async sendVerificationEmail(_email: string, _token: string): Promise<void> { this.unavailable(); }
  async sendPasswordResetEmail(_email: string, _token: string): Promise<void> { this.unavailable(); }
  async sendStaffInvitationEmail(_email: string): Promise<void> { this.unavailable(); }
}

// Private ephemeral inbox, never an artifact/log or a public unauthenticated endpoint.
// Only the explicitly enabled development integration stack may select this adapter.
export class IntegrationCaptureEmailAdapter implements IEmailAdapter {
  constructor(private readonly directory = join(tmpdir(), 'pbl6-integration-email'), private readonly origin = 'http://127.0.0.1:3109') {}
  private async capture(kind: string, email: string, link: string) {
    try {
      await mkdir(this.directory, {recursive: true, mode: 0o700});
      await writeFile(join(this.directory, randomUUID() + '.json'), JSON.stringify({kind, email, link, captured_at: new Date().toISOString()}), {flag: 'wx', mode: 0o600});
    } catch { throw new ApiError(503, 'EMAIL_DELIVERY_UNAVAILABLE', 'Không ghi được hộp thư kiểm thử.'); }
  }
  sendVerificationEmail(email: string, token: string): Promise<void> {
    return this.capture('VERIFICATION', email, emailActionLink({publicUrl: this.origin}, 'verify-email', token));
  }
  sendPasswordResetEmail(email: string, token: string): Promise<void> {
    return this.capture('PASSWORD_RESET', email, emailActionLink({publicUrl: this.origin}, 'reset-password', token));
  }
  sendStaffInvitationEmail(email: string): Promise<void> {
    return this.capture('STAFF_INVITATION', email, new URL('/customer/invitations', this.origin).toString());
  }
}

export function createEmailAdapter(env: NodeJS.ProcessEnv = process.env): IEmailAdapter {
  const mode = env.EMAIL_ADAPTER ?? 'smtp';
  if (mode === 'mock' && env.NODE_ENV === 'development') return new DevelopmentMockEmailAdapter();
  if (mode === 'capture' && env.NODE_ENV === 'development' && env.PBL6_REQUIRE_M3_INTEGRATION === '1') return new IntegrationCaptureEmailAdapter(env.EMAIL_CAPTURE_DIR, env.WEB_ORIGIN);
  if (mode !== 'smtp') throw new Error('Invalid EMAIL_ADAPTER configuration');
  return new SmtpEmailAdapter(smtpSettings(env));
}

export function smtpSettings(env: NodeJS.ProcessEnv = process.env): SmtpSettings {
  const required = (key: string) => {
    const value = env[key]?.trim();
    if (!value) throw new Error(`Missing configuration: ${key}`);
    return value;
  };
  const port = Number(required('SMTP_PORT'));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid configuration: SMTP_PORT');
  const from = required('SMTP_FROM');
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(from)) throw new Error('Invalid configuration: SMTP_FROM');
  let publicUrl: URL;
  try { publicUrl = new URL(required('WEB_ORIGIN')); } catch { throw new Error('Invalid configuration: WEB_ORIGIN'); }
  if (!['http:', 'https:'].includes(publicUrl.protocol) || publicUrl.username || publicUrl.password) throw new Error('Invalid configuration: WEB_ORIGIN');
  return { host: required('SMTP_HOST'), port, user: required('SMTP_USER'), password: required('SMTP_PASSWORD'), from, publicUrl: publicUrl.origin };
}

// Small SMTP client: implicit TLS is required so credentials are never sent in clear text.
export class SmtpEmailAdapter implements IEmailAdapter {
  constructor(private readonly settings: SmtpSettings, private readonly connect: (options: ConnectionOptions) => TLSSocket = connectTls) {}

  sendVerificationEmail(email: string, token: string) {
    return this.send(email, 'Verify your PBL6 email', 'verify-email', token, 'Verify email',
      'This link expires in 15 minutes. Only open it if you signed up just now; it activates the password entered in that sign-up.');
  }

  sendPasswordResetEmail(email: string, token: string) {
    return this.send(email, 'Reset your PBL6 password', 'reset-password', token, 'Reset password');
  }

  sendStaffInvitationEmail(email: string) {
    return this.sendMessage(email, 'You are invited to a PBL6 Store', `${this.settings.publicUrl}/customer/invitations`,
      'View your Store invitation', 'Sign in to PBL6 with the invited email address to review and accept the invitation.');
  }

  private async send(to: string, subject: string, path: 'verify-email' | 'reset-password', token: string, action: string, details = 'This link expires in 15 minutes.'): Promise<void> {
    const link = emailActionLink(this.settings, path, token);
    return this.sendMessage(to, subject, link, action, details);
  }

  private async sendMessage(to: string, subject: string, link: string, action: string, details: string): Promise<void> {
    const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
    const text = `${action}: ${link}\r\n${details}`;
    const boundary = `pbl6-${randomUUID()}`;
    const body = [
      `From: <${this.settings.from}>`, `To: <${to}>`, `Subject: ${subject}`, 'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`, '', `--${boundary}`,
      'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', Buffer.from(text).toString('base64'),
      `--${boundary}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
      Buffer.from(`<p>${escapeHtml(action)}</p><p><a href="${escapeHtml(link)}">${escapeHtml(action)}</a></p><p>${escapeHtml(details)}</p>`).toString('base64'),
      `--${boundary}--`, '',
    ].join('\r\n');
    try { await this.deliver(to, body); }
    catch { throw new ApiError(503, 'EMAIL_DELIVERY_UNAVAILABLE', 'Email delivery is temporarily unavailable.'); }
  }

  private async deliver(to: string, message: string): Promise<void> {
    const socket = this.connect({ host: this.settings.host, port: this.settings.port, servername: this.settings.host });
    socket.setTimeout(15000, () => socket.destroy(new Error('SMTP timeout')));
    const lines: string[] = [];
    let pending = '';
    const waiters: Array<{ resolve: (line: string) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }> = [];
    let socketError: Error | undefined;
    socket.on('data', chunk => {
      pending += chunk.toString('utf8');
      let at: number;
      while ((at = pending.indexOf('\r\n')) >= 0) {
        const line = pending.slice(0, at); pending = pending.slice(at + 2);
        const waiter = waiters.shift();
        if (waiter) { clearTimeout(waiter.timer); waiter.resolve(line); }
        else lines.push(line);
      }
    });
    socket.on('error', error => {
      socketError = error;
      for (const waiter of waiters.splice(0)) { clearTimeout(waiter.timer); waiter.reject(error); }
    });
    const read = async () => {
      if (socketError) throw socketError;
      if (lines.length) return lines.shift()!;
      return new Promise<string>((resolve, reject) => {
        const waiter = { resolve, reject, timer: undefined as unknown as NodeJS.Timeout };
        waiter.timer = setTimeout(() => {
          const index = waiters.indexOf(waiter);
          if (index >= 0) waiters.splice(index, 1);
          reject(new Error('SMTP timeout'));
        }, 15000);
        waiters.push(waiter);
      });
    };
    const reply = async (codes: number[]) => {
      let line = await read();
      const match = /^(\d{3})([ -])/.exec(line);
      if (!match) throw new Error('Invalid SMTP response');
      const code = Number(match[1]);
      while (match[2] === '-') {
        line = await read();
        const continuation = /^(\d{3})([ -])/.exec(line);
        if (!continuation || Number(continuation[1]) !== code) throw new Error('Invalid SMTP response');
        match[2] = continuation[2];
      }
      if (!codes.includes(code)) throw new Error('SMTP rejected command');
    };
    const command = async (line: string, codes: number[]) => { socket.write(`${line}\r\n`); await reply(codes); };
    try {
      await reply([220]);
      await command('EHLO pbl6.local', [250]);
      await command(`AUTH PLAIN ${Buffer.from(`\0${this.settings.user}\0${this.settings.password}`).toString('base64')}`, [235]);
      await command(`MAIL FROM:<${this.settings.from}>`, [250]);
      await command(`RCPT TO:<${to}>`, [250, 251]);
      await command('DATA', [354]);
      const safeMessage = message.replace(/(^|\r\n)\./g, '$1..');
      socket.write(`${safeMessage}\r\n.\r\n`);
      await reply([250]);
      await command('QUIT', [221]);
    } finally { socket.end(); }
  }
}
