// 포트원(PortOne) V2 + 토스페이먼츠 빌링키 결제 API & 정기결제 스케줄 관리
const https = require('https');

const PORTONE_API_SECRET = process.env.PORTONE_API_SECRET || 'I0pSzITbHmNNqFfa0hu9IpXwsHHkpV192iOz6JY2nN8Hu5UcSFYN3h2zVWq9kRNpaHF7PQPy8b5utJWT';
const PORTONE_STORE_ID = process.env.PORTONE_STORE_ID || 'store-ed701368-813e-452d-9b65-a9ae72006521';
const PORTONE_CHANNEL_KEY = process.env.PORTONE_CHANNEL_KEY || 'channel-key-5f566e0e-65bb-46d3-8427-c41cfc020c1c';
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://fabzvobawvtsdprixmyf.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_h8kmyQtu5Q25wDiIHv3ZiQ_oiOCAc8O';
const BILLING_SCHEDULES_ID = 'system_billing_schedules';

async function supabaseQuery(endpoint, options = {}) {
  const url = `${SUPABASE_URL}/rest/v1/${endpoint}`;
  const headers = {
    'apikey': SUPABASE_KEY,
    'Authorization': `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json',
    'Prefer': options.prefer || 'return=representation',
    ...(options.headers || {})
  };

  try {
    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      const errText = await res.text();
      return { ok: false, status: res.status, error: errText };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function getKSTTodayParts() {
  const kstOffset = 9 * 60 * 60 * 1000;
  const target = new Date(Date.now() + kstOffset);
  const year = target.getUTCFullYear();
  const month = target.getUTCMonth() + 1;
  const day = target.getUTCDate();
  const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { ymd, year, month, day };
}

function addOneMonthKST(baseYmd, preferredDay) {
  const [yStr, mStr, dStr] = String(baseYmd).split('-');
  let nextYear = parseInt(yStr, 10);
  let nextMonth = parseInt(mStr, 10) + 1;
  if (nextMonth > 12) {
    nextYear += 1;
    nextMonth = 1;
  }
  const targetDay = Number(preferredDay) > 0 ? Number(preferredDay) : parseInt(dStr, 10);
  const lastDayOfNextMonth = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const finalDay = Math.min(targetDay, lastDayOfNextMonth);
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(finalDay).padStart(2, '0')}`;
}

async function loadBillingSchedules() {
  const sbRes = await supabaseQuery(`reports?id=eq.${BILLING_SCHEDULES_ID}&select=raw_data`);
  if (sbRes.ok && Array.isArray(sbRes.data) && sbRes.data.length > 0 && sbRes.data[0].raw_data) {
    return { ...sbRes.data[0].raw_data };
  }
  return {};
}

async function saveBillingSchedules(schedulesMap) {
  const nowIso = new Date().toISOString();
  return supabaseQuery('reports', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=representation',
    body: JSON.stringify({
      id: BILLING_SCHEDULES_ID,
      hospital_name: '__SYSTEM__',
      patient_name: '__SYSTEM_BILLING_SCHEDULES__',
      next_visit_date: '',
      raw_data: schedulesMap,
      created_at: nowIso
    })
  });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  // 1. 설정 정보 또는 정기결제 스케줄 조회
  if (req.method === 'GET') {
    if (req.query && req.query.action === 'schedule' && req.query.email) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      try {
        const cleanEmail = String(req.query.email).trim().toLowerCase();
        const schedules = await loadBillingSchedules();
        res.status(200).json({
          success: true,
          schedule: schedules[cleanEmail] || null
        });
      } catch (e) {
        res.status(500).json({ error: e.message });
      }
      return;
    }

    res.status(200).json({
      storeId: PORTONE_STORE_ID,
      channelKey: PORTONE_CHANNEL_KEY
    });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  try {
    const { action, billingKey, orderName, amount, customerEmail, customerName, customerPhone, isSubscription } = req.body || {};

    // 2. 구독 해지 시 정기결제 스케줄 삭제
    if (action === 'cancel_schedule') {
      if (!customerEmail) {
        res.status(400).json({ error: 'customerEmail이 필요합니다.' });
        return;
      }
      const cleanEmail = String(customerEmail).trim().toLowerCase();
      const schedules = await loadBillingSchedules();
      if (schedules[cleanEmail]) {
        delete schedules[cleanEmail];
        await saveBillingSchedules(schedules);
      }
      res.status(200).json({ success: true });
      return;
    }

    if (!billingKey) {
      res.status(400).json({ error: 'billingKey가 필요합니다.' });
      return;
    }

    const payAmount = Number(amount) || 89000;
    const paymentId = `todak-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const safeCustomerKey = ('todak_billing_customer_' + (customerEmail || 'guest').trim().toLowerCase().replace(/[^a-zA-Z0-9\-_=.@]/g, '')).slice(0, 200);

    const postData = JSON.stringify({
      channelKey: PORTONE_CHANNEL_KEY,
      orderName: orderName || '토닥토닥노트 정기구독',
      billingKey: billingKey,
      amount: {
        total: payAmount
      },
      currency: 'KRW',
      customer: {
        id: safeCustomerKey,
        name: {
          full: customerName || '원장'
        },
        email: customerEmail || 'doctor@hospital.com',
        phoneNumber: customerPhone || '010-0000-0000'
      }
    });

    const options = {
      hostname: 'api.portone.io',
      port: 443,
      path: `/payments/${encodeURIComponent(paymentId)}/billing-key`,
      method: 'POST',
      headers: {
        'Authorization': `PortOne ${PORTONE_API_SECRET}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const portoneReq = https.request(options, portoneRes => {
      let data = '';
      portoneRes.on('data', chunk => { data += chunk; });
      portoneRes.on('end', async () => {
        try {
          const parsed = JSON.parse(data);
          if (portoneRes.statusCode >= 400 || parsed.code) {
            res.status(400).json({
              error: parsed.message || '결제 승인 실패',
              details: parsed
            });
            return;
          }

          let nextBillingDate = null;
          if (isSubscription && customerEmail) {
            try {
              const cleanEmail = String(customerEmail).trim().toLowerCase();
              const today = getKSTTodayParts();
              nextBillingDate = addOneMonthKST(today.ymd, today.day);
              const schedules = await loadBillingSchedules();
              schedules[cleanEmail] = {
                nextBillingDate,
                lastBilledDate: today.ymd,
                billingDay: today.day,
                lastPaymentId: paymentId,
                lastAmount: payAmount,
                lastError: null,
                updatedAt: new Date().toISOString()
              };
              await saveBillingSchedules(schedules);
            } catch (schedErr) {
              console.warn('[Billing-Pay] 스케줄 저장 예외:', schedErr);
            }
          }

          res.status(200).json({
            success: true,
            paymentId: paymentId,
            nextBillingDate: nextBillingDate,
            result: parsed
          });
        } catch (e) {
          res.status(200).json({ success: true, paymentId, raw: data });
        }
      });
    });

    portoneReq.on('error', err => {
      res.status(500).json({ error: err.message });
    });

    portoneReq.write(postData);
    portoneReq.end();

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

