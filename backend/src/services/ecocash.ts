import axios from 'axios';

const client = axios.create({
  baseURL: process.env.ECOCASH_BASE_URL,
  timeout: 30000,
});

let cachedToken: string | null = null;
let tokenExpiry: Date | null = null;

async function getToken(): Promise<string> {
  if (cachedToken && tokenExpiry && new Date() < tokenExpiry) {
    return cachedToken;
  }
  const res = await client.post('/auth/login', {
    username: process.env.ECOCASH_USERNAME,
    password: process.env.ECOCASH_PASSWORD,
  });
  cachedToken = res.data.token;
  // Subtract 60s buffer from expiry to avoid using a token that's about to expire
  tokenExpiry = new Date(new Date(res.data.expiry_date).getTime() - 60_000);
  return cachedToken!;
}

export async function payMerchant(msisdn: string, amount: number, requestId: string) {
  const token = await getToken();
  const res = await client.post('/pay-merchant', {
    msisdn,
    short_code: process.env.ECOCASH_MERCHANT_CODE,
    amount: amount.toFixed(2),
    request_id: requestId,
  }, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.data;
}

export async function checkTransaction(requestId: string) {
  const token = await getToken();
  const res = await client.get(`/check/transaction/${requestId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.data;
}
