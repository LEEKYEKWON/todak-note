// Vercel Serverless: 얼리버드 50명 한정 & 정가 전환 전역 설정 API (Supabase 영구 저장)
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://fabzvobawvtsdprixmyf.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_h8kmyQtu5Q25wDiIHv3ZiQ_oiOCAc8O';
const MASTER_SECRET_KEY = process.env.MASTER_SECRET_KEY || 'gsx13009@#';
const CONFIG_ID = 'system_earlybird_config';

const DEFAULT_CONFIG = {
  earlyBirdActive: true,
  earlyBirdLimit: 50,
  closedAt: null,
  updatedAt: null
};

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

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  // 1. 현재 얼리버드 설정 조회 (GET /api/earlybird-config)
  if (req.method === 'GET') {
    try {
      const sbRes = await supabaseQuery(`reports?id=eq.${CONFIG_ID}&select=raw_data`);
      if (sbRes.ok && Array.isArray(sbRes.data) && sbRes.data.length > 0 && sbRes.data[0].raw_data) {
        const config = { ...DEFAULT_CONFIG, ...sbRes.data[0].raw_data };
        res.status(200).json({ success: true, config });
        return;
      }
    } catch (e) { }

    res.status(200).json({ success: true, config: { ...DEFAULT_CONFIG } });
    return;
  }

  // 2. 얼리버드 상태 전환 (POST /api/earlybird-config)
  if (req.method === 'POST') {
    const { masterKey, earlyBirdActive, earlyBirdLimit } = req.body || {};

    if (!masterKey || masterKey !== MASTER_SECRET_KEY) {
      res.status(403).json({ error: '마스터 관리자 인증이 올바르지 않습니다.' });
      return;
    }

    const isActive = earlyBirdActive !== false;
    const limitNum = Number(earlyBirdLimit) > 0 ? Number(earlyBirdLimit) : 50;
    const nowIso = new Date().toISOString();

    const nextConfig = {
      earlyBirdActive: isActive,
      earlyBirdLimit: limitNum,
      closedAt: isActive ? null : nowIso,
      updatedAt: nowIso
    };

    const dbPayload = {
      id: CONFIG_ID,
      hospital_name: '__SYSTEM__',
      patient_name: '__SYSTEM_CONFIG__',
      next_visit_date: '',
      raw_data: nextConfig,
      created_at: nowIso
    };

    const sbRes = await supabaseQuery('reports', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=representation',
      body: JSON.stringify(dbPayload)
    });

    if (!sbRes.ok) {
      res.status(500).json({ error: '설정 저장에 실패했습니다.', details: sbRes });
      return;
    }

    res.status(200).json({ success: true, config: nextConfig });
    return;
  }

  res.status(405).json({ error: 'Method Not Allowed' });
};
