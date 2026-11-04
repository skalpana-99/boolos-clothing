// The small part of nodemailer the site uses (its own types package is not installed).
declare module 'nodemailer' {
  interface Transport {
    sendMail(msg: { from: string | { name: string; address: string }; to: string; subject: string; text: string }): Promise<unknown>;
  }
  const nodemailer: { createTransport(options: Record<string, unknown>): Transport };
  export default nodemailer;
}
