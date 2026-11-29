import nodemailer, { type Transporter } from "nodemailer";

type SmtpConfig = {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
};

function readSmtpConfig(): SmtpConfig | null {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS || !MAIL_FROM) return null;
  const port = Number(SMTP_PORT);
  if (!Number.isInteger(port) || port <= 0) return null;
  return { host: SMTP_HOST, port, user: SMTP_USER, pass: SMTP_PASS, from: MAIL_FROM };
}

let cachedTransporter: Transporter | null = null;

function getTransporter(config: SmtpConfig): Transporter {
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.port === 465, // 465 = implicit TLS; other ports use STARTTLS
      auth: { user: config.user, pass: config.pass },
    });
  }
  return cachedTransporter;
}

type MailContent = { subject: string; html: string; text: string };

/**
 * Sends an email. When SMTP is not configured:
 *  - development/test: logs `devLogLine` to the server console instead of failing
 *  - production: throws (secrets are never logged in production)
 */
async function deliver(to: string, content: MailContent, devLogLine: string) {
  const config = readSmtpConfig();

  if (!config) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("SMTP is not configured (SMTP_HOST/PORT/USER/PASS, MAIL_FROM)");
    }
    console.info(`[mailer:dev] SMTP not configured. ${devLogLine}`);
    return;
  }

  await getTransporter(config).sendMail({ from: config.from, to, ...content });
}

const APP_NAME = "PT Musla Trans Utama";

function layout(title: string, body: string) {
  return `<!doctype html>
<html lang="id">
  <body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;">
      <tr><td style="background:#00a0e9;color:#ffffff;padding:16px 24px;font-size:16px;font-weight:bold;">${APP_NAME}</td></tr>
      <tr><td style="padding:24px;">
        <h1 style="margin:0 0 16px;font-size:18px;">${title}</h1>
        ${body}
        <p style="margin:24px 0 0;font-size:12px;color:#6b7280;">Jika Anda tidak merasa melakukan permintaan ini, abaikan email ini.</p>
      </td></tr>
    </table>
  </body>
</html>`;
}

export async function sendOtpEmail(to: string, code: string) {
  const html = layout(
    "Kode Verifikasi Pendaftaran",
    `<p style="margin:0 0 12px;font-size:14px;">Gunakan kode berikut untuk memverifikasi email Anda:</p>
     <p style="margin:0 0 12px;font-size:28px;font-weight:bold;letter-spacing:6px;">${code}</p>
     <p style="margin:0;font-size:13px;color:#6b7280;">Kode berlaku selama 10 menit dan hanya dapat digunakan satu kali. Jangan bagikan kode ini kepada siapa pun.</p>`
  );
  const text = [
    `${APP_NAME} - Kode Verifikasi Pendaftaran`,
    "",
    `Kode verifikasi Anda: ${code}`,
    "",
    "Kode berlaku selama 10 menit dan hanya dapat digunakan satu kali. Jangan bagikan kode ini kepada siapa pun.",
    "Jika Anda tidak merasa melakukan permintaan ini, abaikan email ini.",
  ].join("\n");

  await deliver(
    to,
    { subject: `Kode verifikasi ${APP_NAME}`, html, text },
    `OTP for ${to}: ${code}`
  );
}

export async function sendResetEmail(to: string, link: string) {
  const safeLink = link.replace(/"/g, "%22");
  const html = layout(
    "Reset Password",
    `<p style="margin:0 0 16px;font-size:14px;">Kami menerima permintaan untuk mereset password akun Anda. Klik tombol di bawah untuk membuat password baru:</p>
     <p style="margin:0 0 16px;"><a href="${safeLink}" style="display:inline-block;background:#009b4c;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-size:14px;font-weight:bold;">Reset Password</a></p>
     <p style="margin:0 0 8px;font-size:13px;color:#6b7280;">Atau salin tautan berikut ke browser Anda:</p>
     <p style="margin:0 0 12px;font-size:12px;word-break:break-all;"><a href="${safeLink}" style="color:#00a0e9;">${safeLink}</a></p>
     <p style="margin:0;font-size:13px;color:#6b7280;">Tautan berlaku selama 30 menit dan hanya dapat digunakan satu kali.</p>`
  );
  const text = [
    `${APP_NAME} - Reset Password`,
    "",
    "Kami menerima permintaan untuk mereset password akun Anda. Buka tautan berikut untuk membuat password baru:",
    link,
    "",
    "Tautan berlaku selama 30 menit dan hanya dapat digunakan satu kali.",
    "Jika Anda tidak merasa melakukan permintaan ini, abaikan email ini.",
  ].join("\n");

  await deliver(
    to,
    { subject: `Reset password ${APP_NAME}`, html, text },
    `Reset link for ${to}: ${link}`
  );
}
