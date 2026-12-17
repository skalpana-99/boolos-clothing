/*
 * Amazon SQS over plain fetch, so the shop needs no AWS package. Two calls only: ReceiveMessage and DeleteMessage, in
 * SQS's JSON protocol (POST to the region's endpoint, `X-Amz-Target: AmazonSQS.<Action>`, body
 * application/x-amz-json-1.0), each signed with AWS Signature Version 4 (SigV4).
 *
 * Credentials: an access key pair (and an optional session token) from the worker's environment. Never logged.
 * shortcut: no STS AssumeRole and no instance/pod credentials; add them if the shop runs where it has an AWS identity.
 */
import { createHash, createHmac } from 'node:crypto';

export interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export interface QueueMessage {
  id: string;
  receipt: string;
  body: string;
  /** The message attributes, as plain strings. */
  attributes: Record<string, string>;
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const hmac = (key: Buffer | string, s: string) => createHmac('sha256', key).update(s, 'utf8').digest();
const rfc3986 = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * SigV4: the headers to send, Authorization included. `headers` are signed as given (plus host, x-amz-date and the
 * session token); test/storefront-push.test.ts checks this against AWS's own published example.
 */
export function signV4(a: { method: string; url: string; headers?: Record<string, string>; body?: string; region: string; service: string; credentials: AwsCredentials; now?: Date }): Record<string, string> {
  const url = new URL(a.url);
  const amzDate = (a.now ?? new Date()).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const headers: Record<string, string> = { ...a.headers, host: url.host, 'x-amz-date': amzDate };
  if (a.credentials.sessionToken) headers['x-amz-security-token'] = a.credentials.sessionToken;
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v.trim().replace(/\s+/g, ' ')]));
  const names = Object.keys(lower).sort();
  const query = [...url.searchParams].map(([k, v]) => `${rfc3986(k)}=${rfc3986(v)}`).sort().join('&');
  const canonical = [a.method.toUpperCase(), url.pathname || '/', query, names.map((n) => `${n}:${lower[n]}\n`).join(''), names.join(';'), sha256(a.body ?? '')].join('\n');
  const scope = `${day}/${a.region}/${a.service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${a.credentials.secretAccessKey}`, day), a.region), a.service), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign, 'utf8').digest('hex');
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${a.credentials.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

export interface SqsClient {
  receive(signal?: AbortSignal): Promise<QueueMessage[]>;
  delete(receipt: string): Promise<void>;
}

export function sqsClient(o: { queueUrl: string; region: string; credentials: AwsCredentials; fetch?: typeof fetch; waitSeconds?: number }): SqsClient {
  const doFetch = o.fetch ?? fetch;
  const endpoint = `https://sqs.${o.region}.amazonaws.com/`;
  async function call(action: string, payload: Record<string, unknown>, signal?: AbortSignal): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
    const body = JSON.stringify({ QueueUrl: o.queueUrl, ...payload });
    const headers = signV4({ method: 'POST', url: endpoint, headers: { 'content-type': 'application/x-amz-json-1.0', 'x-amz-target': `AmazonSQS.${action}` }, body, region: o.region, service: 'sqs', credentials: o.credentials });
    const res = await doFetch(endpoint, { method: 'POST', headers, body, signal });
    const text = await res.text();
    if (!res.ok) {
      // AWS's error type only (e.g. AccessDenied), never the body: it may echo the request.
      let type = '';
      try {
        type = String(JSON.parse(text).__type ?? '').split('#').pop() ?? '';
      } catch { /* not JSON */ }
      throw new Error(`SQS ${action} failed: ${res.status}${type ? ` ${type}` : ''}`);
    }
    return text ? JSON.parse(text) : {};
  }
  return {
    async receive(signal) {
      const r = await call('ReceiveMessage', { MaxNumberOfMessages: 10, WaitTimeSeconds: o.waitSeconds ?? 20, MessageAttributeNames: ['All'] }, signal);
      return ((r.Messages ?? []) as any[]).map((m) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
        id: String(m.MessageId),
        receipt: String(m.ReceiptHandle),
        body: String(m.Body ?? ''),
        attributes: Object.fromEntries(Object.entries((m.MessageAttributes ?? {}) as Record<string, { StringValue?: string }>).map(([k, v]) => [k, String(v?.StringValue ?? '')])),
      }));
    },
    async delete(receipt) {
      await call('DeleteMessage', { ReceiptHandle: receipt });
    },
  };
}
